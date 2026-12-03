import {
  BorderStyle,
  PageBreak,
  ShadingType,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  type FileChild,
} from 'docx';
import type { JsonObject } from '../../../../shared/ipc/types.js';
import { LIST_LEVEL_MAX } from '../../../../shared/schema/limits.js';
import type { TableCell as SchemaTableCell } from '../../../../shared/schema/types.js';
import { evaluateTable } from '../../../../shared/table/math/index.js';
import type { WordExportContext } from '../context.js';
import { BODY_SIZE_HALF_PT, INDENT_STEP_TWIPS, SYMBOL_FONT, TABLE_BORDER, TWIPS_PER_INCH } from '../constants.js';
import { bodyInlineChildren } from '../inline.js';
import { columnWidthsTwips, paragraphOptions } from '../paragraph-style.js';
import { spaceAfterOnly, textLineSpacing } from '../spacing.js';
import { sanitizeWordText } from '../text.js';
import { rasterizeDrawingBlock } from '../../rasterize-drawing.js';
import { DEFAULT_DRAWING_WIDTH } from '../../../../shared/drawing/pad-size.js';
import { CSS_PX_PER_INCH } from '../../../../shared/print/pagination.js';
import { rasterBytesForImageBlock } from '../context.js';
import { headingBlockFields } from '../heading.js';
import { mapFormulaBlock } from './formula.js';
import { mapImageBlock, mapRasterParagraph } from './image.js';
import { mapCodeBlock } from './code.js';

const NIL_BORDER = { style: BorderStyle.NIL, size: 0, color: 'auto' } as const;
const NO_BORDERS = {
  top: NIL_BORDER,
  bottom: NIL_BORDER,
  left: NIL_BORDER,
  right: NIL_BORDER,
  insideHorizontal: NIL_BORDER,
  insideVertical: NIL_BORDER,
};

const CELL_BORDERS = {
  top: TABLE_BORDER,
  bottom: TABLE_BORDER,
  left: TABLE_BORDER,
  right: TABLE_BORDER,
};

export function mapParagraphBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  return [new Paragraph({
    ...paragraphOptions(block),
    children: bodyInlineChildren(block.content, context),
  })];
}

export function mapHeadingBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  return [new Paragraph({
    ...headingBlockFields(block),
    children: bodyInlineChildren(block.content, context, { inheritStyle: true, headingBold: true }),
  })];
}

export function mapQuoteBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  return [new Paragraph({
    style: 'Quote',
    children: bodyInlineChildren(block.content, context),
  })];
}

export { mapCodeBlock } from './code.js';

export function mapDividerBlock(): FileChild[] {
  return [new Paragraph({
    thematicBreak: true,
    spacing: textLineSpacing(120, 0),
    children: [],
  })];
}

export function mapPageBreakBlock(): FileChild[] {
  return [new Paragraph({ children: [new PageBreak()] })];
}

function listReference(style: string): { reference: string; level: number } {
  if (style === 'numbered') {
    return { reference: 'obelisk-numbers', level: 0 };
  }
  return { reference: 'obelisk-bullets', level: 0 };
}

export function mapListBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const style = typeof block.style === 'string' ? block.style : 'bulleted';
  const items = Array.isArray(block.items) ? block.items : [];
  const out: FileChild[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      continue;
    }
    const row = item as JsonObject;
    const level = typeof row.level === 'number' ? Math.max(0, Math.min(LIST_LEVEL_MAX, Math.trunc(row.level))) : 0;
    if (style === 'checklist') {
      const checked = row.checked === true;
      const mark = checked ? '\u2612' : '\u2610';
      out.push(new Paragraph({
        spacing: textLineSpacing(0, 160),
        indent: { left: level * INDENT_STEP_TWIPS },
        children: [
          new TextRun({ text: mark, font: SYMBOL_FONT, size: BODY_SIZE_HALF_PT }),
          new TextRun({ text: ' ', size: BODY_SIZE_HALF_PT }),
          ...bodyInlineChildren(row.content, context),
        ],
      }));
      continue;
    }
    const numbering = listReference(style);
    out.push(new Paragraph({
      numbering: { reference: numbering.reference, level },
      spacing: textLineSpacing(0, 160),
      children: bodyInlineChildren(row.content, context),
    }));
  }
  return out;
}

const TABLE_CELL_MARGIN = { top: 80, bottom: 80, left: 120, right: 120 };
const TABLE_HEADER_FILL = 'EEF1F5';

function tableCellParagraph(text: string, bold = false): Paragraph {
  return new Paragraph({
    spacing: spaceAfterOnly(0),
    children: [new TextRun({ text: sanitizeWordText(text), bold })],
  });
}

