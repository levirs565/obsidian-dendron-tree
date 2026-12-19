import type { App } from "obsidian";

export interface FileReferenceRename {
  oldPath: string;
  newPath: string;
}

export interface CanvasRewriteResult {
  content: string;
  changed: boolean;
  rewrittenValues: number;
}

interface ReferenceVariant {
  oldValue: string;
  newValue: string;
}

function basename(path: string) {
  const components = path.split("/");
  return components[components.length - 1];
}

function stripExtension(path: string) {
  const slashIndex = path.lastIndexOf("/");
  const periodIndex = path.lastIndexOf(".");
  return periodIndex > slashIndex ? path.slice(0, periodIndex) : path;
}

function referenceVariants(renames: FileReferenceRename[]) {
  const variants = new Map<string, ReferenceVariant>();

  const addVariant = (oldValue: string, newValue: string) => {
    if (oldValue.length > 0 && !variants.has(oldValue)) variants.set(oldValue, { oldValue, newValue });
  };

  for (const rename of renames) {
    const oldBasename = basename(rename.oldPath);
    const newBasename = basename(rename.newPath);

    addVariant(rename.oldPath, rename.newPath);
    addVariant(stripExtension(rename.oldPath), stripExtension(rename.newPath));
    addVariant(oldBasename, newBasename);
    addVariant(stripExtension(oldBasename), stripExtension(newBasename));
  }

  return Array.from(variants.values()).sort((a, b) => b.oldValue.length - a.oldValue.length);
}

function rewriteExactReference(value: string, variants: ReferenceVariant[]) {
  const leadingSlash = value.startsWith("/") ? "/" : "";
  const path = leadingSlash ? value.slice(1) : value;

  for (const variant of variants) {
    if (path === variant.oldValue) return `${leadingSlash}${variant.newValue}`;
  }

  return value;
}

function rewriteLinkTarget(target: string, variants: ReferenceVariant[]) {
  if (target.length === 0 || target.startsWith("#")) return target;

  const subpathIndex = target.indexOf("#");
  const path = subpathIndex >= 0 ? target.slice(0, subpathIndex) : target;
  const subpath = subpathIndex >= 0 ? target.slice(subpathIndex) : "";
  if (path.length === 0) return target;

  return `${rewriteExactReference(path, variants)}${subpath}`;
}

function rewriteWikilinks(text: string, variants: ReferenceVariant[]) {
  return text.replace(/(!?)\[\[([^\]\n]+)\]\]/g, (match, embed: string, inner: string) => {
    const aliasIndex = inner.indexOf("|");
    const targetWithSubpath = aliasIndex >= 0 ? inner.slice(0, aliasIndex) : inner;
    const alias = aliasIndex >= 0 ? inner.slice(aliasIndex) : "";
    const rewritten = rewriteLinkTarget(targetWithSubpath, variants);
    if (rewritten === targetWithSubpath) return match;
    return `${embed}[[${rewritten}${alias}]]`;
  });
}

function isExternalDestination(destination: string) {
  return /^[a-z][a-z0-9+.-]*:/i.test(destination) || destination.startsWith("//");
}

function decodeDestination(destination: string) {
  if (!/%[0-9a-f]{2}/i.test(destination)) return { value: destination, encoded: false };
  try {
    return { value: decodeURIComponent(destination), encoded: true };
  } catch (_) {
    return { value: destination, encoded: false };
  }
}

function encodeDestination(destination: string, encoded: boolean) {
  return encoded ? destination.replace(/ /g, "%20") : destination;
}

function rewriteMarkdownLinks(text: string, variants: ReferenceVariant[]) {
  return text.replace(
    /(!?)\[([^\]\n]*)\]\(([^\n]*?)\)/g,
    (match, embed: string, label: string, contents: string) => {
      const parsed = contents.match(/^(\s*)(<[^>]+>|\S+)([\s\S]*)$/);
      if (!parsed) return match;

      const [, leadingWhitespace, rawDestination, suffix] = parsed;
      const isAngleBracketed = rawDestination.startsWith("<") && rawDestination.endsWith(">");
      const destination = isAngleBracketed ? rawDestination.slice(1, -1) : rawDestination;
      if (isExternalDestination(destination)) return match;

      const decoded = decodeDestination(destination);
      const rewritten = rewriteLinkTarget(decoded.value, variants);
      if (rewritten === decoded.value) return match;

      const encoded = encodeDestination(rewritten, decoded.encoded);
      const outputDestination = isAngleBracketed ? `<${encoded}>` : encoded;
      return `${embed}[${label}](${leadingWhitespace}${outputDestination}${suffix})`;
    }
  );
}

export function rewriteTextReferences(text: string, renames: FileReferenceRename[]) {
  const variants = referenceVariants(renames);
  return rewriteMarkdownLinks(rewriteWikilinks(text, variants), variants);
}

function rewriteCanvasStringValues(
  value: Record<string, unknown>,
  key: string,
  rewrites: (value: string) => string
) {
  const current = value[key];
  if (typeof current !== "string") return false;

  const rewritten = rewrites(current);
  if (rewritten === current) return false;

  value[key] = rewritten;
  return true;
}

export function rewriteCanvasReferences(
  content: string,
  renames: FileReferenceRename[]
): CanvasRewriteResult {
  let canvas: { nodes?: unknown; edges?: unknown };
  try {
    canvas = JSON.parse(content);
  } catch (_) {
    return { content, changed: false, rewrittenValues: 0 };
  }

  const variants = referenceVariants(renames);
  let rewrittenValues = 0;

  const rewriteText = (value: string) => {
    const withWikilinks = rewriteWikilinks(value, variants);
    return rewriteMarkdownLinks(withWikilinks, variants);
  };

  if (Array.isArray(canvas.nodes)) {
    for (const node of canvas.nodes) {
      if (typeof node !== "object" || node === null) continue;
      const canvasNode = node as Record<string, unknown>;

      if (typeof canvasNode.file === "string") {
        const rewritten = rewriteExactReference(canvasNode.file, variants);
        if (rewritten !== canvasNode.file) {
          canvasNode.file = rewritten;
          rewrittenValues++;
        }
      }

      if (rewriteCanvasStringValues(canvasNode, "text", rewriteText)) rewrittenValues++;
      if (rewriteCanvasStringValues(canvasNode, "label", rewriteText)) rewrittenValues++;
    }
  }

  if (Array.isArray(canvas.edges)) {
    for (const edge of canvas.edges) {
      if (typeof edge !== "object" || edge === null) continue;
      if (rewriteCanvasStringValues(edge as Record<string, unknown>, "label", rewriteText))
        rewrittenValues++;
    }
  }

  if (rewrittenValues === 0) return { content, changed: false, rewrittenValues };
  return {
    content: JSON.stringify(canvas, null, "\t"),
    changed: true,
    rewrittenValues,
  };
}

export async function rewriteVaultCanvasReferences(app: App, renames: FileReferenceRename[]) {
  let updatedFiles = 0;
  let rewrittenValues = 0;

  for (const file of app.vault.getFiles()) {
    if (file.extension.toLowerCase() !== "canvas") continue;

    const content = await app.vault.read(file);
    const result = rewriteCanvasReferences(content, renames);
    if (!result.changed) continue;

    await app.vault.modify(file, result.content);
    updatedFiles++;
    rewrittenValues += result.rewrittenValues;
  }

  return { updatedFiles, rewrittenValues };
}
