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
const commandsUrl = new URL('../../../src/renderer/blocks/table/commands.ts', import.meta.url);
const spacingUrl = new URL('../../../src/renderer/editor/paragraph-spacing-plugin.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const { newBlockId } = await loadRenderer(new URL('../../../src/renderer/editor/block-id.ts', import.meta.url));

function headerFooter(id) {
  return {
    id,
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [],
  };
}

test('table immediately followed by a large image moves the image to the next page', async () => {
  const pluginUrl = new URL('../../../src/renderer/editor/layout/paginate-plugin.ts', import.meta.url);
  const paginateUrl = new URL('../../../src/renderer/editor/layout/paginate.ts', import.meta.url);
  const { flowUnitsFromRaw } = await loadRenderer(pluginUrl);
  const { paginateFlow, letterPageBox, textAreaHeight } = await loadRenderer(paginateUrl);
  const box = letterPageBox();
  const limit = textAreaHeight(box);
  const tableBottom = 96 + (limit - 24);
  const imageTop = tableBottom - 40;
  const imageBottom = imageTop + 180;
  const { units } = flowUnitsFromRaw(null, [
    {
      kind: 'line',
      pos: 1,
      blockPos: 0,
      top: 96,
      bottom: tableBottom,
      startsBlock: true,
    },
    {
      kind: 'line',
      pos: 20,
      blockPos: 19,
      top: imageTop,
      bottom: imageBottom,
      startsBlock: true,
      atomic: true,
      spacerAtBlock: true,
    },
  ], 96);
  assert.ok(units[1].height > 0, 'overlapping atomic image keeps band height for layout');
  const layout = paginateFlow(units, box);
  assert.equal(layout.pageCount, 2);
  assert.equal(layout.unitPage[1], 1, 'image unit belongs on page two');
  const spacer = layout.spacers.find((item) => item.pos === 19);
  assert.ok(spacer, 'page spacer precedes the image block');
});

test('a caret between a table and an image does not keep a line box or a top margin', async () => {
  const editorCss = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  const imageCss = await readFile(path.join(root, 'src/renderer/blocks/image/image.css'), 'utf8');
  assert.match(editorCss, /\.page-sheet p\[data-caret-only='true'\]\s*\{[^}]*height:\s*0/);
  assert.match(imageCss, /\.page-flow-spacer \+ \.image-block/);
  assert.match(imageCss, /max-width:\s*100%/);
  const { paginateFlow, letterPageBox, textAreaHeight } = await loadRenderer(
    new URL('../../../src/renderer/editor/layout/paginate.ts', import.meta.url),
  );
  const box = letterPageBox();
  const limit = textAreaHeight(box);
  const tableHeight = limit - 30;
  const imageHeight = 120;
  const layout = paginateFlow([
    { pos: 1, blockPos: 0, height: tableHeight, kind: 'line', startsBlock: true },
    { pos: 20, blockPos: 19, height: 0, kind: 'line', startsBlock: true },
    { pos: 22, blockPos: 21, height: imageHeight, kind: 'line', startsBlock: true },
  ], box);
  assert.equal(layout.unitPage[0], 0);
  assert.equal(layout.unitPage[2], 1);
  const spacer = layout.spacers.find((item) => item.pos === 21);
  assert.ok(spacer, 'image moves with a page spacer');
  const expected = (limit - tableHeight) + box.marginBottom + box.gap + box.marginTop;
  assert.equal(spacer.height, expected);
});

test('a table insert does not leave a caret-only spacer paragraph', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { insertTableCommand } = await loadRenderer(commandsUrl);
  const { syncParagraphSpacingDom } = await loadRenderer(spacingUrl);
  const { blockPosAtIndex } = await loadRenderer(new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url));
  const { assertComplexBlockSelected } = await import('./assert-complex-selection.mjs');
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  host.className = 'page-sheet';
  document.body.append(host);
  let state = createTabEditorState();
  let inserted = state;
  assert.equal(insertTableCommand()(state, (tr) => {
    inserted = state.apply(tr);
  }), true);
  let tableIndex = -1;
  inserted.doc.forEach((node, _offset, index) => {
    if (node.type.name === 'structured_block' && node.attrs.blockType === 'table') {
      tableIndex = index;
    }
  });
  assert.ok(tableIndex >= 0);
  assert.equal(inserted.doc.childCount, tableIndex + 1);
  assertComplexBlockSelected(inserted, blockPosAtIndex, tableIndex);
  const view = new EditorView(host, { state: inserted });
  try {
    syncParagraphSpacingDom(view, {
      view: 'pages',
      page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
      header: headerFooter(newBlockId()),
      footer: headerFooter(newBlockId()),
      blocks: [],
    });
    const paragraphs = [...host.querySelectorAll('p')];
    assert.equal(paragraphs.every((node) => node.dataset.caretOnly !== 'true'), true);
  } finally {
    view.destroy();
    restore();
  }
});

