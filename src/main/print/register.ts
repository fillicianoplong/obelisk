import { registerPdfRenderBackend } from '../../shared/print/backend.js';
import { printToPdfBytes } from './render.js';
import { ensurePrintWindow, printPreloadPath } from './window.js';

export function registerElectronPdfBackend(mainDir: string): void {
  registerPdfRenderBackend(async (document, assets) => {
    const window = ensurePrintWindow(printPreloadPath(mainDir));
    return printToPdfBytes(window.webContents, document, assets);
  });
}