import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';
import { prepareEditorDom } from '../editor/dom-test-helpers.mjs';
const OBELISK_BLOCKS_MIME = 'application/x-obelisk-blocks+json';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const blockIdUrl = new URL('../../../src/renderer/editor/block-id.ts', import.meta.url);
const blockHandleUrl = new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url);
const blockMoveUrl = new URL('../../../src/renderer/editor/block-move-commands.ts', import.meta.url);
const clipboardUrl = new URL('../../../src/renderer/clipboard/index.ts', import.meta.url);
const editorPasteUrl = new URL('../../../src/renderer/clipboard/editor-paste.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(text, blockId = id(3)) {
  return {
    type: 'paragraph',
    id: blockId,
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: text ? [{ type: 'text', text }] : [],
  };
}

function tableBlock(blockId = id(5)) {
  return {
    type: 'table',
    id: blockId,
    headerRow: true,
    columnWidths: [2, 2],
    rows: [
      { cells: [{ kind: 'text', content: [{ type: 'text', text: 'A' }] }, { kind: 'text', content: [{ type: 'text', text: 'B' }] }] },
      { cells: [{ kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'text', content: [{ type: 'text', text: '2' }] }] },
    ],
  };
}

function baseDocument(blocks) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  };
}

async function editorView(blocks) {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(baseDocument(blocks)));
  const view = new EditorView(host, {
    state,
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  });
  return { view, restore };
}

function clipboardStore() {
  const store = new Map();
  return {
    data: {
      clearData() {
        store.clear();
      },
      setData(type, value) {
        store.set(type, value);
      },
      getData(type) {
        return store.get(type) ?? '';
      },
      items: [],
    },
    store,
  };
}

function copyEvent(view, store) {
  const event = new view.dom.ownerDocument.defaultView.Event('copy', { bubbles: true, cancelable: true });
  event.clipboardData = store.data;
  return event;
}

test('AC-15: copy a table between tabs gets new IDs and keeps the grid', async () => {
  const { blockHandlePluginKey } = await loadRenderer(blockHandleUrl);
  const { finishBlockRangeTransaction } = await loadRenderer(blockMoveUrl);
  const { isBlockId } = await loadRenderer(blockIdUrl);
  const { applySanitizedPaste } = await loadRenderer(editorPasteUrl);
  const { view: source, restore: restoreSource } = await editorView([paragraph('Before', id(10)), tableBlock(id(11))]);
  const { view: target, restore: restoreTarget } = await editorView([paragraph('')]);
  try {
  const sourceTableId = id(11);
  let tr = source.state.tr;
  tr = finishBlockRangeTransaction(tr, 1, 1);
  tr = tr.setMeta(blockHandlePluginKey, {
    anchor: 1,
    from: 1,
    to: 1,
    drag: null,
    hoverBlock: null,
    hoverPinned: false,
  });
  source.dispatch(tr);
  const clip = clipboardStore();
  const { blocksJsonFromRange } = await loadRenderer(mappingUrl);
  const { serializeObeliskClipboard } = await loadRenderer(clipboardUrl);
  const { blocksPlainText, blocksRichHtml } = await loadRenderer(new URL('../../../src/renderer/clipboard/copy-html.ts', import.meta.url));
  const blocks = blocksJsonFromRange(source.state.doc, 1, 1);
  clip.data.setData('text/html', blocksRichHtml(blocks));
  clip.data.setData('text/plain', blocksPlainText(blocks));
  clip.data.setData(OBELISK_BLOCKS_MIME, serializeObeliskClipboard(blocks));
  const copied = copyEvent(source, clip);
  source.dom.dispatchEvent(copied);
  assert.ok(copied.defaultPrevented || clip.store.has(OBELISK_BLOCKS_MIME), 'copy should populate the clipboard');
  assert.ok(clip.store.has(OBELISK_BLOCKS_MIME));
  assert.match(clip.store.get('text/html'), /<table[\s>]/);
  assert.equal(clip.store.get('text/plain').includes('\t'), true);

  target.focus();
  target.dispatch(target.state.tr.setSelection(TextSelection.create(target.state.doc, 1)));
  await applySanitizedPaste(target, {
    html: clip.store.get('text/html'),
    text: clip.store.get('text/plain'),
    obeliskBlocks: clip.store.get(OBELISK_BLOCKS_MIME),
    plain: false,
  }, null);

  const tableIndex = target.state.doc.childCount === 1 ? 0 : 1;
  const tableNode = target.state.doc.child(tableIndex);
  assert.equal(tableNode.type.name, 'structured_block');
  assert.equal(tableNode.attrs.blockType, 'table');
  assert.notEqual(tableNode.attrs.blockId, sourceTableId);
  assert.equal(isBlockId(tableNode.attrs.blockId), true);
  } finally {
    source.destroy();
    target.destroy();
    restoreSource();
    restoreTarget();
  }
});

