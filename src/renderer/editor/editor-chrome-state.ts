import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { blockGripSelectionActive, selectedBlockIndices } from './block-handle-plugin.js';
import { tableSelectionState } from '../blocks/table/selection.js';
import { blockGapCaretState } from './block-gap-caret.js';
import { dateChipAt } from './date-time/commands.js';
import { isNodeSelection, isTextSelection } from './selection-kind.js';
import {
  deriveActiveToolbar,
  editorDocumentFocused,
  codeToolbarBlockedByNestedFocus,
  headerBandFieldActive,
  caretInColumnsField,
  type ToolbarLabel,
  CODE_BUBBLE_LABEL,
  FORMAT_BUBBLE_LABEL,
} from './editor-chrome-toolbar.js';

export { CODE_BUBBLE_LABEL, FORMAT_BUBBLE_LABEL };

export type EditorFocusSurface =
  | 'none'
  | 'chrome'
  | 'start-text'
  | 'body'
  | 'header'
  | 'footer'
  | 'table-cell'
  | 'columns-field'
  | 'code-block'
  | 'canvas'
  | 'media-block';

export type EditorSelectionKind =
  | 'none'
  | 'caret'
  | 'text-range'
  | 'block-grip'
  | 'node'
  | 'table-cells'
  | 'block-gap';

export interface EditorChromeState {
  focusSurface: EditorFocusSurface;
  selectionKind: EditorSelectionKind;
  activeToolbar: ToolbarLabel | null;
  documentFocused: boolean;
  tableToolbarSuppressed: boolean;
  codeToolbarBlockedByNestedFocus: boolean;
  formatToolbarVisible: boolean;
  dateTimeToolbarVisible: boolean;
  columnsToolbarVisible: boolean;
  skipToolbarDockSync: boolean;
}

const EMPTY_CHROME: EditorChromeState = {
  focusSurface: 'none',
  selectionKind: 'none',
  activeToolbar: null,
  documentFocused: false,
  tableToolbarSuppressed: false,
  codeToolbarBlockedByNestedFocus: false,
  formatToolbarVisible: false,
  dateTimeToolbarVisible: false,
  columnsToolbarVisible: false,
  skipToolbarDockSync: false,
};

export function emptyEditorChromeState(): EditorChromeState {
  return { ...EMPTY_CHROME };
}

export function deriveSelectionKind(state: EditorState): EditorSelectionKind {
  if (blockGripSelectionActive(state) || selectedBlockIndices(state).length > 1) {
    return 'block-grip';
  }
  if (tableSelectionState(state).active !== null) {
    return 'table-cells';
  }
  if (blockGapCaretState(state) !== null) {
    return 'block-gap';
  }
  const { selection } = state;
  if (isNodeSelection(selection)) {
    return 'node';
  }
  if (isTextSelection(selection)) {
    return selection.empty ? 'caret' : 'text-range';
  }
  return 'none';
}

export function caretInSharedFormatContext(state: EditorState): boolean {
  const { selection } = state;
  if (tableSelectionState(state).active !== null) {
    return false;
  }
  if (isNodeSelection(selection) && selection.node.type.spec.code === true) {
    return false;
  }
  if (isTextSelection(selection) && selection.$from.parent.type.spec.code === true) {
    return false;
  }
  if (isNodeSelection(selection)) {
    if (selection.node.type.name === 'structured_block') {
      return false;
    }
    return selection.node.isTextblock;
  }
  if (!isTextSelection(selection)) {
    return false;
  }
  return selection.$from.parent.isTextblock;
}

