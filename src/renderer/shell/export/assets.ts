import type { DocumentMessage, ExportAssets } from '../../../shared/ipc/types.js';
import type { ImageBlock } from '../../../shared/schema/types.js';
import { bytesToBase64, flattenImageWithDrawing } from '../../../shared/drawing/flatten.js';
import { activeImageStore } from '../../blocks/image/assets.js';

const MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

function blankExportAssets(): ExportAssets {
  return { mathml: [], formulaPngs: [], firstFramePngs: [], flattenedImagePngs: [] };
}

export function emptyExportAssets(): ExportAssets {
  return blankExportAssets();
}

export async function buildExportAssets(
  document: DocumentMessage,
  rootDoc: Document,
): Promise<ExportAssets> {
  const assets = blankExportAssets();
  for (const block of document.blocks) {
    if (block.type !== 'image') {
      continue;
    }
    const image = block as unknown as ImageBlock;
    if (image.drawing === undefined || image.drawing.strokes.length === 0) {
      continue;
    }
    const stored = activeImageStore().get(image.sha256);
    if (stored === undefined) {
      continue;
    }
    const mime = MIME[stored.type] ?? 'image/png';
    const flattened = await flattenImageWithDrawing(rootDoc, stored.bytes, mime, image.drawing);
    if (flattened !== null) {
      assets.flattenedImagePngs.push(bytesToBase64(flattened));
    }
  }
  return assets;
}