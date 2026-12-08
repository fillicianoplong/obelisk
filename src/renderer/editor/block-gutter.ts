import type { Node as ProseNode } from 'prosemirror-model';
import { columnsPlainTextFromNode } from '../blocks/columns/text.js';
import { TextSelection } from 'prosemirror-state';
import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { Decoration, type EditorView } from 'prosemirror-view';
import { caretInsideBlock, createTextBlockNode } from './block-commands.js';
import { newBlockId } from './block-id.js';
import {
  blockHandlePluginKey,
  blockMenuLockIndex,
  blockPosAtIndex,
  caretBlockIndex,
  emptyBlockHandleState,
  lockBlockMenuGutter,
} from './block-handle-plugin.js';
import { BLOCK_HANDLE_FOCUS_SHORTCUT } from './keymap/block-handle-keyboard.js';
import { editorMenuCommand } from './menu-commands.js';
import type { TextBlockKind } from './schema/index.js';
import { nodeForSlashRef } from './slash/slash-commands.js';
import { openSlashMenuWithoutSlash, slashMenuPluginKey } from './slash/slash-menu-plugin.js';
import { BLOCK_KIND_CHOICES, type SlashMenuBlockRef } from './slash/reference.js';
import { focusFirstTableCellAfterInsert } from '../blocks/table/commands.js';
import { isComplexBlockGapCaret, setBlockGapCaretAfter } from './block-gap-caret.js';
import { createLucideIcon } from '../blocks/bubble/lucide.js';
import { requestShellCommand } from './editor-command-event.js';

export const ADD_BLOCK_LABEL = 'Add block below';
export const GRIP_LABEL = 'Block menu';
export const GRIP_TOOLTIP = 'Drag to move, or press Enter to open the menu (Ctrl+Shift+.)';
export const EMPTY_BLOCK_HINT = 'Press / to insert blocks';
export const BLOCK_MENU_SEARCH_LABEL = 'Search actions';
/** Same wait as the status-bar tooltip. Keyboard focus shows it immediately. */
export const GRIP_TOOLTIP_HOVER_MS = 500;

export interface BlockMenuAction {
  id: string;
  label: string;
  shortcut?: string;
}

interface TurnIntoAction extends BlockMenuAction {
  ref: SlashMenuBlockRef;
}

const TURN_INTO: readonly TurnIntoAction[] = BLOCK_KIND_CHOICES.map((choice) => ({
  id: `block-turn-into-${choice.id}`,
  label: `Turn into ${choice.label}`,
  ref: choice.ref,
}));

const TURN_BY_ID = new Map(TURN_INTO.map((action) => [action.id, action]));

function blockIndexForMenu(state: EditorState, view?: EditorView): number {
  if (view !== undefined) {
    const locked = blockMenuLockIndex(view);
    if (locked !== null) {
      return locked;
    }
  }
  return caretBlockIndex(state);
}

export function blockGutterMenuCommand(menuId: string): Command | null {
  if (!TURN_BY_ID.has(menuId)) {
    return null;
  }
  return (state: EditorState, dispatch?: (tr: Transaction) => void, view?: EditorView) => {
    return applyBlockMenuAction(state, blockIndexForMenu(state, view), menuId, dispatch, view);
  };
}

export const BLOCK_MENU_ACTIONS: readonly BlockMenuAction[] = [
  { id: 'edit-cut', label: 'Cut', shortcut: 'Ctrl+X' },
  { id: 'edit-copy', label: 'Copy', shortcut: 'Ctrl+C' },
  { id: 'edit-paste', label: 'Paste', shortcut: 'Ctrl+V' },
  { id: 'edit-duplicate', label: 'Duplicate', shortcut: 'Ctrl+Shift+D' },
  { id: 'block-delete', label: 'Delete' },
  ...TURN_INTO.map(({ id, label }) => ({ id, label })),
  { id: 'block-insert-above', label: 'Insert above' },
  { id: 'block-insert-below', label: 'Insert below' },
  { id: 'block-move-up', label: 'Move up' },
  { id: 'block-move-down', label: 'Move down' },
];

