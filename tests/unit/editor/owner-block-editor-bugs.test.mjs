import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRenderer } from './load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const codeTabUrl = new URL('../../../src/renderer/editor/keymap/code-tab.ts', import.meta.url);
const ctxUrl = new URL('../../../src/renderer/shell/contextmenu/model.ts', import.meta.url);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const { TextSelection } = await import('prosemirror-state');

test('bug 6: Shift+Enter in a code block inserts a newline in the block', async () => {
  const { codeBlockKeymap } = await loadRenderer(codeTabUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorSchema } = await loadRenderer(new URL('../../../src/renderer/editor/schema/index.ts', import.meta.url));
  const id = () => '00000000-0000-4000-8000-000000000001';
  const para = editorSchema.nodes.paragraph.create({ blockId: id() });
  const code = editorSchema.nodes.code_block.create({ blockId: '00000000-0000-4000-8000-000000000002' }, editorSchema.text('line'));
  const empty = createTabEditorState();
  let state = empty.apply(empty.tr.replaceWith(0, empty.doc.content.size, [para, code]));
  const codeStart = state.doc.child(0).nodeSize + 1;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, codeStart + 4)));
  const handler = codeBlockKeymap()['Shift-Enter'];
  assert.equal(typeof handler, 'function');
  let next = state;
  const applied = handler(state, (tr) => {
    next = state.apply(tr);
  });
  assert.equal(applied, true);
  assert.equal(next.doc.child(1).textContent, 'line\n');
});

test('bug 2: paragraph dialog panel does not scroll at normal sizes', async () => {
  const css = await readFile(path.join(root, 'src/renderer/styles/dialog.css'), 'utf8');
  assert.match(css, /\.dir-dialog--paragraph[\s\S]*overflow:\s*visible/);
  assert.match(css, /\.dir-paragraph-body[\s\S]*overflow:\s*visible/);
});

test('bugs 3–4 and 8: global block toolbar is wired in the shell', async () => {
  const shell = await readFile(path.join(root, 'src/renderer/shell/Shell.tsx'), 'utf8');
  assert.match(shell, /GlobalBlockToolbar/);
  assert.match(shell, /data-global-toolbar/);
  const tokens = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  assert.match(tokens, /--size-block-toolbar/);
});

test('bug C: click routing keeps textblock hits from gap caret overrides', async () => {
  const plugin = await readFile(
    path.join(root, 'src/renderer/editor/structured-block-caret-plugin.ts'),
    'utf8',
  );
  assert.match(plugin, /node\.isTextblock/);
  const pointer = await readFile(path.join(root, 'src/renderer/editor/layout/page-pointer.ts'), 'utf8');
  assert.match(pointer, /node\.isTextblock/);
  const core = await readFile(path.join(root, 'src/renderer/editor/EditorCore.tsx'), 'utf8');
  assert.doesNotMatch(core, /isSpuriousBlockEdgeDomSelection\(view\.state\.selection, live\)/);
});

test('bug B: block context menu uses text, block actions, and a named block submenu', async () => {
  const model = await loadRenderer(ctxUrl);
  const labels = model.menuEntryLabels(model.composeContextMenu('block'));
  const turnIntoIndex = labels.indexOf('Turn into');
  const deleteIndex = labels.indexOf('Delete');
  const paragraphMenu = labels.indexOf('Paragraph');
  assert.ok(turnIntoIndex >= 0 && deleteIndex >= 0);
  assert.ok(labels.indexOf('Cut') < turnIntoIndex);
  assert.ok(paragraphMenu > turnIntoIndex);
  assert.equal(labels.includes('Block'), false);
  assert.ok(labels.includes('Paragraph'));
});