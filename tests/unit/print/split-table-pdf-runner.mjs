import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import { printToPdfBytes } from '../../../dist/main/print/render.js';
import { ensurePrintWindow, printPreloadPath } from '../../../dist/main/print/window.js';
import { demoExportAssets } from '../../fixtures/print-demo.mjs';
import { splitTablePrintDocument } from '../../fixtures/split-table-print.mjs';
import { countPdfPages, extractPdfText } from './pdf-bytes.mjs';

const repoRoot = process.argv[2];
assert.ok(typeof repoRoot === 'string' && repoRoot.length > 0);

const cases = [
  { paraCount: 12, rowCount: 30, pages: 2 },
  { paraCount: 16, rowCount: 30, pages: 2 },
  { paraCount: 0, rowCount: 90, pages: 3 },
];

await app.whenReady();
const window = ensurePrintWindow(printPreloadPath(path.join(repoRoot, 'dist', 'main')));
try {
  for (const spec of cases) {
    const document = splitTablePrintDocument({
      paraCount: spec.paraCount,
      rowCount: spec.rowCount,
      trailing: true,
    });
    const bytes = await printToPdfBytes(window.webContents, document, demoExportAssets());
    const out = path.join(repoRoot, `split-table-${spec.paraCount}p-${spec.rowCount}r.pdf`);
    await writeFile(out, bytes);
    const pages = countPdfPages(bytes);
    const text = extractPdfText(bytes);
    assert.equal(pages, spec.pages, `expected ${spec.pages} pages for ${JSON.stringify(spec)}`);
    assert.ok(text.includes('ROW0'), 'missing ROW0');
    assert.ok(text.includes('ROW29') || (spec.rowCount === 90 && text.includes('ROW89')), 'missing last row marker');
    assert.ok(text.includes('after table'), 'missing trailing paragraph');
    console.log(`ok ${spec.paraCount}p ${spec.rowCount}r pages=${pages}`);
  }
} finally {
  if (!window.isDestroyed()) {
    window.destroy();
  }
  await app.quit();
}