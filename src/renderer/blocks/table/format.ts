import type { BodyInline, TableBlock, TableCell, TextCell, TextMarks } from '../../../shared/schema/types.js';
import type { ParagraphAlign } from '../../../shared/schema/paragraph-defaults.js';
import type { TableCellRange } from './selection.js';
import { cellPlainText, mergeRuns, textCellFromInlines } from './cell-text.js';

const TOGGLE_MARKS: readonly (keyof TextMarks)[] = [
  'bold',
  'italic',
  'underline',
  'strike',
  'code',
];

function isTextCell(cell: TableCell): cell is TextCell {
  return cell.kind === 'text';
}

function allRunsHaveMark(cell: TextCell, mark: keyof TextMarks): boolean {
  if (cell.content.length === 0) {
    return false;
  }
  return cell.content.every((run) => {
    if (run.type !== 'text') {
      return true;
    }
    return run.marks?.[mark] === true;
  });
}

function withMark(marks: TextMarks | undefined, mark: keyof TextMarks, enable: boolean): TextMarks | undefined {
  const next: TextMarks = { ...(marks ?? {}) };
  if (enable) {
    switch (mark) {
      case 'bold':
        next.bold = true;
        break;
      case 'italic':
        next.italic = true;
        break;
      case 'underline':
        next.underline = true;
        break;
      case 'strike':
        next.strike = true;
        break;
      case 'code':
        next.code = true;
        break;
      default:
        break;
    }
  } else {
    delete next[mark];
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function applyMarkToTextCell(cell: TextCell, mark: keyof TextMarks, enable: boolean): TextCell {
  if (cell.content.length === 0) {
    if (!enable) {
      return cell;
    }
    return { kind: 'text', content: [{ type: 'text', text: '', marks: withMark(undefined, mark, true) }] };
  }
  return {
    kind: 'text',
    content: cell.content.map((run) => {
      if (run.type !== 'text') {
        return run;
      }
      return { ...run, marks: withMark(run.marks, mark, enable) };
    }),
  };
}

function clearMarksOnTextCell(cell: TextCell): TextCell {
  return {
    kind: 'text',
    content: cell.content.map((run) => {
      if (run.type !== 'text') {
        return run;
      }
      return { type: 'text', text: run.text };
    }),
  };
}

export function toggleMarkOnRange(
  table: TableBlock,
  range: TableCellRange,
  mark: keyof TextMarks,
): TableBlock {
  const next = structuredClone(table) as TableBlock;
  const targets: TextCell[] = [];
  for (let row = range.top; row <= range.bottom; row += 1) {
    for (let col = range.left; col <= range.right; col += 1) {
      const cell = next.rows[row]?.cells[col];
      if (cell !== undefined && isTextCell(cell)) {
        targets.push(cell);
      }
    }
  }
  const enable = targets.length === 0 || targets.some((cell) => !allRunsHaveMark(cell, mark));
  for (let row = range.top; row <= range.bottom; row += 1) {
    for (let col = range.left; col <= range.right; col += 1) {
      const cell = next.rows[row]?.cells[col];
      if (cell === undefined || !isTextCell(cell)) {
        continue;
      }
      next.rows[row]!.cells[col] = applyMarkToTextCell(cell, mark, enable);
    }
  }
  return next;
}

export function clearFormattingOnRange(table: TableBlock, range: TableCellRange): TableBlock {
  const next = structuredClone(table) as TableBlock;
  for (let row = range.top; row <= range.bottom; row += 1) {
    for (let col = range.left; col <= range.right; col += 1) {
      const cell = next.rows[row]?.cells[col];
      if (cell !== undefined && isTextCell(cell)) {
        next.rows[row]!.cells[col] = clearMarksOnTextCell(cell);
      }
    }
  }
  return next;
}

export function formatToggleMarkId(mark: keyof TextMarks): string | null {
  switch (mark) {
    case 'bold':
      return 'format-bold';
    case 'italic':
      return 'format-italic';
    case 'underline':
      return 'format-underline';
    case 'strike':
      return 'format-strikethrough';
    case 'code':
      return 'format-code';
    default:
      return null;
  }
}

export function formatMarkFromMenuId(menuId: string): keyof TextMarks | null {
  const map: Record<string, keyof TextMarks> = {
    'format-bold': 'bold',
    'format-italic': 'italic',
    'format-underline': 'underline',
    'format-strikethrough': 'strike',
    'format-code': 'code',
  };
  return map[menuId] ?? null;
}

function mapTextCellsInRange(
  table: TableBlock,
  range: TableCellRange,
  fn: (cell: TextCell) => TextCell,
): TableBlock {
  const next = structuredClone(table) as TableBlock;
  for (let row = range.top; row <= range.bottom; row += 1) {
    for (let col = range.left; col <= range.right; col += 1) {
      const cell = next.rows[row]?.cells[col];
      if (cell !== undefined && isTextCell(cell)) {
        next.rows[row]!.cells[col] = fn(cell);
      }
    }
  }
  return next;
}

function applyRunMarks(cell: TextCell, patch: (marks: TextMarks | undefined) => TextMarks | undefined): TextCell {
  return {
    ...cell,
    content: cell.content.map((run) => {
      if (run.type !== 'text') {
        return run;
      }
      const marks = patch(run.marks);
      return marks === undefined ? { type: 'text', text: run.text } : { type: 'text', text: run.text, marks };
    }),
  };
}

export function setFontFamilyOnRange(table: TableBlock, range: TableCellRange, family: string): TableBlock {
  return mapTextCellsInRange(table, range, (cell) => applyRunMarks(cell, (marks) => {
    const next: TextMarks = { ...(marks ?? {}), font: family };
    return next;
  }));
}

export function setFontSizeOnRange(table: TableBlock, range: TableCellRange, pt: TextMarks['size']): TableBlock {
  return mapTextCellsInRange(table, range, (cell) => applyRunMarks(cell, (marks) => {
    const next: TextMarks = { ...(marks ?? {}), size: pt };
    return next;
  }));
}

export function setTextColorOnRange(table: TableBlock, range: TableCellRange, color: string): TableBlock {
  return mapTextCellsInRange(table, range, (cell) => applyRunMarks(cell, (marks) => {
    const next: TextMarks = { ...(marks ?? {}), color };
    return next;
  }));
}

export function setHighlightOnRange(table: TableBlock, range: TableCellRange, color: string): TableBlock {
  return mapTextCellsInRange(table, range, (cell) => applyRunMarks(cell, (marks) => {
    const next: TextMarks = { ...(marks ?? {}), highlight: color };
    return next;
  }));
}

export function setAlignOnRange(table: TableBlock, range: TableCellRange, align: ParagraphAlign): TableBlock {
  return mapTextCellsInRange(table, range, (cell) => ({ ...cell, align }));
}

export function setCellInlines(
  table: TableBlock,
  row: number,
  col: number,
  inlines: BodyInline[],
): TableBlock | null {
  if (row < 0 || col < 0 || row >= table.rows.length) {
    return null;
  }
  const rowData = table.rows[row];
  if (!rowData || col >= rowData.cells.length) {
    return null;
  }
  const next = structuredClone(table) as TableBlock;
  const merged = mergeRuns(inlines);
  const plain = cellPlainText(textCellFromInlines(merged));
  if (plain.startsWith('=')) {
    next.rows[row]!.cells[col] = { kind: 'formula', source: plain };
  } else {
    next.rows[row]!.cells[col] = textCellFromInlines(merged);
  }
  return next;
}

export { TOGGLE_MARKS as TABLE_TOGGLE_MARKS };