test('owner #13: caret-only paragraph between structured blocks does not reserve layout height', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { createTableNode } = await loadRenderer(commandsUrl);
  const { defaultTableBody } = await loadRenderer(new URL('../../../src/renderer/blocks/table/document.ts', import.meta.url));
  const { syncParagraphSpacingDom } = await loadRenderer(spacingUrl);
  const { documentFromEditorDoc } = await loadRenderer(mappingUrl);
  const tableBody = defaultTableBody();
  const formatCss = await readFile(path.join(root, 'src/renderer/editor/format/csp-format.css'), 'utf8');
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const style = document.createElement('style');
  style.textContent = formatCss;
  document.head.append(style);
  const host = document.createElement('div');
  host.className = 'page-sheet';
  document.body.append(host);
  let state = createTabEditorState();
  const firstId = newBlockId();
  const middleId = newBlockId();
  const secondId = newBlockId();
  const tableOne = createTableNode(state.schema, { type: 'table', id: firstId, ...tableBody }, firstId);
  const caretParagraph = state.schema.nodes.paragraph.create({ blockId: middleId });
  const tableTwo = createTableNode(state.schema, { type: 'table', id: secondId, ...tableBody, headerRow: false }, secondId);
  state = state.apply(state.tr.replaceWith(0, state.doc.content.size, [tableOne, caretParagraph, tableTwo]));
  assert.equal(state.doc.childCount, 3);
  assert.equal(state.doc.child(1).type.name, 'paragraph');
  assert.equal(state.doc.child(1).content.size, 0);
  const base = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: headerFooter(newBlockId()),
    footer: headerFooter(newBlockId()),
    defaultLineSpacing: 'single',
    defaultParagraph: { align: 'left', spaceBefore: 0, spaceAfter: 8, indents: { left: 0, first: 0, hanging: 0 } },
    blocks: [],
  };
  const documentModel = documentFromEditorDoc(base, state.doc, newBlockId).document;
  const view = new EditorView(host, { state });
  try {
    syncParagraphSpacingDom(view, documentModel);
    const caretParagraphs = [...host.querySelectorAll('p')].filter((node) => node.dataset.caretOnly === 'true');
    assert.equal(caretParagraphs.length, 1);
    for (const paragraph of caretParagraphs) {
      assert.equal(paragraph.dataset.effectiveSpaceBefore, '0');
      assert.equal(paragraph.dataset.effectiveSpaceAfter, '0');
      assert.ok(paragraph.getBoundingClientRect().height < 4, `caret paragraph height was ${paragraph.getBoundingClientRect().height}px`);
    }
  } finally {
    view.destroy();
    restore();
  }
});

test('the paragraph after an image stays a line the caret can sit on', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { createImageNode } = await loadRenderer(new URL('../../../src/renderer/blocks/image/commands.ts', import.meta.url));
  const { syncParagraphSpacingDom } = await loadRenderer(spacingUrl);
  const { documentFromEditorDoc } = await loadRenderer(mappingUrl);
  const formatCss = await readFile(path.join(root, 'src/renderer/editor/format/csp-format.css'), 'utf8');
  const editorCss = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const style = document.createElement('style');
  style.textContent = `${formatCss}\n${editorCss}`;
  document.head.append(style);
  const host = document.createElement('div');
  host.className = 'page-sheet';
  document.body.append(host);
  let state = createTabEditorState();
  const imageId = newBlockId();
  const paragraphId = newBlockId();
  const image = createImageNode(state.schema, {
    type: 'image',
    id: imageId,
    sha256: '',
    width: 4,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    alt: '',
  }, imageId);
  const trailing = state.schema.nodes.paragraph.create({ blockId: paragraphId });
  state = state.apply(state.tr.replaceWith(0, state.doc.content.size, [image, trailing]));
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, state.doc.content.size - 1)));
  const base = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: headerFooter(newBlockId()),
    footer: headerFooter(newBlockId()),
    defaultLineSpacing: 'single',
    defaultParagraph: { align: 'left', spaceBefore: 0, spaceAfter: 8, indents: { left: 0, first: 0, hanging: 0 } },
    blocks: [],
  };
  const documentModel = documentFromEditorDoc(base, state.doc, newBlockId).document;
  const view = new EditorView(host, { state });
  try {
    syncParagraphSpacingDom(view, documentModel);
    const paragraph = host.querySelector('p');
    assert.ok(paragraph);
    assert.notEqual(paragraph.dataset.caretOnly, 'true');
    assert.equal(view.state.selection.$from.parent.type.name, 'paragraph');
    assert.equal(view.state.selection.empty, true);
  } finally {
    view.destroy();
    restore();
  }
});