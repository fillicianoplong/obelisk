import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import katex from 'katex';
import {
  blockId,
  headerParagraph,
  imageManifest,
  minimalDocument,
  paragraph,
  textRun,
} from '../../scripts/make-hostile-fixtures/documents.mjs';

const DEMO_FORMULA_LATEX = String.raw`\frac{a+b}{c}`;

function demoFormulaKatexHtml() {
  try {
    return katex.renderToString(DEMO_FORMULA_LATEX, {
      output: 'html',
      throwOnError: false,
      displayMode: true,
      trust: false,
      strict: 'ignore',
    });
  } catch {
    return '';
  }
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function demoImageBytes() {
  const icon = path.join(root, 'packaging', 'icons', 'obelisk-256.png');
  return readFileSync(icon);
}

export function demoImageBase64() {
  return demoImageBytes().toString('base64');
}

export function demoImageSha256() {
  return createHash('sha256').update(demoImageBytes()).digest('hex');
}

export function demoPrintManifest(writer = '0.1.71.0') {
  const bytes = demoImageBytes();
  return imageManifest(writer, {
    sha256: demoImageSha256(),
    type: 'png',
    bytes: bytes.length,
    frames: 1,
    width: 256,
    height: 256,
  });
}

export function buildPrintDemoDocument() {
  const document = minimalDocument([
    { type: 'heading', id: blockId(10), level: 1, content: [textRun('Quarterly Supply Report')] },
    { type: 'heading', id: blockId(11), level: 2, content: [textRun('Studio restock')] },
    paragraph(12, [textRun(
      'This memo records the items ordered for the design studio before the spring term. '
      + 'Totals include tax only where noted on the vendor invoice.',
    )]),
    paragraph(13, [textRun(
      'Delivery is expected within five business days. Store receipts in the project folder after the shipment arrives.',
    )]),
    {
      type: 'list',
      id: blockId(14),
      style: 'bulleted',
      items: [
        { level: 0, content: [textRun('Verify counts against the packing slip.')] },
        { level: 0, content: [textRun('Photograph damaged cartons before disposal.')] },
        { level: 0, content: [textRun('Update the shared price table for the team.')] },
      ],
    },
    {
      type: 'table',
      id: blockId(15),
      headerRow: true,
      columnWidths: [2.5, 1, 1.5],
      rows: [
        {
          cells: [
            { kind: 'text', content: [{ type: 'text', text: 'Item', marks: { bold: true } }] },
            { kind: 'text', content: [{ type: 'text', text: 'Qty', marks: { bold: true } }] },
            { kind: 'text', content: [{ type: 'text', text: 'Price', marks: { bold: true } }] },
          ],
        },
        {
          cells: [
            { kind: 'text', content: [{ type: 'text', text: 'Notebook' }] },
            { kind: 'text', content: [{ type: 'text', text: '2' }] },
            { kind: 'text', content: [{ type: 'text', text: '$4.50' }] },
          ],
        },
        {
          cells: [
            { kind: 'text', content: [{ type: 'text', text: 'Brush pen set' }] },
            { kind: 'text', content: [{ type: 'text', text: '1' }] },
            { kind: 'text', content: [{ type: 'text', text: '$18.00' }] },
          ],
        },
      ],
    },
    {
      type: 'image',
      id: blockId(16),
      sha256: demoImageSha256(),
      width: 2.25,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'Obelisk icon sample',
    },
    { type: 'formula', id: blockId(17), latex: String.raw`\frac{a+b}{c}` },
    { type: 'diagram', id: blockId(18), source: 'flowchart LR\n  A-->B' },
    paragraph(19, [textRun(
      'After the shipment arrives, compare the invoice line items to what was packed. '
      + 'Discrepancies above five percent need a note in the shared ledger.',
    )]),
    paragraph(20, [textRun(
      'The studio keeps a printed copy of this report in the supply cabinet for walk-in students.',
    )]),
    paragraph(21, [textRun(
      'Next review is scheduled after midterms, when the illustration class places its bulk order.',
    )]),
    paragraph(22, [textRun(
      'Until then, route urgent requests through the faculty supply form rather than ad-hoc purchases.',
    )]),
    paragraph(23, [textRun(
      'Faculty leads should attach receipts to the shared folder within two business days of delivery. '
      + 'The finance office reconciles totals monthly and publishes a summary for the department chair.',
    )]),
    paragraph(24, [textRun(
      'Student assistants may borrow spare supplies only after signing the checkout sheet kept in the cabinet. '
      + 'Returned items must match the condition noted at checkout or the charge posts to the studio budget.',
    )]),
    paragraph(25, [textRun(
      'Ink and paper stock rotates on a six-week cycle; the next count is due before finals week. '
      + 'Order quantities for illustration courses should include ten percent spare for classroom demos.',
    )]),
  ]);
  document.header = headerParagraph(1, [
    { type: 'text', text: 'Obelisk Studio — ' },
    { type: 'pageField', kind: 'page', format: 'page-of-n' },
  ]);
  document.footer = {
    ...headerParagraph(2, [
      { type: 'pageField', kind: 'page', format: 'decimal' },
      { type: 'text', text: ' · Supply report' },
    ]),
    align: 'center',
  };
  document.view = 'pages';
  return document;
}

export function demoParagraphSnippets() {
  const doc = buildPrintDemoDocument();
  const snippets = [];
  for (const block of doc.blocks) {
    if (block && typeof block === 'object' && block.type === 'paragraph' && Array.isArray(block.content)) {
      const text = block.content
        .filter((part) => part && typeof part === 'object' && part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('');
      if (text.length > 0) {
        snippets.push(text);
      }
    }
  }
  return snippets;
}

export function demoExportAssets() {
  const png = demoImageBase64();
  return {
    mathml: [demoFormulaKatexHtml()],
    formulaPngs: [''],
    firstFramePngs: [png, ''],
    images: [png, ''],
  };
}