function cellText(cell: SchemaTableCell, evaluated: string): string {
  if (cell.kind === 'formula') {
    return evaluated;
  }
  if (cell.kind === 'text') {
    const parts: string[] = [];
    for (const item of cell.content) {
      if (item.type === 'text' || item.type === 'link') {
        parts.push(item.text);
      }
    }
    return parts.join('');
  }
  return '';
}

export function mapTableBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const rows = Array.isArray(block.rows) ? block.rows : [];
  const schemaRows: SchemaTableCell[][] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null || Array.isArray(row) || !Array.isArray(row.cells)) {
      continue;
    }
    schemaRows.push(row.cells as unknown as SchemaTableCell[]);
  }
  const evaluated = evaluateTable(schemaRows);
  const shares: number[] = Array.isArray(block.columnWidths)
    ? block.columnWidths.filter((value: unknown): value is number => typeof value === 'number')
    : [1];
  const widths = columnWidthsTwips(shares, context.textWidthTwips);
  const totalWidth = widths.reduce((sum, width) => sum + width, 0);
  const tableRows: TableRow[] = [];
  rows.forEach((rowValue: unknown, rowIndex: number) => {
    if (typeof rowValue !== 'object' || rowValue === null || Array.isArray(rowValue)) {
      return;
    }
    const row = rowValue as JsonObject & { cells?: unknown };
    const rowCells = Array.isArray(row.cells) ? row.cells : [];
    if (rowCells.length === 0) {
      return;
    }
    const cells: TableCell[] = [];
    rowCells.forEach((cell: unknown, colIndex: number) => {
      if (typeof cell !== 'object' || cell === null || Array.isArray(cell)) {
        return;
      }
      const cellRecord = cell as JsonObject & { kind?: unknown };
      if (typeof cellRecord.kind !== 'string') {
        return;
      }
      const schemaCell = cell as unknown as SchemaTableCell;
      const display = evaluated[rowIndex]?.[colIndex]?.display ?? cellText(schemaCell, '');
      const header = block.headerRow === true && rowIndex === 0;
      cells.push(new TableCell({
        width: { size: widths[colIndex] ?? Math.floor(totalWidth / Math.max(1, rowCells.length)), type: WidthType.DXA },
        margins: TABLE_CELL_MARGIN,
        borders: CELL_BORDERS,
        shading: header ? { type: ShadingType.CLEAR, fill: TABLE_HEADER_FILL } : undefined,
        children: [tableCellParagraph(display, header)],
      }));
    });
    tableRows.push(new TableRow({
      tableHeader: block.headerRow === true && rowIndex === 0,
      children: cells,
    }));
  });
  const trailingSpace = new Paragraph({
    spacing: spaceAfterOnly(),
    children: [],
  });
  return [new Table({
    width: { size: context.textWidthTwips, type: WidthType.DXA },
    columnWidths: widths,
    borders: {
      top: TABLE_BORDER,
      bottom: TABLE_BORDER,
      left: TABLE_BORDER,
      right: TABLE_BORDER,
      insideHorizontal: TABLE_BORDER,
      insideVertical: TABLE_BORDER,
    },
    rows: tableRows,
  }), trailingSpace];
}

export function mapColumnsBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const columns = Array.isArray(block.columns) ? block.columns : [];
  if (columns.length === 0) {
    return [];
  }
  const shares = columns.map((column: unknown) => {
    if (typeof column === 'object' && column !== null && !Array.isArray(column)) {
      const record = column as JsonObject;
      if (typeof record.share === 'number') {
        return record.share;
      }
    }
    return 1;
  });
  const widths = columnWidthsTwips(shares, context.textWidthTwips);
  const cells: TableCell[] = [];
  for (const column of columns) {
    if (typeof column !== 'object' || column === null || Array.isArray(column)) {
      continue;
    }
    const col = column as JsonObject;
    const blocks = Array.isArray(col.blocks) ? col.blocks : [];
    const paragraphs: Paragraph[] = [];
    for (const nested of blocks) {
      if (typeof nested === 'object' && nested !== null && !Array.isArray(nested)) {
        for (const child of mapNestedBlock(nested as JsonObject, context)) {
          if (child instanceof Paragraph) {
            paragraphs.push(child);
          }
        }
      }
    }
    if (paragraphs.length === 0) {
      paragraphs.push(new Paragraph({ children: [] }));
    }
    cells.push(new TableCell({
      width: { size: widths[cells.length] ?? widths[0], type: WidthType.DXA },
      borders: NO_BORDERS,
      children: paragraphs,
    }));
  }
  return [new Table({
    width: { size: context.textWidthTwips, type: WidthType.DXA },
    columnWidths: widths,
    borders: NO_BORDERS,
    rows: [new TableRow({ children: cells })],
  })];
}

