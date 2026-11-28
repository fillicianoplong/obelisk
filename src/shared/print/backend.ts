import type { DocumentMessage, ExportAssets } from '../ipc/types.js';

export type PdfRenderBackend = (
  document: DocumentMessage,
  assets: ExportAssets,
) => Promise<Uint8Array>;

let pdfBackend: PdfRenderBackend | null = null;

export function registerPdfRenderBackend(backend: PdfRenderBackend): void {
  pdfBackend = backend;
}

export function pdfRenderBackend(): PdfRenderBackend | null {
  return pdfBackend;
}