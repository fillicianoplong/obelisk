import type { DocumentMessage, ExportAssets } from '../../../shared/ipc/types.js';
import { preloadObkImages, resolveImageFromMap } from '../obk-images.js';
import { exportWordDocument } from '../word/index.js';
import type { ExportTarget, ExportWriter, ExportWriterResult } from './types.js';

export const docxExportWriter: ExportWriter = {
  async write(document: DocumentMessage, assets: ExportAssets, target: ExportTarget): Promise<ExportWriterResult> {
    let resolveImage: ((sha256: string) => Buffer | null) | undefined;
    if (typeof target.sourceObkPath === 'string' && target.sourceObkPath.length > 0) {
      const map = await preloadObkImages(target.sourceObkPath);
      if (map.size > 0) {
        resolveImage = resolveImageFromMap(map);
      }
    }
    const result = await exportWordDocument(document, assets, { resolveImage });
    return {
      bytes: result.bytes,
      formulasAsImages: result.formulasAsImages,
    };
  },
};