export function deriveFocusSurface(doc: Document, view: EditorView): EditorFocusSurface {
  const active = doc.activeElement;
  if (!(active instanceof HTMLElement)) {
    return view.hasFocus() ? 'body' : 'none';
  }
  if (active.closest('[data-global-toolbar-row], .bubble, [data-region="menu-bar"], .overflow-menu, .color-popover') !== null) {
    return 'chrome';
  }
  if (active.closest('[data-header-editor="true"], .page-band-editor') !== null) {
    return 'header';
  }
  if (active.closest('[data-page="start"]')) {
    return 'start-text';
  }
  if (active.closest('.table-cell-input')) {
    return 'table-cell';
  }
  if (active.closest('[data-nested-editable]')) {
    return 'columns-field';
  }
  if (!view.dom.contains(active)) {
    return 'none';
  }
  if (active.closest('pre[data-code-block]')) {
    return 'code-block';
  }
  if (active.closest('.canvas-block, .drawing-block, .diagram-block, .image-block, .signature-block')) {
    return 'media-block';
  }
  if (active.closest('.canvas-objects-stage, .canvas-ink-surface, .drawing-surface')) {
    return 'canvas';
  }
  return 'body';
}

export interface ChromeDerivationOverrides {
  tableToolbarSuppressed?: boolean;
  skipToolbarDockSync?: boolean;
}

export function deriveEditorChromeState(
  view: EditorView,
  overrides: ChromeDerivationOverrides = {},
): EditorChromeState {
  const doc = view.dom.ownerDocument;
  const tableToolbarSuppressed = overrides.tableToolbarSuppressed
    ?? doc.documentElement.hasAttribute('data-table-bubble-suppressed');
  const skipToolbarDockSync = overrides.skipToolbarDockSync === true;
  const documentFocused = editorDocumentFocused(doc, view);
  const activeToolbar = deriveActiveToolbar(view, tableToolbarSuppressed);
  const headerActive = headerBandFieldActive(doc);
  const globalToolbar = doc.querySelector('.shell[data-global-toolbar="on"]') !== null;
  const showBlockToolbar = activeToolbar !== null && activeToolbar !== FORMAT_BUBBLE_LABEL;
  const formatToolbarVisible = documentFocused && (
    globalToolbar
    || headerActive
    || (caretInSharedFormatContext(view.state) && activeToolbar === FORMAT_BUBBLE_LABEL)
    || !showBlockToolbar
  );
  const dateTimeToolbarVisible = documentFocused && dateChipAt(view.state) !== null;
  const columnsToolbarVisible = documentFocused && (
    activeToolbar === 'Columns' || caretInColumnsField(doc)
  );
  const codeToolbarBlocked = codeToolbarBlockedByNestedFocus(doc, view);

  return {
    focusSurface: deriveFocusSurface(doc, view),
    selectionKind: deriveSelectionKind(view.state),
    activeToolbar,
    documentFocused,
    tableToolbarSuppressed,
    codeToolbarBlockedByNestedFocus: codeToolbarBlocked,
    formatToolbarVisible,
    dateTimeToolbarVisible,
    columnsToolbarVisible,
    skipToolbarDockSync,
  };
}

export function chromeStatesEqual(a: EditorChromeState, b: EditorChromeState): boolean {
  return a.focusSurface === b.focusSurface
    && a.selectionKind === b.selectionKind
    && a.activeToolbar === b.activeToolbar
    && a.documentFocused === b.documentFocused
    && a.tableToolbarSuppressed === b.tableToolbarSuppressed
    && a.codeToolbarBlockedByNestedFocus === b.codeToolbarBlockedByNestedFocus
    && a.formatToolbarVisible === b.formatToolbarVisible
    && a.dateTimeToolbarVisible === b.dateTimeToolbarVisible
    && a.columnsToolbarVisible === b.columnsToolbarVisible
    && a.skipToolbarDockSync === b.skipToolbarDockSync;
}

export function bubbleToolbarVisible(state: EditorChromeState, label: ToolbarLabel): boolean {
  if (!state.documentFocused) {
    return false;
  }
  switch (label) {
    case FORMAT_BUBBLE_LABEL:
      return state.formatToolbarVisible;
    case CODE_BUBBLE_LABEL:
      return state.activeToolbar === CODE_BUBBLE_LABEL && !state.codeToolbarBlockedByNestedFocus;
    case 'Date and time':
      return state.dateTimeToolbarVisible;
    case 'Columns':
      return state.columnsToolbarVisible;
    default:
      return state.activeToolbar === label;
  }
}