import path from 'node:path';
import type { BrowserWindow } from 'electron';
import { APP_SCHEME, APP_HOST } from '../../shared/app-page.js';
import { createHardenedBrowserWindow } from '../security/browser-window.js';
import { assignStyleNonce, generateStyleNonce } from '../security/style-nonce.js';
import { styleNonceLaunchArgument } from '../../shared/style-nonce.js';

export const PRINT_PAGE_PATH = '/print.html';
export const PRINT_PAGE_URL = `${APP_SCHEME}://${APP_HOST}${PRINT_PAGE_PATH}`;

let hiddenWindow: BrowserWindow | null = null;

export function printPreloadPath(distMainDir: string): string {
  return path.join(distMainDir, '../preload/index.js');
}

export function ensurePrintWindow(preloadPath: string): BrowserWindow {
  if (hiddenWindow !== null && !hiddenWindow.isDestroyed()) {
    return hiddenWindow;
  }
  const nonce = generateStyleNonce();
  const window = createHardenedBrowserWindow({
    show: false,
    width: 900,
    height: 1100,
    preloadPath,
    webPreferences: {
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
  void window.loadURL(PRINT_PAGE_URL);
  return window;
}