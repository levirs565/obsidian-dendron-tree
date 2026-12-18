import { TFile } from "obsidian";

export const TREE_FILE_SUFFIXES: Record<string, string> = {
  base: "⧉base",
};

export function getTreeFileName(file: TFile): string;
export function getTreeFileName(basename: string, extension: string): string;
export function getTreeFileName(fileOrBasename: TFile | string, extension?: string) {
  const basename = typeof fileOrBasename === "string" ? fileOrBasename : fileOrBasename.basename;
  const fileExtension = typeof fileOrBasename === "string" ? extension : fileOrBasename.extension;
  const treeSuffix = fileExtension ? TREE_FILE_SUFFIXES[fileExtension.toLowerCase()] : undefined;
  return treeSuffix ? `${basename}${treeSuffix}` : basename;
}

export function isTreeFileExtension(extension: string | undefined) {
  const normalizedExtension = extension?.toLowerCase();
  return (
    normalizedExtension === "md" ||
    normalizedExtension === "canvas" ||
    (normalizedExtension !== undefined && TREE_FILE_SUFFIXES[normalizedExtension] !== undefined)
  );
}

function stripTreeFileSuffix(name: string) {
  for (const suffix of Object.values(TREE_FILE_SUFFIXES)) {
    if (name.endsWith(suffix)) return name.slice(0, -suffix.length);
  }
  return name;
}

function getTreeFileType(originalName: string, extension?: string) {
  const normalizedExtension = extension?.toLowerCase();
  if (normalizedExtension === "canvas") return normalizedExtension;
  if (normalizedExtension && TREE_FILE_SUFFIXES[normalizedExtension]) return normalizedExtension;
  return Object.keys(TREE_FILE_SUFFIXES).find((fileType) =>
    originalName.endsWith(TREE_FILE_SUFFIXES[fileType])
  );
}

export interface NoteMetadata {
  title?: string;
}

export class Note {
  name: string;
  children: Note[] = [];
  file?: TFile;
  conflictingFile?: TFile;
  parent?: Note;
  title = "";

  constructor(private originalName: string, private titlecase: boolean) {
    this.name = originalName.toLowerCase();
    this.syncMetadata(undefined);
  }

  appendChild(note: Note) {
    if (note.parent) throw Error("Note has parent");
    note.parent = this;
    this.children.push(note);
  }

  removeChildren(note: Note) {
    note.parent = undefined;
    const index = this.children.indexOf(note);
    this.children.splice(index, 1);
  }

  findChildren(name: string) {
    const lower = name.toLowerCase();
    return this.children.find((note) => note.name == lower);
  }

  sortChildren(rescursive: boolean) {
    this.children.sort((a, b) => a.title.localeCompare(b.title));
    if (rescursive) this.children.forEach((child) => child.sortChildren(rescursive));
  }

  getPath(original = false) {
    const component: string[] = [];
    const notes = this.getPathNotes();

    if (notes.length === 1) return original ? notes[0].originalName : notes[0].name;

    for (const note of notes) {
      if (!note.parent && note.name === "root") continue;
      component.push(stripTreeFileSuffix(original ? note.originalName : note.name));
    }

    return component.join(".");
  }

  getPathNotes() {
    const notes: Note[] = [];
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    let current: Note | undefined = this;
    while (current) {
      notes.unshift(current);
      current = current.parent;
    }
    return notes;
  }

  syncMetadata(metadata: NoteMetadata | undefined) {
    const displayName = stripTreeFileSuffix(this.originalName);
    const generatedTitle = generateNoteTitle(displayName, this.titlecase);
    const treeFileType = getTreeFileType(this.originalName, this.file?.extension);
    this.title =
      metadata?.title != null
        ? String(metadata.title)
        : treeFileType
        ? `${generatedTitle} (${treeFileType})`
        : generatedTitle;
  }
}

/**
 * Check whetever generated note title must be title case or not
 * @param baseName file base name
 */

export function isUseTitleCase(baseName: string) {
  return baseName.toLowerCase() === baseName;
}

/**
 * Generate title for note
 * @param originalName name of note before lowercased (not filename)
 * @param titlecase use title case or use original name
 * @returns title for note
 */

export function generateNoteTitle(originalName: string, titlecase: boolean) {
  if (!titlecase) return originalName;
  return originalName
    .split("-")
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .map((word) => {
      return word[0].toUpperCase() + word.substring(1).toLowerCase();
    })
    .join(" ");
}

export class NoteTree {
  root: Note = new Note("root", true);

  sort() {
    this.root.sortChildren(true);
  }

  public static getPathFromFileName(name: string) {
    return name.split(".");
  }

  private static isRootPath(path: string[]) {
    return path.length === 1 && path[0] === "root";
  }

  addFile(file: TFile, sort = false) {
    const treeFileName = getTreeFileName(file);
    const titlecase = isUseTitleCase(treeFileName);
    const path = NoteTree.getPathFromFileName(treeFileName);

    let currentNote: Note = this.root;

    if (!NoteTree.isRootPath(path))
      for (const name of path) {
        let note: Note | undefined = currentNote.findChildren(name);

        if (!note) {
          note = new Note(name, titlecase);
          currentNote.appendChild(note);
          if (sort) currentNote.sortChildren(false);
        }

        currentNote = note;
      }

    const existingFile = currentNote.file;
    if (!existingFile) {
      currentNote.file = file;
    } else {
      const existingExtension = existingFile.extension?.toLowerCase();
      const incomingExtension = file.extension?.toLowerCase();
      const isCanonicalConflict =
        existingExtension !== incomingExtension &&
        (existingExtension === "md" || existingExtension === "canvas") &&
        (incomingExtension === "md" || incomingExtension === "canvas");

      if (!isCanonicalConflict) {
        currentNote.file = file;
      } else if (incomingExtension === "md") {
        currentNote.file = file;
        currentNote.conflictingFile = existingFile;
      } else {
        currentNote.conflictingFile = file;
      }
    }

    return currentNote;
  }

  getFromFileName(name: string) {
    const path = NoteTree.getPathFromFileName(name);

    if (NoteTree.isRootPath(path)) return this.root;

    let currentNote: Note = this.root;

    for (const name of path) {
      const found = currentNote.findChildren(name);
      if (!found) return undefined;
      currentNote = found;
    }

    return currentNote;
  }

  deleteByFileName(name: string, extension?: string) {
    const note = this.getFromFileName(name);
    if (!note) return;

    const normalizedExtension = extension?.toLowerCase();
    if (normalizedExtension) {
      if (note.conflictingFile?.extension.toLowerCase() === normalizedExtension) {
        note.conflictingFile = undefined;
        return note;
      }
      if (note.file?.extension.toLowerCase() !== normalizedExtension) return undefined;
    }

    note.file = note.conflictingFile;
    note.conflictingFile = undefined;
    if (!note.file && note.children.length == 0) {
      let currentNote: Note | undefined = note;
      while (
        currentNote &&
        currentNote.parent &&
        !currentNote.file &&
        currentNote.children.length == 0
      ) {
        const parent: Note | undefined = currentNote.parent;
        parent.removeChildren(currentNote);
        currentNote = parent;
      }
    }

    return note;
  }

  private static *flattenInternal(root: Note): Generator<Note> {
    yield root;
    for (const child of root.children) yield* this.flattenInternal(child);
  }

  flatten() {
    return Array.from(NoteTree.flattenInternal(this.root));
  }
}