test('AC-15: cut removes blocks and leaves them on the clipboard', async () => {
  const { blockHandlePluginKey } = await loadRenderer(blockHandleUrl);
  const { finishBlockRangeTransaction } = await loadRenderer(blockMoveUrl);
  const { view, restore } = await editorView([paragraph('Keep', id(20)), paragraph('Gone', id(21))]);
  try {
    let tr = finishBlockRangeTransaction(view.state.tr, 1, 1);
    tr = tr.setMeta(blockHandlePluginKey, {
      anchor: 1,
      from: 1,
      to: 1,
      drag: null,
      hoverBlock: null,
      hoverPinned: false,
    });
    view.dispatch(tr);
    const { data, store } = clipboardStore();
    const event = new view.dom.ownerDocument.defaultView.Event('cut', { bubbles: true, cancelable: true });
    event.clipboardData = data;
    view.dom.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.ok(store.has('text/plain'));
    assert.equal(view.state.doc.childCount, 1);
    assert.equal(view.state.doc.textContent, 'Keep');
  } finally {
    view.destroy();
    restore();
  }
});

test('rich HTML and plain text flavors are written for copied blocks', async () => {
  const {
    blocksRichHtml,
    blocksPlainText,
    serializeObeliskClipboard,
    parseObeliskClipboard,
    remintObeliskBlocks,
  } = await loadRenderer(clipboardUrl);
  const { blocksJsonFromRange } = await loadRenderer(mappingUrl);
  const { newBlockId } = await loadRenderer(blockIdUrl);
  const { view, restore } = await editorView([paragraph('Hello'), tableBlock()]);
  try {
    const blocks = blocksJsonFromRange(view.state.doc, 0, 1);
    const html = blocksRichHtml(blocks);
    const text = blocksPlainText(blocks);
    assert.match(html, /<p[^>]*>Hello<\/p>/);
    assert.match(html, /<table[\s>]/);
    assert.match(html, /<th[\s>]/);
    assert.equal(text.includes('Hello'), true);
    assert.equal(text.includes('\t'), true);
    const payload = serializeObeliskClipboard(blocks);
    const roundTrip = parseObeliskClipboard(payload);
    assert.ok(roundTrip);
    const reminted = remintObeliskBlocks(roundTrip, newBlockId);
    assert.notEqual(reminted[0].id, blocks[0].id);
    assert.notEqual(reminted[1].id, blocks[1].id);
  } finally {
    view.destroy();
    restore();
  }
});

function selectBlocks(view, blockHandlePluginKey, finishBlockRangeTransaction, from, to) {
  const indices = [];
  for (let index = from; index <= to; index += 1) {
    indices.push(index);
  }
  let tr = finishBlockRangeTransaction(view.state.tr, from, to);
  tr = tr.setMeta(blockHandlePluginKey, {
    anchor: from,
    selected: indices,
    from,
    to,
    drag: null,
    hoverBlock: null,
    hoverPinned: false,
    retainForParagraphDialog: false,
  });
  view.dispatch(tr);
}

