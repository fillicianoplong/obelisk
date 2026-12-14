import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const pointerUrl = new URL('../../../src/renderer/editor/layout/page-pointer.ts', import.meta.url);
const handleUrl = new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url);

function lineRect(top, left, width, height) {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  };
}

function stubVisualLines(content, lines) {
  const doc = content.ownerDocument;
  const origCreateRange = doc.createRange.bind(doc);
  doc.createRange = () => {
    const range = origCreateRange();
    const origSelect = range.selectNodeContents.bind(range);
    range.selectNodeContents = (node) => {
      origSelect(node);
      range.getClientRects = () => lines.map((rect) => ({
        ...rect,
        x: rect.left,
        y: rect.top,
        toJSON: () => rect,
      }));
    };
    return range;
  };
  content.getBoundingClientRect = () => {
    const first = lines[0];
    const last = lines[lines.length - 1];
    return {
      left: first.left,
      top: first.top,
      width: first.width,
      height: last.bottom - first.top,
      right: first.left + first.width,
      bottom: last.bottom,
    };
  };
}

function paragraphDocument(text) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: {
      id: '00000000-0000-4000-8000-000000000001',
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [],
    },
    footer: {
      id: '00000000-0000-4000-8000-000000000002',
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [],
    },
    blocks: [{
      type: 'paragraph',
      id: '00000000-0000-4000-8000-000000000003',
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [{ type: 'text', text }],
    }],
  };
}

