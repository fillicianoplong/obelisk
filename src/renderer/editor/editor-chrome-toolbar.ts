import type { Node } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { colorPickerOpen } from '../blocks/bubble/color-swatch-menu.js';
import { imageDrawModeBlockId } from '../blocks/image/draw-mode.js';
import { tableSelectionState } from '../blocks/table/selection.js';
import { blockGapCaretAfterBlock, blockGapCaretState } from './block-gap-caret.js';
import { isNodeSelection, isTextSelection } from './selection-kind.js';

export const TOOLBAR_LABELS = [
  'Table',
  'Image',
  'Diagram',
  'Graphics',
  'Drawing tools',
  'Signature',
  'Equation',
  'Columns',
  'Block',
  'Code',
  'Date and time',
  'Document formatting',
] as const;

export type ToolbarLabel = (typeof TOOLBAR_LABELS)[number];

export const FORMAT_BUBBLE_LABEL: ToolbarLabel = 'Document formatting';
export const CODE_BUBBLE_LABEL: ToolbarLabel = 'Code';

function toolbarLabelForStructuredNode(node: Node, drawBlockId: string | null): ToolbarLabel | null {
  if (node.type.name !== 'structured_block') {
    return null;
  }
  const blockType = node.attrs.blockType;
  if (blockType === 'drawing') {
    return 'Drawing tools';
  }
  if (blockType === 'diagram') {
    return 'Diagram';
  }
  if (blockType === 'image') {
    const id = typeof node.attrs.blockId === 'string' ? node.attrs.blockId : '';
    if (drawBlockId !== null && id === drawBlockId) {
      return 'Drawing tools';
    }
    return 'Image';
  }
  if (blockType === 'signature') {
    return 'Signature';
  }
  if (blockType === 'canvas') {
    return 'Graphics';
  }
  if (blockType === 'table') {
    return 'Table';
  }
  if (blockType === 'formula') {
    return 'Equation';
  }
  return null;
}

function gapCaretOwnsStructuredToolbar(state: EditorState, blockType: string): boolean {
  const gap = blockGapCaretState(state);
  if (gap === null || gap.blockIndex < 0 || gap.blockIndex >= state.doc.childCount) {
    return false;
  }
  const node = state.doc.child(gap.blockIndex);
  return node.type.name === 'structured_block' && node.attrs.blockType === blockType;
}

function structuredBlockSelected(state: EditorState, blockType: string): boolean {
  const { selection } = state;
  if (isNodeSelection(selection)
    && selection.node.type.name === 'structured_block'
    && selection.node.attrs.blockType === blockType) {
    const blockIndex = selection.$from.index(0);
    if (blockGapCaretAfterBlock(state, blockIndex)) {
      return false;
    }
    return true;
  }
  return false;
}

function signatureBlockSelected(view: EditorView): boolean {
  if (structuredBlockSelected(view.state, 'signature')) {
    return true;
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof HTMLElement) {
    const block = active.closest('.signature-block');
    if (block instanceof HTMLElement && view.dom.contains(block)) {
      return true;
    }
  }
  return false;
}

export function imageBlockSelected(view: EditorView): boolean {
  if (structuredBlockSelected(view.state, 'image')) {
    return true;
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof HTMLElement) {
    const block = active.closest('.image-block');
    if (block instanceof HTMLElement && view.dom.contains(block)) {
      return true;
    }
  }
  return false;
}

export function diagramBlockSelected(view: EditorView): boolean {
  if (gapCaretOwnsStructuredToolbar(view.state, 'diagram')) {
    return true;
  }
  if (structuredBlockSelected(view.state, 'diagram')) {
    return true;
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active !== null) {
    const block = active instanceof HTMLElement
      ? active.closest('.diagram-block')
      : active.parentElement?.closest('.diagram-block');
    if (block instanceof HTMLElement && block.contains(active)) {
      if (block.classList.contains('diagram-shape-embedded') || block.closest('.canvas-block') !== null) {
        return false;
      }
      return active.closest('.diagram-surface, .diagram-block-host, .diagram-block') !== null;
    }
  }
  return false;
}

function canvasBlockSelected(view: EditorView): boolean {
  if (gapCaretOwnsStructuredToolbar(view.state, 'canvas')) {
    return true;
  }
  if (structuredBlockSelected(view.state, 'canvas')) {
    return true;
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof HTMLElement) {
    const block = active.closest('.canvas-block');
    if (block instanceof HTMLElement && view.dom.contains(block)) {
      return active.closest('.canvas-objects-stage, .canvas-object-shell, .canvas-ink-surface, .drawing-surface, .canvas-diagram-host') !== null
        || active.closest('[data-global-toolbar-row] .bubble[aria-label="Graphics"]') !== null;
    }
  }
  return false;
}

