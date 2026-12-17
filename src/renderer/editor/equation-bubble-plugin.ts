import { Plugin } from 'prosemirror-state';
import { BubbleToolbar, bubbleButton } from '../blocks/bubble/bubble-toolbar.js';
import { bubbleToolbarVisible } from './editor-chrome-state.js';
import { editorChromeState } from './editor-chrome-plugin.js';
import { syncBlockBubbleChrome, blockHostForToolbar } from '../blocks/bubble/floating-block-bubble.js';
import { deleteSelectedBlocksCommand } from './block-move-commands.js';
import { beginEquationEditCommand } from '../blocks/equation/commands.js';
import { isNodeSelection } from './selection-kind.js';

const EQUATION_BUBBLE_LABEL = 'Equation';

function equationNodeSelected(state: import('prosemirror-state').EditorState): boolean {
  const { selection } = state;
  return isNodeSelection(selection)
    && selection.node.type.name === 'structured_block'
    && selection.node.attrs.blockType === 'formula';
}

function equationBlockActive(view: import('prosemirror-view').EditorView): boolean {
  if (equationNodeSelected(view.state)) {
    return true;
  }
  if (view.dom.querySelector('.equation-block.ProseMirror-selectednode') !== null) {
    return true;
  }
  const active = view.dom.ownerDocument.activeElement;
  return active instanceof HTMLElement && view.dom.contains(active.closest('.equation-block'));
}

export function equationBubblePlugin(): Plugin {
  return new Plugin({
    view(view) {
      const doc = view.dom.ownerDocument;
      const toolbar = new BubbleToolbar({ ariaLabel: EQUATION_BUBBLE_LABEL, ownerDocument: doc });
      const edit = bubbleButton(doc, { label: 'Edit equation', icon: 'Sigma', title: 'Edit equation' });
      edit.addEventListener('mousedown', (event) => event.preventDefault());
      edit.addEventListener('click', () => {
        beginEquationEditCommand()(view.state, view.dispatch.bind(view));
      });
      toolbar.register({ id: 'edit', node: edit });
      const del = bubbleButton(doc, { label: 'Delete equation', icon: 'Trash2', title: 'Delete equation' });
      del.addEventListener('mousedown', (event) => event.preventDefault());
      del.addEventListener('click', () => {
        deleteSelectedBlocksCommand()(view.state, view.dispatch.bind(view));
      });
      toolbar.register({ id: 'delete', node: del, overflowFirst: true });
      doc.body.append(toolbar.root);

      const sync = () => {
        if (!view.dom.isConnected) {
          return;
        }
        const chrome = editorChromeState(view);
        const host = view.dom.querySelector('.equation-block.ProseMirror-selectednode')
          ?? view.dom.querySelector('.equation-block');
        const show = equationBlockActive(view)
          && bubbleToolbarVisible(chrome, 'Equation')
          && host instanceof HTMLElement;
        syncBlockBubbleChrome(view, toolbar, show, {
          blockHost: host instanceof HTMLElement ? host : blockHostForToolbar(view),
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