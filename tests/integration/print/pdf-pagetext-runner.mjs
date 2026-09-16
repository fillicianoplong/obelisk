import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';
import { printToPdfBytes } from '../../../dist/main/print/render.js';
import { ensurePrintWindow, printPreloadPath } from '../../../dist/main/print/window.js';
import { paragraphPlainTextsFromDocument } from '../../../dist/shared/print/document-text.js';
import { printPageBox } from '../../../dist/shared/print/page-box.js';
import { buildPrintDemoDocument, demoExportAssets } from '../../../tests/fixtures/print-demo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function pdfPageHeightPt(document) {
  const box = printPageBox(document);
  return (box.pageHeight / 96) * 72;
}

function pdfMarginPt(document) {
  const box = printPageBox(document);
  return (box.marginTop / 96) * 72;
}

function pdfPageWidthPt(document) {
  const box = printPageBox(document);
  return (box.pageWidth / 96) * 72;
}

function headerBandWords(words, bodyTop) {
  return words.filter((word) => word.yMin >= bodyTop - 0.5);
}

function footerBandWords(words, bodyBottom) {
  return words.filter((word) => word.yMax <= bodyBottom + 0.5);
}

function bodyBandWords(words, bodyBottom, bodyTop) {
  return words.filter((word) => word.yMax > bodyBottom && word.yMin < bodyTop);
}

function firstBodyLineMinX(bodyWords, bodyTop) {
  const topY = Math.max(...bodyWords.map((word) => word.yMax));
  const lineTol = 20;
  const firstLine = bodyWords.filter((word) => word.yMax >= topY - lineTol);
  if (firstLine.length === 0) {
    return null;
  }
  return Math.min(...firstLine.map((word) => word.xMin));
}

function assertHeaderAlignsWithBody(slice, bodyBottom, bodyTop, pageLabel) {
  const header = headerBandWords(slice.words, bodyTop);
  const body = bodyBandWords(slice.words, bodyBottom, bodyTop);
  assert.ok(header.length > 0, `${pageLabel}: header words missing from bbox`);
  assert.ok(body.length > 0, `${pageLabel}: body words missing from bbox`);
  const headerX = Math.min(...header.map((word) => word.xMin));
  const bodyX = firstBodyLineMinX(body, bodyTop);
  assert.ok(bodyX !== null, `${pageLabel}: no first body line x`);
  const delta = Math.abs(headerX - bodyX);
  assert.ok(delta <= 2, `${pageLabel}: header x ${headerX} vs body x ${bodyX} (delta ${delta}pt)`);
}

function assertFooterCentered(slice, bodyBottom, pageWidthPt, pageLabel) {
  const footer = footerBandWords(slice.words, bodyBottom);
  assert.ok(footer.length > 0, `${pageLabel}: footer words missing from bbox`);
  const xMin = Math.min(...footer.map((word) => word.xMin));
  const xMax = Math.max(...footer.map((word) => word.xMax));
  const mid = (xMin + xMax) / 2;
  const pageCenter = pageWidthPt / 2;
  const delta = Math.abs(mid - pageCenter);
  assert.ok(delta <= 2, `${pageLabel}: footer mid ${mid} vs center ${pageCenter} (delta ${delta}pt)`);
}

function parseBboxPages(raw) {
  const pages = [];
  let current = null;
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const pageMatch = /^Page\s+(\d+)$/i.exec(trimmed);
    if (pageMatch) {
      current = { page: Number.parseInt(pageMatch[1], 10), words: [] };
      pages.push(current);
      continue;
    }
    const parts = trimmed.split(/\s+/);
    if (parts.length < 5 || current === null) {
      continue;
    }
    const xMin = Number.parseFloat(parts[0]);
    const yMin = Number.parseFloat(parts[1]);
    const xMax = Number.parseFloat(parts[2]);
    const yMax = Number.parseFloat(parts[3]);
  if (Number.isNaN(xMin) || Number.isNaN(yMin) || Number.isNaN(xMax) || Number.isNaN(yMax)) {
      continue;
    }
    const text = parts.slice(4).join(' ');
    current.words.push({ xMin, yMin, xMax, yMax, text });
  }
  return pages;
}