export function drawingBlockSelected(view: EditorView): boolean {
  if (gapCaretOwnsStructuredToolbar(view.state, 'drawing')) {
    return true;
  }
  if (structuredBlockSelected(view.state, 'drawing')) {
    return true;
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active !== null) {
    const block = active instanceof HTMLElement
      ? active.closest('.drawing-block')
      : active.parentElement?.closest('.drawing-block');
    if (block instanceof HTMLElement) {
      if (block.contains(active) && active.closest('.drawing-surface, .drawing-resize-handle') !== null) {
        return true;
      }
    }
  }
  return false;
}

export function deriveActiveToolbar(view: EditorView, tableToolbarSuppressed: boolean): ToolbarLabel | null {
  const gap = blockGapCaretState(view.state);
  if (gap !== null && gap.blockIndex >= 0 && gap.blockIndex < view.state.doc.childCount) {
    const gapNode = view.state.doc.child(gap.blockIndex);
    const gapLabel = toolbarLabelForStructuredNode(gapNode, imageDrawModeBlockId());
    if (gapLabel !== null) {
      return gapLabel;
    }
  }
  if (tableSelectionState(view.state).active !== null && !tableToolbarSuppressed) {
    return 'Table';
  }
  if (drawingBlockSelected(view)) {
    return 'Drawing tools';
  }
  if (diagramBlockSelected(view)) {
    return 'Diagram';
  }
  if (imageBlockSelected(view)) {
    const blockId = imageDrawModeBlockId() ?? '';
    if (blockId.length > 0) {
      const { selection } = view.state;
      if (isNodeSelection(selection) && selection.node.type.name === 'structured_block') {
        const id = typeof selection.node.attrs.blockId === 'string' ? selection.node.attrs.blockId : '';
        if (id === blockId) {
          return 'Drawing tools';
        }
      }
      const active = view.dom.ownerDocument.activeElement;
      if (active instanceof HTMLElement) {
        const block = active.closest('.image-block.image-block--draw-mode');
        if (block instanceof HTMLElement && view.dom.contains(block)) {
          return 'Drawing tools';
        }
      }
    }
    return 'Image';
  }
  if (signatureBlockSelected(view)) {
    return 'Signature';
  }
  if (canvasBlockSelected(view)) {
    return 'Graphics';
  }
  const selection = view.state.selection;
  if (isNodeSelection(selection) && selection.node.type.name === 'structured_block') {
    const label = toolbarLabelForStructuredNode(selection.node, imageDrawModeBlockId());
    if (label !== null) {
      return label;
    }
  }
  if (isNodeSelection(selection)) {
    if (selection.node.type.spec.code === true) {
      return 'Code';
    }
    if (selection.node.type.name === 'horizontal_rule' || selection.node.type.name === 'page_break') {
      return 'Block';
    }
    if (selection.node.type.name === 'structured_block' && selection.node.attrs.blockType === 'columns') {
      return 'Columns';
    }
  }
  if (isTextSelection(selection)) {
    for (let depth = selection.$from.depth; depth > 0; depth -= 1) {
      const name = selection.$from.node(depth).type.name;
      if (name === 'code_block') {
        return 'Code';
      }
      if (name === 'paragraph' || name === 'heading' || name === 'blockquote') {
        return 'Document formatting';
      }
    }
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof HTMLElement && active.closest('.columns-block') !== null) {
    return 'Columns';
  }
  return null;
}

export function editorDocumentFocused(doc: Document, view: EditorView, toolbarRoot?: HTMLElement | null): boolean {
  if (colorPickerOpen(doc)) {
    return true;
  }
  if (typeof doc.hasFocus === 'function' && doc.hasFocus()) {
    return true;
  }
  const active = doc.activeElement;
  if (active instanceof HTMLElement) {
    if (active.closest('[data-header-editor="true"], .page-band-editor') !== null) {
      return true;
    }
    const row = doc.querySelector('[data-global-toolbar-row]');
    if (row instanceof HTMLElement && row.contains(active)) {
      return true;
    }
    if (active.closest('[data-region="menu-bar"]') !== null) {
      return true;
    }
    if (toolbarRoot !== undefined && toolbarRoot !== null && toolbarRoot.contains(active)) {
      return true;
    }
    if (view.dom.contains(active)) {
      return true;
    }
  }
  return view.hasFocus();
}

export function codeToolbarBlockedByNestedFocus(doc: Document, view: EditorView): boolean {
  const active = doc.activeElement;
  if (active === null || active === doc.body || active === view.dom) {
    return false;
  }
  if (!(active instanceof HTMLElement) || !view.dom.contains(active)) {
    return false;
  }
  if (active.closest('.bubble') !== null) {
    return false;
  }
  return active.closest('pre[data-code-block]') === null;
}

export function headerBandFieldActive(doc: Document): boolean {
  return doc.querySelector('[data-band-editing="true"]') !== null
    || (doc.activeElement instanceof HTMLElement
      && doc.activeElement.closest('[data-header-editor="true"], .page-band-editor') !== null);
}

export function caretInColumnsField(doc: Document): boolean {
  const active = doc.activeElement;
  return active instanceof HTMLElement && active.closest('.columns-block') !== null;
}