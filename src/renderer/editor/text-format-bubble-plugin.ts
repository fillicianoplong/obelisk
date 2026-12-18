import { Plugin } from 'prosemirror-state';
import { BubbleToolbar } from '../blocks/bubble/bubble-toolbar.js';
import { registerSharedTextFormatTools, syncSharedTextFormatTools } from '../blocks/bubble/shared-text-format-tools.js';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
import { caretBlockIndex } from './block-handle-plugin.js';
import { editorMenuCommand } from './menu-commands.js';
import { runWithSynchronousEditorUpdate } from './flush.js';
import { bubbleToolbarVisible, FORMAT_BUBBLE_LABEL } from './editor-chrome-state.js';
import { editorChromeState } from './editor-chrome-plugin.js';

export function textFormatBubblePlugin(): Plugin {
  return new Plugin({
    view(view) {
      const doc = view.dom.ownerDocument;
      const toolbar = new BubbleToolbar({ ariaLabel: FORMAT_BUBBLE_LABEL, ownerDocument: doc });
      toolbar.root.classList.add('text-format-bubble');
      const run = (menuId: string) => {
        view.focus();
        if (menuId.startsWith('block-turn-into-')) {
          const index = caretBlockIndex(view.state);
          const node = index >= 0 && index < view.state.doc.childCount ? view.state.doc.child(index) : null;
          const name = node?.type.name ?? '';
          const textish = node !== null && (
            node.isTextblock
            || name === 'bullet_list'
            || name === 'ordered_list'
            || name === 'checklist'
            || name === 'blockquote'
          );
          if (!textish) {
            return;
          }
        }
        runWithSynchronousEditorUpdate(() => {
          editorMenuCommand(menuId)?.(view.state, view.dispatch.bind(view), view);
        });
        view.focus();
      };
      registerSharedTextFormatTools(toolbar, doc, run, view, { includeHeadingStyles: false });
      doc.body.append(toolbar.root);
      const onToolbarMouseUp = (event: MouseEvent) => {
        if (event.button !== 0) {
          return;
        }
        const target = event.target;
        if (target === null || typeof target !== 'object' || !('closest' in target)) {
          return;
        }
        const row = doc.querySelector('[data-global-toolbar-row]');
        if (!(row instanceof HTMLElement)) {
          return;
        }
        const element = target as { closest: (selector: string) => HTMLElement | null };
        if (typeof element.closest !== 'function') {
          return;
        }
        if (!row.contains(target as unknown as Node)) {
          return;
        }
        const control = element.closest('[data-obelisk-menu]');
        const menuId = control?.dataset.obeliskMenu;
        if (menuId !== undefined && menuId.length > 0) {
          run(menuId);
        }
      };
      doc.addEventListener('mouseup', onToolbarMouseUp, true);

      const sync = () => {
        if (!view.dom.isConnected) {
          return;
        }
        const chrome = editorChromeState(view);
        const show = bubbleToolbarVisible(chrome, FORMAT_BUBBLE_LABEL);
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
          if (!toolbar.root.classList.contains('bubble--docked')) {
            dockBubbleRoot(toolbar.root);
          }
          if (row instanceof HTMLElement) {
            toolbar.root.style.maxWidth = `${row.clientWidth}px`;
          }
        } else {
          dockBubbleRoot(toolbar.root);
          if (row instanceof HTMLElement) {
            toolbar.root.style.maxWidth = `${row.clientWidth}px`;
          }
        }
        toolbar.layout();
        syncSharedTextFormatTools(toolbar.root, view.state);
      };

      sync();

      return {
        update() {
          sync();
        },
        destroy() {
          doc.removeEventListener('mouseup', onToolbarMouseUp, true);
          toolbar.destroy();
          toolbar.root.remove();
        },
      };
    },
  });
}
