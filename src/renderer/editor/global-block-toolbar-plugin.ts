import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { dockBubbleRoot, globalToolbarEnabled } from '../blocks/bubble/global-toolbar-dock.js';

function syncBlockToolbarDock(view: EditorView): void {
  const doc = view.dom.ownerDocument;
  if (!globalToolbarEnabled(doc)) {
    return;
  }
  const right = doc.querySelector('[data-global-toolbar-right]');
  if (!(right instanceof HTMLElement)) {
    return;
  }
  const candidates = [...doc.querySelectorAll<HTMLElement>('.bubble.bubble--shown')].filter(
    (root) => !root.classList.contains('text-format-bubble'),
  );
  let active: HTMLElement | null = null;
  for (const bubble of candidates) {
    if (bubble.isConnected && bubble.getBoundingClientRect().width > 0) {
      active = bubble;
      break;
    }
  }
  for (const child of [...right.children]) {
    if (child !== active) {
      child.remove();
    }
  }
  if (active !== null) {
    dockBubbleRoot(active, 'right');
  }
}

export function globalBlockToolbarPlugin(): Plugin {
  return new Plugin({
    view(view) {
      const run = () => syncBlockToolbarDock(view);
      return {
        update() {
          queueMicrotask(run);
          view.dom.ownerDocument.defaultView?.requestAnimationFrame(run);
        },
        destroy() {
          const right = view.dom.ownerDocument.querySelector('[data-global-toolbar-right]');
          right?.replaceChildren();
        },
      };
    },
  });
}