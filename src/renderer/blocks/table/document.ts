import type { JsonObject, JsonValue } from '../../../shared/ipc/types.js';
import type { TableBlock, TableCell, TableRow } from '../../../shared/schema/types.js';
import { parsePayload, stringifyPayload } from '../structured/payload.js';

const TEXT_AREA_IN = 6.5;

export function columnWidthsForCount(count: number): number[] {
  const each = Math.round((TEXT_AREA_IN / count) * 1000) / 1000;
  const width = each > 0 && each <= 11 ? each : 1;
  return Array.from({ length: count }, () => width);
}

function blankCell(): TableCell {
  return { kind: 'text', content: [] };
}

function blankRow(columns: number): TableRow {
  return { cells: Array.from({ length: columns }, blankCell) };
}

/** Default insert: 3 columns × 4 rows with a header row (FR-45). */
export function defaultTableBody(): Omit<TableBlock, 'id' | 'type'> {
  const columns = 3;
  const rowCount = 4;
  return {
    headerRow: true,
    columnWidths: columnWidthsForCount(columns),
    rows: Array.from({ length: rowCount }, () => blankRow(columns)),
  };
}

function stripEmptyInlineRuns(content: unknown): JsonValue[] {
  if (!Array.isArray(content)) {
    return [];
  }
  return content.filter((run) => {
    if (typeof run !== 'object' || run === null || Array.isArray(run)) {
      return false;
    }
    const type = (run as { type?: string }).type;
    if (type === 'text' || type === 'link') {
      return String((run as { text?: string }).text ?? '').length > 0;
    }
    return true;
  });
}

function sanitizeTableRows(rows: unknown): JsonValue[] {
  if (!Array.isArray(rows)) {
    return [];
  }
  return rows.map((row) => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) {
      return row;
    }
    const cells = (row as { cells?: unknown }).cells;
    if (!Array.isArray(cells)) {
      return row;
    }
    const nextCells = cells.map((cell) => {
      if (typeof cell !== 'object' || cell === null || Array.isArray(cell)) {
        return cell;
      }
      const kind = (cell as { kind?: string }).kind;
      if (kind === 'formula') {
        const source = String((cell as { source?: unknown }).source ?? '').trim();
        if (source.length === 0) {
          return { kind: 'text', content: [] };
        }
        return { kind: 'formula', source };
      }
      if (kind !== 'text') {
        return cell;
      }
      const content = stripEmptyInlineRuns((cell as { content?: unknown }).content);
      return { ...cell, content };
    });
    return { ...row, cells: nextCells } as JsonValue;
  });
}

export function tablePayloadFromBlock(block: JsonObject): JsonObject {
  return {
    headerRow: block.headerRow === true,
    columnWidths: Array.isArray(block.columnWidths) ? block.columnWidths : [],
    rows: sanitizeTableRows(block.rows),
  };
}

export function tableBlockFromPayload(blockId: string, payload: JsonObject): TableBlock {
  return {
    type: 'table',
    id: blockId,
    headerRow: payload.headerRow === true,
    columnWidths: Array.isArray(payload.columnWidths)
      ? payload.columnWidths.filter((value): value is number => typeof value === 'number')
      : [],
    rows: Array.isArray(payload.rows) ? payload.rows as unknown as TableRow[] : [],
  };
}

export function tablePayloadString(block: JsonObject): string {
  return stringifyPayload(tablePayloadFromBlock(block));
}

export function rowsAsGrid(rows: TableRow[]): TableCell[][] {
  return rows.map((row) => (Array.isArray(row.cells) ? row.cells.slice() : []));
}

export function gridToRows(grid: TableCell[][]): TableRow[] {
  return grid.map((cells) => ({ cells: cells.map((cell) => (
    cell.kind === 'formula'
      ? { kind: 'formula' as const, source: cell.source }
      : { kind: 'text' as const, content: cell.kind === 'text' ? cell.content.slice() : [] }
  )) }));
}

function inlineTextFromContent(content: unknown): string {
  if (!Array.isArray(content)) {
    return '';
  }
  let text = '';
  for (const part of content) {
    if (
      typeof part === 'object'
      && part !== null
      && !Array.isArray(part)
      && (part as { type?: string }).type === 'text'
      && typeof (part as { text?: string }).text === 'string'
    ) {
      text += (part as { text: string }).text;
    }
  }
  return text;
}

/** Plain text in table cells for status counts; formula sources are omitted. */
export function tableCountableText(table: TableBlock): string {
  const lines: string[] = [];
  for (const row of table.rows) {
    for (const cell of row.cells) {
      if (cell.kind === 'text') {
        const line = inlineTextFromContent(cell.content);
        if (line.length > 0) {
          lines.push(line);
        }
      }
    }
  }
  return lines.join('\n');
}

export function parseTablePayload(attrs: { payload?: unknown }): TableBlock | null {
  const payload = parsePayload(attrs.payload);
  if (payload === null) {
    return null;
  }
  const blockId = typeof (attrs as { blockId?: unknown }).blockId === 'string'
    ? (attrs as { blockId: string }).blockId
    : '';
  return tableBlockFromPayload(blockId, payload);
}