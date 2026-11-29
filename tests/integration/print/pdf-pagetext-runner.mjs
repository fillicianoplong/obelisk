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
      assertWordsInsideBodyBand(slice.words, bodyBottom, bodyTop, `page ${slice.page}`);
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