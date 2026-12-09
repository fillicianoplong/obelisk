import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const copyUrl = new URL('../../../src/renderer/clipboard/copy-html.ts', import.meta.url);
const wordClipboardUrl = new URL('../../../src/renderer/clipboard/word-clipboard-html.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

test('Word HTML keeps syntax colors, quotes, checklists, and columns', async () => {
  const { blocksRichHtml, blocksPlainText } = await loadRenderer(copyUrl);
  const html = blocksRichHtml([
    {
      type: 'code',
      id: id(1),
      language: 'cpp',
      text: '#include <stdio.h>\nint main() { return 0; }\n',
    },
    {
      type: 'quote',
      id: id(2),
      content: [{ type: 'text', text: 'Quoted line', marks: { italic: true } }],
    },
    {
      type: 'list',
      id: id(3),
      style: 'checklist',
      items: [
        { level: 0, checked: true, content: [{ type: 'text', text: 'Done' }] },
        { level: 1, checked: false, content: [{ type: 'text', text: 'Later' }] },
      ],
    },
    {
      type: 'columns',
      id: id(4),
      columns: [
        { share: 0.5, blocks: [{ type: 'paragraph', id: id(5), align: 'left', content: [{ type: 'text', text: 'Left col' }] }] },
        { share: 0.5, blocks: [{ type: 'paragraph', id: id(6), align: 'left', content: [{ type: 'text', text: 'Right col' }] }] },
      ],
    },
    {
      type: 'table',
      id: id(7),
      headerRow: true,
      rows: [
        { cells: [{ kind: 'text', content: [{ type: 'text', text: 'A' }] }, { kind: 'text', content: [{ type: 'text', text: 'B' }] }] },
      ],
    },
  ]);
  assert.match(html, /<span style="color: #8A5A00; font-family: Consolas/);
  assert.match(html, /#include/);
  assert.match(html, /background-color: #F4F6F9/);
  assert.match(html, /font-family: Consolas, 'Courier New', monospace/);
  assert.match(html, /<br>/);
  assert.match(html, /<table[^>]*><tr><td[^>]*background-color: #F4F6F9/);
  assert.match(html, /<blockquote[^>]*border-left: 3px solid/);
  assert.match(html, /<input type="checkbox" checked disabled[^>]*style="/);
  assert.match(html, /<input type="checkbox" disabled[^>]*style="/);
  assert.match(html, /font-family: 'Segoe UI Symbol'/);
  assert.match(html, /Done<\/li>/);
  assert.match(html, /Later<\/li>/);
  assert.match(html, /border: none/);
  assert.match(html, /Left col/);
  assert.match(html, /Right col/);
  assert.match(html, /<table[^>]*border-collapse: collapse/);
  assert.match(html, /<th[^>]*>A<\/th>/);
  const text = blocksPlainText([
    { type: 'list', id: id(3), style: 'checklist', items: [{ level: 0, checked: true, content: [{ type: 'text', text: 'Done' }] }] },
  ]);
  assert.match(text, /\[x\] Done/);
});

test('OBL-304: clipboard HTML uses inline checkbox inputs and Segoe UI Symbol-glyphs', async () => {
  const { blocksRichHtml } = await loadRenderer(copyUrl);
  const html = blocksRichHtml([
    {
      type: 'list',
      id: id(30),
      style: 'checklist',
      items: [
        { level: 0, checked: true, content: [{ type: 'text', text: 'Checked item' }] },
        { level: 0, checked: false, content: [{ type: 'text', text: 'Open item' }] },
      ],
    },
  ]);
  assert.match(html, /<input type="checkbox" checked disabled style="[^"]*vertical-align: middle/);
  assert.match(html, /<input type="checkbox" disabled style="[^"]*vertical-align: middle/);
  assert.doesNotMatch(html, /class="/);
  assert.match(html, /<span style="[^"]*font-family: 'Segoe UI Symbol'[^"]*">\u2611<\/span>/);
  assert.match(html, /<span style="[^"]*font-family: 'Segoe UI Symbol'[^"]*">\u2610<\/span>/);
});

test('OBL-304: clipboard HTML keeps code syntax colours with inline font and line breaks', async () => {
  const { blocksRichHtml } = await loadRenderer(copyUrl);
  const html = blocksRichHtml([
    {
      type: 'code',
      id: id(31),
      language: 'javascript',
      text: 'const a = 1;\nreturn a;\n',
    },
  ]);
  assert.match(html, /<span style="color: #8F1FB0; font-family: Consolas/);
  assert.match(html, /<span style="[^"]*font-family: Consolas, 'Courier New', monospace[^"]*">return/);
  assert.match(html, /<br>/);
  assert.match(html, /<td[^>]*style="[^"]*background-color: #F4F6F9/);
  assert.doesNotMatch(html, /<pre[^>]*>/);
});

test('OBL-304: clipboard HTML wraps headings with color and highlight for Word', async () => {
  const { wordClipboardHtml } = await loadRenderer(wordClipboardUrl);
  const { blocksRichHtml } = await loadRenderer(copyUrl);
  const fragment = blocksRichHtml([
    {
      type: 'heading',
      id: id(10),
      level: 1,
      content: [{
        type: 'text',
        text: 'Colored title',
        marks: { color: '#c62828', highlight: '#fff59d', bold: true },
      }],
    },
  ]);
  const html = wordClipboardHtml(fragment);
  assert.match(html, /^<html><body><!--StartFragment-->/);
  assert.match(html, /<!--EndFragment--><\/body><\/html>$/);
  assert.match(html, /<h1[^>]*font-weight: bold[^>]*>/);
  assert.match(html, /color: #c62828/);
  assert.match(html, /background-color: #fff59d/);
  assert.match(html, /mso-highlight: #fff59d/);
  assert.match(html, /<h1[^>]*>.*Colored title.*<\/h1>/);
});

test('OBL-304: clipboard HTML keeps bold, italic, and color on body paragraphs for Word', async () => {
  const { wordClipboardHtml } = await loadRenderer(wordClipboardUrl);
  const { blocksRichHtml } = await loadRenderer(copyUrl);
  const fragment = blocksRichHtml([
    {
      type: 'paragraph',
      id: id(11),
      align: 'left',
      content: [{
        type: 'text',
        text: 'Styled body',
        marks: { bold: true, italic: true, color: '#1565c0' },
      }],
    },
  ]);
  const html = wordClipboardHtml(fragment);
  assert.match(html, /<b><i>/);
  assert.match(html, /color: #1565c0/);
  assert.match(html, />Styled body</);
});

test('OBL-304: clipboard HTML falls back to packaged signature bytes for Word paste', async () => {
  const { blocksRichHtml } = await loadRenderer(copyUrl);
  const { wordClipboardHtml } = await loadRenderer(wordClipboardUrl);
  const sha = 'd'.repeat(64);
  const fragment = blocksRichHtml([
    {
      type: 'signature',
      id: id(25),
      sha256: sha,
      line: true,
      width: 2,
      labels: [],
      align: 'left',
      blank: false,
    },
  ], {
    imageDataUrl: (hash) => (hash === sha ? 'data:image/png;base64,SIGSTORE' : null),
  });
  const html = wordClipboardHtml(fragment);
  assert.match(html, /src="data:image\/png;base64,SIGSTORE"/);
  assert.doesNotMatch(html, />Signature<\/p>/);
});

test('OBL-304: Word HTML embeds drawing ink and image bytes for paste', async () => {
  const { blocksRichHtml } = await loadRenderer(copyUrl);
  const sha = 'a'.repeat(64);
  const drawingId = id(20);
  const html = blocksRichHtml([
    {
      type: 'drawing',
      id: drawingId,
      width: 48,
      height: 24,
      strokes: [{ points: [{ x: 4, y: 12 }, { x: 44, y: 12 }], width: 3, color: '#112233' }],
    },
    {
      type: 'image',
      id: id(21),
      sha256: sha,
      width: 1,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'Red pixel',
    },
  ], {
    imageDataUrl: (hash) => (hash === sha ? 'data:image/png;base64,AAAA' : null),
    blockPngDataUrl: (block) => (
      block.type === 'drawing' ? 'data:image/png;base64,DRAW' : null
    ),
  });
  assert.match(html, /src="data:image\/png;base64,DRAW"/);
  assert.match(html, /src="data:image\/png;base64,AAAA"/);
  assert.match(html, /alt="Red pixel"/);
});

test('OBL-304: clipboard HTML keeps formatting runs and PNG data URLs for every media block', async () => {
  const { blocksRichHtml } = await loadRenderer(copyUrl);
  const { wordClipboardHtml } = await loadRenderer(wordClipboardUrl);
  const sha = 'b'.repeat(64);
  const fragment = blocksRichHtml([
    {
      type: 'paragraph',
      id: id(40),
      align: 'left',
      content: [{
        type: 'text',
        text: 'Bold red',
        marks: { bold: true, color: '#b71c1c' },
      }],
    },
    {
      type: 'image',
      id: id(41),
      sha256: sha,
      width: 2,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'Still',
    },
    {
      type: 'drawing',
      id: id(42),
      width: 40,
      height: 20,
      strokes: [{ points: [{ x: 2, y: 10 }, { x: 38, y: 10 }], width: 2, color: '#000' }],
    },
    { type: 'signature', id: id(43), sha256: 'c'.repeat(64), line: true, width: 2, labels: [], align: 'left', blank: false },
    { type: 'diagram', id: id(44), source: 'graph { a }', canvas: null },
  ], {
    imageDataUrl: (hash) => (hash === sha ? 'data:image/gif;base64,R0lG' : null),
    blockPngDataUrl: (block) => {
      if (block.type === 'drawing') {
        return 'data:image/png;base64,DRAWPNG';
      }
      if (block.type === 'signature') {
        return 'data:image/png;base64,SIGNPNG';
      }
      if (block.type === 'diagram') {
        return 'data:image/png;base64,DIAGPNG';
      }
      return null;
    },
  });
  const html = wordClipboardHtml(fragment);
  assert.match(html, /<b>/);
  assert.match(html, /color: #b71c1c/);
  assert.match(html, /src="data:image\/gif;base64,R0lG"/);
  assert.match(html, /src="data:image\/png;base64,DRAWPNG"/);
  assert.match(html, /src="data:image\/png;base64,SIGNPNG"/);
  assert.match(html, /src="data:image\/png;base64,DIAGPNG"/);
});

test('Word HTML includes every copied block type', async () => {
  const { blocksRichHtml } = await loadRenderer(copyUrl);
  const html = blocksRichHtml([
    { type: 'heading', id: id(1), level: 1, indents: { left: 0.5, first: 0, hanging: 0 }, content: [{ type: 'text', text: 'Title' }] },
    { type: 'divider', id: id(2) },
    { type: 'image', id: id(3), sha256: 'a'.repeat(64), width: 2, rotation: 0, flipHorizontal: false, flipVertical: false, alt: 'Cat' },
    { type: 'formula', id: id(4), latex: 'x^2' },
    { type: 'drawing', id: id(5) },
    { type: 'signature', id: id(6) },
    { type: 'diagram', id: id(7) },
    { type: 'pageBreak', id: id(8) },
  ]);
  assert.match(html, /<h1[^>]*margin-left: 0.5in[^>]*>Title<\/h1>/);
  assert.match(html, /<hr /);
  assert.match(html, /alt="Cat"/);
  assert.match(html, /Formula: x\^2/);
  assert.match(html, /Drawing/);
  assert.match(html, /Signature/);
  assert.match(html, /Diagram/);
  assert.match(html, /page-break-before: always/);
});
