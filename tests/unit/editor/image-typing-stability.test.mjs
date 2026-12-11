import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { pngHeader } from '../../../scripts/make-hostile-fixtures/images.mjs';
import { loadRenderer } from './load-renderer.mjs';
import { dispatchEditorTextInput, prepareEditorDom } from './dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const viewUrl = new URL('../../../src/renderer/blocks/image/view.ts', import.meta.url);

function imageBlock(id, sha256) {
  return {
    type: 'image',
    id,
    sha256,
    width: 3,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
    alt: 'Sample',
  };
}

test('OBL-336: image node views keep the same img element while typing nearby', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { structuredNodeViews } = await loadRenderer(viewUrl);
  const { setActiveImageTabId, activeImageStore, assetFromRawBytes } = await loadRenderer(
    new URL('../../../src/renderer/blocks/image/assets.ts', import.meta.url),
  );
  const tokensCss = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  const editorCss = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  const imageCss = await readFile(path.join(root, 'src/renderer/blocks/image/image.css'), 'utf8');
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
  const restore = prepareEditorDom(document, window);
  const style = document.createElement('style');
  style.textContent = `${tokensCss}\n${editorCss}\n${imageCss}`;
  document.head.append(style);
  const host = document.createElement('div');
  host.className = 'page-sheet';
  host.style.width = '816px';
  document.body.append(host);

  setActiveImageTabId('tab-a');
  const bytes = pngHeader(12, 12);
  const asset = await assetFromRawBytes(new Uint8Array(bytes));
  activeImageStore().put(asset);

  const doc = editorDocFromDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: '00000000-0000-4000-8000-000000000001', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: '00000000-0000-4000-8000-000000000002', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [
      imageBlock('00000000-0000-4000-8000-000000000003', asset.sha256),
      { type: 'paragraph', id: '00000000-0000-4000-8000-000000000004', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [{ type: 'text', text: 'Type here' }] },
    ],
  });

  const state = createTabEditorState(doc);
  const view = new EditorView(host, {
    state,
    nodeViews: structuredNodeViews(),
  });
  try {
    await new Promise((resolve) => {
      const img = host.querySelector('.canvas-object-image');
      if (img instanceof window.HTMLImageElement && img.src.length > 0) {
        resolve(undefined);
        return;
      }
      img?.addEventListener('load', () => resolve(undefined), { once: true });
      setTimeout(resolve, 50);
    });
    const imgBefore = host.querySelector('.canvas-object-image');
    assert.ok(imgBefore, 'image element');
    const srcBefore = imgBefore.getAttribute('src');
    const caret = view.state.doc.content.size - 3;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caret)));
    for (let step = 0; step < 24; step += 1) {
      dispatchEditorTextInput(view, 'x');
    }
    const imgAfter = host.querySelector('.canvas-object-image');
    assert.equal(imgAfter, imgBefore, 'typing recreated the image element');
    assert.equal(imgAfter?.getAttribute('src'), srcBefore, 'typing replaced the object URL');
  } finally {
    view.destroy();
    restore();
  }
});