import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';
import { dispatchEditorKeyDown, prepareEditorDom } from '../editor/dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('the image block and empty placeholder span the row', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/image/image.css'), 'utf8');
  assert.match(css, /\.image-block\s*\{[^}]*width:\s*100%/);
  assert.match(css, /\.image-block--empty \.image-block-frame\s*\{[^}]*width:\s*100%/);
  assert.doesNotMatch(css, /min-width:\s*3\.25in/);
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const { createTabEditorState } = await loadRenderer(new URL('../../../src/renderer/editor/state.ts', import.meta.url));
  const { editorDocFromDocument } = await loadRenderer(new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url));
  const { structuredNodeViews } = await loadRenderer(new URL('../../../src/renderer/blocks/image/view.ts', import.meta.url));
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const paragraph = {
    type: 'paragraph',
    id: id(3),
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [],
  };
  const documentModel = {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [paragraph],
  };
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(documentModel));
  const view = new EditorView(host, {
    state,
    nodeViews: structuredNodeViews(),
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  });
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    const { editorMenuCommand } = await loadRenderer(new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url));
    assert.equal(editorMenuCommand('block-turn-into-image')(view.state, view.dispatch.bind(view)), true);
    const block = view.dom.querySelector('.image-block');
    const frame = view.dom.querySelector('.image-block-frame');
    const placeholder = view.dom.querySelector('.image-placeholder');
    assert.ok(block);
    assert.ok(frame);
    assert.ok(placeholder);
    assert.equal(block.classList.contains('image-block--empty'), true);
    assert.equal(block.style.width, '100%');
    assert.equal(frame.style.width, '100%');
    assert.equal(frame.style.aspectRatio, 'auto');
    assert.equal(view.state.doc.childCount, 1);
    const imageIndex = [...view.state.doc.content.content].findIndex((child) => child.attrs.blockType === 'image');
    assert.ok(imageIndex >= 0);
    const { blockGapCaretState } = await loadRenderer(new URL('../../../src/renderer/editor/block-gap-caret.ts', import.meta.url));
    assert.equal(blockGapCaretState(view.state), null);
    assert.ok(view.state.selection instanceof NodeSelection);
    dispatchEditorKeyDown(view, 'Enter');
    assert.equal(view.state.doc.child(1).type.name, 'paragraph');
    assert.equal(view.state.selection.$from.parent.type.name, 'paragraph');
  } finally {
    view.destroy();
    restore();
  }
});

test('Insert Image fills a selected empty placeholder instead of adding a second block', async () => {
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  window.matchMedia = () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  const restore = prepareEditorDom(document, window);
  const { createTabEditorState } = await loadRenderer(new URL('../../../src/renderer/editor/state.ts', import.meta.url));
  const { editorDocFromDocument } = await loadRenderer(new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url));
  const { structuredNodeViews } = await loadRenderer(new URL('../../../src/renderer/blocks/image/view.ts', import.meta.url));
  const { editorMenuCommand } = await loadRenderer(new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url));
  const commands = await loadRenderer(new URL('../../../src/renderer/blocks/image/commands.ts', import.meta.url));
  const assets = await loadRenderer(new URL('../../../src/renderer/blocks/image/assets.ts', import.meta.url));
  const { NodeSelection } = await import('prosemirror-state');
  const { pngHeader } = await import('../../../scripts/make-hostile-fixtures/images.mjs');
  const { createHash } = await import('node:crypto');
  const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const paragraph = {
    type: 'paragraph',
    id: id(3),
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [],
  };
  const documentModel = {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [paragraph],
  };
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(documentModel));
  const view = new EditorView(host, {
    state,
    nodeViews: structuredNodeViews(),
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  });
  try {
    assert.equal(editorMenuCommand('block-turn-into-image')(view.state, view.dispatch.bind(view)), true);
    let pos = 0;
    const tr = view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos));
    view.dispatch(tr);
    const bytes = pngHeader(4, 4);
    const hash = createHash('sha256').update(bytes).digest('hex');
    assets.setActiveImageTabId('fill-placeholder');
    commands.applyPickedImage({
      sha256: hash,
      type: 'png',
      data: Buffer.from(bytes).toString('base64'),
      pixelWidth: 4,
      pixelHeight: 4,
      frames: 1,
    })(view.state, view.dispatch.bind(view), view);
    assert.equal(view.state.doc.childCount, 1);
    assert.equal(view.state.doc.child(0).attrs.blockType, 'image');
    const payload = JSON.parse(view.state.doc.child(0).attrs.payload);
    assert.equal(payload.sha256, hash);
    assert.equal(view.dom.querySelectorAll('.image-block').length, 1);
    assert.equal(view.dom.querySelector('.image-block').style.width, '100%');
    await new Promise((resolve) => setTimeout(resolve, 50));
  } finally {
    view.destroy();
    restore();
  }
});
