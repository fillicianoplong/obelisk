import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';
import { printToPdfBytes } from '../../../dist/main/print/render.js';
import { ensurePrintWindow, printPreloadPath } from '../../../dist/main/print/window.js';
import {
  buildPrintDemoDocument,
  demoExportAssets,
  demoParagraphSnippets,
} from '../../../tests/fixtures/print-demo.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PAGE_HEIGHT_PX = 1056;
const PAGE_WIDTH_PX = 816;
const MARGIN_PX = 96;
const FOOTER_BAND_TOP_PX = PAGE_HEIGHT_PX - MARGIN_PX;

function parsePpm(buffer) {
  let index = 2;
  const readToken = () => {
    while (index < buffer.length && (buffer[index] === 0x20 || buffer[index] === 0x0a || buffer[index] === 0x0d || buffer[index] === 0x09)) {
      index += 1;
    }
    while (index < buffer.length && buffer[index] === 0x23) {
      while (index < buffer.length && buffer[index] !== 0x0a) {
        index += 1;
      }
      while (index < buffer.length && (buffer[index] === 0x20 || buffer[index] === 0x0a || buffer[index] === 0x0d || buffer[index] === 0x09)) {
        index += 1;
      }
    }
    const start = index;
    while (index < buffer.length && buffer[index] >= 0x30 && buffer[index] <= 0x39) {
      index += 1;
    }
    return Number.parseInt(buffer.toString('ascii', start, index), 10);
  };
  const width = readToken();
  const height = readToken();
  readToken();
  return { width, height, dataStart: index, data: buffer };
}

function ppmPixel(parsed, x, y) {
  const base = parsed.dataStart + (y * parsed.width + x) * 3;
  return { r: parsed.data[base], g: parsed.data[base + 1], b: parsed.data[base + 2] };
}

function isPaper(r, g, b) {
  return r >= 248 && g >= 248 && b >= 248;
}

function isInk(r, g, b) {
  return !isPaper(r, g, b);
}

function footerInkRows(parsed, pageIndex) {
  const scaleY = parsed.height / PAGE_HEIGHT_PX;
  const bandTop = Math.floor(FOOTER_BAND_TOP_PX * scaleY);
  const bandBottom = parsed.height - 1;
  const left = Math.floor((MARGIN_PX / PAGE_WIDTH_PX) * parsed.width);
  const right = parsed.width - left;
  const rows = [];
  for (let y = bandTop; y <= bandBottom; y += 1) {
    let ink = 0;
    for (let x = left; x < right; x += 1) {
      const { r, g, b } = ppmPixel(parsed, x, y);
      if (isInk(r, g, b)) {
        ink += 1;
      }
    }
    if (ink > 0) {
      rows.push(y);
    }
  }
  return rows;
}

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
    const fullText = spawnSync('pdftotext', [pdf, '-'], { encoding: 'utf8' }).stdout;

    assert.match(page1, /Obelisk Studio — Page 1 of 2/);
    assert.doesNotMatch(page1, /Page 2 of 2/);
    assert.match(page1, /1 · Supply report/);
    assert.doesNotMatch(page1, /2 · Supply report/);

    assert.match(page2, /Obelisk Studio — Page 2 of 2/);
    assert.doesNotMatch(page2, /Page 1 of 2/);
    assert.match(page2, /2 · Supply report/);
    assert.doesNotMatch(page2, /1 · Supply report/);

    const footerTail = page1.split('1 · Supply report').pop() ?? '';
    assert.doesNotMatch(footerTail, /Next review is scheduled/);
    assert.match(page1, /Step A/);

    for (const snippet of demoParagraphSnippets()) {
      const needle = snippet.replace(/\s+/g, ' ').trim();
      const hay = fullText.replace(/\s+/g, ' ');
      const count = hay.split(needle).length - 1;
      assert.equal(count, 1, `expected once: ${needle.slice(0, 60)}…`);
    }
    assert.match(fullText, /above five percent need a note in the shared ledger/);
    assert.match(fullText, /The studio keeps a printed copy of this report/);

    for (const pageNumber of [1, 2]) {
      const convert = spawnSync(
        'pdftoppm',
        ['-singlefile', '-f', String(pageNumber), '-l', String(pageNumber), '-r', '96', pdf, path.join(directory, `page${pageNumber}`)],
        { encoding: 'utf8' },
      );
      assert.equal(convert.status, 0, convert.stderr);
      const ppm = await readFile(path.join(directory, `page${pageNumber}.ppm`));
      const parsed = parsePpm(ppm);

      const footerRows = footerInkRows(parsed, pageNumber);
      assert.ok(footerRows.length > 0, `page ${pageNumber} footer ink should appear in bottom margin band`);
      const maxFooterRow = Math.max(...footerRows);
      const minFooterRow = Math.min(...footerRows);
      const scaleY = parsed.height / PAGE_HEIGHT_PX;
      const bodyBottomRow = Math.floor((PAGE_HEIGHT_PX - MARGIN_PX) * scaleY) - 1;
      assert.ok(minFooterRow >= Math.floor(FOOTER_BAND_TOP_PX * scaleY), `page ${pageNumber} footer must sit in bottom margin (min row ${minFooterRow})`);
      assert.ok(maxFooterRow < parsed.height, `footer row ${maxFooterRow} within page`);

      if (pageNumber === 1) {
        let inkAtBodyEdge = 0;
        const left = Math.floor((MARGIN_PX / PAGE_WIDTH_PX) * parsed.width);
        const right = parsed.width - left;
        for (let x = left; x < right; x += 1) {
          const { r, g, b } = ppmPixel(parsed, x, bodyBottomRow);
          if (isInk(r, g, b)) {
            inkAtBodyEdge += 1;
          }
        }
        assert.equal(inkAtBodyEdge, 0, `page 1 body bottom row has ${inkAtBodyEdge} ink pixels (clipped glyph)`);
      }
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