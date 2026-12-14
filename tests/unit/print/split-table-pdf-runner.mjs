import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import electron from 'electron';
import { printToPdfBytes } from '../../../dist/main/print/render.js';
import { ensurePrintWindow, printPreloadPath } from '../../../dist/main/print/window.js';
import { demoExportAssets } from '../../fixtures/print-demo.mjs';
import {
  multilineSplitTablePrintDocument,
  splitTablePrintDocument,
} from '../../fixtures/split-table-print.mjs';
import { countPdfPages, extractPdfText } from './pdf-bytes.mjs';

const PDF_TIMEOUT_MS = 120_000;
const APP_READY_TIMEOUT_MS = 60_000;

function log(message) {
  process.stdout.write(`[split-table-pdf-runner] ${message}\n`);
}

function withTimeout(promise, label, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function main() {
  const rawRepoRoot = process.argv[2];
  assert.ok(typeof rawRepoRoot === 'string' && rawRepoRoot.length > 0, 'usage: electron split-table-pdf-runner.mjs <repoRoot>');
  const repoRoot = path.resolve(path.normalize(rawRepoRoot));
  log(`repoRoot=${repoRoot}`);

  const cases = [
    { name: '12p-30r', paraCount: 12, rowCount: 30, pages: 2 },
    { name: '16p-30r', paraCount: 16, rowCount: 30, pages: 2 },
    { name: '0p-90r', paraCount: 0, rowCount: 90, pages: 3 },
    { name: 'multiline-40r', multiline: true, rowCount: 40, pages: 3 },
  ];

  log('waiting for app.whenReady()…');
  await withTimeout(electron.app.whenReady(), 'app.whenReady()', APP_READY_TIMEOUT_MS);
  log('app ready');

  const distMain = path.join(repoRoot, 'dist', 'main');
  const preloadPath = printPreloadPath(distMain);
  log(`creating hidden print window (preload=${preloadPath})`);
  const window = ensurePrintWindow(preloadPath);

  try {
    const assets = demoExportAssets();
    for (const spec of cases) {
      log(`case start: ${spec.name}`);
      const document = spec.multiline
        ? multilineSplitTablePrintDocument({ rowCount: spec.rowCount, trailing: true })
        : splitTablePrintDocument({
            paraCount: spec.paraCount,
            rowCount: spec.rowCount,
            trailing: true,
          });
      const bytes = await withTimeout(
        printToPdfBytes(window.webContents, document, assets),
        `printToPDF(${spec.name})`,
        PDF_TIMEOUT_MS,
      );
      const out = path.join(repoRoot, `split-table-${spec.name}.pdf`);
      await writeFile(out, bytes);
      const pages = countPdfPages(bytes);
      const text = extractPdfText(bytes);
      assert.equal(pages, spec.pages, `expected ${spec.pages} pages for ${spec.name}`);
      if (spec.multiline) {
        assert.ok(text.includes('R1L0'), 'missing first line of multiline cell R1');
        assert.ok(text.includes('R1L4'), 'missing last line of multiline cell R1');
        assert.ok(!/R1L0R1L1/.test(text), 'multiline cell lines concatenated without break');
        assert.ok(text.includes('ROW0') || text.includes('R0L0'), 'missing row 0 marker');
        assert.ok(text.includes('R39L0') || text.includes('ROW39'), 'missing last row marker');
      } else {
        assert.ok(text.includes('ROW0'), 'missing ROW0');
        assert.ok(
          text.includes('ROW29') || (spec.rowCount === 90 && text.includes('ROW89')),
          'missing last row marker',
        );
      }
      assert.ok(text.includes('after'), 'missing trailing paragraph');
      log(`ok ${spec.name} pages=${pages} bytes=${bytes.length}`);
    }
  } finally {
    if (!window.isDestroyed()) {
      window.destroy();
    }
    log('quitting app');
    await electron.app.quit();
  }
  log('done');
}

main()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    process.stderr.write(`[split-table-pdf-runner] fatal: ${error?.stack || error}\n`);
    try {
      electron.app.quit();
    } catch {
      // ignore
    }
    process.exit(1);
  });