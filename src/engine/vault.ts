import { App, Notice, TAbstractFile, TFile, TFolder } from "obsidian";
import { Note, NoteMetadata, NoteTree, getTreeFileName, isTreeFileExtension } from "./note";
import { InvalidRootModal } from "../modal/invalid-root";
import { generateUUID, getFolderFile } from "../utils";
import { ParsedPath } from "../path";
import { planNamespaceMove } from "./namespace-move";
import { rewriteVaultCanvasReferences } from "./canvas-references";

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

  async moveNamespace(source: Note, target: Note) {
    const vaultFiles = this.folder.children.filter(
      (child): child is TFile => child instanceof TFile
    );
    const plan = planNamespaceMove(source, target, vaultFiles);

    if (plan.errors.length > 0) {
      new Notice(
        `Dendron Tree cannot move this namespace:\n${plan.errors.slice(0, 4).join("\n")}`,
        10000
      );
      return false;
    }

    if (plan.renames.length === 0) {
      new Notice("Dendron Tree: this namespace has no Markdown or Canvas files to move.");
      return false;
    }

    const referenceRenames = plan.renames.map(({ oldPath, newPath }) => ({ oldPath, newPath }));
    const oldSourcePath = source.getPath();
    let renamedFiles = 0;

    try {
      for (const rename of plan.renames) {
        await this.app.fileManager.renameFile(rename.file, rename.newPath);
        renamedFiles++;
      }
    } catch (error) {
      console.error("Dendron Tree namespace move failed", error);
      new Notice(
        `Dendron Tree: move failed after renaming ${renamedFiles} of ${plan.renames.length} files. The namespace may be partially moved.`,
        10000
      );
      return false;
    }

    try {
      await rewriteVaultCanvasReferences(this.app, referenceRenames);
    } catch (error) {
      console.error("Dendron Tree canvas reference rewrite failed", error);
      new Notice(
        "Dendron Tree: files were moved, but some Canvas references could not be updated.",
        10000
      );
      return false;
    }

    new Notice(
      `Dendron Tree: moved "${oldSourcePath}" to "${plan.newSourcePath}" (${plan.renames.length} file${
        plan.renames.length === 1 ? "" : "s"
      }).`
    );
    return true;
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
