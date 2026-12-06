import type { EditorView } from 'prosemirror-view';
import { caretBlockIndex } from '../../editor/block-handle-plugin.js';
import { editorMenuCommand } from '../../editor/menu-commands.js';
import { tableFormatMenuCommand } from '../table/format-commands.js';
import { tableSelectionState } from '../table/selection.js';

function blockAcceptsList(view: EditorView): boolean {
  const index = caretBlockIndex(view.state);
  if (index < 0 || index >= view.state.doc.childCount) {
    return false;
  }
  const node = view.state.doc.child(index);
  const name = node.type.name;
  return node.isTextblock
    || name === 'bullet_list'
    || name === 'ordered_list'
    || name === 'checklist'
    || name === 'blockquote';
}

export function runFormat(view: EditorView, menuId: string): void {
  // A table cell has no indent. The editor selection can sit in another block.
  if (menuId.startsWith('format-indent-') && tableSelectionState(view.state).active !== null) {
    return;
  }
  if (menuId.startsWith('block-turn-into-')) {
    if (!blockAcceptsList(view)) {
      return;
    }
    editorMenuCommand(menuId)?.(view.state, view.dispatch.bind(view), view);
    view.focus();
    return;
  }
  const applied = tableFormatMenuCommand(menuId)?.(view.state, view.dispatch.bind(view)) ?? false;
  if (!applied) {
    editorMenuCommand(menuId)?.(view.state, view.dispatch.bind(view), view);
  }
}
