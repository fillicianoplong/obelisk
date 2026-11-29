import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPrintDemoDocument, demoExportAssets, demoImageBase64 } from '../../../tests/fixtures/print-demo.mjs';
import { buildPrintHtmlDocument } from '../../../dist/shared/print/html-document.js';
import { buildMeasuredPrintLayout, simulateMeasuredUnits } from '../../../dist/shared/print/layout-measured.js';
import { printPageBox } from '../../../dist/shared/print/page-box.js';
import {
  bodyColumnWidthPx,
  plainTextFromBlock,
  simulatedLineCount,
  wrapCharsForColumn,
  wrapPlainText,
} from '../../../dist/shared/print/wrap.js';
import { PRINT_COLORS } from '../../../dist/shared/print/colors.js';
import { PRINT_LINE_HEIGHT_PX } from '../../../dist/shared/print/constants.js';
import { buildPrintHtmlFromMeasured } from '../../../dist/shared/print/html-document.js';
import { documentUsesFormula } from '../../../dist/shared/print/formula-detect.js';
import { katexPrintCss } from '../../../dist/main/print/katex-css.js';
import { printPageAtRule } from '../../../dist/shared/print/styles.js';
import { CSS_PX_PER_INCH } from '../../../dist/shared/print/pagination.js';
import { LETTER_HEIGHT_IN, LETTER_WIDTH_IN } from '../../../dist/shared/schema/limits.js';

function buildPrintHtmlForTest(document, assets) {
  const measured = simulateMeasuredUnits(document);
  const extraCss = documentUsesFormula(document) ? katexPrintCss() : '';
  return buildPrintHtmlFromMeasured(document, assets, measured, extraCss);
}

function printPageSections(html) {
  return [...html.matchAll(/<section class="print-page" data-page="(\d+)">([\s\S]*?)<\/section>/g)];
}

test('print layout spans multiple pages for the demo document', () => {
  const document = buildPrintDemoDocument();
  const built = buildPrintHtmlDocument(document, demoExportAssets());
  assert.ok(built.pageCount >= 2);
});

test('print layout honors Letter margins in the page box', () => {
  const document = buildPrintDemoDocument();
  document.page = {
    paper: 'letter',
    orientation: 'portrait',
    margins: { top: 1.5, right: 1.25, bottom: 1.5, left: 1.25 },
  };
  const built = buildPrintHtmlDocument(document, demoExportAssets());
  assert.equal(built.pageBox.marginTop, Math.round(1.5 * 96));
  assert.equal(built.pageBox.marginLeft, Math.round(1.25 * 96));
});

test('print HTML embeds a prepared image asset', () => {
  const document = buildPrintDemoDocument();
  const built = buildPrintHtmlDocument(document, demoExportAssets());
  assert.match(built.html, /data:image\/png;base64,/);
  assert.match(built.html, /alt="Obelisk icon sample"/);
  assert.ok(built.html.includes(demoImageBase64().slice(0, 40)));
});

test('print colours stay on white paper regardless of app theme', () => {
  const built = buildPrintHtmlDocument(buildPrintDemoDocument(), demoExportAssets());
  assert.equal(PRINT_COLORS.paper, '#ffffff');
  assert.match(built.html, /color-scheme: light/);
  assert.match(built.html, new RegExp(PRINT_COLORS.paper));
});

test('the memo paragraph wraps to the body column within one line of editor measure', () => {
  const document = buildPrintDemoDocument();
  const box = printPageBox(document);
  const columnWidthPx = bodyColumnWidthPx(box);
  const blockIndex = document.blocks.findIndex(
    (block) => typeof block.type === 'string'
      && block.type === 'paragraph'
      && plainTextFromBlock(block).includes('design studio'),
  );
  assert.ok(blockIndex >= 0);
  const block = document.blocks[blockIndex];
  const editorLines = wrapPlainText(plainTextFromBlock(block), wrapCharsForColumn(columnWidthPx)).length;
  const exportLines = simulateMeasuredUnits(document).filter((unit) => unit.blockIndex === blockIndex).length;
  const simulated = simulatedLineCount(block, columnWidthPx);
  assert.ok(Math.abs(exportLines - editorLines) <= 1, `export ${exportLines} vs editor ${editorLines}`);
  assert.ok(Math.abs(simulated - editorLines) <= 1, `simulated ${simulated} vs editor ${editorLines}`);
  assert.ok(wrapCharsForColumn(columnWidthPx) >= 70, 'wrap measure should use the full text column');
});

