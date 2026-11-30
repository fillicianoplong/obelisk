import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPrintHtmlDocument } from '../../../dist/shared/print/html-document.js';
import { DEFAULT_DIAGRAM_SOURCE } from '../../../dist/shared/diagram/default-source.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../dist/shared/drawing/pad-size.js';
import { blockId, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';

test('print HTML includes body text and drawing markup for mixed blocks', () => {
  const drawing = { width: DEFAULT_DRAWING_WIDTH, height: DEFAULT_DRAWING_HEIGHT, strokes: [] };
  const document = minimalDocument([
    paragraph(3, [textRun('Export this sentence.')]),
    { type: 'heading', id: blockId(4), level: 2, content: [textRun('Heading')] },
    {
      type: 'drawing',
      id: blockId(5),
      ...drawing,
      strokes: [{ points: [{ x: 10, y: 10 }, { x: 40, y: 40 }], width: 4, color: '#000000' }],
    },
    { type: 'diagram', id: blockId(6), source: DEFAULT_DIAGRAM_SOURCE },
  ]);
  const built = buildPrintHtmlDocument(document, {
    mathml: [],
    formulaPngs: [],
    firstFramePngs: [],
    images: [],
  });
  assert.match(built.html, /Export this sentence\./);
  assert.match(built.html, /print-drawing/);
  assert.match(built.html, /<polyline/);
});