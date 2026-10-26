import assert from 'node:assert/strict';
import test from 'node:test';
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