import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';
import { installAppProtocol, registerAppScheme } from '../../../dist/main/security/app-protocol.js';
import { installContentsGuards } from '../../../dist/main/security/navigation.js';
import { installSessionSecurity } from '../../../dist/main/security/session.js';
import { ensurePrintWindow, printPreloadPath } from '../../../dist/main/print/window.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

registerAppScheme();
installContentsGuards();

void app.whenReady().then(() => {
  installSessionSecurity();
  installAppProtocol(path.join(root, 'dist/renderer'));
  const preload = printPreloadPath(path.join(root, 'dist/main'));
  ensurePrintWindow(preload);
  setTimeout(() => {
    app.exit(0);
  }, 500);
});