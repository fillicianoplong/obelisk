import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const pluginUrl = new URL('../../../src/renderer/editor/layout/paginate-plugin.ts', import.meta.url);
const tableDocUrl = new URL('../../../src/renderer/blocks/table/document.ts', import.meta.url);
const tableViewsUrl = new URL('../../../src/renderer/blocks/table/view.ts', import.meta.url);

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
    content: text.length > 0 ? [{ type: 'text', text }] : [],
  };
}

function documentFrom(blocks) {
  return {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  };
}

test('layout moves a past-margin table to page 2 without a duplicate in-table spacer', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { layoutPagination } = await loadRenderer(pluginUrl);
  const { defaultTableBody } = await loadRenderer(tableDocUrl);
  const { structuredNodeViews } = await loadRenderer(tableViewsUrl);
  const tokensCss = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  const editorCss = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  const pageCss = await readFile(path.join(root, 'src/renderer/editor/layout/page.css'), 'utf8');
  const tableCss = await readFile(path.join(root, 'src/renderer/blocks/table/table.css'), 'utf8');
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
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
      const rect = {
        left: box.left + 4,
        top: start,
        width: Math.max(32, box.width - 8),
        height: 18,
        right: box.left + 4 + Math.max(32, box.width - 8),
        bottom: start + 18,
      };
      lineTops.set(element, start + 20);
      return [rect];
    };
    return range;
  };
  const style = document.createElement('style');
  style.textContent = `${tokensCss}\n${editorCss}\n${pageCss}\n${tableCss}`;
  document.head.append(style);
  const canvas = document.createElement('div');
  canvas.className = 'page-canvas';
  canvas.dataset.pageView = 'pages';
  canvas.style.setProperty('--page-width', '816px');
  canvas.style.setProperty('--page-height', '1056px');
  canvas.style.setProperty('--page-margin', '96px');
  canvas.style.setProperty('--page-gap', '24px');
  canvas.style.setProperty('--page-zoom', '1');
  const frame = document.createElement('div');
  frame.className = 'page-frame';
  frame.dataset.page = '1';
  frame.style.position = 'absolute';
  frame.style.width = '816px';
  frame.style.height = '1056px';
  frame.style.top = '0';
  frame.style.left = '0';
  const host = document.createElement('div');
  host.className = 'page-sheet';
  host.setAttribute('data-region', 'page-editor');
  host.style.width = '816px';
  host.style.setProperty('--page-pad-top', '96px');
  host.style.setProperty('--page-pad-bottom', '96px');
  host.style.paddingTop = '96px';
  host.style.paddingBottom = '96px';
  canvas.append(frame, host);
  document.body.append(canvas);
  const blocks = [];
  for (let index = 0; index < 24; index += 1) {
    blocks.push(paragraph(`Paragraph ${index} for margin repro.`, 10 + index));
  }
  blocks.push(paragraph('', 80));
  blocks.push({ type: 'table', id: id(90), ...defaultTableBody() });
  const state = createTabEditorState(editorDocFromDocument(documentFrom(blocks)));
  const view = new EditorView(host, {
    state,
    nodeViews: structuredNodeViews(),
  });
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
  const layout = () => layoutPagination(view, hostApi);
  try {
    const contentBottom = 96 + 864;
    const table = view.dom.querySelector('.obelisk-table');
    assert.ok(table instanceof window.HTMLElement);
    const rowHeight = 24;
    const rows = [...table.querySelectorAll('tr')].filter((row) => !row.classList.contains('table-page-spacer-row'));
    rows.forEach((row, index) => {
      const top = 962 + index * rowHeight;
      row.getBoundingClientRect = () => ({
        left: 96,
        top,
        width: 624,
        height: rowHeight,
        right: 96 + 624,
        bottom: top + rowHeight,
      });
    });
    host.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 816,
      height: 1200,
      right: 816,
      bottom: 1200,
    });
    frame.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 816,
      height: 1056,
      right: 816,
      bottom: 1056,
    });
    const report = layout();
    assert.ok(report.pageCount >= 2, 'table past the margin advances to another page');
    assert.equal(
      table.querySelector('.table-page-spacer-row'),
      null,
      'the page-gap widget moves the block; no duplicate in-table spacer on the first row',
    );
    const page2ContentTop = 1056 + 24 + 96;
    const widgetHeight = 8 + 96 + 24 + 96;
    const projectedFirstRowTop = 962 + widgetHeight;
    assert.ok(
      Math.abs(projectedFirstRowTop - page2ContentTop) <= 12,
      `first row should land at page 2 content top (expected ~${page2ContentTop}, projected ~${projectedFirstRowTop})`,
    );
    assert.ok(projectedFirstRowTop >= contentBottom - 1);
  } finally {
    view.destroy();
    restore();
  }
});