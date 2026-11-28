import type { DocumentMessage, ExportAssets } from '../../../shared/ipc/types.js';
import type { PageTwips } from './layout.js';
import { contentWidthTwips, pageTwipsFromDocument } from './layout.js';

export interface WordExportContext {
  assets: ExportAssets;
  page: PageTwips;
  textWidthTwips: number;
  convertEquations: boolean;
  formulaIndex: number;
  frameIndex: number;
  imageIndex: number;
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
    page,
    textWidthTwips: contentWidthTwips(page),
    convertEquations: options.convertEquations !== false,
    formulaIndex: 0,
    frameIndex: 0,
    imageIndex: 0,
    formulasAsImages: false,
    resolveImage: options.resolveImage ?? (() => null),
  };
}

export function takeFirstFramePng(context: WordExportContext): Buffer | null {
  const entry = context.assets.firstFramePngs[context.frameIndex];
  context.frameIndex += 1;
  if (typeof entry !== 'string' || entry.length === 0) {
    return null;
  }
  return Buffer.from(entry, 'base64');
}

/** Raster for the next image block: packaged PNG, then first-frame. */
export function takeImagePng(context: WordExportContext): Buffer | null {
  const index = context.imageIndex;
  context.imageIndex += 1;
  const packaged = context.assets.imagePngs[index];
  if (typeof packaged === 'string' && packaged.length > 0) {
    return Buffer.from(packaged, 'base64');
  }
  const frame = context.assets.firstFramePngs[context.frameIndex];
  if (typeof frame === 'string' && frame.length > 0) {
    context.frameIndex += 1;
    return Buffer.from(frame, 'base64');
  }
  return null;
}