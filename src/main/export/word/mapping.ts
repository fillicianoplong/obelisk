import type { FileChild } from 'docx';
import type { JsonObject } from '../../../shared/ipc/types.js';
import type { WordExportContext } from './context.js';
import {
  mapCodeBlock,
  mapColumnsBlock,
  mapDiagramBlock,
  mapCanvasBlock,
  mapDividerBlock,
  mapDrawingBlock,
  mapFormulaBlock,
  mapHeadingBlock,
  mapImageBlock,
  mapListBlock,
  mapPageBreakBlock,
  mapParagraphBlock,
  mapQuoteBlock,
  mapSignatureBlock,
  mapTableBlock,
} from './blocks/core.js';

export type WordBlockMapper = (block: JsonObject, context: WordExportContext) => FileChild[];

export const WORD_BLOCK_MAPPERS: Record<string, WordBlockMapper> = {
  paragraph: mapParagraphBlock,
  heading: mapHeadingBlock,
  list: mapListBlock,
  quote: mapQuoteBlock,
  code: mapCodeBlock,
  divider: mapDividerBlock,
  pageBreak: mapPageBreakBlock,
  table: mapTableBlock,
  image: mapImageBlock,
  formula: mapFormulaBlock,
  columns: mapColumnsBlock,
  drawing: mapDrawingBlock,
  signature: mapSignatureBlock,
  diagram: mapDiagramBlock,
  canvas: mapCanvasBlock,
};

export function mapBlock(block: JsonObject, context: WordExportContext): FileChild[] {
  const type = block.type;
  if (typeof type !== 'string') {
    return [];
  }
  const mapper = WORD_BLOCK_MAPPERS[type];
  if (mapper === undefined) {
    return [];
  }
  return mapper(block, context);
}