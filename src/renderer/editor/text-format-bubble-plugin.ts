import { Plugin } from 'prosemirror-state';
import { colorPickerOpen } from '../blocks/bubble/color-swatch-menu.js';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { tableSelectionState } from '../blocks/table/selection.js';
import { BubbleToolbar } from '../blocks/bubble/bubble-toolbar.js';
import { registerSharedTextFormatTools, syncSharedTextFormatTools } from '../blocks/bubble/shared-text-format-tools.js';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
import { syncGlobalBlockToolbar } from './global-block-toolbar-plugin.js';
import { caretBlockIndex } from './block-handle-plugin.js';
import { editorMenuCommand } from './menu-commands.js';
import { runWithSynchronousEditorUpdate } from './flush.js';
import { isNodeSelection, isTextSelection } from './selection-kind.js';
import { preferredToolbarLabel } from './global-block-toolbar-plugin.js';

const FORMAT_BUBBLE_LABEL = 'Document formatting';

function caretInCodeBlock(state: EditorState): boolean {
  const { selection } = state;
  if (isNodeSelection(selection)) {
    return selection.node.type.spec.code === true;
  }
  return isTextSelection(selection) && selection.$from.parent.type.spec.code === true;
}

function caretInSharedFormatContext(state: EditorState): boolean {
  const { selection } = state;
  if (tableSelectionState(state).active !== null || caretInCodeBlock(state)) {
    return false;
  }
  if (isNodeSelection(selection)) {
    if (selection.node.type.name === 'structured_block') {
      return false;
    }
    return selection.node.isTextblock;
  }
  if (!isTextSelection(selection)) {
    return false;
  }
  return selection.$from.parent.isTextblock;
}

function documentFocused(doc: Document, view: EditorView): boolean {
  if (colorPickerOpen(doc)) {
    return true;
  }
  if (typeof doc.hasFocus === 'function' && doc.hasFocus()) {
    return true;
  }
  const active = doc.activeElement;
  if (active instanceof HTMLElement && active.closest('[data-header-editor="true"], .page-band-editor') !== null) {
    return true;
  }
  if (active !== null && typeof active === 'object' && 'closest' in active && typeof active.closest === 'function') {
    const row = doc.querySelector('[data-global-toolbar-row]');
    if (row instanceof HTMLElement && row.contains(active)) {
      return true;
    }
    if (active.closest('[data-region="menu-bar"]') !== null) {
      return true;
    }
    if (view.dom.contains(active)) {
      return true;
    }
  }
  return view.hasFocus();
}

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
        const owner = preferredToolbarLabel(view);
        const focused = documentFocused(doc, view);
        const showBlockToolbar = owner !== null && owner !== FORMAT_BUBBLE_LABEL;
        const headerFieldActive = doc.querySelector('[data-band-editing="true"]') !== null
          || (doc.activeElement instanceof HTMLElement
            && doc.activeElement.closest('[data-header-editor="true"], .page-band-editor') !== null);
        const show = focused && (
          headerFieldActive
          || (caretInSharedFormatContext(view.state) && owner === FORMAT_BUBBLE_LABEL)
          || (!showBlockToolbar)
        );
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
          syncGlobalBlockToolbar(view);
        } else {
          dockBubbleRoot(toolbar.root);
          if (row instanceof HTMLElement) {
            toolbar.root.style.maxWidth = `${row.clientWidth}px`;
          }
        }
        toolbar.layout();
        syncSharedTextFormatTools(toolbar.root, view.state);
      };

      const onFocusIn = () => {
        sync();
      };
      doc.addEventListener('focusin', onFocusIn);
      sync();

      return {
        update() {
          sync();
        },
        destroy() {
          doc.removeEventListener('mouseup', onToolbarMouseUp, true);
          doc.removeEventListener('focusin', onFocusIn);
          toolbar.destroy();
          toolbar.root.remove();
        },
      };
    },
  });
}
