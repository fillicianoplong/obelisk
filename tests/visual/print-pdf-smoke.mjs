// Headless check: Chromium PDF from the real print window path (not the sample HTML page).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app } from 'electron';
import { printToPdfBytes } from '../../dist/main/print/render.js';
import { ensurePrintWindow, printPreloadPath } from '../../dist/main/print/window.js';
import { buildPrintDemoDocument, demoExportAssets } from '../fixtures/print-demo.mjs';

const root = path.resolve(path.dirname(pathToFileURL(import.meta.url).pathname), '..', '..');
const out = process.env.CURSOR_ARTIFACTS ?? '/opt/cursor/artifacts';

async function main() {
  await app.whenReady();
  const preload = printPreloadPath(path.join(root, 'dist', 'main'));
  const window = ensurePrintWindow(preload);
  const document = buildPrintDemoDocument();
  const bytes = await printToPdfBytes(window.webContents, document, demoExportAssets());
  await mkdir(out, { recursive: true });
  const target = path.join(out, 'print-headless-smoke.pdf');
  await writeFile(target, bytes);
  if (!window.isDestroyed()) {
    window.destroy();
  }
  await app.quit();
  console.log(target, bytes.byteLength);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});