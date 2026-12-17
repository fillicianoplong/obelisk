import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
import { imageDrawModeBlockId } from '../blocks/image/draw-mode.js';
import { tableBubbleSuppressedByOutsideClick, tableSelectionState } from '../blocks/table/selection.js';
import { syncPortaledBubbles } from '../blocks/bubble/bubble-portal.js';
import { bubbleInteractionTarget } from '../blocks/bubble/block-focus.js';
import { bubbleLayoutPaused } from '../blocks/bubble/bubble-pointer-lock.js';
import { createViewFrameScheduler } from '../blocks/bubble/view-frame-scheduler.js';
import { blockGapCaretAfterBlock, blockGapCaretState } from './block-gap-caret.js';
import { editorViewLive } from './editor-view-live.js';
import { isNodeSelection, isTextSelection } from './selection-kind.js';
import { scheduleFrame } from '../blocks/bubble/schedule-frame.js';

const TOOLBAR_PRIORITY = [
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

function signatureBlockSelected(view: EditorView): boolean {
  if (structuredBlockSelected(view, 'signature')) {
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

function imageBlockSelected(view: EditorView): boolean {
  if (structuredBlockSelected(view, 'image')) {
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

function toolbarLabelForStructuredNode(
  node: import('prosemirror-model').Node,
  drawBlockId: string | null,
): string | null {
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

export function preferredToolbarLabel(view: EditorView): string | null {
  const gap = blockGapCaretState(view.state);
  if (gap !== null && gap.blockIndex >= 0 && gap.blockIndex < view.state.doc.childCount) {
    const gapNode = view.state.doc.child(gap.blockIndex);
    const gapLabel = toolbarLabelForStructuredNode(gapNode, imageDrawModeBlockId());
    if (gapLabel !== null) {
      return gapLabel;
    }
  }
  if (tableSelectionState(view.state).active !== null && !tableBubbleSuppressedByOutsideClick(view)) {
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
    const blockType = selection.node.attrs.blockType;
    if (blockType === 'drawing') {
      return 'Drawing tools';
    }
    if (blockType === 'diagram') {
      return 'Diagram';
    }
    if (blockType === 'image') {
      const blockId = typeof selection.node.attrs.blockId === 'string' ? selection.node.attrs.blockId : '';
      if (blockId.length > 0 && imageDrawModeBlockId() === blockId) {
        return 'Drawing tools';
      }
      return 'Image';
    }
    if (blockType === 'table') {
      return 'Table';
    }
    if (blockType === 'signature') {
      return 'Signature';
    }
    if (blockType === 'canvas') {
      return 'Graphics';
    }
    if (blockType === 'formula') {
      return 'Equation';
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

function parkStaleShownBubbles(doc: Document, keep: ReadonlySet<HTMLElement>): void {
  for (const bubble of doc.querySelectorAll<HTMLElement>('.bubble.bubble--shown')) {
    if (!keep.has(bubble)) {
      parkBubble(bubble);
    }
  }
}

function pickActiveBubble(view: EditorView, doc: Document): HTMLElement | null {
  const preferred = preferredToolbarLabel(view);
  const shown = [...doc.querySelectorAll<HTMLElement>('.bubble.bubble--shown')];
  if (preferred !== null) {
    const match = shown.find((root) => root.getAttribute('aria-label') === preferred && root.isConnected);
    if (match !== undefined) {
      return match;
    }
    const docked = doc.querySelector<HTMLElement>(
      `.bubble[aria-label="${preferred}"].bubble--shown`,
    );
    if (docked !== null && docked.isConnected) {
      return docked;
    }
  }
  if (tableBubbleSuppressedByOutsideClick(view)) {
    const visible = shown.filter((root) => root.getAttribute('aria-label') !== 'Table');
    for (const label of TOOLBAR_PRIORITY.filter((name) => name !== 'Table')) {
      const match = visible.find((root) => root.getAttribute('aria-label') === label && root.isConnected);
      if (match !== undefined) {
        return match;
      }
    }
    for (const bubble of visible) {
      if (bubble.isConnected && bubble.getBoundingClientRect().width > 0) {
        return bubble;
      }
    }
    return null;
  }
  for (const label of TOOLBAR_PRIORITY) {
    const match = shown.find((root) => root.getAttribute('aria-label') === label && root.isConnected);
    if (match !== undefined) {
      return match;
    }
  }
  for (const bubble of shown) {
    if (bubble.isConnected && bubble.getBoundingClientRect().width > 0) {
      return bubble;
    }
  }
  return null;
}

function syncBlockToolbarDock(view: EditorView): void {
  if (!editorViewLive(view)) {
    return;
  }
  const doc = view.dom.ownerDocument;
  if (!globalToolbarEnabled(doc)) {
    return;
  }
  const row = doc.querySelector('[data-global-toolbar-row]');
  if (!(row instanceof HTMLElement)) {
    return;
  }
  const active = pickActiveBubble(view, doc);
  if (active === null) {
    for (const child of [...row.children]) {
      if (child instanceof HTMLElement && !child.classList.contains('bubble--shown')) {
        parkBubble(child);
      }
    }
    return;
  }
  const drawRoot = active.getAttribute('aria-label') === 'Image'
    ? doc.querySelector<HTMLElement>('.image-drawing-toolbar.bubble--shown:not([hidden])')
    : null;
  const withDraw = drawRoot !== null;
  const keep = new Set<HTMLElement>(withDraw && drawRoot !== null ? [active, drawRoot] : [active]);
  parkStaleShownBubbles(doc, keep);
  dockBubbleRoot(active, withDraw ? drawRoot : null);
  if (withDraw) {
    dockBubbleRoot(drawRoot, active);
  }
  active.classList.toggle('text-format-bubble', active.getAttribute('aria-label') === 'Document formatting');
  const widthFor = (share: number) => `${Math.floor(row.clientWidth * share)}px`;
  const activeMax = withDraw ? widthFor(0.56) : `${row.clientWidth}px`;
  if (active.style.maxWidth !== activeMax) {
    active.style.maxWidth = activeMax;
  }
  const drawMax = widthFor(0.42);
  if (withDraw && drawRoot.style.maxWidth !== drawMax) {
    drawRoot.style.maxWidth = drawMax;
  }
  scheduleFrame(doc, () => {
    if (active.isConnected) {
      const nextActive = withDraw ? widthFor(0.56) : `${row.clientWidth}px`;
      if (active.style.maxWidth !== nextActive) {
        active.style.maxWidth = nextActive;
      }
      if (withDraw) {
        const nextDraw = widthFor(0.42);
        if (drawRoot.style.maxWidth !== nextDraw) {
          drawRoot.style.maxWidth = nextDraw;
        }
        drawRoot.dispatchEvent(new (doc.defaultView?.Event ?? Event)('obelisk-bubble-layout', { bubbles: false }));
      }
      const EventCtor = doc.defaultView?.Event ?? Event;
      active.dispatchEvent(new EventCtor('obelisk-bubble-layout', { bubbles: false }));
    }
  });
}

function diagramBlockSelected(view: EditorView): boolean {
  if (gapCaretOwnsStructuredToolbar(view, 'diagram')) {
    return true;
  }
  if (structuredBlockSelected(view, 'diagram')) {
    return true;
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof Node) {
    const block = active instanceof HTMLElement
      ? active.closest('.diagram-block')
      : active.parentElement?.closest('.diagram-block');
    if (block instanceof HTMLElement && block.contains(active)) {
      if (active.closest('.diagram-inline-text') !== null) {
        return true;
      }
      if (block.classList.contains('diagram-shape-embedded') || block.closest('.canvas-block') !== null) {
        return false;
      }
      return active.closest('.diagram-surface, .diagram-block-host, .diagram-block') !== null;
    }
  }
  return false;
}

function gapCaretOwnsStructuredToolbar(view: EditorView, blockType: string): boolean {
  const gap = blockGapCaretState(view.state);
  if (gap === null || gap.blockIndex < 0 || gap.blockIndex >= view.state.doc.childCount) {
    return false;
  }
  const node = view.state.doc.child(gap.blockIndex);
  return node.type.name === 'structured_block' && node.attrs.blockType === blockType;
}

function canvasBlockSelected(view: EditorView): boolean {
  if (gapCaretOwnsStructuredToolbar(view, 'canvas')) {
    return true;
  }
  if (structuredBlockSelected(view, 'canvas')) {
    return true;
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof HTMLElement) {
    const block = active.closest('.canvas-block');
    if (block instanceof HTMLElement && view.dom.contains(block)) {
      return active.closest('.canvas-inline-text, .canvas-objects-stage, .canvas-object-shell, .canvas-ink-surface, .drawing-surface, .canvas-diagram-host') !== null
        || active.closest('[data-global-toolbar-row] .bubble[aria-label="Graphics"]') !== null;
    }
  }
  return false;
}

function drawingBlockSelected(view: EditorView): boolean {
  if (gapCaretOwnsStructuredToolbar(view, 'drawing')) {
    return true;
  }
  if (structuredBlockSelected(view, 'drawing')) {
    return true;
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof Node) {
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

function structuredBlockSelected(view: EditorView, blockType: string): boolean {
  const { selection } = view.state;
  if (isNodeSelection(selection)
    && selection.node.type.name === 'structured_block'
    && selection.node.attrs.blockType === blockType) {
    const blockIndex = selection.$from.index(0);
    if (blockGapCaretAfterBlock(view.state, blockIndex)) {
      return false;
    }
    return true;
  }
  return false;
}

function parkDrawingToolbarsUnlessSelected(view: EditorView, doc: Document): void {
  const drawingSelected = drawingBlockSelected(view);
  const imageSelected = imageBlockSelected(view);
  for (const toolbar of doc.querySelectorAll<HTMLElement>('.bubble[aria-label="Drawing tools"]')) {
    if (drawingSelected) {
      continue;
    }
    if (imageSelected && toolbar.classList.contains('image-drawing-toolbar')) {
      continue;
    }
    toolbar.classList.remove('bubble--shown', 'bubble--docked', 'bubble--portaled');
    parkBubble(toolbar);
  }
  const diagramSelected = diagramBlockSelected(view);
  for (const toolbar of doc.querySelectorAll<HTMLElement>('.bubble[aria-label="Diagram"]')) {
    if (diagramSelected) {
      continue;
    }
    toolbar.classList.remove('bubble--shown', 'bubble--docked', 'bubble--portaled');
    parkBubble(toolbar);
  }
}

export function syncGlobalBlockToolbar(view: EditorView): void {
  if (!editorViewLive(view) || bubbleLayoutPaused()) {
    return;
  }
  const doc = view.dom.ownerDocument;
  parkDrawingToolbarsUnlessSelected(view, doc);
  syncBlockToolbarDock(view);
}

export function globalBlockToolbarPlugin(): Plugin {
  return new Plugin({
    view(editorView) {
      const doc = editorView.dom.ownerDocument;
      const frameScheduler = createViewFrameScheduler(doc);
      let runGeneration = 0;
      // The first click or focus into a block must switch the tools. Bubble
      // visibility is computed after the click's own selection update, so
      // refresh it again before choosing which bubble to dock.
      const run = () => {
        if (!editorViewLive(editorView)) {
          return;
        }
        syncPortaledBubbles(editorView);
        syncGlobalBlockToolbar(editorView);
      };
      const scheduleRun = () => {
        if (!editorViewLive(editorView)) {
          return;
        }
        const generation = ++runGeneration;
        queueMicrotask(() => {
          if (generation !== runGeneration || !editorViewLive(editorView)) {
            return;
          }
          run();
        });
        frameScheduler.schedule(() => {
          if (generation !== runGeneration || !editorViewLive(editorView)) {
            return;
          }
          run();
        });
      };
      const afterInteraction = (event?: Event) => {
        if (event !== undefined && bubbleInteractionTarget(event.target)) {
          return;
        }
        // A right-click opens the context menu. Re-docking on that pointerup
        // rewrites the toolbar and dismisses the native menu.
        if (event instanceof MouseEvent && event.button === 2) {
          return;
        }
        scheduleRun();
      };
      doc.addEventListener('focusin', afterInteraction);
      doc.addEventListener('pointerup', afterInteraction, true);
      scheduleRun();
      return {
        update() {
          scheduleRun();
        },
        destroy() {
          runGeneration += 1;
          frameScheduler.cancelAll();
          doc.removeEventListener('focusin', afterInteraction);
          doc.removeEventListener('pointerup', afterInteraction, true);
          const row = doc.querySelector('[data-global-toolbar-row]');
          row?.replaceChildren();
        },
      };
    },
  });
}
