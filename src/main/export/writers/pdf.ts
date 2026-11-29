import type { DocumentMessage, ExportAssets } from '../../../shared/ipc/types.js';
import type { ExportWriter, ExportWriterResult } from './types.js';

const PLACEHOLDER = '%PDF-1.4\n% Obelisk export placeholder\n%%EOF\n';

export const pdfExportWriter: ExportWriter = {
  write(_document: DocumentMessage, assets: ExportAssets): ExportWriterResult {
    let body = PLACEHOLDER;
    if (assets.flattenedImagePngs.length > 0) {
      body += `% flattened-images:${assets.flattenedImagePngs.length}\n`;
    }
    return {
      bytes: new TextEncoder().encode(body),
      formulasAsImages: false,
    };
  },
};