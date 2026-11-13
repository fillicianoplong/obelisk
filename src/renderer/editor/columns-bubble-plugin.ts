import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { BubbleToolbar } from '../blocks/bubble/bubble-toolbar.js';
import { bubbleInteractionTarget } from '../blocks/bubble/block-focus.js';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
import { editorMenuCommand } from './menu-commands.js';

const COLUMNS_BUBBLE_LABEL = 'Columns';

function caretInColumnsBlock(doc: Document): boolean {
  const active = doc.activeElement;
  return active instanceof HTMLElement && active.closest('.columns-block') !== null;
}

function documentFocused(doc: Document, view: EditorView, toolbar: HTMLElement): boolean {
  const active = doc.activeElement;
  if (active !== null && (view.dom.contains(active) || toolbar.contains(active))) {
    return true;
  }
  if (typeof doc.hasFocus === 'function' && doc.hasFocus()) {
    return true;
  }
  return view.hasFocus();
}

export function columnsBubblePlugin(): Plugin {
  return new Plugin({
    view(view) {
      const doc = view.dom.ownerDocument;
      const toolbar = new BubbleToolbar({ ariaLabel: COLUMNS_BUBBLE_LABEL, ownerDocument: doc });
      const run = (menuId: string) => {
        editorMenuCommand(menuId)?.(view.state, view.dispatch.bind(view), view);
        view.focus();
      };
      for (const entry of [
        { id: 'column-add', label: 'Add column', shortcut: '' },
        { id: 'column-remove', label: 'Remove column', shortcut: '' },
        { id: 'column-even-widths', label: 'Distribute evenly', shortcut: '' },
      ] as const) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'bubble-btn';
        button.textContent = entry.label;
        button.setAttribute('aria-label', entry.label);
        button.title = entry.label;
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => run(entry.id));
        toolbar.register({ id: entry.id, node: button });
      }
      doc.body.append(toolbar.root);

      const sync = () => {
        const show = caretInColumnsBlock(doc) && documentFocused(doc, view, toolbar.root);
        toolbar.setPortaledVisible(show);
        if (!show) {
          if (toolbar.root.classList.contains('bubble--docked')) {
            parkBubble(toolbar.root);
          }
          return;
        }
        const row = doc.querySelector('[data-global-toolbar-row]');
        toolbar.bindHost(row instanceof HTMLElement ? row : view.dom);
        if (globalToolbarEnabled(doc)) {
          if (!toolbar.root.isConnected) {
            doc.body.append(toolbar.root);
          }
          dockBubbleRoot(toolbar.root);
          if (row instanceof HTMLElement) {
            toolbar.root.style.maxWidth = `${row.clientWidth}px`;
          }
        }
        toolbar.layout();
      };

      const afterInteraction = (event?: Event) => {
        if (event !== undefined && bubbleInteractionTarget(event.target)) {
          return;
        }
        queueMicrotask(sync);
      };
      doc.addEventListener('focusin', afterInteraction);
      doc.addEventListener('pointerup', afterInteraction, true);
      sync();

      return {
        update() {
          sync();
        },
        destroy() {
          doc.removeEventListener('focusin', afterInteraction);
          doc.removeEventListener('pointerup', afterInteraction, true);
          toolbar.destroy();
          toolbar.root.remove();
        },
      };
    },
  });
}