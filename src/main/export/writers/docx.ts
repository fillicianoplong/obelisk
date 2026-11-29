import type { DocumentMessage, ExportAssets } from '../../../shared/ipc/types.js';
import type { ExportWriter, ExportWriterResult } from './types.js';

// OBL-67 adds the real Word exporter behind this registration point.
const PLACEHOLDER = 'Obelisk Word export placeholder';

export const docxExportWriter: ExportWriter = {
  write(_document: DocumentMessage, assets: ExportAssets): ExportWriterResult {
    let body = PLACEHOLDER;
    if (assets.flattenedImagePngs.length > 0) {
      body += `\nflattened-images:${assets.flattenedImagePngs.length}`;
    }
    return {
      bytes: new TextEncoder().encode(body),
      formulasAsImages: false,
    };
  },
};