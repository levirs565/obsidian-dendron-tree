<script lang="ts">
  import type { Action } from "svelte/types/runtime/action";
  import { slide } from "svelte/transition";
  import { Note } from "../engine/note";
  import { Menu, Notice, Platform, getIcon } from "obsidian";
  import { activeFile, getPlugin, showVaultPath } from "../store";
  import { OpenFileTarget, openFile } from "../utils";
  import { LookupModal } from "../modal/lookup";
  import { MoveNamespaceModal } from "../modal/move-namespace";
  import { CreatableFileType, DendronVault } from "src/engine/vault";
  import { isSyntheticTreeNote, validateNamespaceMoveEndpoints } from "../engine/namespace-move";
  import { namespaceDragState } from "./drag-state";
  import { createEventDispatcher, onMount, tick } from "svelte";
  import { createFocusRegistry, FocusNotesFunction } from "./focus-registry";

  export let note: Note;
  export let isRoot: boolean = false;
  export let vault: DendronVault;
  export let registerFocusNotes:
    | ((name: string, focus: FocusNotesFunction) => () => void)
    | undefined = undefined;

  let headerElement: HTMLDivElement;
  let isCollapsed = true;
  let isDropTarget = false;
  $: isActive = note.file && $activeFile === note.file;

  const icon: Action = function (node) {
    node.appendChild(getIcon("right-triangle")!);
  };

  function openNoteFile(target: undefined | OpenFileTarget) {
    openFile(getPlugin().app, note.file, { openTarget: target });
  }

  async function createCurrentNote(fileType: CreatableFileType) {
    const path = note.getPath(true);
    const plugin = getPlugin();
    const file = await vault.createNote(path, fileType);
    openFile(plugin.app, file);
  }

  function deleteCurrentNote() {
    const plugin = getPlugin();
    if (!note.file) return;
    if (plugin.settings.deleteMethod === "moveToTrash")
      plugin.app.vault.trash(note.file, true);
    else if (plugin.settings.deleteMethod === "deletePermanently")
      plugin.app.vault.delete(note.file);
  }

  function openLookup(fileType: CreatableFileType) {
    const { app, workspace } = getPlugin();
    new LookupModal(app, workspace, note.getPath(true), fileType).open();
  }

  function canDragNote() {
    return !isRoot && !isSyntheticTreeNote(note);
  }

  function canDropDraggedNote() {
    if (!namespaceDragState.current || namespaceDragState.current.vault !== vault) return false;
    return validateNamespaceMoveEndpoints(namespaceDragState.current.note, note).length === 0;
  }

  function onDragStart(e: DragEvent) {
    if (!canDragNote()) {
      e.preventDefault();
      return;
    }

    namespaceDragState.current = { note, vault };
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", note.getPath(true));
    }
  }

  function onDragEnd() {
    namespaceDragState.current = undefined;
  }

  function onDragOver(e: DragEvent) {
    if (!canDropDraggedNote()) {
      isDropTarget = false;
      return;
    }

    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    isDropTarget = true;
  }

  function onDragLeave() {
    isDropTarget = false;
  }

  async function onDrop(e: DragEvent) {
    isDropTarget = false;
    if (!canDropDraggedNote() || !namespaceDragState.current) return;

    e.preventDefault();
    const source = namespaceDragState.current;
    namespaceDragState.current = undefined;
    await vault.moveNamespace(source.note, note);
  }

  function canMoveNote() {
    return canDragNote();
  }

  function openMoveModal() {
    new MoveNamespaceModal(getPlugin().app, vault, note).open();
  }

  async function copyPath() {
    const path = note.file ? note.file.path : note.getPath();
    await navigator.clipboard.writeText(path);
    new Notice("Path copied to clipboard");
  }

  function buildMenu(): Menu {
    const menu = new Menu();

    if (note.file) {
      menu.addItem((item) => {
        item
          .setTitle("Open in new tab")
          .setIcon("lucide-file-plus")
          .onClick(() => openNoteFile("new-tab"));
      });

      menu.addItem((item) => {
        item
          .setTitle("Open to the right")
          .setIcon("lucide-separator-vertical")
          .onClick(() => openNoteFile("new-leaf"));
      });

      if (Platform.isDesktopApp) {
        menu.addItem((item) => {
          item
            .setTitle("Open in new window")
            .setIcon("lucide-maximize")
            .onClick(() => openNoteFile("new-window"));
        });
      }
      menu.addSeparator();
    }

    if (!isRoot && canMoveNote()) {
      menu.addItem((item) => {
        item
          .setTitle("Move namespace to…")
          .setIcon("lucide-folder-input")
          .onClick(openMoveModal);
      });
    }

    if (!isRoot) {
      menu.addItem((item) => {
        item.setTitle("Copy path").setIcon("lucide-copy").onClick(() => void copyPath());
      });
    }

    if (!isRoot) menu.addSeparator();

    if (!note.file) {
      menu.addItem((item) => {
        item
          .setTitle("Create Current Markdown Note")
          .setIcon("create-new")
          .onClick(() => createCurrentNote("md"));
      });
      menu.addItem((item) => {
        item
          .setTitle("Create Current Canvas")
          .setIcon("create-new")
          .onClick(() => createCurrentNote("canvas"));
      });
    }

    menu.addItem((item) => {
      item
        .setTitle("Create Markdown Child")
        .setIcon("plus")
        .onClick(() => openLookup("md"));
    });
    menu.addItem((item) => {
      item.setTitle("Create Canvas Child").setIcon("plus").onClick(() => openLookup("canvas"));
    });

    if (note.file) {
      menu.addSeparator();
      menu.addItem((item) => {
        item.setTitle("Delete Note").setIcon("trash").onClick(deleteCurrentNote);
      });
    }

    return menu;
  }

  let lastMenuOpenTime = 0;

  function menuAlreadyOpenRecently() {
    return Date.now() - lastMenuOpenTime < 700;
  }

  function openMenu(e: MouseEvent) {
    if (menuAlreadyOpenRecently()) return;
    lastMenuOpenTime = Date.now();
    buildMenu().showAtMouseEvent(e);
  }

  function openMenuAtPosition(x: number, y: number) {
    if (menuAlreadyOpenRecently()) return;
    lastMenuOpenTime = Date.now();
    buildMenu().showAtPosition({ x, y });
  }

  let longPressTimer: number | undefined;
  let longPressStart: { x: number; y: number } | null = null;
  let suppressNextClick = false;

  function clearLongPressTimer() {
    if (longPressTimer !== undefined) {
      clearTimeout(longPressTimer);
      longPressTimer = undefined;
    }
  }

  function onPointerDown(e: PointerEvent) {
    if (e.pointerType === "mouse" || e.button !== 0) return;
    clearLongPressTimer();
    const startX = e.clientX;
    const startY = e.clientY;
    longPressStart = { x: startX, y: startY };
    longPressTimer = window.setTimeout(() => {
      longPressTimer = undefined;
      suppressNextClick = true;
      openMenuAtPosition(startX, startY);
    }, 500);
  }

  function onPointerMove(e: PointerEvent) {
    if (longPressTimer === undefined || !longPressStart) return;
    if (Math.hypot(e.clientX - longPressStart.x, e.clientY - longPressStart.y) > 10) {
      clearLongPressTimer();
    }
  }

  function onPointerEnd() {
    clearLongPressTimer();
    longPressStart = null;
  }

  let expandTransitionWaiter: Promise<void> = Promise.resolve();
  let expandTransitionEnd: (value: void) => void;
  function expandTransitionStart() {
    expandTransitionWaiter = new Promise((resolve) => {
      expandTransitionEnd = resolve;
    });
  }

  const childrenFocus = createFocusRegistry<string>();

  export const focusNotes = async (pathNotes: Note[]) => {
    const nextNote = pathNotes.shift();

    if (nextNote) {
      isCollapsed = false;

      let focusFN: FocusNotesFunction | undefined;
      for (let i = 0; i < 20 && !focusFN; i++) {
        await tick();
        focusFN = childrenFocus.get(nextNote.name);
        if (!focusFN) await new Promise((resolve) => setTimeout(resolve, 25));
      }
      if (!focusFN) return false;

      if (pathNotes.length === 0) await expandTransitionWaiter;

      return await focusFN(pathNotes);
    }

    headerElement.scrollIntoView({
      block: "center",
    });
    return true;
  };

  onMount(() => registerFocusNotes?.(note.name, focusNotes));

  interface $$Events {
    openNote: CustomEvent<Note>;
  }

  const dispatcher = createEventDispatcher();
