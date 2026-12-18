import { App, Notice, TAbstractFile, TFile, TFolder } from "obsidian";
import { Note, NoteMetadata, NoteTree, getTreeFileName, isTreeFileExtension } from "./note";
import { InvalidRootModal } from "../modal/invalid-root";
import { generateUUID, getFolderFile } from "../utils";
import { ParsedPath } from "../path";

export interface VaultConfig {
  path: string;
  name: string;
}

export type CreatableFileType = "md" | "canvas";

export class DendronVault {
  folder: TFolder;
  tree: NoteTree;
  isIniatialized = false;

  constructor(public app: App, public config: VaultConfig) {}

  private resolveMetadata(file: TFile): NoteMetadata | undefined {
    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
    if (!frontmatter) return undefined;
    return {
      title: frontmatter["title"],
    };
  }

  init() {
    if (this.isIniatialized) return;

    this.tree = new NoteTree();

    const root = getFolderFile(this.app.vault, this.config.path);
    if (!(root instanceof TFolder)) {
      new InvalidRootModal(this).open();
      return;
    }

    this.folder = root;

    for (const child of root.children)
      if (child instanceof TFile && this.isNote(child.extension)) {
        const note = this.tree.addFile(child);
        if (note.file === child) note.syncMetadata(this.resolveMetadata(child));
        this.noticeConflict(note);
      }

    this.tree.sort();
    this.isIniatialized = true;
  }

  async createRootFolder() {
    return await this.app.vault.createFolder(this.config.path);
  }

  async createNote(baseName: string, fileType: CreatableFileType = "md") {
    const filePath = `${this.config.path}/${baseName}.${fileType}`;
    const content = fileType === "canvas" ? '{"nodes":[],"edges":[]}' : "";
    return await this.app.vault.create(filePath, content);
  }

  async generateFronmatter(file: TFile) {
    if (!file.extension || file.extension.toLowerCase() !== "md") return;

    const note = this.tree.getFromFileName(getTreeFileName(file));

    if (!note) return false;

    return await this.app.fileManager.processFrontMatter(file, (fronmatter) => {
      if (!fronmatter.id) fronmatter.id = generateUUID();
      if (!fronmatter.title) fronmatter.title = note.title;
      if (fronmatter.desc === undefined) fronmatter.desc = "";
      if (!fronmatter.created) fronmatter.created = file.stat.ctime;
      if (!fronmatter.updated) fronmatter.updated = file.stat.mtime;
    });
  }

  isNote(extension: string) {
    return isTreeFileExtension(extension);
  }

  onFileCreated(file: TAbstractFile): boolean {
    if (!(file instanceof TFile) || !this.isNote(file.extension)) return false;

    const note = this.tree.addFile(file, true);
    if (note.file === file) note.syncMetadata(this.resolveMetadata(file));
    this.noticeConflict(note);
    return true;
  }

  onMetadataChanged(file: TFile): boolean {
    if (!this.isNote(file.extension)) return false;

    const note = this.tree.getFromFileName(getTreeFileName(file));
    if (!note || note.file !== file) return false;

    note.syncMetadata(this.resolveMetadata(file));
    note.parent?.sortChildren(false);
    return true;
  }

  onFileDeleted(parsed: ParsedPath): boolean {
    if (!this.isNote(parsed.extension)) return false;

    const note = this.tree.deleteByFileName(
      getTreeFileName(parsed.basename, parsed.extension),
      parsed.extension
    );
    if (note?.parent) {
      note.syncMetadata(note.file ? this.resolveMetadata(note.file) : undefined);
    }
    return true;
  }

  private noticeConflict(note: Note) {
    if (!note.conflictingFile) return;
    new Notice(
      `Dendron Tree: "${note.getPath()}" has both Markdown and Canvas files. The Markdown file is shown; rename or delete one file.`,
      10000
    );
  }
}
