import { BrowserWindow, dialog } from 'electron';
import type { PrintRunRequest, PrintRunResult } from '../../shared/ipc/types.js';
import { ipcError } from '../../shared/ipc/errors.js';
import { ensurePrintWindow, printPreloadPath } from './window.js';
import { pdfPrintOptions, printToPdfBytes, renderPrintHtml } from './render.js';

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
        const rendered = await renderPrintHtml(printWindow.webContents, request.document, request.assets);
        const printOpts = pdfPrintOptions(rendered);
        const cancelled = await new Promise<boolean>((resolve) => {
          const chromiumChrome = {
            silent: false,
            printBackground: true,
            deviceName: '',
            pageSize: 'Letter' as const,
            ...printOpts,
          };
          printWindow.webContents.print(
            chromiumChrome as Parameters<typeof printWindow.webContents.print>[0],
            (success, failureReason) => {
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