<script lang="ts">
  import NoteComponent from "./NoteComponent.svelte";
  import { dendronVaultList } from "../store";
  import { DendronVault } from "../engine/vault";
  import { Note } from "../engine/note";

  const children: Record<string, NoteComponent> = {};

  let pendingOpenNote: Note | null = null;

  export async function focusTo(
    vault: DendronVault,
    note: Note,
    retryCount = 0
  ): Promise<boolean> {
    if (pendingOpenNote === note) {
      pendingOpenNote = null;
      return true;
    }
    const vaultComponent = children[vault.config.name];
    if (!vaultComponent) {
      if (retryCount < 20) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return await focusTo(vault, note, retryCount + 1);
      }
      return false;
    }

    const pathNotes = note.getPathNotes();
    pathNotes.shift();
    const success = await vaultComponent.focusNotes(pathNotes);
    if (!success && retryCount < 20) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return await focusTo(vault, note, retryCount + 1);
    }
    return success;
  }

  function onOpenNote(e: CustomEvent<Note>) {
    pendingOpenNote = e.detail;
  }
</script>

<div>
  {#each $dendronVaultList as vault (vault.config.name)}
    <NoteComponent
      note={vault.tree.root}
      isRoot
      {vault}
      bind:this={children[vault.config.name]}
      on:openNote={onOpenNote}
    />
  {/each}
</div>
