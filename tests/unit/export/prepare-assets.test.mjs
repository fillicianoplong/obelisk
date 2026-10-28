import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';
import {
  installExportDom,
  mountAnimatedGifPreview,
  mountRasterPreview,
  SAMPLE_PNG,
} from './export-dom-setup.mjs';

const GIF_ANIMATED = Buffer.from(
  'R0lGODlhAQABAIAAAP///////yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==',
  'base64',
);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function pagelessDocument(blocks) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: {
      id: id(1),
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [],
    },
    footer: {
      id: id(2),
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [],
    },
    blocks,
  };
}

test('OBL-66 export asset preparation gathers MathML and PNG per equation', async () => {
  const { document } = installExportDom();
  mountRasterPreview(document, id(10));
  const { prepareExportAssets } = await loadRenderer(
    new URL('../../../src/renderer/shell/export/prepare-assets.ts', import.meta.url),
  );
  const assets = await prepareExportAssets(pagelessDocument([
    { type: 'formula', id: id(10), latex: 'x^2' },
  ]));
  assert.match(assets.mathml[0], /<math[\s>]/);
  assert.ok(assets.formulaPngs[0].length > 256);
  assert.equal(Buffer.from(assets.formulaPngs[0], 'base64').compare(SAMPLE_PNG), 0);
});

test('OBL-66 broken equation sends KaTeX error text in the MathML slot', async () => {
  const { document } = installExportDom();
  mountRasterPreview(document, id(11));
  const { prepareExportAssets } = await loadRenderer(
    new URL('../../../src/renderer/shell/export/prepare-assets.ts', import.meta.url),
  );
  const assets = await prepareExportAssets(pagelessDocument([
    { type: 'formula', id: id(11), latex: String.raw`\frac{1}` },
  ]));
  assert.match(assets.mathml[0], /katex-error/);
  assert.match(assets.mathml[0], /ParseError|parse error/i);
  assert.ok(assets.formulaPngs[0].length > 256);
});

test('OBL-66 animated GIF yields a first-frame PNG for PDF or Word export', async () => {
  const { document } = installExportDom();
  const restoreFetch = mountAnimatedGifPreview(document, id(12), GIF_ANIMATED);
  try {
    const { prepareExportAssets } = await loadRenderer(
      new URL('../../../src/renderer/shell/export/prepare-assets.ts', import.meta.url),
    );
    const assets = await prepareExportAssets(pagelessDocument([
      {
        type: 'image',
        id: id(12),
        sha256: 'a'.repeat(64),
        width: 2,
        rotation: 0,
        flipHorizontal: false,
        flipVertical: false,
        alt: 'Spinner',
      },
    ]));
    assert.equal(assets.firstFramePngs.length, 1);
    assert.ok(assets.firstFramePngs[0].length > 40);
    const frame = Buffer.from(assets.firstFramePngs[0], 'base64');
    assert.equal(frame[0], 0x89);
    assert.equal(frame[1], 0x50);
  } finally {
    restoreFetch();
  }
});