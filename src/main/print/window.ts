import path from 'node:path';
import type { BrowserWindow } from 'electron';
import { APP_SCHEME, APP_HOST } from '../../shared/app-page.js';
import { createHardenedBrowserWindow } from '../security/browser-window.js';
import { assignStyleNonce, generateStyleNonce } from '../security/style-nonce.js';
import { styleNonceLaunchArgument } from '../../shared/style-nonce.js';

const PRINT_PAGE_URL = `${APP_SCHEME}://${APP_HOST}/print.html`;

let hiddenWindow: BrowserWindow | null = null;

export function printPageUrl(): string {
  return PRINT_PAGE_URL;
}

export function ensurePrintWindow(preloadPath: string): BrowserWindow {
  if (hiddenWindow !== null && !hiddenWindow.isDestroyed()) {
    return hiddenWindow;
  }
  const nonce = generateStyleNonce();
  const window = createHardenedBrowserWindow({
    show: false,
    paintWhenInitiallyHidden: true,
    skipTaskbar: true,
    x: -8192,
    y: -8192,
    width: 900,
    height: 1100,
    preloadPath,
    webPreferences: {
      offscreen: false,
      additionalArguments: [styleNonceLaunchArgument(nonce)],
    },
  });
  assignStyleNonce(window.webContents, nonce);
  if (process.env.OBELISK_SECURITY_REPORT === '1') {
    console.log(
      `OBELISK_PRINT_WINDOW_OPTIONS ${JSON.stringify({
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webviewTag: false,
      })}`,
    );
  }
  hiddenWindow = window;
  window.on('closed', () => {
    if (hiddenWindow === window) {
      hiddenWindow = null;
    }
  });
  return window;
}

export function printPreloadPath(distMainDir: string): string {
  return path.join(distMainDir, '../preload/print.js');
}

export function closePrintWindow(): void {
  if (hiddenWindow !== null && !hiddenWindow.isDestroyed()) {
    hiddenWindow.destroy();
    hiddenWindow = null;
  }
}