test('blank textblock clicks use caret placement helpers instead of block selection', async () => {
  const dragSource = await readFile(
    path.join(root, 'src/renderer/editor/text-pointer-drag-plugin.ts'),
    'utf8',
  );
  const paginateSource = await readFile(
    path.join(root, 'src/renderer/editor/layout/paginate-plugin.ts'),
    'utf8',
  );
  assert.match(dragSource, /textblockBlankCaretPos/);
  assert.doesNotMatch(dragSource, /dispatchTextblockBlankCaret\(view, event/);
  assert.doesNotMatch(dragSource, /selectBlockByIndex/);
  assert.match(paginateSource, /dispatchTextblockBlankCaret/);
  assert.doesNotMatch(
    paginateSource,
    /node\.isTextblock && !onInk[\s\S]*selectBlockByIndex/,
  );
});

test('caretPosForTextblockBlank lands on the correct line end for padding and trailing clicks', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const {
    caretPosForTextblockBlank,
    dispatchTextblockBlankCaret,
  } = await loadRenderer(pointerUrl);
  const { blockContentElement } = await loadRenderer(handleUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  if (typeof window.DOMRect !== 'function') {
    window.DOMRect = class DOMRect {
      constructor(x, y, width, height) {
        this.x = x;
        this.y = y;
        this.left = x;
        this.top = y;
        this.width = width;
        this.height = height;
        this.right = x + width;
        this.bottom = y + height;
      }
    };
    globalThis.DOMRect = window.DOMRect;
  }
  const restore = prepareEditorDom(document, window);

  const text = 'Alpha line.\nSecond line here.';
  const editorDoc = editorDocFromDocument(paragraphDocument(text));
  const textStart = 1;
  const textEnd = textStart + text.length;
  const firstLineEnd = textStart + 'Alpha line.'.length;

  const host = document.createElement('div');
  host.className = 'page-sheet';
  document.body.append(host);
  const view = new EditorView(host, { state: createTabEditorState(editorDoc) });

  const content = blockContentElement(view, 0);
  assert.ok(content instanceof window.HTMLElement);
  stubVisualLines(content, [
    lineRect(100, 40, 200, 20),
    lineRect(130, 40, 220, 20),
  ]);

  view.posAtCoords = ({ left, top }) => {
    if (top >= 125) {
      return { pos: textEnd };
    }
    if (left >= 210) {
      return { pos: firstLineEnd };
    }
    return { pos: textStart };
  };
  view.coordsAtPos = (pos) => {
    const secondLine = pos > firstLineEnd;
    return {
      left: 40,
      right: secondLine ? 250 : 220,
      top: secondLine ? 130 : 100,
      bottom: secondLine ? 150 : 120,
    };
  };

  const lineOneEnd = caretPosForTextblockBlank(view, 0, 280, 110);
  const lineTwoEnd = caretPosForTextblockBlank(view, 0, 300, 140);
  const belowLast = caretPosForTextblockBlank(view, 0, 300, 170);
  const paddingRight = caretPosForTextblockBlank(view, 0, 350, 120);

  assert.equal(lineOneEnd, firstLineEnd, 'click to the right of line one');
  assert.equal(lineTwoEnd, textEnd, 'click on second row');
  assert.equal(belowLast, textEnd, 'click below last line');
  assert.ok(paddingRight >= firstLineEnd && paddingRight <= textEnd, 'padding maps to caret in block');

  assert.ok(
    dispatchTextblockBlankCaret(view, 320, 135, textStart + 4),
    'collapsed caret for non-ink click',
  );
  const { selection } = view.state;
  assert.ok(selection instanceof TextSelection);
  assert.equal(selection.from, selection.to, 'no block selection');
  assert.equal(selection.from, textEnd, 'caret at line end');
  assert.ok(selection.$from.parent.isTextblock);

  view.destroy();
  restore();
});

test('centered heading clicks resolve to the heading block, not the paragraph below', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const {
    posAtCoordsForEditor,
    dispatchTextblockBlankCaret,
    textblockBlankCaretPos,
  } = await loadRenderer(pointerUrl);
  const { blockPosAtIndex } = await loadRenderer(handleUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  globalThis.Element = window.Element;
  const editorDoc = editorDocFromDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: {
      id: '00000000-0000-4000-8000-000000000001',
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [],
    },
    footer: {
      id: '00000000-0000-4000-8000-000000000002',
      align: 'left',
      lineSpacing: 'single',
      spaceBefore: 0,
      spaceAfter: 0,
      indents: { left: 0, first: 0, hanging: 0 },
      content: [],
    },
    blocks: [
      {
        type: 'heading',
        id: '00000000-0000-4000-8000-000000000010',
        level: 2,
        align: 'center',
        lineSpacing: 'single',
        spaceBefore: 0,
        spaceAfter: 0,
        content: [{ type: 'text', text: 'Section title' }],
      },
      {
        type: 'paragraph',
        id: '00000000-0000-4000-8000-000000000011',
        align: 'left',
        lineSpacing: 'single',
        spaceBefore: 0,
        spaceAfter: 0,
        indents: { left: 0, first: 0, hanging: 0 },
        content: [{ type: 'text', text: 'Body below' }],
      },
    ],
  });
  const host = document.createElement('div');
  host.className = 'page-sheet';
  document.body.append(host);
  const view = new EditorView(host, { state: createTabEditorState(editorDoc) });
  const h2 = view.dom.querySelector('h2');
  const paragraph = view.dom.querySelector('p');
  assert.ok(h2 instanceof window.HTMLElement);
  assert.ok(paragraph instanceof window.HTMLElement);
  const headingRect = { top: 80, left: 60, right: 560, bottom: 112, width: 500, height: 32, x: 60, y: 80 };
  const bodyRect = { top: 128, left: 60, right: 560, bottom: 156, width: 500, height: 28, x: 60, y: 128 };
  h2.getBoundingClientRect = () => headingRect;
  paragraph.getBoundingClientRect = () => bodyRect;
  const nodeDom = view.nodeDOM.bind(view);
  view.nodeDOM = (p) => {
    const headingPos = blockPosAtIndex(view.state.doc, 0);
    const bodyPos = blockPosAtIndex(view.state.doc, 1);
    if (p >= headingPos && p < headingPos + view.state.doc.child(0).nodeSize) {
      return h2;
    }
    if (p >= bodyPos && p < bodyPos + view.state.doc.child(1).nodeSize) {
      return paragraph;
    }
    return nodeDom(p);
  };
  const headingStart = blockPosAtIndex(view.state.doc, 0) + 1;
  const headingEnd = headingStart + 'Section title'.length;
  const bodyStart = blockPosAtIndex(view.state.doc, 1) + 1;
  view.posAtCoords = ({ left, top }) => {
    if (top >= bodyRect.top - 4) {
      return { pos: bodyStart };
    }
    if (left >= 400) {
      return { pos: headingEnd };
    }
    return { pos: headingStart };
  };
  view.coordsAtPos = (pos) => {
    if (pos >= bodyStart) {
      return { left: 60, right: 120, top: 128, bottom: 156 };
    }
    return { left: 220, right: 400, top: 88, bottom: 106 };
  };
  stubVisualLines(h2, [lineRect(88, 220, 180, 18)]);

  const inkHit = posAtCoordsForEditor(view, 300, 96);
  assert.ok(inkHit !== null);
  assert.ok(
    inkHit.pos >= headingStart && inkHit.pos <= headingEnd,
    'press on heading text maps into the heading',
  );

  const hitX = 520;
  const hitY = 96;
  const hit = posAtCoordsForEditor(view, hitX, hitY);
  assert.ok(hit !== null);
  const blank = textblockBlankCaretPos(view, hitX, hitY, hit.pos);
  assert.ok(blank !== null);
  assert.ok(blank >= headingStart && blank <= headingEnd, 'caret stays inside the heading');
  assert.ok(dispatchTextblockBlankCaret(view, hitX, hitY, hit.pos));
  assert.notEqual(
    view.state.selection.from,
    bodyStart,
    'blank heading click must not jump into the paragraph below',
  );
  assert.ok(
    view.state.selection.from >= headingStart && view.state.selection.from <= headingEnd,
    'blank heading click keeps the caret inside the heading',
  );

  view.destroy();
  restore();
});

test('blank-space press can start a drag selection from the blank caret anchor', async () => {
  const dragSource = await readFile(
    path.join(root, 'src/renderer/editor/text-pointer-drag-plugin.ts'),
    'utf8',
  );
  assert.match(dragSource, /blankAnchor/);
  assert.match(dragSource, /extendCharacterSelection/);
  assert.match(dragSource, /if \(!dragging && blankAnchor !== null\)/);
});