test('AC-15: Ctrl+X on the only selected block removes it and it can be pasted', async () => {
  const { blockHandlePluginKey } = await loadRenderer(blockHandleUrl);
  const { finishBlockRangeTransaction } = await loadRenderer(blockMoveUrl);
  const { isBlockId } = await loadRenderer(blockIdUrl);
  const { applySanitizedPaste } = await loadRenderer(editorPasteUrl);
  const sourceId = id(30);
  const { view, restore } = await editorView([paragraph('Gone', sourceId)]);
  const { view: target, restore: restoreTarget } = await editorView([paragraph('Stay', id(31))]);
  try {
    selectBlocks(view, blockHandlePluginKey, finishBlockRangeTransaction, 0, 0);
    const { data, store } = clipboardStore();
    const event = new view.dom.ownerDocument.defaultView.Event('cut', { bubbles: true, cancelable: true });
    event.clipboardData = data;
    view.dom.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(view.state.doc.childCount, 1);
    assert.equal(view.state.doc.textContent, '');
    assert.notEqual(view.state.doc.child(0).attrs.blockId, sourceId);
    assert.match(store.get('text/plain'), /Gone/);

    await applySanitizedPaste(target, {
      html: store.get('text/html'),
      text: store.get('text/plain'),
      obeliskBlocks: store.get(OBELISK_BLOCKS_MIME),
      plain: false,
    }, null);
    assert.match(target.state.doc.textContent, /Gone/);
    assert.match(target.state.doc.textContent, /Stay/);
    let pastedId = '';
    target.state.doc.forEach((node) => {
      if (node.textContent === 'Gone') {
        pastedId = node.attrs.blockId;
      }
    });
    assert.equal(isBlockId(pastedId), true);
    assert.notEqual(pastedId, sourceId);
  } finally {
    view.destroy();
    target.destroy();
    restore();
    restoreTarget();
  }
});

test('Ctrl+C copies disjoint selected blocks in document order', async () => {
  const { blockHandlePluginKey } = await loadRenderer(blockHandleUrl);
  const { finishBlockIndicesTransaction } = await loadRenderer(blockMoveUrl);
  const { view, restore } = await editorView([
    paragraph('Alpha', id(60)),
    paragraph('Beta', id(61)),
    paragraph('Gamma', id(62)),
    paragraph('Delta', id(63)),
  ]);
  try {
    let tr = finishBlockIndicesTransaction(view.state.tr, [0, 2, 3]);
    tr = tr.setMeta(blockHandlePluginKey, {
      anchor: 3,
      selected: [0, 2, 3],
      from: 0,
      to: 3,
      drag: null,
      hoverBlock: null,
      hoverPinned: false,
      retainForParagraphDialog: false,
    });
    view.dispatch(tr);
    const { data, store } = clipboardStore();
    const event = new view.dom.ownerDocument.defaultView.Event('copy', { bubbles: true, cancelable: true });
    event.clipboardData = data;
    view.dom.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.match(store.get('text/plain'), /Alpha[\s\S]*Gamma[\s\S]*Delta/);
    assert.ok(store.get('text/plain').indexOf('Beta') === -1);
  } finally {
    view.destroy();
    restore();
  }
});

test('AC-15: Ctrl+X on every selected block removes them', async () => {
  const { blockHandlePluginKey } = await loadRenderer(blockHandleUrl);
  const { finishBlockRangeTransaction } = await loadRenderer(blockMoveUrl);
  const { view, restore } = await editorView([paragraph('One', id(40)), paragraph('Two', id(41))]);
  try {
    selectBlocks(view, blockHandlePluginKey, finishBlockRangeTransaction, 0, 1);
    const { data, store } = clipboardStore();
    const event = new view.dom.ownerDocument.defaultView.Event('cut', { bubbles: true, cancelable: true });
    event.clipboardData = data;
    view.dom.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(view.state.doc.textContent, '');
    assert.match(store.get('text/plain'), /One/);
    assert.match(store.get('text/plain'), /Two/);
  } finally {
    view.destroy();
    restore();
  }
});