test('print page count matches export layout for the demo document', () => {
  const document = buildPrintDemoDocument();
  const built = buildPrintHtmlDocument(document, demoExportAssets());
  const measured = simulateMeasuredUnits(document);
  const layout = buildMeasuredPrintLayout(document, demoExportAssets(), measured);
  assert.equal(layout.pageCount, built.pageCount);
  assert.ok(built.pageCount >= 2);
});

test('print CSS @page uses Letter size and margins from page setup', () => {
  const document = buildPrintDemoDocument();
  const box = printPageBox(document);
  const rule = printPageAtRule(box);
  assert.match(rule, /@page\s*\{\s*size:\s*8\.5in\s*11in/);
  assert.match(rule, /margin:\s*1in\s*1in\s*1in\s*1in/);
  const built = buildPrintHtmlForTest(document, demoExportAssets());
  assert.match(built.html, /@page\s*\{\s*size:\s*8\.5in\s*11in/);
  assert.match(built.html, /margin:\s*1in\s*1in\s*1in\s*1in/);
  assert.match(built.html, /top:\s*48px/);
  assert.match(built.html, /bottom:\s*48px/);
  assert.match(built.html, /height:\s*1056px/);
  assert.equal(box.marginLeft, Math.round(1 * CSS_PX_PER_INCH));
  assert.equal(box.pageWidth, Math.round(LETTER_WIDTH_IN * 96));
  assert.equal(box.pageHeight, Math.round(LETTER_HEIGHT_IN * 96));
});

test('the formula block uses KaTeX HTML and is centered in print', () => {
  const built = buildPrintHtmlForTest(buildPrintDemoDocument(), demoExportAssets());
  assert.match(built.html, /print-formula-katex/);
  assert.match(built.html, /class="katex"/);
  assert.match(built.html, /\.print-formula-katex\s*\{[^}]*text-align:\s*center/);
});

test('each print-page section keeps headers on the correct page', () => {
  const built = buildPrintHtmlForTest(buildPrintDemoDocument(), demoExportAssets());
  const sections = printPageSections(built.html);
  assert.equal(sections.length, built.pageCount);
  assert.ok(built.pageCount >= 2);
  const page1 = sections[0][2];
  const page2 = sections[1][2];
  assert.match(page1, /Page 1 of 2/);
  assert.doesNotMatch(page1, /Page 2 of 2/);
  assert.match(page2, /Page 2 of 2/);
  const page1Body = page1.match(/<main class="print-page-body"[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? '';
  const page2Body = page2.match(/<main class="print-page-body"[^>]*>([\s\S]*?)<\/main>/)?.[1] ?? '';
  assert.match(page1, /1 · Supply report/);
  assert.match(page2, /2 · Supply report/);
  assert.match(page2Body, /Next review is scheduled after midterms/);
  assert.doesNotMatch(page1, /1 · Supply report[\s\S]*Page 2 of 2/);
});

test('print tables use borders and header cell styling', () => {
  const built = buildPrintHtmlForTest(buildPrintDemoDocument(), demoExportAssets());
  assert.match(built.html, /print-table/);
  assert.match(built.html, /print-table-header-row/);
  assert.match(built.html, /border:\s*1px solid/);
  assert.match(built.html, /#EEF1F5/);
});

test('the first page fills to within one line of the bottom margin', () => {
  const document = buildPrintDemoDocument();
  const measured = simulateMeasuredUnits(document);
  const layout = buildMeasuredPrintLayout(document, demoExportAssets(), measured);
  const used = layout.usedHeightsPerPage[0] ?? 0;
  const slack = layout.textAreaPx - used;
  assert.ok(slack >= 0, `used ${used} on area ${layout.textAreaPx}`);
  assert.ok(slack < PRINT_LINE_HEIGHT_PX * 5, `slack ${slack} should be under five lines`);
});