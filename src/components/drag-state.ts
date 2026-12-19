import type { Note } from "../engine/note";
import type { DendronVault } from "../engine/vault";

export interface NamespaceDragState {
  current?: {
    note: Note;
    vault: DendronVault;
  };
}

export const namespaceDragState: NamespaceDragState = {};
