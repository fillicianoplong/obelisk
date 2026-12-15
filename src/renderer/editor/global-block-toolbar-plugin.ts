import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
import { syncPortaledBubbles } from '../blocks/bubble/bubble-portal.js';
import { bubbleLayoutPaused } from '../blocks/bubble/bubble-pointer-lock.js';
import { editorViewLive } from './editor-view-live.js';
import { scheduleFrame } from '../blocks/bubble/schedule-frame.js';
import {
  diagramBlockSelected,
  drawingBlockSelected,
  imageBlockSelected,
  TOOLBAR_LABELS,
} from './editor-chrome-toolbar.js';
import { editorChromeState, preferredToolbarLabel } from './editor-chrome-plugin.js';

export { preferredToolbarLabel };

const TOOLBAR_PRIORITY = TOOLBAR_LABELS;

function parkStaleShownBubbles(doc: Document, keep: ReadonlySet<HTMLElement>): void {
  for (const bubble of doc.querySelectorAll<HTMLElement>('.bubble.bubble--shown')) {
    if (!keep.has(bubble)) {
      parkBubble(bubble);
    }
  }
}

function pickActiveBubble(view: EditorView, doc: Document): HTMLElement | null {
  const chrome = editorChromeState(view);
  const preferred = chrome.activeToolbar;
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
  if (chrome.tableToolbarSuppressed) {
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
  const chrome = editorChromeState(view);
  if (chrome.skipToolbarDockSync) {
    return;
  }
  const doc = view.dom.ownerDocument;
  parkDrawingToolbarsUnlessSelected(view, doc);
  syncBlockToolbarDock(view);
}

export function globalBlockToolbarPlugin(): Plugin {
  return new Plugin({
    view(editorView) {
      const run = () => {
        if (!editorViewLive(editorView)) {
          return;
        }
        syncPortaledBubbles(editorView);
        syncGlobalBlockToolbar(editorView);
      };
      queueMicrotask(run);
      return {
        update() {
          run();
        },
        destroy() {
          const row = editorView.dom.ownerDocument.querySelector('[data-global-toolbar-row]');
          row?.replaceChildren();
        },
      };
    },
  });
}