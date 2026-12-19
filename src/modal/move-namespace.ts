import { App, FuzzySuggestModal } from "obsidian";
import { Note } from "../engine/note";
import { DendronVault } from "../engine/vault";

interface MoveTarget {
  note: Note;
  label: string;
}

export class MoveNamespaceModal extends FuzzySuggestModal<MoveTarget> {
  constructor(
    app: App,
    private vault: DendronVault,
    private source: Note
  ) {
    super(app);
    this.setPlaceholder(`Move ${source.getPath()} under…`);
  }

  getItems(): MoveTarget[] {
    const targets: MoveTarget[] = [
      { note: this.vault.tree.root, label: "(vault root)" },
    ];

    for (const note of this.vault.tree.flatten()) {
      targets.push({ note, label: note.getPath() });
    }

    return targets.filter(({ note }) => {
      if (note === this.source) return false;
      for (let current: Note | undefined = note; current; current = current.parent) {
        if (current === this.source) return false;
      }
      return true;
    });
  }

  getItemText(target: MoveTarget): string {
    return target.label;
  }

  async onChooseItem(target: MoveTarget): Promise<void> {
    await this.vault.moveNamespace(this.source, target.note);
  }
}
