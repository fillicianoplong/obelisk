import { Plugin, TextSelection } from 'prosemirror-state';
import type { EditorState } from 'prosemirror-state';
import { tableSelectionState } from '../blocks/table/selection.js';
import { BubbleToolbar } from '../blocks/bubble/bubble-toolbar.js';
import { registerSharedTextFormatTools } from '../blocks/bubble/shared-text-format-tools.js';
import { globalToolbarEnabled } from '../blocks/bubble/global-toolbar-dock.js';
import { formatMenuCommand } from './format-commands.js';

const FORMAT_BUBBLE_LABEL = 'Document formatting';

function caretInSharedFormatContext(state: EditorState): boolean {
  const { selection } = state;
  if (!(selection instanceof TextSelection)) {
    return false;
  }
  if (tableSelectionState(state).active !== null) {
    return false;
  }
  const parent = selection.$from.parent;
  return parent.isTextblock;
}

export function textFormatBubblePlugin(): Plugin {
  return new Plugin({
    view(view) {
      const doc = view.dom.ownerDocument;
      const toolbar = new BubbleToolbar({ ariaLabel: FORMAT_BUBBLE_LABEL, ownerDocument: doc });
      toolbar.root.classList.add('text-format-bubble');
      toolbar.root.hidden = true;
      const run = (menuId: string) => {
        formatMenuCommand(menuId)?.(view.state, view.dispatch.bind(view));
        view.focus();
      };
      registerSharedTextFormatTools(toolbar, doc, run);
      doc.body.append(toolbar.root);

      const sync = () => {
        const useGlobal = globalToolbarEnabled(doc);
        const docFocused = typeof doc.hasFocus === 'function' ? doc.hasFocus() : true;
        const show = caretInSharedFormatContext(view.state) && docFocused;
        toolbar.root.hidden = !show;
        toolbar.setPortaledVisible(show);
        if (!show) {
          return;
        }
        const row = doc.querySelector('[data-global-toolbar-row]');
        const layoutHost = row instanceof HTMLElement ? row : view.dom;
        toolbar.bindHost(layoutHost);
        toolbar.layout();
        if (useGlobal) {
          toolbar.root.style.maxWidth = `${layoutHost.clientWidth}px`;
        }
      };

      return {
        update() {
          sync();
        },
        destroy() {
          toolbar.destroy();
        },
      };
    },
  });
}