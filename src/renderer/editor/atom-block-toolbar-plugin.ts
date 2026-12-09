import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { BubbleToolbar, bubbleButton } from '../blocks/bubble/bubble-toolbar.js';
import { bubbleInteractionTarget } from '../blocks/bubble/block-focus.js';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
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

      let syncGeneration = 0;
      const sync = () => {
        if (!view.dom.isConnected) {
          return;
        }
        const show = atomBlockSelected(view.state) && documentFocused(doc, view, toolbar.root);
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

      const scheduleSync = () => {
        const generation = ++syncGeneration;
        queueMicrotask(() => {
          if (generation !== syncGeneration || !view.dom.isConnected) {
            return;
          }
          sync();
        });
      };
      const afterInteraction = (event?: Event) => {
        if (event !== undefined && bubbleInteractionTarget(event.target)) {
          return;
        }
        scheduleSync();
      };
      doc.addEventListener('focusin', afterInteraction);
      doc.addEventListener('pointerup', afterInteraction, true);
      sync();

      return {
        update() {
          sync();
        },
        destroy() {
          syncGeneration += 1;
          doc.removeEventListener('focusin', afterInteraction);
          doc.removeEventListener('pointerup', afterInteraction, true);
          toolbar.destroy();
          toolbar.root.remove();
        },
      };
    },
  });
}