import type { DocumentMessage, ExportAssets, JsonObject } from '../../../shared/ipc/types.js';
import {
  orderedAssetSlots,
  rasterBase64ForImageBlock,
  type OrderedAssetSlots,
} from '../../../shared/print/assets.js';
import type { PageTwips } from './layout.js';
import { contentWidthTwips, pageTwipsFromDocument } from './layout.js';
import { rasterizeDrawingBlock } from '../rasterize-drawing.js';

export interface WordExportContext {
  assets: ExportAssets;
  assetSlots: OrderedAssetSlots;
  page: PageTwips;
  textWidthTwips: number;
  convertEquations: boolean;
  formulaIndex: number;
  formulasAsImages: boolean;
  resolveImage: (sha256: string) => Buffer | null;
}

export function createWordExportContext(
  document: DocumentMessage,
  assets: ExportAssets,
  options: {
    convertEquations?: boolean;
    resolveImage?: (sha256: string) => Buffer | null;
  } = {},
): WordExportContext {
  const page = pageTwipsFromDocument(document.page);
  return {
    assets,
    assetSlots: orderedAssetSlots(document),
    page,
    textWidthTwips: contentWidthTwips(page),
    convertEquations: options.convertEquations !== false,
    formulaIndex: 0,
    formulasAsImages: false,
    resolveImage: options.resolveImage ?? (() => null),
  };
}

/** Raster bytes for an image-like block (by block id), not export order. */
export function rasterBytesForImageBlock(context: WordExportContext, block: JsonObject): Buffer | null {
  if (block.type === 'drawing') {
    const drawn = rasterizeDrawingBlock(block);
    if (drawn !== null && drawn.length > 0) {
      return drawn;
    }
  }
  if (block.type === 'canvas') {
    const encoded = rasterBase64ForImageBlock(block, context.assetSlots, context.assets);
    if (encoded !== null && encoded.length > 0) {
      return Buffer.from(encoded, 'base64');
    }
  }
  const encoded = rasterBase64ForImageBlock(block, context.assetSlots, context.assets);
  if (encoded !== null && encoded.length > 0) {
    return Buffer.from(encoded, 'base64');
  }
  if (block.type === 'image' && typeof block.sha256 === 'string') {
    return context.resolveImage(block.sha256);
  }
  if (block.type === 'signature' && typeof block.sha256 === 'string') {
    return context.resolveImage(block.sha256);
  }
  if (block.type === 'drawing') {
    return rasterizeDrawingBlock(block);
  }
  return null;
}
