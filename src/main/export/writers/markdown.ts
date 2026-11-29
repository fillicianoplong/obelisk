import type { DocumentMessage, ExportAssets } from '../../../shared/ipc/types.js';
import type { ExportWriter, ExportWriterResult } from './types.js';

// OBL-69 adds the real Markdown exporter behind this registration point.
const PLACEHOLDER = '# Obelisk Markdown export placeholder\n';

export const markdownExportWriter: ExportWriter = {
  write(_document: DocumentMessage, assets: ExportAssets): ExportWriterResult {
    let body = PLACEHOLDER;
    if (assets.flattenedImagePngs.length > 0) {
      body += `flattened-images:${assets.flattenedImagePngs.length}\n`;
    }
    return {
      bytes: new TextEncoder().encode(body),
      formulasAsImages: false,
    };
  },
};