import { liveMenuEntries, type LiveMenuContext } from '../menus/apply.js';
import { withLiveEditor } from '../menus/live-editor.js';
import type { ContextMenuRequestDetail } from './events.js';
import { composeContextMenu, withSpellingSuggestions } from './model.js';
import { activeTableCellIsEmpty } from '../../blocks/table/selection.js';

export function contextMenuEntries(
  menuContext: LiveMenuContext,
  target: ContextMenuRequestDetail,
): ReturnType<typeof liveMenuEntries> {
  const live = withLiveEditor(menuContext);
  const shownContext = target.blockIndex === null
    ? live
    : { ...live, contextBlockIndex: target.blockIndex };
  const spelling = target.spelling ?? null;
  const selectionEmpty = shownContext.selectionEmpty;
  const tableCellEmpty = target.kind === 'table-cell' && shownContext.editorState !== null && shownContext.editorState !== undefined
    ? activeTableCellIsEmpty(shownContext.editorState)
    : false;
  return liveMenuEntries(
    withSpellingSuggestions(composeContextMenu(target.kind, {
      insertSide: target.insertSide ?? 'below',
      selectionEmpty,
      tableCellEmpty,
    }), spelling),
    shownContext,
  );
}