function assertWordsInsideBodyBand(words, bodyBottom, bodyTop, pageLabel) {
  for (const word of words) {
    const inHeader = word.yMin >= bodyTop;
    const inFooter = word.yMax <= bodyBottom;
    if (inHeader || inFooter) {
      continue;
    }
    const intersectsBody = word.yMax > bodyBottom && word.yMin < bodyTop;
    if (!intersectsBody) {
      continue;
    }
    assert.ok(
      word.yMin >= bodyBottom - 0.5,
      `${pageLabel}: "${word.text}" yMin ${word.yMin} below body bottom ${bodyBottom}`,
    );
    assert.ok(
      word.yMax <= bodyTop + 0.5,
      `${pageLabel}: "${word.text}" yMax ${word.yMax} above body top ${bodyTop}`,
    );
  }
}

async function main() {
  const document = buildPrintDemoDocument();
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-print-text-'));
  const pdf = path.join(directory, 'demo.pdf');
  try {
    await app.whenReady();
    const window = ensurePrintWindow(printPreloadPath(path.join(root, 'dist', 'main')));
    const bytes = await printToPdfBytes(window.webContents, document, demoExportAssets());
    await writeFile(pdf, bytes);
    if (!window.isDestroyed()) {
      window.destroy();
    }
    const pageHeightPt = pdfPageHeightPt(document);
    const pageWidthPt = pdfPageWidthPt(document);
    const marginPt = pdfMarginPt(document);
    const bodyBottom = marginPt;
    const bodyTop = pageHeightPt - marginPt;

    const page1 = spawnSync('pdftotext', ['-f', '1', '-l', '1', pdf, '-'], { encoding: 'utf8' }).stdout;
    const page2 = spawnSync('pdftotext', ['-f', '2', '-l', '2', pdf, '-'], { encoding: 'utf8' }).stdout;
    const fullText = spawnSync('pdftotext', [pdf, '-'], { encoding: 'utf8' }).stdout;

    assert.match(page1, /Obelisk Studio/);
    assert.match(page1, /Page 1 of 2/);
    assert.doesNotMatch(page1, /Page 2 of 2/);
    assert.match(page1, /1 · Supply report/);
    assert.doesNotMatch(page1, /2 · Supply report/);

    assert.match(page2, /Obelisk Studio/);
    assert.match(page2, /Page 2 of 2/);
    assert.doesNotMatch(page2, /Page 1 of 2/);
    assert.match(page2, /2 · Supply report/);
    assert.doesNotMatch(page2, /1 · Supply report/);

    assert.match(fullText, /Step A/);
    assert.match(fullText, /above five percent need a note in the shared ledger/);
    assert.match(fullText, /The studio keeps a printed copy of this report/);
    assert.match(fullText, /Next review is scheduled after midterms/);
    assert.match(fullText, /Until then, route urgent requests/);

    const snippets = paragraphPlainTextsFromDocument(document);
    assert.ok(snippets.length >= 6, 'demo document should include paragraph blocks');
    for (const snippet of snippets) {
      const needle = snippet.replace(/\s+/g, ' ').trim();
      const hay = fullText.replace(/\s+/g, ' ');
      const count = hay.split(needle).length - 1;
      assert.equal(count, 1, `expected once: ${needle.slice(0, 60)}…`);
    }

    const bboxRaw = spawnSync('pdftotext', ['-bbox', pdf, '-'], { encoding: 'utf8' }).stdout;
    assert.ok(bboxRaw.length > 0, 'pdftotext -bbox should return word boxes');
    const pages = parseBboxPages(bboxRaw);
    assert.ok(pages.length >= 2, `expected at least 2 bbox pages, got ${pages.length}`);
    for (const slice of pages) {
      const label = `page ${slice.page}`;
      assertWordsInsideBodyBand(slice.words, bodyBottom, bodyTop, label);
      assertHeaderAlignsWithBody(slice, bodyBottom, bodyTop, label);
      assertFooterCentered(slice, bodyBottom, pageWidthPt, label);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
    await app.quit();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});