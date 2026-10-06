import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

const highlightUrl = new URL('../../../src/renderer/editor/code-highlight.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

test('javascript highlighting marks keywords, strings, and comments', async () => {
  const { highlightCode } = await loadRenderer(highlightUrl);
  const text = 'const name = "ada"; // hi';
  const tokens = highlightCode('javascript', text);
  const kinds = Object.fromEntries(tokens.map((token) => [text.slice(token.from, token.to), token.kind]));
  assert.equal(kinds.const, 'keyword');
  assert.equal(kinds['"ada"'], 'string');
  assert.equal(kinds['// hi'], 'comment');
  assert.equal(highlightCode('', text).length, 0);
});

test('choosing a language stores it and paints token classes', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{ type: 'code', id: id(4), text: 'const n = 1;', language: 'javascript' }],
  }));
  const view = new EditorView(host, { state });
  try {
    assert.equal(view.state.doc.child(0).attrs.language, 'javascript');
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 2)));
    assert.ok(view.dom.querySelector('.code-token-keyword'), 'keyword token is painted');
    const keyword = view.dom.querySelector('.code-token-keyword');
    assert.equal(keyword.textContent, 'const');
  } finally {
    view.destroy();
    restore();
  }
});
