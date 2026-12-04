import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { dockBubbleRoot, globalToolbarEnabled } from '../blocks/bubble/global-toolbar-dock.js';
import { tableBubbleSuppressedByOutsideClick } from '../blocks/table/selection.js';
import { scheduleFrame } from '../blocks/bubble/schedule-frame.js';

const TOOLBAR_PRIORITY = [
  'Table',
  'Image',
  'Diagram',
  'Drawing tools',
  'Document formatting',
] as const;

function pickActiveBubble(view: EditorView, doc: Document): HTMLElement | null {
  if (tableBubbleSuppressedByOutsideClick(view)) {
    const shown = [...doc.querySelectorAll<HTMLElement>('.bubble.bubble--shown')].filter(
      (root) => root.getAttribute('aria-label') !== 'Table',
    );
    for (const label of TOOLBAR_PRIORITY.filter((name) => name !== 'Table')) {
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
  const shown = [...doc.querySelectorAll<HTMLElement>('.bubble.bubble--shown')];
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
  for (const child of [...row.children]) {
    if (child !== active) {
      child.remove();
    }
  }
  if (active !== null) {
    dockBubbleRoot(active);
    active.classList.toggle('text-format-bubble', active.getAttribute('aria-label') === 'Document formatting');
    if (row instanceof HTMLElement) {
      active.style.maxWidth = `${row.clientWidth}px`;
    }
    scheduleFrame(doc, () => {
      if (active.isConnected && row instanceof HTMLElement) {
        active.style.maxWidth = `${row.clientWidth}px`;
        active.dispatchEvent(new Event('obelisk-bubble-layout', { bubbles: false }));
      }
    });
  }
}

export function syncGlobalBlockToolbar(view: EditorView): void {
  syncBlockToolbarDock(view);
}

export function globalBlockToolbarPlugin(): Plugin {
  return new Plugin({
    view(view) {
      const run = () => syncBlockToolbarDock(view);
      return {
        update() {
          queueMicrotask(run);
          scheduleFrame(view.dom.ownerDocument, run);
        },
        destroy() {
          const row = view.dom.ownerDocument.querySelector('[data-global-toolbar-row]');
          row?.replaceChildren();
        },
      };
    },
  });
}