export function blockTypeLabel(node: ProseNode): string {
  switch (node.type.name) {
    case 'paragraph':
      return 'Paragraph';
    case 'heading':
      return `Heading ${node.attrs.level ?? 1}`;
    case 'bullet_list':
      return 'Bulleted list';
    case 'ordered_list':
      return 'Numbered list';
    case 'checklist':
      return 'Checklist';
    case 'blockquote':
      return 'Quote';
    case 'code_block':
      return 'Code block';
    case 'horizontal_rule':
      return 'Horizontal line';
    case 'page_break':
      return 'Page break';
    case 'structured_block':
      if (node.attrs.blockType === 'table') {
        return 'Table';
      }
      if (node.attrs.blockType === 'drawing') {
        return 'Drawing';
      }
      return 'Block';
    default:
      return 'Block';
  }
}

export function filterBlockMenuActions(
  actions: readonly BlockMenuAction[],
  query: string,
): BlockMenuAction[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return [...actions];
  }
  return actions.filter((action) => action.label.toLowerCase().includes(needle));
}

export function blockMenuActionEnabled(
  state: EditorState,
  blockIndex: number,
  actionId: string,
): boolean {
  if (blockIndex < 0 || blockIndex >= state.doc.childCount) {
    return false;
  }
  if (actionId === 'block-move-up') {
    return blockIndex > 0;
  }
  if (actionId === 'block-move-down') {
    return blockIndex < state.doc.childCount - 1;
  }
  if (actionId === 'block-delete') {
    return state.doc.childCount > 1;
  }
  return BLOCK_MENU_ACTIONS.some((action) => action.id === actionId);
}

/** True while the slash menu opened by + (no typed '/') is open. */
export function slashMenuOpenWithoutSlash(state: EditorState): boolean {
  const menu = slashMenuPluginKey.getState(state);
  return menu?.open === true && !menu.typed;
}

/**
 * Inserts an empty paragraph and opens the slash menu on it without typing a '/'.
 * The filter starts empty, and Esc or an outside click leaves the paragraph empty.
 */
export function insertEmptyBlockWithSlashMenu(
  state: EditorState,
  blockIndex: number,
  place: 'above' | 'below',
): Transaction | null {
  if (blockIndex < 0 || blockIndex >= state.doc.childCount) {
    return null;
  }
  const insertIndex = place === 'below' ? blockIndex + 1 : blockIndex;
  const node = createTextBlockNode('paragraph', state.schema, newBlockId);
  const pos = insertIndex >= state.doc.childCount
    ? state.doc.content.size
    : blockPosAtIndex(state.doc, insertIndex);
  let tr = state.tr.insert(pos, node);
  const caret = caretInsideBlock(tr.doc, insertIndex, 0);
  tr = tr.setSelection(caret);
  tr = openSlashMenuWithoutSlash(tr, caret.from);
  tr = tr.setMeta(blockHandlePluginKey, emptyBlockHandleState());
  return tr;
}

function textTurnKind(ref: SlashMenuBlockRef): { kind: TextBlockKind; level?: number } | null {
  switch (ref.kind) {
    case 'paragraph':
    case 'bulleted-list':
    case 'numbered-list':
    case 'checklist':
    case 'quote':
    case 'code':
      return { kind: ref.kind };
    case 'heading':
      return { kind: 'heading', level: ref.level };
    case 'divider':
    case 'page-break':
    case 'table':
    case 'equation':
    case 'image':
    case 'diagram':
    case 'columns':
    case 'drawing':
    case 'signature':
      return null;
    default: {
      const leftover: never = ref;
      return leftover;
    }
  }
}

