import { HEADER_OFFSET_IN } from '../schema/limits.js';
import { CSS_PX_PER_INCH } from './pagination.js';

export const PRINT_FONT_SIZE_PT = 12;
export const PRINT_LINE_HEIGHT_PX = Math.round((PRINT_FONT_SIZE_PT * CSS_PX_PER_INCH) / 72 * 1.5);
/**
 * Per-row body height for page-count simulation (line box + borders/padding).
 * Slightly under measured editor/print rows (~28–33px) so trailing text fits the last page.
 */
export const PRINT_TABLE_ROW_HEIGHT_PX = 26;
/** Each additional line inside a multiline table cell (beyond the first). */
export const PRINT_TABLE_CELL_EXTRA_LINE_PX = 16;
/** Block margin once per table in paginate simulation, not per row. */
export const PRINT_TABLE_BLOCK_MARGIN_PX = 8;
export const PRINT_HEADER_BAND_PX = Math.round(HEADER_OFFSET_IN * CSS_PX_PER_INCH);
export const PRINT_FOOTER_BAND_PX = Math.round(HEADER_OFFSET_IN * CSS_PX_PER_INCH);

export const ATOMIC_BLOCK_TYPES = new Set([
  'table',
  'list',
  'image',
  'diagram',
  'drawing',
  'signature',
  'formula',
  'equation',
  'divider',
  'code',
  'pageBreak',
]);

/** Body flow height between page margins (matches the editor pages view). */
export function printBodyTextAreaHeight(
  pageHeight: number,
  marginTop: number,
  marginBottom: number,
): number {
  return Math.max(PRINT_LINE_HEIGHT_PX, pageHeight - marginTop - marginBottom);
}