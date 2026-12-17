import { Plugin } from 'prosemirror-state';
import { BubbleToolbar, bubbleButton } from '../blocks/bubble/bubble-toolbar.js';
import { bubbleToolbarVisible } from './editor-chrome-state.js';
import { editorChromeState } from './editor-chrome-plugin.js';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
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
        const show = equationNodeSelected(view.state) && bubbleToolbarVisible(editorChromeState(view), 'Equation');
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