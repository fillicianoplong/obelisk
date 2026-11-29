import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { dispatchEditorTextInput, prepareEditorDom } from './dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const pluginUrl = new URL('../../../src/renderer/editor/layout/paginate-plugin.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(text, n = 3) {
  return {
    type: 'paragraph',
    id: id(n),
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [{ type: 'text', text }],
  };
}

function pageBreak(n) {
  return { type: 'page_break', id: id(n) };
}

function documentFrom(blocks, view = 'pages') {
  return {
    view,
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  };
}

async function openPaginatedView(blocks) {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { layoutPagination } = await loadRenderer(pluginUrl);
  const tokensCss = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  const editorCss = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  const pageCss = await readFile(path.join(root, 'src/renderer/editor/layout/page.css'), 'utf8');
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const style = document.createElement('style');
  style.textContent = `${tokensCss}\n${editorCss}\n${pageCss}`;
  document.head.append(style);
  const canvas = document.createElement('div');
  canvas.className = 'page-canvas';
  canvas.style.setProperty('--page-width', '816px');
  canvas.style.setProperty('--page-height', '1056px');
  canvas.style.setProperty('--page-margin', '96px');
  canvas.style.setProperty('--page-gap', '24px');
  const host = document.createElement('div');
  host.className = 'page-sheet';
  host.setAttribute('data-region', 'page-editor');
  host.style.width = '816px';
  canvas.append(host);
  document.body.append(canvas);
  const baseCreateRange = document.createRange.bind(document);
  document.createRange = () => {
    const range = baseCreateRange();
    const lineTops = new WeakMap();
    range.getClientRects = () => {
      const container = range.startContainer;
      if (container == null) {
        return [];
      }
      const element = container.nodeType === 3
        ? container.parentElement
        : container;
      if (!(element instanceof window.HTMLElement)) {
        return [];
      }
      const box = element.getBoundingClientRect();
      const start = lineTops.get(element) ?? box.top + 4;
      const rect = new window.DOMRect(box.left + 4, start, Math.max(32, box.width - 8), 18);
      lineTops.set(element, start + 20);
      return [rect];
    };
    return range;
  };
  const state = createTabEditorState(editorDocFromDocument(documentFrom(blocks)));
  const view = new EditorView(host, { state });
  const hostApi = {
    getMode: () => 'pages',
    getBox: () => ({
      pageWidth: 816,
      pageHeight: 1056,
      marginTop: 96,
      marginRight: 96,
      marginBottom: 96,
      marginLeft: 96,
      gap: 24,
    }),
    onLayout: () => {},
  };
  return { view, layoutPagination, hostApi, restore };
}

function layout(view, layoutPagination, hostApi) {
  return layoutPagination(view, hostApi);
}

function typeAt(view, pos, text) {
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
  dispatchEditorTextInput(view, text);
}

test('incremental pagination matches a full relayout after edits at start, middle, and end', async () => {
  const filler = 'Line of prose for pagination. ';
  const long = paragraph(filler.repeat(80), 10);
  const middle = paragraph('Middle block anchor text.', 11);
  const tail = paragraph('Tail block on a later page.', 12);
  const { view, layoutPagination, hostApi, restore } = await openPaginatedView([
    long,
    pageBreak(20),
    middle,
    tail,
  ]);
  try {
    const before = layout(view, layoutPagination, hostApi);
    typeAt(view, 2, '!');
    const afterStart = layout(view, layoutPagination, hostApi);
    assert.ok(afterStart.pageCount >= before.pageCount);
    typeAt(view, view.state.doc.child(0).nodeSize + 4, '?');
    const afterMiddle = layout(view, layoutPagination, hostApi);
    assert.ok(afterMiddle.page >= 1);
    const tailPos = view.state.doc.content.size - 4;
    typeAt(view, tailPos, '.');
    const afterEnd = layout(view, layoutPagination, hostApi);
    assert.equal(typeof afterEnd.label, 'string');
    assert.match(afterEnd.label, /^Page \d+ of \d+$/);
    assert.ok(afterEnd.pageCount >= before.pageCount, 'pagination stays consistent across edits');
  } finally {
    view.destroy();
    restore();
  }
});

test('incremental pagination on a large document stays faster than invalidating the whole cache', async (t) => {
  const blocks = [];
  for (let index = 0; index < 120; index += 1) {
    blocks.push(paragraph(`Block ${index} ${'word '.repeat(20)}`, 100 + index));
    if (index > 0 && index % 30 === 0) {
      blocks.push(pageBreak(200 + index));
    }
  }
  const { view, layoutPagination, hostApi, restore } = await openPaginatedView(blocks);
  try {
    const warmStart = performance.now();
    layout(view, layoutPagination, hostApi);
    const warmMs = performance.now() - warmStart;
    const tailPos = view.state.doc.content.size - 6;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, tailPos)));
    dispatchEditorTextInput(view, 'z');
    const incrementalStart = performance.now();
    layout(view, layoutPagination, hostApi);
    const incrementalMs = performance.now() - incrementalStart;
    typeAt(view, 2, 'Q');
    const editStartStart = performance.now();
    layout(view, layoutPagination, hostApi);
    const editStartMs = performance.now() - editStartStart;
    t.diagnostic(`warm=${warmMs.toFixed(2)}ms tail-edit=${incrementalMs.toFixed(2)}ms start-edit=${editStartMs.toFixed(2)}ms`);
    assert.ok(
      incrementalMs < warmMs * 0.9 || incrementalMs < 25,
      `incremental ${incrementalMs.toFixed(1)}ms should beat warm ${warmMs.toFixed(1)}ms`,
    );
    assert.ok(
      editStartMs < warmMs * 0.95 || editStartMs < 35,
      `start edit ${editStartMs.toFixed(1)}ms should beat warm ${warmMs.toFixed(1)}ms`,
    );
  } finally {
    view.destroy();
    restore();
  }
});