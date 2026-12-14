import type { EditorView } from 'prosemirror-view';
import type { FlowUnit, PageBox, PageLayout } from '../../editor/layout/paginate.js';
import { gapAfterUsed, textAreaHeight } from '../../editor/layout/paginate.js';

function pageBands(box: PageBox, pageCount: number, canvas: HTMLElement): { top: number; bottom: number }[] {
  const frames = canvas.querySelectorAll<HTMLElement>('.page-frame');
  const bands: { top: number; bottom: number }[] = [];
  const limit = Math.min(frames.length, pageCount);
  for (let index = 0; index < limit; index += 1) {
    const frame = frames[index];
    if (frame === undefined) {
      continue;
    }
    const rect = frame.getBoundingClientRect();
    bands.push({
      top: rect.top + box.marginTop,
      bottom: rect.top + box.marginTop + textAreaHeight(box),
    });
  }
  return bands;
}

function spacerHeightForBreak(used: number, box: PageBox): number {
  return gapAfterUsed(used, box);
}

function blockHasPageGapWidget(layout: PageLayout, blockPos: number): boolean {
  return layout.spacers.some(
    (spacer) => spacer.where === 'widget' && spacer.pos === blockPos && spacer.height >= 1,
  );
}

/** True when the editor has a table body that can split across pages. */
export function viewHasSplittableTable(view: EditorView): boolean {
  const tables = view.dom.querySelectorAll('.obelisk-table');
  for (const table of tables) {
    if (!(table instanceof HTMLElement)) {
      continue;
    }
    const rows = table.querySelectorAll('tr:not(.table-page-spacer-row)');
    if (rows.length > 1) {
      return true;
    }
  }
  return false;
}

/** Remove row spacers inserted on the previous layout pass. */
export function clearTablePageFlow(view: EditorView): void {
  view.dom.querySelectorAll('.table-page-spacer-row').forEach((row) => {
    row.remove();
  });
}

function tableRowUnits(units: readonly FlowUnit[], blockPos: number): { unit: FlowUnit; index: number }[] {
  const rows: { unit: FlowUnit; index: number }[] = [];
  units.forEach((unit, index) => {
    if (unit.kind === 'line' && unit.tableInternal === true && unit.blockPos === blockPos) {
      rows.push({ unit, index });
    }
  });
  rows.sort((left, right) => {
    const li = left.unit.tableRowIndex ?? 0;
    const ri = right.unit.tableRowIndex ?? 0;
    return li - ri;
  });
  return rows;
}

function usedOnPageBeforeUnit(
  units: readonly FlowUnit[],
  unitPage: readonly number[],
  targetIndex: number,
  page: number,
): number {
  let used = 0;
  for (let index = 0; index < targetIndex; index += 1) {
    const unit = units[index];
    if (unit === undefined || unit.kind !== 'line' || unitPage[index] !== page) {
      continue;
    }
    used += Math.max(0, unit.height);
  }
  return used;
}

function insertSpacerRow(
  body: HTMLElement,
  beforeRow: HTMLElement,
  height: number,
  doc: Document,
): void {
  if (height < 1) {
    return;
  }
  if (beforeRow.previousElementSibling?.classList.contains('table-page-spacer-row') === true) {
    return;
  }
  const spacer = doc.createElement('tr');
  spacer.className = 'table-page-spacer-row';
  spacer.setAttribute('contenteditable', 'false');
  spacer.setAttribute('aria-hidden', 'true');
  const cell = doc.createElement('td');
  const colCount = beforeRow.querySelectorAll('td, th').length;
  cell.colSpan = Math.max(1, colCount);
  cell.style.height = `${height}px`;
  cell.style.padding = '0';
  cell.style.border = '0';
  cell.style.margin = '0';
  spacer.append(cell);
  body.insertBefore(spacer, beforeRow);
}

/** Insert in-table spacers so body rows start on the page paginate assigned. */
export function applyTablePageFlow(
  view: EditorView,
  box: PageBox,
  layout: PageLayout,
  units: readonly FlowUnit[],
): void {
  clearTablePageFlow(view);
  const canvas = view.dom.closest<HTMLElement>('.page-canvas');
  const bands = canvas === null ? [] : pageBands(box, layout.pageCount, canvas);
  view.state.doc.forEach((node, offset) => {
    if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'table') {
      return;
    }
    const rows = tableRowUnits(units, offset);
    if (rows.length < 2) {
      return;
    }
    const dom = view.nodeDOM(offset);
    if (!(dom instanceof HTMLElement)) {
      return;
    }
    const table = dom.querySelector('.obelisk-table');
    if (!(table instanceof HTMLElement) || table.tagName !== 'TABLE') {
      return;
    }
    const tbody = table.querySelector('tbody');
    const body = tbody instanceof HTMLElement ? tbody : table;
    const trElements = [...body.querySelectorAll('tr')].filter(
      (row) => !row.classList.contains('table-page-spacer-row'),
    );
    const doc = view.dom.ownerDocument;
    const first = rows[0];
    const firstTr = trElements[0];
    if (first !== undefined && firstTr instanceof HTMLElement && firstTr.tagName === 'TR') {
      const firstPage = layout.unitPage[first.index] ?? 0;
      const band0 = bands[0];
      const rowTop = firstTr.getBoundingClientRect().top;
      const pastContent = band0 !== undefined && rowTop >= band0.bottom - 1;
      if (!blockHasPageGapWidget(layout, offset) && (firstPage > 0 || pastContent)) {
        let height: number;
        if (pastContent && firstPage === 0) {
          const nextBand = bands[1];
          height = nextBand === undefined ? 0 : Math.max(0, Math.ceil(nextBand.top - rowTop));
        } else {
          const pageBefore = firstPage > 0 ? firstPage - 1 : 0;
          const used = usedOnPageBeforeUnit(units, layout.unitPage, first.index, pageBefore);
          height = spacerHeightForBreak(used, box);
        }
        insertSpacerRow(body, firstTr, height, doc);
      }
    }
    for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
      const prev = rows[rowIndex - 1];
      const current = rows[rowIndex];
      if (prev === undefined || current === undefined) {
        continue;
      }
      const prevPage = layout.unitPage[prev.index] ?? 0;
      const nextPage = layout.unitPage[current.index] ?? 0;
      if (nextPage <= prevPage) {
        continue;
      }
      const targetRow = trElements[rowIndex];
      if (!(targetRow instanceof HTMLElement) || targetRow.tagName !== 'TR') {
        continue;
      }
      const used = usedOnPageBeforeUnit(units, layout.unitPage, current.index, prevPage);
      const height = spacerHeightForBreak(used, box);
      insertSpacerRow(body, targetRow, height, doc);
    }
  });
}