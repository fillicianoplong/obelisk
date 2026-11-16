import { NodeSelection, Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
import { imageDrawModeBlockId } from '../blocks/image/draw-mode.js';
import { tableBubbleSuppressedByOutsideClick, tableSelectionState } from '../blocks/table/selection.js';
import { syncPortaledBubbles } from '../blocks/bubble/bubble-portal.js';
import { bubbleInteractionTarget } from '../blocks/bubble/block-focus.js';
import { scheduleFrame } from '../blocks/bubble/schedule-frame.js';

const TOOLBAR_PRIORITY = [
  'Table',
  'Image',
  'Diagram',
  'Drawing tools',
  'Signature',
  'Equation',
  'Columns',
  'Block',
  'Code',
  'Date and time',
  'Document formatting',
] as const;

function preferredToolbarLabel(view: EditorView): string | null {
  const selection = view.state.selection;
  if (selection instanceof NodeSelection && selection.node.type.name === 'structured_block') {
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
    if (blockType === 'formula') {
      return 'Equation';
    }
  }
  if (selection instanceof NodeSelection) {
    if (selection.node.type.name === 'horizontal_rule' || selection.node.type.name === 'page_break') {
      return 'Block';
    }
    if (selection.node.type.name === 'structured_block' && selection.node.attrs.blockType === 'columns') {
      return 'Columns';
    }
  }
  if (tableSelectionState(view.state).active !== null && !tableBubbleSuppressedByOutsideClick(view)) {
    return 'Table';
  }
  const active = view.dom.ownerDocument.activeElement;
  if (active instanceof HTMLElement && active.closest('.columns-block') !== null) {
    return 'Columns';
  }
  return null;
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
      `.bubble[aria-label="${preferred}"].bubble--shown, .bubble[aria-label="${preferred}"].bubble--docked`,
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
  dockBubbleRoot(active, withDraw ? drawRoot : null);
  if (withDraw) {
    dockBubbleRoot(drawRoot, active);
  }
  active.classList.toggle('text-format-bubble', active.getAttribute('aria-label') === 'Document formatting');
  const widthFor = (share: number) => `${Math.floor(row.clientWidth * share)}px`;
  active.style.maxWidth = withDraw ? widthFor(0.56) : `${row.clientWidth}px`;
  if (withDraw) {
    drawRoot.style.maxWidth = widthFor(0.42);
  }
  scheduleFrame(doc, () => {
    if (active.isConnected) {
      active.style.maxWidth = withDraw ? widthFor(0.56) : `${row.clientWidth}px`;
      if (withDraw) {
        drawRoot.style.maxWidth = widthFor(0.42);
        drawRoot.dispatchEvent(new (doc.defaultView?.Event ?? Event)('obelisk-bubble-layout', { bubbles: false }));
      }
      const EventCtor = doc.defaultView?.Event ?? Event;
      active.dispatchEvent(new EventCtor('obelisk-bubble-layout', { bubbles: false }));
    }
  });
}

function parkDrawingToolbarsUnlessSelected(view: EditorView, doc: Document): void {
  const selection = view.state.selection;
  const drawingSelected = selection instanceof NodeSelection
    && selection.node.type.name === 'structured_block'
    && selection.node.attrs.blockType === 'drawing';
  if (!drawingSelected) {
    for (const block of doc.querySelectorAll<HTMLElement>('.drawing-block')) {
      block.classList.remove('ProseMirror-selectednode');
    }
  }
  for (const toolbar of doc.querySelectorAll<HTMLElement>('.bubble[aria-label="Drawing tools"]')) {
    if (drawingSelected) {
      continue;
    }
    toolbar.classList.remove('bubble--shown', 'bubble--docked', 'bubble--portaled');
    parkBubble(toolbar);
  }
}

export function syncGlobalBlockToolbar(view: EditorView): void {
  const doc = view.dom.ownerDocument;
  parkDrawingToolbarsUnlessSelected(view, doc);
  syncBlockToolbarDock(view);
}

export function globalBlockToolbarPlugin(): Plugin {
  return new Plugin({
    view(view) {
      const doc = view.dom.ownerDocument;
      // The first click or focus into a block must switch the tools. Bubble
      // visibility is computed after the click's own selection update, so
      // refresh it again before choosing which bubble to dock.
      const run = () => {
        syncPortaledBubbles(view);
        syncBlockToolbarDock(view);
      };
      const afterInteraction = (event?: Event) => {
        if (event !== undefined && bubbleInteractionTarget(event.target)) {
          return;
        }
        queueMicrotask(run);
        scheduleFrame(doc, run);
      };
      doc.addEventListener('focusin', afterInteraction);
      doc.addEventListener('pointerup', afterInteraction, true);
      queueMicrotask(run);
      return {
        update() {
          queueMicrotask(run);
          scheduleFrame(doc, run);
        },
        destroy() {
          doc.removeEventListener('focusin', afterInteraction);
          doc.removeEventListener('pointerup', afterInteraction, true);
          const row = doc.querySelector('[data-global-toolbar-row]');
          row?.replaceChildren();
        },
      };
    },
  });
}