export function turnBlockInto(
  state: EditorState,
  blockIndex: number,
  kind: TextBlockKind,
  level?: number,
): Transaction | null {
  if (blockIndex < 0 || blockIndex >= state.doc.childCount) {
    return null;
  }
  const old = state.doc.child(blockIndex);
  const blockId = typeof old.attrs.blockId === 'string' && old.attrs.blockId.length > 0
    ? old.attrs.blockId
    : newBlockId();
  const node = createTextBlockNode(kind, state.schema, () => blockId, {
    level,
    text: old.textContent,
  });
  const pos = blockPosAtIndex(state.doc, blockIndex);
  let tr = state.tr.replaceWith(pos, pos + old.nodeSize, node);
  const caretOffset = old.isTextblock ? old.content.size : 0;
  tr = tr.setSelection(selectionInBlock(tr.doc, blockIndex, caretOffset));
  tr = tr.setMeta(blockHandlePluginKey, emptyBlockHandleState());
  return tr;
}

function selectionInBlock(doc: ProseNode, blockIndex: number, offset = 0) {
  const pos = blockPosAtIndex(doc, blockIndex);
  const block = doc.child(blockIndex);
  if (block.isTextblock) {
    const clamped = Math.max(0, Math.min(offset, block.content.size));
    return TextSelection.create(doc, pos + 1 + clamped);
  }
  return TextSelection.near(doc.resolve(Math.min(pos + 1, doc.content.size)), 1);
}

export function insertBlockBeside(
  state: EditorState,
  blockIndex: number,
  place: 'above' | 'below',
  ref: SlashMenuBlockRef,
): Transaction | null {
  if (blockIndex < 0 || blockIndex >= state.doc.childCount) {
    return null;
  }
  const insertIndex = place === 'below' ? blockIndex + 1 : blockIndex;
  const node = nodeForSlashRef(state.schema, ref, newBlockId());
  const pos = insertIndex >= state.doc.childCount
    ? state.doc.content.size
    : blockPosAtIndex(state.doc, insertIndex);
  let tr = state.tr.insert(pos, node);
  const text = textTurnKind(ref);
  if (text === null) {
    const inserted = tr.doc.child(insertIndex);
    if (inserted.type.name === 'structured_block' && inserted.attrs.blockType === 'table') {
      tr = focusFirstTableCellAfterInsert(tr, insertIndex);
    } else if (isComplexBlockGapCaret(inserted)) {
      tr = setBlockGapCaretAfter(tr, insertIndex);
    }
  } else if (tr.doc.child(insertIndex).type.name === 'code_block') {
    tr = tr.setSelection(selectionInBlock(tr.doc, insertIndex, 0));
  } else {
    tr = tr.setSelection(selectionInBlock(tr.doc, insertIndex, 0));
  }
  tr = tr.setMeta(blockHandlePluginKey, emptyBlockHandleState());
  return tr;
}

export function insertBlockMenuCommand(menuId: string): Command | null {
  const match = /^insert-block-(above|below)-(.+)$/.exec(menuId);
  if (match === null) {
    return null;
  }
  const place = match[1] === 'above' ? 'above' : 'below';
  const choice = BLOCK_KIND_CHOICES.find((entry) => entry.id === match[2]);
  if (choice === undefined) {
    return null;
  }
  return (state, dispatch, view) => {
    const tr = insertBlockBeside(state, blockIndexForMenu(state, view), place, choice.ref);
    if (tr === null) {
      return false;
    }
    if (dispatch !== undefined) {
      dispatch(tr);
    }
    return true;
  };
}

function listKindForNode(node: ProseNode): TextBlockKind | null {
  switch (node.type.name) {
    case 'bullet_list':
      return 'bulleted-list';
    case 'ordered_list':
      return 'numbered-list';
    case 'checklist':
      return 'checklist';
    default:
      return null;
  }
}

