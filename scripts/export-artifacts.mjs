import { writeFile, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';
import { printToPdfBytes } from '../dist/main/print/render.js';
import { ensurePrintWindow, printPreloadPath } from '../dist/main/print/window.js';
import { buildPrintDemoDocument, demoExportAssets } from '../tests/fixtures/print-demo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function main() {
  await app.whenReady();
  const window = ensurePrintWindow(printPreloadPath(path.join(root, 'dist', 'main')));
  const document = buildPrintDemoDocument();
  const assets = demoExportAssets();
  await mkdir('/opt/cursor/artifacts', { recursive: true });
  const light = await printToPdfBytes(window.webContents, document, assets);
  await writeFile('/opt/cursor/artifacts/print-demo-light.pdf', light);
  const dark = await printToPdfBytes(window.webContents, document, assets, { theme: 'dark' });
  await writeFile('/opt/cursor/artifacts/print-demo-dark.pdf', dark);
  spawnSync(
    'pdftoppm',
    ['-png', '-r', '110', '/opt/cursor/artifacts/print-demo-light.pdf', '/opt/cursor/artifacts/pdf-page-light'],
    { stdio: 'inherit' },
  );
  spawnSync(
    'pdftoppm',
    ['-png', '-r', '110', '/opt/cursor/artifacts/print-demo-dark.pdf', '/opt/cursor/artifacts/pdf-page-dark'],
    { stdio: 'inherit' },
  );
  if (!window.isDestroyed()) {
    window.destroy();
  }
  await app.quit();
  console.log('light bytes', light.length);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});