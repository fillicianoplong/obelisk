import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TextSelection } from 'prosemirror-state';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const toolsUrl = new URL('../../../src/renderer/blocks/bubble/shared-text-format-tools.ts', import.meta.url);
const toolbarUrl = new URL('../../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

test('checklist pressed state is independent from bulleted and numbered lists', async () => {
  const { BubbleToolbar } = await loadRenderer(toolbarUrl);
  const { registerSharedTextFormatTools, syncSharedTextFormatTools } = await loadRenderer(toolsUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { document } = parseHTML('<div id="host"></div>');
  const toolbar = new BubbleToolbar({ ariaLabel: 'Test', ownerDocument: document });
  document.getElementById('host').append(toolbar.root);
  registerSharedTextFormatTools(toolbar, document, () => {});
  const state = createTabEditorState(editorDocFromDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{
      type: 'list',
      id: id(5),
      style: 'checklist',
      items: [{ level: 0, content: [{ type: 'text', text: 'Task' }] }],
    }],
  }));
  const view = { state, dispatch(tr) { view.state = view.state.apply(tr); }, focus() {} };
  let pos = -1;
  view.state.doc.descendants((node, nodePos) => {
    if (pos < 0 && node.isText && node.text === 'Task') {
      pos = nodePos;
    }
  });
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos, pos + 4)));
  syncSharedTextFormatTools(toolbar.root, view.state);
  const pressed = (label) => toolbar.root.querySelector(`button[aria-label="${label}"]`)?.getAttribute('aria-pressed') === 'true';
  assert.equal(pressed('Checklist'), true);
  assert.equal(pressed('Bulleted list'), false);
  assert.equal(pressed('Numbered list'), false);
});

test('table bubble show logic keys off active cell without requiring paint', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble-portal.ts'), 'utf8');
  assert.match(source, /cellActive = active !== null/);
  assert.match(source, /hostAtActive/);
});

test('shape diagram bubble keeps diagram tools after shared text tools without line spacing', async () => {
  const source = await readFile(path.join(root, 'src/renderer/blocks/diagram/diagram-bubble.ts'), 'utf8');
  assert.match(source, /registerSharedTextFormatTools/);
  assert.doesNotMatch(source, /line-spacing/);
  assert.match(source, /div-diagram/);
  assert.match(source, /id: `tool-\$\{shape\.id\}`/);
  assert.doesNotMatch(source, /shape-menu/);
  assert.match(source, /bubble-dropdown-section-label/);
});

test('signature saved toolbar opens saved tab via shell command', async () => {
  const bubble = await readFile(path.join(root, 'src/renderer/blocks/signature/signature-bubble.ts'), 'utf8');
  const shell = await readFile(path.join(root, 'src/renderer/shell/Shell.tsx'), 'utf8');
  assert.match(bubble, /signature-saved/);
  assert.match(shell, /signature-saved/);
  assert.match(shell, /initialTab=\{signatureDialogTab\}/);
});