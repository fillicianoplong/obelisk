import { BrowserWindow, dialog } from 'electron';
import type { PrintRunRequest, PrintRunResult } from '../../shared/ipc/types.js';
import { ipcError } from '../../shared/ipc/errors.js';
import { ensurePrintWindow, printPreloadPath } from './window.js';
import { printToPdfBytes, renderPrintHtml } from './render.js';

export interface PrintServiceDeps {
  owner(): BrowserWindow | null;
  showPrintWindow?: (printWindow: BrowserWindow, parent: BrowserWindow | null) => void;
}

export interface PrintService {
  run(request: PrintRunRequest): Promise<PrintRunResult>;
  renderPdf: typeof printToPdfBytes;
}

export function createPrintService(deps: PrintServiceDeps): PrintService {
  function windowForJob(): BrowserWindow {
    const preload = printPreloadPath(__dirname);
    return ensurePrintWindow(preload);
  }

  return {
    renderPdf(webContents, document, assets) {
      return printToPdfBytes(webContents, document, assets);
    },
    async run(request): Promise<PrintRunResult> {
      const owner = deps.owner();
      const printWindow = windowForJob();
      if (owner !== null && !owner.isDestroyed()) {
        printWindow.setParentWindow(owner);
      }
      printWindow.hide();
      deps.showPrintWindow?.(printWindow, owner);
      try {
        await renderPrintHtml(printWindow.webContents, request.document, request.assets);
        const cancelled = await new Promise<boolean>((resolve) => {
          printWindow.webContents.print({
            silent: false,
            printBackground: true,
            deviceName: '',
            margins: { top: 0, bottom: 0, left: 0, right: 0 },
            pageSize: 'Letter',
          }, (success, failureReason) => {
            if (!success && failureReason === 'cancelled') {
              resolve(true);
              return;
            }
            resolve(false);
          });
        });
        if (cancelled) {
          return { status: 'cancelled' };
        }
        return { status: 'ok' };
      } catch {
        if (owner !== null && !owner.isDestroyed()) {
          await dialog.showMessageBox(owner, {
            type: 'error',
            message: 'Printing failed.',
            buttons: ['OK'],
          });
        }
        return ipcError('EACCES', 'Printing failed.');
      }
    },
  };
}