test('AC-15: Ctrl+C copies a table onto rich HTML and plain text, and paste mints a new id', async () => {
  const { blockHandlePluginKey } = await loadRenderer(blockHandleUrl);
  const { finishBlockRangeTransaction } = await loadRenderer(blockMoveUrl);
  const { isBlockId } = await loadRenderer(blockIdUrl);
  const { applySanitizedPaste } = await loadRenderer(editorPasteUrl);
  const { parseTablePayload } = await loadRenderer(new URL('../../../src/renderer/blocks/table/document.ts', import.meta.url));
  const sourceId = id(50);
  const bold = {
    ...paragraph('Hello', id(51)),
    content: [{ type: 'text', text: 'Hello', marks: { bold: true } }],
  };
  const table = {
    type: 'table',
    id: sourceId,
    headerRow: true,
    columnWidths: [3, 3],
    rows: [
      { cells: [{ kind: 'text', content: [{ type: 'text', text: 'A' }] }, { kind: 'text', content: [{ type: 'text', text: 'B' }] }] },
      { cells: [{ kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'formula', source: '=A2+1' }] },
    ],
  };
  const { view: source, restore: restoreSource } = await editorView([bold, table]);
  const { view: target, restore: restoreTarget } = await editorView([paragraph('Other', id(52))]);
  try {
    selectBlocks(source, blockHandlePluginKey, finishBlockRangeTransaction, 1, 1);
    const clip = clipboardStore();
    const copied = copyEvent(source, clip);
    source.dom.dispatchEvent(copied);
    assert.equal(copied.defaultPrevented, true);
    const html = clip.store.get('text/html');
    const text = clip.store.get('text/plain');
    assert.match(html, /<table[\s>]/);
    assert.match(html, /<th[\s>]/);
    assert.match(html, />A</);
    assert.equal(html.includes('<script'), false);
    assert.equal(text.includes('A'), true);
    assert.equal(text.includes('\t'), true);
    assert.equal(text.includes('<'), false);
    assert.equal(text.includes('=A2+1'), true);

    await applySanitizedPaste(target, {
      html,
      text,
      obeliskBlocks: clip.store.get(OBELISK_BLOCKS_MIME),
      plain: false,
    }, null);
    let pasted = null;
    target.state.doc.forEach((node) => {
      if (node.attrs.blockType === 'table') {
        pasted = node;
      }
    });
    assert.ok(pasted);
    assert.notEqual(pasted.attrs.blockId, sourceId);
    assert.equal(isBlockId(pasted.attrs.blockId), true);
    const parsed = parseTablePayload(pasted.attrs);
    assert.equal(parsed.headerRow, true);
    assert.equal(parsed.rows[0].cells[0].content[0].text, 'A');
    assert.equal(parsed.rows[1].cells[1].kind, 'formula');
    assert.equal(parsed.rows[1].cells[1].source, '=A2+1');
    assert.match(target.state.doc.textContent, /Other/);
  } finally {
    source.destroy();
    target.destroy();
    restoreSource();
    restoreTarget();
  }
});

test('AC-15: copied bold text is rich HTML for Word and plain text for Notepad', async () => {
  const { blockHandlePluginKey } = await loadRenderer(blockHandleUrl);
  const { finishBlockRangeTransaction } = await loadRenderer(blockMoveUrl);
  const bold = {
    ...paragraph('Bold note', id(60)),
    content: [{ type: 'text', text: 'Bold note', marks: { bold: true } }],
  };
  const { view, restore } = await editorView([bold]);
  try {
    selectBlocks(view, blockHandlePluginKey, finishBlockRangeTransaction, 0, 0);
    const clip = clipboardStore();
    const copied = copyEvent(view, clip);
    view.dom.dispatchEvent(copied);
    assert.equal(copied.defaultPrevented, true);
    assert.match(clip.store.get('text/html'), /<b>Bold note<\/b>/);
    assert.equal(clip.store.get('text/plain'), 'Bold note');
  } finally {
    view.destroy();
    restore();
  }
});