function turnBlockIntoRef(
  state: EditorState,
  blockIndex: number,
  ref: SlashMenuBlockRef,
): Transaction | null {
  const text = textTurnKind(ref);
  if (text !== null) {
    const current = state.doc.child(blockIndex);
    const activeList = listKindForNode(current);
    if (activeList !== null && activeList === text.kind) {
      return turnBlockInto(state, blockIndex, 'paragraph');
    }
    return turnBlockInto(state, blockIndex, text.kind, text.level);
  }
  if (blockIndex < 0 || blockIndex >= state.doc.childCount) {
    return null;
  }
  const old = state.doc.child(blockIndex);
  const blockId = typeof old.attrs.blockId === 'string' && old.attrs.blockId.length > 0
    ? old.attrs.blockId
    : newBlockId();
  const node = nodeForSlashRef(state.schema, ref, blockId);
  const pos = blockPosAtIndex(state.doc, blockIndex);
  let tr = state.tr.replaceWith(pos, pos + old.nodeSize, node);
  if (node.type.name === 'structured_block' && node.attrs.blockType === 'table') {
    tr = focusFirstTableCellAfterInsert(tr, blockIndex);
  } else if (isComplexBlockGapCaret(node)) {
    tr = setBlockGapCaretAfter(tr, blockIndex);
  }
  tr = tr.setMeta(blockHandlePluginKey, emptyBlockHandleState());
  return tr;
}

export function applyBlockMenuAction(
  state: EditorState,
  blockIndex: number,
  actionId: string,
  dispatch?: (tr: Transaction) => void,
  view?: EditorView,
): boolean {
  if (!blockMenuActionEnabled(state, blockIndex, actionId)) {
    return false;
  }
  const turn = TURN_BY_ID.get(actionId);
  if (turn !== undefined) {
    if (turn.ref.kind === 'signature') {
      if (view !== undefined) {
        requestShellCommand('insert-signature', view.dom.ownerDocument.defaultView);
      }
      return true;
    }
    const tr = turnBlockIntoRef(state, blockIndex, turn.ref);
    if (tr === null) {
      return false;
    }
    if (dispatch !== undefined) {
      dispatch(tr);
    }
    return true;
  }
  if (actionId === 'block-insert-above' || actionId === 'block-insert-below') {
    const place = actionId === 'block-insert-below' ? 'below' : 'above';
    const tr = insertEmptyBlockWithSlashMenu(state, blockIndex, place);
    if (tr === null) {
      return false;
    }
    const insertIndex = place === 'below' ? blockIndex + 1 : blockIndex;
    if (dispatch !== undefined) {
      dispatch(tr);
      if (view !== undefined && slashMenuOpenWithoutSlash(view.state)) {
        lockBlockMenuGutter(view, insertIndex, 'slash', 'add');
      }
    }
    return true;
  }
  const command = editorMenuCommand(actionId);
  if (command === null) {
    return false;
  }
  return command(state, dispatch, view);
}

function blockHasVisibleContent(node: ProseNode): boolean {
  if (node.type.name === 'structured_block' && node.attrs.blockType === 'columns') {
    return columnsPlainTextFromNode(node).trim().length > 0;
  }
  return node.textContent.trim().length > 0;
}

function documentHasContentBesidesIndex(doc: ProseNode, blockIndex: number): boolean {
  let found = false;
  doc.forEach((node, index) => {
    if (index !== blockIndex && blockHasVisibleContent(node)) {
      found = true;
    }
  });
  return found;
}

function caretInEmptyHintBlock(state: EditorState): number | null {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) {
    return null;
  }
  const from = selection.$from;
  if (!from.parent.isTextblock || from.parent.content.size > 0) {
    return null;
  }
  const blockIndex = from.index(0);
  if (documentHasContentBesidesIndex(state.doc, blockIndex)) {
    return null;
  }
  // The slash menu opened from + sits on this block, so the "Press /" hint would only repeat it.
  if (slashMenuPluginKey.getState(state)?.open === true) {
    return null;
  }
  for (let depth = from.depth; depth > 0; depth -= 1) {
    if (from.node(depth).type.spec.code === true) {
      return null;
    }
  }
  if (state.doc.childCount !== 1) {
    return null;
  }
  return from.pos;
}

