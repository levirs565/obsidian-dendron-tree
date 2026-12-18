import type { TFile } from "obsidian";
import { Note, TREE_FILE_SUFFIXES } from "./note";
import { parsePath } from "../path";

export interface NamespaceRename {
  file: TFile;
  oldPath: string;
  newPath: string;
}

export interface NamespaceMovePlan {
  renames: NamespaceRename[];
  errors: string[];
  newSourcePath: string;
}

function isCanonicalExtension(extension: string | undefined) {
  const normalized = extension?.toLowerCase();
  return normalized === "md" || normalized === "canvas";
}

export function isSyntheticTreeNote(note: Note) {
  return Object.values(TREE_FILE_SUFFIXES).some((suffix) => note.name.endsWith(suffix));
}

function isSameNoteOrDescendant(note: Note, possibleAncestor: Note) {
  let current: Note | undefined = note;
  while (current) {
    if (current === possibleAncestor) return true;
    current = current.parent;
  }
  return false;
}

function noteLabel(note: Note) {
  return note.parent ? note.getPath() : "the vault root";
}

export function validateNamespaceMoveEndpoints(source: Note, target: Note): string[] {
  const errors: string[] = [];

  if (!source.parent) errors.push("Cannot move the vault root.");
  if (isSyntheticTreeNote(source)) errors.push("Base file nodes cannot be moved yet.");
  if (isSyntheticTreeNote(target)) errors.push("Base file nodes cannot be drop targets.");
  if (source === target) errors.push("Cannot move a note onto itself.");
  if (source !== target && isSameNoteOrDescendant(target, source))
    errors.push("Cannot move a namespace into its own descendant.");
  if (source.parent === target)
    errors.push(`"${noteLabel(source)}" is already a child of "${noteLabel(target)}".`);

  return errors;
}

function flattenSubtree(root: Note) {
  const notes: Note[] = [];
  const visit = (note: Note) => {
    notes.push(note);
    for (const child of note.children) visit(child);
  };
  visit(root);
  return notes;
}

function replaceFileName(file: TFile, newBasename: string) {
  const { dir } = parsePath(file.path);
  const newName = `${newBasename}.${file.extension}`;
  return dir ? `${dir}/${newName}` : newName;
}

function validateSubtree(notes: Note[]) {
  const errors: string[] = [];

  for (const note of notes) {
    if (isSyntheticTreeNote(note) || note.file?.extension.toLowerCase() === "base") {
      errors.push(
        `"${note.getPath()}" contains a Base file. Moving Base files is not supported yet.`
      );
    }
    if (note.conflictingFile) {
      errors.push(
        `"${note.getPath()}" has an unresolved Markdown/Canvas conflict. Resolve it before moving.`
      );
    }
  }

  return errors;
}

function validateCollisions(renames: NamespaceRename[], vaultFiles: TFile[]) {
  const errors: string[] = [];
  const movingPaths = new Set(renames.map((rename) => rename.oldPath.toLowerCase()));
  const existingFiles = vaultFiles.filter(
    (file) => isCanonicalExtension(file.extension) && !movingPaths.has(file.path.toLowerCase())
  );

  for (const rename of renames) {
    const { basename: newBasename, extension } = parsePath(rename.newPath);
    const normalizedBasename = newBasename.toLowerCase();
    const normalizedExtension = extension.toLowerCase();

    const exactCollision = existingFiles.find(
      (file) =>
        file.basename.toLowerCase() === normalizedBasename &&
        file.extension.toLowerCase() === normalizedExtension
    );
    if (exactCollision) {
      errors.push(`Cannot move "${rename.oldPath}": "${rename.newPath}" already exists.`);
      continue;
    }

    const conflictingExtension = normalizedExtension === "md" ? "canvas" : "md";
    const canonicalCollision = existingFiles.find(
      (file) =>
        file.basename.toLowerCase() === normalizedBasename &&
        file.extension.toLowerCase() === conflictingExtension
    );
    if (canonicalCollision) {
      errors.push(
        `Cannot move "${rename.oldPath}": "${newBasename}" already exists as a ${conflictingExtension} file.`
      );
    }
  }

  return errors;
}

export function planNamespaceMove(
  source: Note,
  target: Note,
  vaultFiles: TFile[]
): NamespaceMovePlan {
  const errors = validateNamespaceMoveEndpoints(source, target);
  const targetIsRoot = !target.parent;
  const sourcePath = source.getPath(true);
  const sourceLeaf = sourcePath.split(".").pop() ?? sourcePath;
  const targetPath = targetIsRoot ? "" : target.getPath(true);
  const newSourcePath = targetPath ? `${targetPath}.${sourceLeaf}` : sourceLeaf;

  if (errors.length > 0) {
    return {
      renames: [],
      errors,
      newSourcePath,
    };
  }

  const subtree = flattenSubtree(source);
  errors.push(...validateSubtree(subtree));

  const normalizedSourcePath = sourcePath.toLowerCase();
  const exactBaseFile = vaultFiles.find(
    (file) =>
      file.extension.toLowerCase() === "base" &&
      file.basename.toLowerCase() === normalizedSourcePath
  );
  if (exactBaseFile) {
    errors.push(
      `"${sourcePath}" has a Base file. Moving Base files is not supported yet.`
    );
  }

  const renames: NamespaceRename[] = [];

  for (const note of subtree) {
    const file = note.file;
    if (!file) continue;

    if (!isCanonicalExtension(file.extension)) continue;

    const normalizedBasename = file.basename.toLowerCase();
    if (
      normalizedBasename !== normalizedSourcePath &&
      !normalizedBasename.startsWith(`${normalizedSourcePath}.`)
    ) {
      errors.push(`"${file.path}" does not match the namespace "${sourcePath}".`);
      continue;
    }

    const suffix = file.basename.slice(sourcePath.length);
    renames.push({
      file,
      oldPath: file.path,
      newPath: replaceFileName(file, `${newSourcePath}${suffix}`),
    });
  }

  errors.push(...validateCollisions(renames, vaultFiles));

  return {
    renames: errors.length > 0 ? [] : renames,
    errors,
    newSourcePath,
  };
}