function rasterPngFromAssets(context: WordExportContext, block: JsonObject): Buffer | null {
  return rasterBytesForImageBlock(context, block);
}

export function mapCanvasBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const description = 'Graphics';
  const data = rasterPngFromAssets(context, block);
  if (data === null || data.length === 0) {
    return [new Paragraph({ children: [new TextRun({ text: description })] })];
  }
  const widthPx = typeof block.width === 'number' && block.width > 0 ? block.width : DEFAULT_DRAWING_WIDTH;
  const widthIn = Math.min(6.5, Math.max(1, widthPx / CSS_PX_PER_INCH));
  return mapRasterParagraph(data, widthIn, description, paragraphOptions(block));
}

export function mapDrawingBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const description = 'Drawing';
  const data = rasterPngFromAssets(context, block);
  if (data === null || data.length === 0) {
    return [new Paragraph({ children: [new TextRun({ text: description })] })];
  }
  const widthPx = typeof block.width === 'number' && block.width > 0 ? block.width : DEFAULT_DRAWING_WIDTH;
  const widthIn = Math.min(6.5, Math.max(1, widthPx / CSS_PX_PER_INCH));
  return mapRasterParagraph(data, widthIn, description, paragraphOptions(block));
}

function signatureWidthInches(block: JsonObject): number {
  if (typeof block.width === 'number' && block.width > 0) {
    return block.width;
  }
  return 2;
}

export function mapSignatureBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const opts = paragraphOptions(block);
  const blank = block.blank === true;
  const widthIn = signatureWidthInches(block);
  const widthTwips = Math.round(widthIn * TWIPS_PER_INCH);
  const stack: Paragraph[] = [];
  if (!blank) {
    const data = rasterBytesForImageBlock(context, block);
    if (data !== null && data.length > 0) {
      const alt = Array.isArray(block.labels) && typeof block.labels[0] === 'string'
        ? block.labels[0]
        : 'Signature';
      for (const paragraph of mapRasterParagraph(data, widthIn, sanitizeWordText(alt), opts)) {
        if (paragraph instanceof Paragraph) {
          stack.push(paragraph);
        }
      }
    }
  }
  if (!blank && block.line !== false) {
    stack.push(new Paragraph({
      alignment: opts.alignment,
      spacing: textLineSpacing(40, 0),
      border: {
        bottom: {
          style: BorderStyle.SINGLE,
          size: 6,
          color: '000000',
          space: 1,
        },
      },
      children: [],
    }));
  }
  const labels = Array.isArray(block.labels) ? block.labels : [];
  for (const entry of labels) {
    if (typeof entry !== 'string') {
      continue;
    }
    const text = sanitizeWordText(entry);
    if (text.length < 1) {
      continue;
    }
    stack.push(new Paragraph({
      alignment: opts.alignment,
      spacing: textLineSpacing(0, 40),
      children: [new TextRun({ text, size: BODY_SIZE_HALF_PT })],
    }));
  }
  if (stack.length === 0) {
    return [new Paragraph({ children: [new TextRun({ text: 'Signature' })] })];
  }
  return [new Table({
    width: { size: widthTwips, type: WidthType.DXA },
    alignment: opts.alignment,
    borders: NO_BORDERS,
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: widthTwips, type: WidthType.DXA },
            borders: NO_BORDERS,
            children: stack,
          }),
        ],
      }),
    ],
  })];
}

export function mapDiagramBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const description = 'Diagram';
  let data = rasterBytesForImageBlock(context, block);
  if (data === null || data.length === 0) {
    data = rasterizeDrawingBlock(block);
  }
  if (data === null || data.length === 0) {
    return [new Paragraph({ children: [new TextRun({ text: description })] })];
  }
  return mapRasterParagraph(data, 4, description, paragraphOptions(block));
}

function mapNestedBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const type = block.type;
  if (type === 'paragraph') return mapParagraphBlock(block, context);
  if (type === 'heading') return mapHeadingBlock(block, context);
  if (type === 'list') return mapListBlock(block, context);
  if (type === 'quote') return mapQuoteBlock(block, context);
  if (type === 'code') return mapCodeBlock(block);
  if (type === 'divider') return mapDividerBlock();
  if (type === 'table') return mapTableBlock(block, context);
  if (type === 'formula') return mapFormulaBlock(block, context);
  if (type === 'image') return mapImageBlock(block, context);
  return [];
}

export { mapFormulaBlock, mapImageBlock };