function documentHasNonEmptyBody(state: EditorState): boolean {
  let hasBody = false;
  state.doc.forEach((node) => {
    if (node.type.name === 'paragraph' && node.content.size === 0) {
      return;
    }
    hasBody = true;
  });
  return hasBody;
}

export function emptyBlockHintDecoration(state: EditorState): Decoration | null {
  const pos = caretInEmptyHintBlock(state);
  if (pos === null || documentHasNonEmptyBody(state)) {
    return null;
  }
  const from = state.selection.$from;
  return Decoration.node(from.before(), from.after(), {
    class: 'block-empty-hint',
    'data-empty-hint': EMPTY_BLOCK_HINT,
  });
}

function iconSvg(doc: Document, kind: 'add' | 'grip'): SVGSVGElement {
  const svg = createLucideIcon(kind === 'add' ? 'Plus' : 'GripVertical', doc);
  svg.classList.add('block-gutter-icon');
  return svg as SVGSVGElement;
}

export function createGutterButton(doc: Document, kind: 'add' | 'grip'): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = kind === 'add' ? 'block-gutter-button block-gutter-add' : 'block-gutter-button block-gutter-grip';
  button.tabIndex = -1;
  button.setAttribute('aria-label', kind === 'add' ? ADD_BLOCK_LABEL : GRIP_LABEL);
  if (kind === 'grip') {
    button.setAttribute('aria-keyshortcuts', BLOCK_HANDLE_FOCUS_SHORTCUT);
  }
  button.append(iconSvg(doc, kind));
  return button;
}

let tooltipSerial = 0;

/** Keep the grip tooltip in the margin, clear of the text column. */
export function layoutBlockGripTooltip(
  grip: HTMLElement,
  tooltip: HTMLElement,
  textColumnLeft: number | null,
  win: Window | null,
): void {
  const gap = 8;
  const margin = 8;
  const gripRect = grip.getBoundingClientRect();
  const textEdge = textColumnLeft ?? gripRect.right;
  const viewWidth = win?.innerWidth ?? textEdge;
  tooltip.style.position = 'fixed';
  const tipWidth = tooltip.offsetWidth;
  const tipHeight = tooltip.offsetHeight;
  const leftCandidate = gripRect.left - gap - tipWidth;
  const fitsLeft = leftCandidate >= margin
    && leftCandidate + tipWidth <= textEdge - gap;
  if (fitsLeft) {
    tooltip.dataset.placement = 'left';
    tooltip.style.left = `${Math.round(leftCandidate)}px`;
    tooltip.style.top = `${Math.round(gripRect.top + gripRect.height / 2 - tipHeight / 2)}px`;
    return;
  }
  tooltip.dataset.placement = 'below';
  let left = Math.min(gripRect.left, textEdge - gap - tipWidth);
  left = Math.max(margin, Math.min(left, viewWidth - margin - tipWidth));
  tooltip.style.left = `${Math.round(left)}px`;
  tooltip.style.top = `${Math.round(gripRect.bottom + gap)}px`;
}

export function clearBlockGripTooltipLayout(tooltip: HTMLElement): void {
  tooltip.style.position = '';
  tooltip.style.left = '';
  tooltip.style.top = '';
  tooltip.removeAttribute('data-placement');
}

export function createGripTooltip(doc: Document): HTMLSpanElement {
  tooltipSerial += 1;
  const tooltip = doc.createElement('span');
  tooltip.className = 'block-gutter-tooltip';
  tooltip.id = `block-grip-tooltip-${tooltipSerial}`;
  tooltip.setAttribute('role', 'tooltip');
  tooltip.dataset.open = 'false';
  tooltip.textContent = GRIP_TOOLTIP;
  return tooltip;
}

