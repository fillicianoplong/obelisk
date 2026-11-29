import { BrowserWindow } from 'electron';
import path from 'node:path';
import { APP_SCHEME, APP_HOST } from '../../shared/app-page.js';
import { secureWebPreferences } from '../security/window-options.js';

const PRINT_PAGE_URL = `${APP_SCHEME}://${APP_HOST}/print.html`;

let hiddenWindow: BrowserWindow | null = null;

export function printPageUrl(): string {
  return PRINT_PAGE_URL;
}

export function ensurePrintWindow(preloadPath: string): BrowserWindow {
  if (hiddenWindow !== null && !hiddenWindow.isDestroyed()) {
    return hiddenWindow;
  }
  const window = new BrowserWindow({
    show: false,
    width: 900,
    height: 1100,
    webPreferences: {
      ...secureWebPreferences(preloadPath),
      offscreen: false,
    },
  });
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