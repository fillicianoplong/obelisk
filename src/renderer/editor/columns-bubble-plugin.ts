import { Plugin } from 'prosemirror-state';
import { BubbleToolbar } from '../blocks/bubble/bubble-toolbar.js';
import { bubbleToolbarVisible } from './editor-chrome-state.js';
import { editorChromeState } from './editor-chrome-plugin.js';
import { syncBlockBubbleChrome, blockHostForToolbar } from '../blocks/bubble/floating-block-bubble.js';
import { editorMenuCommand } from './menu-commands.js';

const COLUMNS_BUBBLE_LABEL = 'Columns';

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
        const show = bubbleToolbarVisible(editorChromeState(view), 'Columns');
        syncBlockBubbleChrome(view, toolbar, show, {
          blockHost: blockHostForToolbar(view),
          onLegacyLayout: () => {
            toolbar.bindHost(view.dom);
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