export interface BlockMenuDom {
  root: HTMLDivElement;
  search: HTMLInputElement;
  header: HTMLDivElement;
  list: HTMLDivElement;
}

let menuSerial = 0;

export function createBlockMenu(doc: Document): BlockMenuDom {
  menuSerial += 1;
  const root = doc.createElement('div');
  root.className = 'block-menu';
  root.dataset.input = 'pointer';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  const search = doc.createElement('input');
  search.type = 'text';
  search.className = 'block-menu-search';
  search.setAttribute('aria-label', BLOCK_MENU_SEARCH_LABEL);
  search.placeholder = BLOCK_MENU_SEARCH_LABEL;
  search.setAttribute('aria-autocomplete', 'list');
  const header = doc.createElement('div');
  header.className = 'block-menu-header';
  header.id = `block-menu-type-${menuSerial}`;
  root.setAttribute('aria-labelledby', header.id);
  const list = doc.createElement('div');
  list.className = 'block-menu-list';
  list.id = `block-menu-actions-${menuSerial}`;
  search.setAttribute('aria-controls', list.id);
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Block actions');
  root.append(search, header, list);
  return { root, search, header, list };
}

export function paintBlockMenu(
  menu: BlockMenuDom,
  state: EditorState,
  blockIndex: number,
  query: string,
  inputMode: 'pointer' | 'keyboard',
  focusedId: string | null,
): string | null {
  const node = state.doc.child(blockIndex);
  const label = blockTypeLabel(node);
  menu.header.textContent = label;
  menu.root.dataset.input = inputMode;
  menu.root.dataset.blockIndex = String(blockIndex);
  const actions = filterBlockMenuActions(BLOCK_MENU_ACTIONS, query);
  const enabled = actions.filter((action) => blockMenuActionEnabled(state, blockIndex, action.id));
  let activeId = focusedId;
  if (activeId === null || !enabled.some((action) => action.id === activeId)) {
    activeId = inputMode === 'keyboard' ? (enabled[0]?.id ?? null) : null;
  }
  menu.list.replaceChildren();
  for (const action of actions) {
    const row = menu.list.ownerDocument.createElement('button');
    row.type = 'button';
    row.className = 'block-menu-action';
    row.dataset.action = action.id;
    row.id = `${menu.list.id}-${action.id}`;
    row.setAttribute('role', 'option');
    const enabledAction = blockMenuActionEnabled(state, blockIndex, action.id);
    if (!enabledAction) {
      row.setAttribute('aria-disabled', 'true');
    }
    if (action.id === activeId) {
      row.dataset.focused = 'true';
      row.setAttribute('aria-selected', 'true');
    } else {
      row.setAttribute('aria-selected', 'false');
    }
    const name = menu.list.ownerDocument.createElement('span');
    name.className = 'block-menu-label';
    name.textContent = action.label;
    row.append(name);
    if (action.shortcut !== undefined) {
      const shortcut = menu.list.ownerDocument.createElement('span');
      shortcut.className = 'block-menu-shortcut';
      shortcut.textContent = action.shortcut;
      row.append(shortcut);
    }
    menu.list.append(row);
  }
  if (actions.length === 0) {
    const empty = menu.list.ownerDocument.createElement('div');
    empty.className = 'block-menu-empty';
    empty.textContent = 'No matching actions';
    menu.list.append(empty);
  }
  if (activeId === null) {
    menu.search.removeAttribute('aria-activedescendant');
  } else {
    menu.search.setAttribute('aria-activedescendant', `${menu.list.id}-${activeId}`);
  }
  return activeId;
}

export function blockMenuOptionIds(list: HTMLElement): string[] {
  return [...list.querySelectorAll<HTMLButtonElement>('.block-menu-action:not([aria-disabled="true"])')]
    .map((button) => button.dataset.action ?? '')
    .filter((id) => id.length > 0);
}
