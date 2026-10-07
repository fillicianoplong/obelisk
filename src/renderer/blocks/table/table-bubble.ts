import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { NodeSelection } from 'prosemirror-state';
import { BUNDLED_FONT_FAMILIES } from '../../../shared/fonts/manifest.js';
import type { TextCell } from '../../../shared/schema/types.js';
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
} from '../../editor/format/reference.js';
import { deleteSelectedBlocksCommand } from '../../editor/block-move-commands.js';
import { blockStartPos } from './position.js';
import { BubbleDropdown } from '../bubble/bubble-dropdown.js';
import { registerPortaledBubble } from '../bubble/bubble-portal.js';
import { registerSharedTextFormatTools } from '../bubble/shared-text-format-tools.js';
import { BubbleToolbar, bubbleButton } from '../bubble/bubble-toolbar.js';
import { globalToolbarEnabled } from '../bubble/global-toolbar-dock.js';
import { parseTablePayload } from './document.js';
import { caretBlockIndex } from '../../editor/block-handle-plugin.js';
import { editorMenuCommand } from '../../editor/menu-commands.js';
import { tableFormatMenuCommand } from './format-commands.js';
import { tableMenuCommand } from './commands.js';
import { tableSelectionState } from './selection.js';

export interface TableBubbleHost {
  view: EditorView;
  blockIndex: () => number | null;
  dom: HTMLElement;
}

function runMenu(view: EditorView, menuId: string): void {
  tableMenuCommand(menuId)?.(view.state, view.dispatch.bind(view));
}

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

function runFormat(view: EditorView, menuId: string): void {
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

const FONT_MENU_BY_FAMILY: Record<string, string> = Object.fromEntries(
  BUNDLED_FONT_FAMILIES.map((row) => [row.family, row.menuId]),
);

export class TableBubble {
  readonly toolbar: BubbleToolbar;

  private readonly host: TableBubbleHost;

  private readonly doc: Document;

  private readonly fontSelect: HTMLSelectElement;

  private readonly sizeSelect: HTMLSelectElement;

  private unregisterPortal: (() => void) | null = null;

  constructor(host: TableBubbleHost) {
    this.host = host;
    this.doc = host.view.dom.ownerDocument;
    this.toolbar = new BubbleToolbar({
      ariaLabel: 'Table',
      ownerDocument: this.doc,
    });
    const built = this.build();
    this.fontSelect = built.fontSelect;
    this.sizeSelect = built.sizeSelect;
    host.dom.classList.add('block-bubble-host');
    host.dom.prepend(this.toolbar.root);
    this.toolbar.bindHost(host.dom);
    this.unregisterPortal = registerPortaledBubble({
      kind: 'table',
      host: host.dom,
      toolbar: this.toolbar,
      blockIndex: host.blockIndex,
      onShow: (view) => this.syncFromEditorState(view.state),
    });
  }

  private build(): { fontSelect: HTMLSelectElement; sizeSelect: HTMLSelectElement } {
    const { fontSelect, sizeSelect } = registerSharedTextFormatTools(
      this.toolbar,
      this.doc,
      (menuId) => runFormat(this.host.view, menuId),
      this.host.view,
    );

    this.toolbar.divider('div-structure', true);
    this.toolbar.section('table-section', 'Table');

    const rowsDropdown = new BubbleDropdown({
      label: 'Rows',
      ariaLabel: 'Row actions',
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
      pinned: true,
      ownerDocument: this.doc,
      items: [
        { id: 'table-insert-column-left', label: 'Insert left', icon: 'ArrowLeftToLine', onChoose: () => runMenu(this.host.view, 'table-insert-column-left') },
        { id: 'table-insert-column-right', label: 'Insert right', icon: 'ArrowRightToLine', onChoose: () => runMenu(this.host.view, 'table-insert-column-right') },
        { id: 'table-delete-column', label: 'Delete column', icon: 'Trash2', onChoose: () => runMenu(this.host.view, 'table-delete-column') },
      ],
    });
    this.toolbar.register({ id: 'cols-menu', node: colsDropdown.root, pinned: true });

    this.toolbar.divider('div-extra');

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
    return { fontSelect, sizeSelect };
  }

  syncFromEditorState(state: EditorState): void {
    const blockIndex = this.host.blockIndex();
    if (blockIndex === null) {
      return;
    }
    const { active } = tableSelectionState(state);
    if (active === null || active.blockIndex !== blockIndex) {
      return;
    }
    const node = state.doc.child(blockIndex);
    if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'table') {
      return;
    }
    const table = parseTablePayload(node.attrs);
    if (table === null) {
      return;
    }
    const raw = table.rows[active.row]?.cells[active.col];
    if (raw === undefined || raw.kind !== 'text') {
      return;
    }
    const cell = raw as TextCell;
    let fontMenu = FONT_MENU_BY_FAMILY[DEFAULT_FONT_FAMILY] ?? BUNDLED_FONT_FAMILIES[0]?.menuId ?? '';
    let sizePt: number = DEFAULT_FONT_SIZE;
    for (const run of cell.content) {
      if (run.type !== 'text') {
        continue;
      }
      const marks = run.marks;
      if (marks?.font !== undefined) {
        fontMenu = FONT_MENU_BY_FAMILY[marks.font] ?? fontMenu;
      }
      if (marks?.size !== undefined) {
        sizePt = marks.size;
      }
    }
    if (fontMenu.length > 0 && this.fontSelect.value !== fontMenu) {
      this.fontSelect.value = fontMenu;
    }
    const sizeValue = `format-size-${sizePt}`;
    if ([...this.sizeSelect.options].some((option) => option.value === sizeValue)) {
      this.sizeSelect.value = sizeValue;
    }
  }

  destroy(): void {
    this.unregisterPortal?.();
    this.unregisterPortal = null;
    this.toolbar.destroy();
  }

  relayout(): void {
    this.syncFromEditorState(this.host.view.state);
    if (globalToolbarEnabled(this.doc)) {
      const row = this.doc.querySelector('[data-global-toolbar-row]');
      if (row instanceof HTMLElement) {
        this.toolbar.bindHost(row);
      }
    } else {
      this.toolbar.bindHost(this.host.dom);
    }
    this.toolbar.layout();
    const column = this.host.dom.closest('.page-sheet, .pageless-sheet');
    this.toolbar.syncHorizontalClamp(column instanceof HTMLElement ? column : null);
  }
}