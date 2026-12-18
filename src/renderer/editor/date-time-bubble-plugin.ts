import { Plugin } from 'prosemirror-state';
import { BubbleToolbar, bubbleButton } from '../blocks/bubble/bubble-toolbar.js';
import { bubbleToolbarVisible } from './editor-chrome-state.js';
import { editorChromeState } from './editor-chrome-plugin.js';
import { syncBlockBubbleChrome, blockHostForToolbar } from '../blocks/bubble/floating-block-bubble.js';
import { dateChipAt } from './date-time/commands.js';
import { editorMenuCommand } from './menu-commands.js';

const DATE_TIME_BUBBLE_LABEL = 'Date and time';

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
        { id: 'date-time-edit', label: 'Edit', icon: 'Calendar' },
        { id: 'date-time-format', label: 'Format', icon: 'Settings2' },
        { id: 'date-time-convert', label: 'Convert to text', icon: 'CaseSensitive' },
        { id: 'date-time-remove', label: 'Remove', icon: 'Trash2' },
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
        const show = chip !== null && bubbleToolbarVisible(editorChromeState(view), 'Date and time');
        syncBlockBubbleChrome(view, toolbar, show, {
          blockHost: blockHostForToolbar(view),
          onLegacyLayout: () => {
            const row = doc.querySelector('[data-global-toolbar-row]');
            toolbar.bindHost(row instanceof HTMLElement ? row : view.dom);
            toolbar.layout();
          },
        });
      };

      sync();

      return {
        update() {
          sync();
        },
        destroy() {
          toolbar.destroy();
          toolbar.root.remove();
        },
      };
    },
  });
}