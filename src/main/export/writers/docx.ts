import type { DocumentMessage, ExportAssets } from '../../../shared/ipc/types.js';
import { exportWordDocument } from '../word/index.js';
import type { ExportTarget, ExportWriter, ExportWriterResult } from './types.js';

export const docxExportWriter: ExportWriter = {
  async write(document: DocumentMessage, assets: ExportAssets, _target: ExportTarget): Promise<ExportWriterResult> {
    const result = await exportWordDocument(document, assets);
    return {
      bytes: result.bytes,
      formulasAsImages: result.formulasAsImages,
    };
  },
};