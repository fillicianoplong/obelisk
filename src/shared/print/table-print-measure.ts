import type { JsonObject } from '../ipc/types.js';
import {
  PRINT_TABLE_BLOCK_MARGIN_PX,
  PRINT_TABLE_CELL_EXTRA_LINE_PX,
  PRINT_TABLE_ROW_HEIGHT_PX,
} from './constants.js';

function isRecord(value: unknown): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Line count inside a text table cell (hard breaks as \\n in runs). */
export function textCellLineCount(content: unknown): number {
  if (!Array.isArray(content)) {
    return 1;
  }
  let lines = 0;
  for (const run of content) {
    if (!isRecord(run)) {
      continue;
    }
    if (run.type === 'text' && typeof run.text === 'string') {
      lines += Math.max(1, run.text.split('\n').length);
      continue;
    }
    lines += 1;
  }
  return Math.max(1, lines);
}

export function estimateTableRowHeightPx(row: JsonObject): number {
  const cells = Array.isArray(row.cells) ? row.cells : [];
  let maxLines = 1;
  for (const cell of cells) {
    if (isRecord(cell) && cell.kind === 'text') {
      maxLines = Math.max(maxLines, textCellLineCount(cell.content));
    }
  }
  if (maxLines <= 1) {
    return PRINT_TABLE_ROW_HEIGHT_PX;
  }
  const extraLines = maxLines - 1;
  return PRINT_TABLE_ROW_HEIGHT_PX + extraLines * PRINT_TABLE_CELL_EXTRA_LINE_PX;
}

export function estimateTableBlockHeightPx(block: JsonObject): number {
  const rows = Array.isArray(block.rows) ? block.rows : [];
  if (rows.length === 0) {
    return PRINT_TABLE_BLOCK_MARGIN_PX;
  }
  let total = PRINT_TABLE_BLOCK_MARGIN_PX;
  for (const row of rows) {
    if (isRecord(row)) {
      total += estimateTableRowHeightPx(row);
    }
  }
  return total;
}