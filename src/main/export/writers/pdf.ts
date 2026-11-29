import type { DocumentMessage, ExportAssets } from '../../../shared/ipc/types.js';
import { enrichExportAssets } from '../enrich-assets.js';
import { pdfRenderBackend } from '../../../shared/print/backend.js';
import { buildPrintHtmlDocument } from '../../../shared/print/html-document.js';
import { writePdfFallback } from '../../../shared/print/pdf-fallback.js';
import type { ExportTarget, ExportWriter, ExportWriterResult } from './types.js';

export const pdfExportWriter: ExportWriter = {
  async write(document: DocumentMessage, assets: ExportAssets, _target: ExportTarget): Promise<ExportWriterResult> {
    const filled = enrichExportAssets(document, assets);
    const backend = pdfRenderBackend();
    if (backend !== null) {
      return {
        bytes: await backend(document, filled),
        formulasAsImages: formulaPngsUsed(document, filled),
      };
    }
    const built = buildPrintHtmlDocument(document, filled);
    return {
      bytes: writePdfFallback(built, 'Obelisk'),
      formulasAsImages: formulaPngsUsed(document, filled),
    };
  },
};

function formulaPngsUsed(_document: DocumentMessage, assets: ExportAssets): boolean {
  return assets.formulaPngs.some((item) => item.length > 0);
}