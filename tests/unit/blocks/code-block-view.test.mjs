import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';
import { prepareEditorDom } from '../editor/dom-test-helpers.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const codeViewUrl = new URL('../../../src/renderer/blocks/code/view.ts', import.meta.url);
const slashRefUrl = new URL('../../../src/renderer/editor/slash/reference.ts', import.meta.url);
const slashCmdUrl = new URL('../../../src/renderer/editor/slash/slash-commands.ts', import.meta.url);

test('OBL-329: code block node view keeps pre and code while pagination spacers attach', async () => {
  const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
  const { codeBlockNodeView } = await loadRenderer(codeViewUrl);
  const { SLASH_MENU_ENTRIES } = await loadRenderer(slashRefUrl);
  const { applySlashMenuItem } = await loadRenderer(slashCmdUrl);
  const item = SLASH_MENU_ENTRIES.find((e) => e.type === 'item' && e.item.id === 'code-block')?.item;
  assert.ok(item);
  let state = insertText(createTabEditorState(), '/code');
  const tr = applySlashMenuItem(state, 1, item);
  assert.ok(tr);
  state = state.apply(tr);
  assert.equal(state.doc.child(0).type.name, 'code_block');

  const editorCss = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const style = document.createElement('style');
  style.textContent = editorCss;
  document.head.append(style);
  const host = document.createElement('div');
  host.className = 'page-sheet';
  document.body.append(host);

  const view = new EditorView(host, {
    state,
    nodeViews: {
      code_block: (node) => codeBlockNodeView(node),
    },
  });
  try {
    const wrapper = host.querySelector('.code-block-host');
    const pre = host.querySelector('pre[data-code-block]');
    const code = host.querySelector('pre[data-code-block] code');
    assert.ok(wrapper && pre && code);
    const spacer = document.createElement('span');
    spacer.className = 'page-flow-spacer';
    spacer.style.height = '24px';
    wrapper.insertBefore(spacer, pre.nextSibling);
    assert.ok(view.state.doc.eq(state.doc), 'spacers beside the pre do not require a doc sync');
    const node = state.doc.child(0);
    const nodeView = codeBlockNodeView(node);
    assert.equal(nodeView.update(node), true, 'unchanged attrs keep the node view');
  } finally {
    view.destroy();
    restore();
  }
});