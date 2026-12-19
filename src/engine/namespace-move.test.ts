import type { Stat, TFile, Vault } from "obsidian";
import { NoteTree } from "./note";
import { planNamespaceMove } from "./namespace-move";
import { parsePath } from "../path";

function createTFile(path: string): TFile {
  const { basename, name, extension } = parsePath(path);
  return {
    basename,
    extension,
    name,
    parent: null,
    path,
    stat: null as unknown as Stat,
    vault: null as unknown as Vault,
  };
}

function createTree(paths: string[]) {
  const files = paths.map(createTFile);
  const tree = new NoteTree();
  for (const file of files) tree.addFile(file);
  return { tree, files };
}

function requiredNote(tree: NoteTree, name: string) {
  const note = tree.getFromFileName(name);
  if (!note) throw new Error(`Missing note ${name}`);
  return note;
}

describe("namespace move planner", () => {
  it("moves a markdown note as a child of the drop target", () => {
    const { tree, files } = createTree(["a.md", "z.md"]);
    const plan = planNamespaceMove(requiredNote(tree, "a"), requiredNote(tree, "z"), files);

    expect(plan.errors).toEqual([]);
    expect(plan.newSourcePath).toBe("z.a");
    expect(plan.renames.map(({ oldPath, newPath }) => [oldPath, newPath])).toEqual([
      ["a.md", "z.a.md"],
    ]);
  });

  it("moves a markdown and canvas subtree", () => {
    const { tree, files } = createTree([
      "soc.canvas",
      "soc.identities.md",
      "soc.containers.canvas",
      "soc.containers.private.md",
      "archive.md",
    ]);
    const plan = planNamespaceMove(
      requiredNote(tree, "soc"),
      requiredNote(tree, "archive"),
      files
    );

    expect(plan.errors).toEqual([]);
    expect(plan.renames.map(({ newPath }) => newPath).sort()).toEqual([
      "archive.soc.canvas",
      "archive.soc.containers.canvas",
      "archive.soc.containers.private.md",
      "archive.soc.identities.md",
    ]);
  });

  it("moves children of a virtual namespace", () => {
    const { tree, files } = createTree(["a.b.md", "z.md"]);
    const plan = planNamespaceMove(requiredNote(tree, "a"), requiredNote(tree, "z"), files);

    expect(plan.errors).toEqual([]);
    expect(plan.renames.map(({ oldPath, newPath }) => [oldPath, newPath])).toEqual([
      ["a.b.md", "z.a.b.md"],
    ]);
  });

  it("treats the vault root as the top-level drop target", () => {
    const { tree, files } = createTree(["archive.soc.md", "archive.soc.child.md"]);
    const plan = planNamespaceMove(requiredNote(tree, "archive.soc"), tree.root, files);

    expect(plan.errors).toEqual([]);
    expect(plan.newSourcePath).toBe("soc");
    expect(plan.renames.map(({ newPath }) => newPath).sort()).toEqual([
      "soc.child.md",
      "soc.md",
    ]);
  });

  it("preserves the vault folder when moving files", () => {
    const { tree, files } = createTree(["zArchive/a.md", "zArchive/z.md"]);
    const plan = planNamespaceMove(requiredNote(tree, "a"), requiredNote(tree, "z"), files);

    expect(plan.errors).toEqual([]);
    expect(plan.renames[0].newPath).toBe("zArchive/z.a.md");
  });

  it("rejects moving the root, a note onto itself, or into a descendant", () => {
    const { tree, files } = createTree(["a.md", "a.b.md", "z.md"]);

    expect(planNamespaceMove(tree.root, requiredNote(tree, "z"), files).errors).toContain(
      "Cannot move the vault root."
    );
    expect(
      planNamespaceMove(requiredNote(tree, "a"), requiredNote(tree, "a"), files).errors
    ).toContain("Cannot move a note onto itself.");
    expect(
      planNamespaceMove(requiredNote(tree, "a"), requiredNote(tree, "a.b"), files).errors
    ).toContain("Cannot move a namespace into its own descendant.");
  });

  it("rejects dropping onto the current parent", () => {
    const { tree, files } = createTree(["a.md", "a.b.md"]);
    const plan = planNamespaceMove(requiredNote(tree, "a.b"), requiredNote(tree, "a"), files);

    expect(plan.errors.some((error) => error.includes("already a child"))).toBe(true);
    expect(plan.renames).toEqual([]);
  });

  it("rejects base nodes as sources and targets", () => {
    const { tree, files } = createTree(["a.base", "z.base", "x.md"]);

    expect(
      planNamespaceMove(requiredNote(tree, "a⧉base"), requiredNote(tree, "x"), files).errors
    ).toContain("Base file nodes cannot be moved yet.");
    expect(
      planNamespaceMove(requiredNote(tree, "x"), requiredNote(tree, "z⧉base"), files).errors
    ).toContain("Base file nodes cannot be drop targets.");
  });

  it("rejects subtrees containing base files", () => {
    const { tree, files } = createTree(["a.md", "a.b.md", "a.b.c.base", "z.md"]);
    const plan = planNamespaceMove(requiredNote(tree, "a"), requiredNote(tree, "z"), files);

    expect(plan.errors.some((error) => error.includes("Base file"))).toBe(true);
    expect(plan.renames).toEqual([]);
  });

  it("rejects a namespace with a same-name base file even though it is a synthetic sibling", () => {
    const { tree, files } = createTree(["a.md", "a.base", "z.md"]);
    const plan = planNamespaceMove(requiredNote(tree, "a"), requiredNote(tree, "z"), files);

    expect(plan.errors.some((error) => error.includes('"a" has a Base file'))).toBe(true);
    expect(plan.renames).toEqual([]);
  });

  it("rejects exact target filename collisions", () => {
    const { tree, files } = createTree(["a.md", "z.md", "z.a.md"]);
    const plan = planNamespaceMove(requiredNote(tree, "a"), requiredNote(tree, "z"), files);

    expect(plan.errors.some((error) => error.includes("already exists"))).toBe(true);
    expect(plan.renames).toEqual([]);
  });

  it("rejects markdown target collisions with existing canvas namespaces", () => {
    const { tree, files } = createTree(["a.md", "z.md", "z.a.canvas"]);
    const plan = planNamespaceMove(requiredNote(tree, "a"), requiredNote(tree, "z"), files);

    expect(plan.errors.some((error) => error.includes("already exists as a canvas file"))).toBe(
      true
    );
    expect(plan.renames).toEqual([]);
  });

  it("rejects unresolved markdown and canvas conflicts", () => {
    const { tree, files } = createTree(["a.md", "a.canvas", "z.md"]);
    const plan = planNamespaceMove(requiredNote(tree, "a"), requiredNote(tree, "z"), files);

    expect(plan.errors.some((error) => error.includes("Markdown/Canvas conflict"))).toBe(true);
    expect(plan.renames).toEqual([]);
  });
});
