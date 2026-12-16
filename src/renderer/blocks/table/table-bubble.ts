import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { NodeSelection } from 'prosemirror-state';
import { deleteSelectedBlocksCommand } from '../../editor/block-move-commands.js';
import { blockStartPos } from './position.js';
import { BubbleDropdown } from '../bubble/bubble-dropdown.js';
import { registerPortaledBubble } from '../bubble/bubble-portal.js';
import { presentFloatingBlockBubble } from '../bubble/floating-block-bubble.js';
import { BubbleToolbar, bubbleButton } from '../bubble/bubble-toolbar.js';
import { globalToolbarEnabled } from '../bubble/global-toolbar-dock.js';
import { tableMenuCommand } from './commands.js';

export interface TableBubbleHost {
  view: EditorView;
  blockIndex: () => number | null;
  dom: HTMLElement;
}

function runMenu(view: EditorView, menuId: string): void {
  tableMenuCommand(menuId)?.(view.state, view.dispatch.bind(view));
}

function deleteTableBlock(host: TableBubbleHost): void {
  const index = host.blockIndex();
  if (index === null) {
    return;
  }
  const pos = blockStartPos(host.view.state.doc, index);
  const selection = NodeSelection.create(host.view.state.doc, pos);
  host.view.dispatch(host.view.state.tr.setSelection(selection));
  deleteSelectedBlocksCommand()(host.view.state, host.view.dispatch.bind(host.view));
}

export class TableBubble {
  readonly toolbar: BubbleToolbar;

  private readonly host: TableBubbleHost;

  private readonly doc: Document;

  private unregisterPortal: (() => void) | null = null;

  constructor(host: TableBubbleHost) {
    this.host = host;
    this.doc = host.view.dom.ownerDocument;
    this.toolbar = new BubbleToolbar({
      ariaLabel: 'Table',
      ownerDocument: this.doc,
    });
    this.build();
    host.dom.classList.add('block-bubble-host');
    host.dom.prepend(this.toolbar.root);
    this.toolbar.bindHost(host.dom);
    this.unregisterPortal = registerPortaledBubble({
      kind: 'table',
      host: host.dom,
      toolbar: this.toolbar,
      blockIndex: host.blockIndex,
      onShow: (view) => {
        this.syncFromEditorState(view.state);
      },
    });
  }

  private build(): void {
    this.toolbar.divider('div-structure', true);

    const rowsDropdown = new BubbleDropdown({
      label: 'Rows',
      ariaLabel: 'Row actions',
      triggerIcon: 'Rows3',
      pinned: true,
      ownerDocument: this.doc,
      items: [
        { id: 'table-insert-row-above', label: 'Insert above', icon: 'ArrowUpToLine', onChoose: () => runMenu(this.host.view, 'table-insert-row-above') },
        { id: 'table-insert-row-below', label: 'Insert below', icon: 'ArrowDownToLine', onChoose: () => runMenu(this.host.view, 'table-insert-row-below') },
        { id: 'table-delete-row', label: 'Delete row', icon: 'Trash2', onChoose: () => runMenu(this.host.view, 'table-delete-row') },
      ],
    });
    this.toolbar.register({ id: 'rows-menu', node: rowsDropdown.root, pinned: true });

    const colsDropdown = new BubbleDropdown({
      label: 'Columns',
      ariaLabel: 'Column actions',
      triggerIcon: 'Columns3',
      pinned: true,
      ownerDocument: this.doc,
      items: [
        { id: 'table-insert-column-left', label: 'Insert left', icon: 'ArrowLeftToLine', onChoose: () => runMenu(this.host.view, 'table-insert-column-left') },
        { id: 'table-insert-column-right', label: 'Insert right', icon: 'ArrowRightToLine', onChoose: () => runMenu(this.host.view, 'table-insert-column-right') },
        { id: 'table-delete-column', label: 'Delete column', icon: 'Trash2', onChoose: () => runMenu(this.host.view, 'table-delete-column') },
      ],
    });
    this.toolbar.register({ id: 'cols-menu', node: colsDropdown.root, pinned: true });

    this.toolbar.divider('div-extra', true);

    const headerRow = bubbleButton(this.doc, { label: 'Header row', icon: 'Table', title: 'Header row' });
    headerRow.addEventListener('click', () => runMenu(this.host.view, 'table-header-row'));
    this.toolbar.register({ id: 'header-row', node: headerRow, overflowFirst: true });

    const sortAsc = bubbleButton(this.doc, { label: 'Sort ascending', icon: 'ArrowUpNarrowWide', title: 'Sort ascending' });
    sortAsc.addEventListener('click', () => runMenu(this.host.view, 'table-sort-ascending'));
    this.toolbar.register({ id: 'sort-asc', node: sortAsc, overflowFirst: true });

    const sortDesc = bubbleButton(this.doc, { label: 'Sort descending', icon: 'ArrowDownWideNarrow', title: 'Sort descending' });
    sortDesc.addEventListener('click', () => runMenu(this.host.view, 'table-sort-descending'));
    this.toolbar.register({ id: 'sort-desc', node: sortDesc, overflowFirst: true });

    const deleteBtn = bubbleButton(this.doc, { label: 'Delete table', icon: 'Trash2', title: 'Delete table' });
    deleteBtn.addEventListener('click', () => deleteTableBlock(this.host));
    this.toolbar.register({ id: 'delete-table', node: deleteBtn, overflowFirst: true });
  }

  syncFromEditorState(_state: EditorState): void {
    // Table-specific tools only; universal formatting lives in the static top toolbar.
  }

  destroy(): void {
    this.unregisterPortal?.();
    this.unregisterPortal = null;
    this.toolbar.destroy();
  }

  relayout(): void {
    this.syncFromEditorState(this.host.view.state);
    if (globalToolbarEnabled(this.doc)) {
      presentFloatingBlockBubble(this.toolbar, this.host.dom);
      return;
    }
    this.toolbar.bindHost(this.host.dom);
    this.toolbar.layout();
    const column = this.host.dom.closest('.page-sheet, .pageless-sheet');
    this.toolbar.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
  }
}