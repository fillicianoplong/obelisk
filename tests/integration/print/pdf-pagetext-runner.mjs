import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';
import { printToPdfBytes } from '../../../dist/main/print/render.js';
import { ensurePrintWindow, printPreloadPath } from '../../../dist/main/print/window.js';
import { buildPrintDemoDocument, demoExportAssets } from '../../../tests/fixtures/print-demo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

async function main() {
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-print-text-'));
  const pdf = path.join(directory, 'demo.pdf');
  try {
    await app.whenReady();
    const window = ensurePrintWindow(printPreloadPath(path.join(root, 'dist', 'main')));
    const bytes = await printToPdfBytes(window.webContents, buildPrintDemoDocument(), demoExportAssets());
    await writeFile(pdf, bytes);
    if (!window.isDestroyed()) {
      window.destroy();
    }
    const page1 = spawnSync('pdftotext', ['-f', '1', '-l', '1', pdf, '-'], { encoding: 'utf8' }).stdout;
    const page2 = spawnSync('pdftotext', ['-f', '2', '-l', '2', pdf, '-'], { encoding: 'utf8' }).stdout;
    assert.match(page1, /Page 1 of 2/);
    assert.doesNotMatch(page1, /Page 2 of 2/);
    assert.match(page2, /Page 2 of 2/);
    assert.doesNotMatch(page2, /Page 1 of 2/);
    const footerTail = page1.split('1 · Supply report').pop() ?? '';
    assert.doesNotMatch(footerTail, /Next review is scheduled/);
  } finally {
    await rm(directory, { recursive: true, force: true });
    await app.quit();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});