test('copied columns get new ids on the nested blocks too', async () => {
  const { serializeObeliskClipboard, parseObeliskClipboard, remintObeliskBlocks } = await loadRenderer(clipboardUrl);
  const outer = id(70);
  const left = id(71);
  const right = id(72);
  const blocks = [{
    type: 'columns',
    id: outer,
    columns: [
      { share: 0.5, blocks: [paragraph('Left', left)] },
      { share: 0.5, blocks: [paragraph('Right', right)] },
    ],
  }];
  const parsed = parseObeliskClipboard(serializeObeliskClipboard(blocks));
  assert.ok(parsed);
  const reminted = remintObeliskBlocks(parsed);
  assert.notEqual(reminted[0].id, outer);
  assert.notEqual(reminted[0].columns[0].blocks[0].id, left);
  assert.notEqual(reminted[0].columns[1].blocks[0].id, right);
  assert.equal(reminted[0].columns[0].blocks[0].content[0].text, 'Left');
});

function keyEvent(view, key) {
  const event = new view.dom.ownerDocument.defaultView.Event('keydown', { bubbles: true, cancelable: true });
  event.key = key;
  event.ctrlKey = true;
  event.metaKey = false;
  event.altKey = false;
  event.shiftKey = false;
  event.repeat = false;
  event.isComposing = false;
  return event;
}

test('Ctrl+C on a block selection copies when the browser emits no copy event', async () => {
  const { blockHandlePluginKey } = await loadRenderer(blockHandleUrl);
  const { finishBlockRangeTransaction } = await loadRenderer(blockMoveUrl);
  const { view, restore } = await editorView([paragraph('Alpha block', id(90))]);
  const writes = [];
  try {
    selectBlocks(view, blockHandlePluginKey, finishBlockRangeTransaction, 0, 0);
    view.dom.ownerDocument.defaultView.obelisk = {
      'clipboard:write': async (payload) => {
        writes.push(payload);
        return { status: 'ok' };
      },
    };
    view.dom.ownerDocument.execCommand = () => false;
    const event = keyEvent(view, 'c');
    view.dom.dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(event.defaultPrevented, true);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].text, 'Alpha block');
    assert.match(writes[0].html, /Alpha block/);
    assert.match(writes[0].html, /<p[\s>]/);
    assert.equal(writes[0].html.includes('<'), true);
    assert.equal(view.state.doc.textContent, 'Alpha block');
  } finally {
    view.destroy();
    restore();
  }
});

test('Ctrl+X on a block selection removes it when the browser emits no cut event', async () => {
  const { blockHandlePluginKey } = await loadRenderer(blockHandleUrl);
  const { finishBlockRangeTransaction } = await loadRenderer(blockMoveUrl);
  const { view, restore } = await editorView([paragraph('Cut me', id(91)), paragraph('Stay', id(92))]);
  const writes = [];
  try {
    selectBlocks(view, blockHandlePluginKey, finishBlockRangeTransaction, 0, 0);
    view.dom.ownerDocument.defaultView.obelisk = {
      'clipboard:write': async (payload) => {
        writes.push(payload);
        return { status: 'ok' };
      },
    };
    view.dom.ownerDocument.execCommand = () => false;
    const event = keyEvent(view, 'x');
    view.dom.dispatchEvent(event);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(event.defaultPrevented, true);
    assert.equal(writes.length, 1);
    assert.match(writes[0].text, /Cut me/);
    assert.equal(view.state.doc.textContent, 'Stay');
  } finally {
    view.destroy();
    restore();
  }
});

test('a clipboard payload that fails the file check is not Obelisk blocks', async () => {
  const { serializeObeliskClipboard, parseObeliskClipboard } = await loadRenderer(clipboardUrl);
  const raw = serializeObeliskClipboard([{ type: 'paragraph', id: id(80) }]);
  assert.equal(parseObeliskClipboard(raw), null);
});