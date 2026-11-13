import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { BubbleToolbar, bubbleButton } from '../blocks/bubble/bubble-toolbar.js';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
import { bubbleInteractionTarget } from '../blocks/bubble/block-focus.js';
import { dateChipAt } from './date-time/commands.js';
import { editorMenuCommand } from './menu-commands.js';

const DATE_TIME_BUBBLE_LABEL = 'Date and time';

function documentFocused(doc: Document, view: EditorView): boolean {
  const active = doc.activeElement;
  if (active !== null) {
    const row = doc.querySelector('[data-global-toolbar-row]');
    if (row instanceof HTMLElement && row.contains(active)) {
      return true;
    }
    if (view.dom.contains(active)) {
      return true;
    }
  }
  if (typeof doc.hasFocus === 'function' && doc.hasFocus()) {
    return true;
  }
  return view.hasFocus();
}

export function dateTimeBubblePlugin(): Plugin {
  return new Plugin({
    view(view) {
      const doc = view.dom.ownerDocument;
      const toolbar = new BubbleToolbar({ ariaLabel: DATE_TIME_BUBBLE_LABEL, ownerDocument: doc });
      const run = (menuId: string) => {
        editorMenuCommand(menuId)?.(view.state, view.dispatch.bind(view), view);
        view.focus();
      };
      for (const entry of [
        { id: 'date-time-edit', label: 'Edit date', icon: 'Calendar' },
        { id: 'date-time-format', label: 'Date format', icon: 'Settings2' },
        { id: 'date-time-convert', label: 'Convert to text', icon: 'CaseSensitive' },
        { id: 'date-time-remove', label: 'Remove date', icon: 'Trash2' },
      ] as const) {
        const button = bubbleButton(doc, { label: entry.label, icon: entry.icon, title: entry.label });
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => {
          run(entry.id);
        });
        toolbar.register({ id: entry.id, node: button });
      }
      doc.body.append(toolbar.root);

      const sync = () => {
        const chip = dateChipAt(view.state);
        const show = chip !== null && documentFocused(doc, view);
        toolbar.setPortaledVisible(show);
        if (!show) {
          if (toolbar.root.classList.contains('bubble--docked')) {
            parkBubble(toolbar.root);
          }
          return;
        }
        const row = doc.querySelector('[data-global-toolbar-row]');
        const layoutHost = row instanceof HTMLElement ? row : view.dom;
        toolbar.bindHost(layoutHost);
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