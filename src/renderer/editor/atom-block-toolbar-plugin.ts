import { Plugin } from 'prosemirror-state';
import { BubbleToolbar, bubbleButton } from '../blocks/bubble/bubble-toolbar.js';
import { bubbleToolbarVisible } from './editor-chrome-state.js';
import { editorChromeState } from './editor-chrome-plugin.js';
import { syncBlockBubbleChrome, blockHostForToolbar } from '../blocks/bubble/floating-block-bubble.js';
import { deleteSelectedBlocksCommand } from './block-move-commands.js';
import { isNodeSelection } from './selection-kind.js';

const ATOM_BUBBLE_LABEL = 'Block';

function atomBlockSelected(state: import('prosemirror-state').EditorState): boolean {
  const { selection } = state;
  if (!isNodeSelection(selection)) {
    return false;
  }
  return selection.node.type.name === 'horizontal_rule' || selection.node.type.name === 'page_break';
}

export function atomBlockToolbarPlugin(): Plugin {
  return new Plugin({
    view(view) {
      const doc = view.dom.ownerDocument;
      const toolbar = new BubbleToolbar({ ariaLabel: ATOM_BUBBLE_LABEL, ownerDocument: doc });
      const del = bubbleButton(doc, { label: 'Delete block', icon: 'Trash2', title: 'Delete block' });
      del.addEventListener('mousedown', (event) => event.preventDefault());
      del.addEventListener('click', () => {
        deleteSelectedBlocksCommand()(view.state, view.dispatch.bind(view));
      });
      toolbar.register({ id: 'delete', node: del });
      doc.body.append(toolbar.root);

      const sync = () => {
        if (!view.dom.isConnected) {
          return;
        }
        const show = atomBlockSelected(view.state) && bubbleToolbarVisible(editorChromeState(view), 'Block');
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