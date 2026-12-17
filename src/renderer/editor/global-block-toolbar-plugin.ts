import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
import { clearNonFormatDockedBubbles, repositionFloatingBlockBubbles } from '../blocks/bubble/floating-block-bubble.js';
import { bubbleLayoutPaused } from '../blocks/bubble/bubble-pointer-lock.js';
import { editorViewLive } from './editor-view-live.js';
import {
  diagramBlockSelected,
  drawingBlockSelected,
  imageBlockSelected,
} from './editor-chrome-toolbar.js';
import { editorChromeState, preferredToolbarLabel } from './editor-chrome-plugin.js';
import { FORMAT_BUBBLE_LABEL } from './editor-chrome-state.js';

export { preferredToolbarLabel };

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

function ensureFormatToolbarDocked(view: EditorView): void {
  const doc = view.dom.ownerDocument;
  if (!globalToolbarEnabled(doc)) {
    return;
  }
  clearNonFormatDockedBubbles(doc);
  const row = doc.querySelector('[data-global-toolbar-row]');
  if (!(row instanceof HTMLElement)) {
    return;
  }
  const chrome = editorChromeState(view);
  const formatBubble = doc.querySelector<HTMLElement>(
    `.text-format-bubble.bubble--shown, .bubble[aria-label="${FORMAT_BUBBLE_LABEL}"].bubble--shown`,
  );
  if (formatBubble === null || !chrome.formatToolbarVisible) {
    return;
  }
  dockBubbleRoot(formatBubble);
  const max = `${row.clientWidth}px`;
  if (formatBubble.style.maxWidth !== max) {
    formatBubble.style.maxWidth = max;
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
  ensureFormatToolbarDocked(view);
  repositionFloatingBlockBubbles(doc);
}

export function globalBlockToolbarPlugin(): Plugin {
  return new Plugin({
    view(editorView) {
      const run = () => {
        if (!editorViewLive(editorView)) {
          return;
        }
        syncGlobalBlockToolbar(editorView);
      };
      queueMicrotask(run);
      return {
        update() {
          run();
        },
        destroy() {
          const row = editorView.dom.ownerDocument.querySelector('[data-global-toolbar-row]');
          for (const child of [...row?.children ?? []]) {
            if (child instanceof HTMLElement && child.classList.contains('bubble')) {
              parkBubble(child);
            }
          }
        },
      };
    },
  });
}