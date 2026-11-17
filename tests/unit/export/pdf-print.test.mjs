import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildPrintChromeTemplates } from '../../../dist/shared/print/chrome-templates.js';
import { buildPrintHtmlDocument } from '../../../dist/shared/print/html-document.js';
import { buildPrintDemoDocument, demoExportAssets } from '../../fixtures/print-demo.mjs';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADvbycTT0AAAAAElFTkSuQmCC',
  'base64',
);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

const renderSource = path.join(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
  'src/main/print/render.ts',
);

test('print HTML load waits for fonts, images, and paint before PDF capture', async () => {
  const source = await readFile(renderSource, 'utf8');
  assert.match(source, /waitForPrintPaint/);
  assert.match(source, /fonts\.ready/);
  assert.match(source, /requestAnimationFrame/);
});

test('OBL-67 print HTML loads through an app-allowed data URL, not file:', async () => {
  const source = await readFile(renderSource, 'utf8');
  assert.match(source, /data:text\/html;charset=utf-8;base64/);
  assert.doesNotMatch(source, /pathToFileURL/);
});

test('OBL-67 FR-62 exporting from Pageless still lays out pages with headers and footers', () => {
  const document = { ...buildPrintDemoDocument(), view: 'pageless' };
  const built = buildPrintHtmlDocument(document, demoExportAssets());
  assert.ok(built.pageCount > 1, 'demo document should span multiple PDF pages');
  const chrome = buildPrintChromeTemplates(document);
  assert.match(chrome.headerTemplate, /Obelisk Studio/);
  assert.match(chrome.footerTemplate, /Supply report/);
  assert.match(built.html, /print-flow-body/);
});

test('OBL-67 AC-30 PDF and print use the prepared first frame for animated images', () => {
  const pngBase64 = PNG.toString('base64');
  const document = {
    ...buildPrintDemoDocument(),
    view: 'pageless',
    blocks: [
      {
        type: 'image',
        id: id(20),
        sha256: 'c'.repeat(64),
        width: 2,
        rotation: 0,
        flipHorizontal: false,
        flipVertical: false,
        alt: 'Spinner',
      },
    ],
  };
  const assets = {
    mathml: [],
    formulaPngs: [],
    firstFramePngs: [pngBase64],
    images: [pngBase64],
  };
  const built = buildPrintHtmlDocument(document, assets);
  assert.match(built.html, new RegExp(`src="data:image/png;base64,${pngBase64.slice(0, 20)}`));
  assert.doesNotMatch(built.html, /data:image\/gif/i);
});