</script>

<div class="tree-item is-clickable" class:is-collapsed={isCollapsed}>
  <div
    class="tree-item-self is-clickable mod-collapsible is-active"
    class:is-active={isActive}
    on:click={() => {
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      dispatcher("openNote", note);
      openNoteFile(undefined);
      isCollapsed = false;
    }}
    on:contextmenu={openMenu}
    on:pointerdown={onPointerDown}
    on:pointermove={onPointerMove}
    on:pointerup={onPointerEnd}
    on:pointercancel={onPointerEnd}
    draggable={canDragNote()}
    on:dragstart={onDragStart}
    on:dragend={onDragEnd}
    on:dragover={onDragOver}
    on:dragleave={onDragLeave}
    on:drop={onDrop}
    class:is-drop-target={isDropTarget}
    bind:this={headerElement}
  >
    {#if note.children.length > 0}
      <div
        class="tree-item-icon collapse-icon"
        class:is-collapsed={isCollapsed}
        use:icon
        on:click|stopPropagation={() => {
          isCollapsed = !isCollapsed;
        }}
      />
    {/if}
    <div class="tree-item-inner">
      {note.title + (isRoot && $showVaultPath ? ` (${vault.config.name})` : "")}
    </div>
    {#if !note.file}
      <div class="dendron-tree-not-found" />
    {/if}
  </div>
  {#if note.children.length > 0 && !isCollapsed}
    <div
      class="tree-item-children"
      transition:slide={{ duration: 100 }}
      on:introstart={expandTransitionStart}
      on:introend={() => {
        // expandTransitionEnd is dyanmic listener
        expandTransitionEnd();
      }}
    >
      {#each note.children as child (child.name)}
        <svelte:self
          note={child}
          {vault}
          registerFocusNotes={childrenFocus.register}
          on:openNote
        />
      {/each}
    </div>
  {/if}
</div>

<style>
  .tree-item-self.is-drop-target {
    background: var(--background-modifier-hover);
    box-shadow: inset 0 0 0 1px var(--interactive-accent);
  }

  .dendron-tree-not-found {
    background: rgb(var(--callout-warning));
    width: var(--size-4-2);
    height: var(--size-4-2);
    border-radius: 100%;
    flex-shrink: 0;
    margin-left: var(--size-2-3);
    align-self: center;
  }
</style>
