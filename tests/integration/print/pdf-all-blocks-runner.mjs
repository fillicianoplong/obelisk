import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';
import { printToPdfBytes } from '../../../dist/main/print/render.js';
import { ensurePrintWindow, printPreloadPath } from '../../../dist/main/print/window.js';
import {
  MARKER,
  allBlocksExportAssets,
  buildAllBlocksPrintDocument,
} from '../../fixtures/all-blocks-print.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

async function main() {
  const document = buildAllBlocksPrintDocument();
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-print-all-blocks-'));
  const pdf = path.join(directory, 'all-blocks.pdf');
  try {
    await app.whenReady();
    const window = ensurePrintWindow(printPreloadPath(path.join(root, 'dist', 'main')));
    const bytes = await printToPdfBytes(window.webContents, document, allBlocksExportAssets());
    await writeFile(pdf, bytes);
    if (!window.isDestroyed()) {
      window.destroy();
    }
    const info = spawnSync('pdfinfo', [pdf], { encoding: 'utf8' });
    assert.equal(info.status, 0, info.stderr || info.stdout);
    const pagesLine = info.stdout.split('\n').find((line) => line.startsWith('Pages:'));
    const pageCount = Number(pagesLine?.replace(/[^\d]/g, '') ?? '0');
    assert.ok(pageCount > 1, `PDF should have multiple pages, pdfinfo: ${info.stdout}`);
    const text = spawnSync('pdftotext', [pdf, '-'], { encoding: 'utf8' }).stdout;
    assert.match(text, new RegExp(MARKER.replace('.', '\\.')));
    assert.match(text, /Trailing block outside columns/);
    assert.match(text, /All block types/);
    assert.match(text, /List item/);
    const images = spawnSync('pdfimages', ['-list', pdf], { encoding: 'utf8' });
    assert.equal(images.status, 0, images.stderr || images.stdout);
    const imageRows = images.stdout.trim().split('\n').filter((line) => /^\s*\d+/.test(line));
    assert.ok(imageRows.length >= 1, `expected embedded images in PDF, pdfimages:\n${images.stdout}`);
  } finally {
    await rm(directory, { recursive: true, force: true });
    await app.quit();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});