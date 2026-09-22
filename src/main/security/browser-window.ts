import { BrowserWindow, type BrowserWindowConstructorOptions } from 'electron';
import { attachContentsGuards } from './navigation.js';
import { secureWebPreferences } from './window-options.js';

export interface HardenedWindowOptions extends BrowserWindowConstructorOptions {
  preloadPath: string;
}

export function createHardenedBrowserWindow(options: HardenedWindowOptions): BrowserWindow {
  const { preloadPath, webPreferences, ...rest } = options;
  const window = new BrowserWindow({
    ...rest,
    webPreferences: {
      ...secureWebPreferences(preloadPath),
      ...webPreferences,
    },
  });
  attachContentsGuards(window.webContents);
  return window;
}