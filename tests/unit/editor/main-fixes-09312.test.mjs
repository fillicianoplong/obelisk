import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const toolsUrl = new URL('../../../src/renderer/blocks/bubble/shared-text-format-tools.ts', import.meta.url);
const toolbarUrl = new URL('../../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url);
const formatUrl = new URL('../../../src/renderer/editor/format-commands.ts', import.meta.url);
const listUrl = new URL('../../../src/renderer/editor/keymap/list-editing.ts', import.meta.url);
const slashUrl = new URL('../../../src/renderer/editor/slash/slash-commands.ts', import.meta.url);
const slashRefUrl = new URL('../../../src/renderer/editor/slash/reference.ts', import.meta.url);
const paragraphFmtUrl = new URL('../../../src/renderer/editor/paragraph-format-commands.ts', import.meta.url);
const menuUrl = new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

test('OBL-275/276: font change applies while the select keeps focus', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { BubbleToolbar } = await loadRenderer(toolbarUrl);
  const { registerSharedTextFormatTools, syncSharedTextFormatTools } = await loadRenderer(toolsUrl);
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const { BUNDLED_FONT_FAMILIES } = await loadRenderer(new URL('../../../src/shared/fonts/manifest.ts', import.meta.url));
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const view = new EditorView(host, {
    state: createTabEditorState(editorDocFromDocument({
      view: 'pageless',
      page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
      header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
      footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
      blocks: [{
        type: 'paragraph',
        id: id(3),
        align: 'left',
        content: [{ type: 'text', text: 'Alpha beta' }],
      }],
    })),
  });
  const toolbar = new BubbleToolbar({ ariaLabel: 'Document formatting', ownerDocument: document });
  registerSharedTextFormatTools(toolbar, document, (menuId) => {
    formatMenuCommand(menuId)?.(view.state, view.dispatch.bind(view));
    syncSharedTextFormatTools(toolbar.root, view.state);
  }, view);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6)));
    const fontSelect = toolbar.root.querySelector('select[aria-label="Font"]');
    const alt = BUNDLED_FONT_FAMILIES[BUNDLED_FONT_FAMILIES.length - 1];
    fontSelect.dispatchEvent(new document.defaultView.MouseEvent('mousedown', { bubbles: true }));
    for (const option of fontSelect.options) {
      option.selected = option.value === alt.menuId;
    }
    fontSelect.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
    assert.ok(view.state.doc.rangeHasMark(1, 6, view.state.schema.marks.fontFamily), 'font mark should apply');
  } finally {
    view.destroy();
    restore();
  }
});

test('OBL-356: Backspace on empty first list item becomes a paragraph', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { listBackspaceAtStartCommand } = await loadRenderer(listUrl);
  const { editorSchema } = await loadRenderer(new URL('../../../src/renderer/editor/schema/index.ts', import.meta.url));
  let state = createTabEditorState(editorDocFromDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{
      type: 'list',
      id: id(4),
      style: 'bulleted',
      items: [
        { level: 0, content: [] },
        { level: 0, content: [{ type: 'text', text: 'Second' }] },
      ],
    }],
  }));
  state = state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(2), -1)));
  const cmd = listBackspaceAtStartCommand();
  assert.ok(cmd(state, (tr) => { state = state.apply(tr); }));
  assert.equal(state.doc.childCount, 2);
  assert.equal(state.doc.child(0).type.name, 'paragraph');
  assert.equal(state.doc.child(1).type.name, editorSchema.nodes.bullet_list.name);
});

test('OBL-329: slash code insert leaves a text caret inside the block', async () => {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { applySlashMenuItem } = await loadRenderer(slashUrl);
  const { SLASH_MENU_ENTRIES } = await loadRenderer(slashRefUrl);
  const item = SLASH_MENU_ENTRIES.find((entry) => entry.type === 'item' && entry.item.id === 'code-block')?.item;
  assert.ok(item);
  let state = createTabEditorState();
  const slashPos = 1;
  state = state.apply(state.tr.insertText('/', slashPos));
  const tr = applySlashMenuItem(state, slashPos, item);
  assert.ok(tr);
  state = state.apply(tr);
  assert.equal(state.doc.child(0).type.name, 'code_block');
  assert.ok(state.selection instanceof TextSelection);
  assert.equal(state.selection.$from.parent.type.spec.code, true);
});

test('OBL-181: Enter after an indented line starts unindented', async () => {
  const { splitParagraphKeepingFormat } = await loadRenderer(paragraphFmtUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { EditorView } = await import('prosemirror-view');
  const { parseHTML } = await import('linkedom');
  const { prepareEditorDom } = await import('./dom-test-helpers.mjs');
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const view = new EditorView(host, {
    state: createTabEditorState(editorDocFromDocument({
      view: 'pageless',
      page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
      header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
      footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
      blocks: [{
        type: 'paragraph',
        id: id(5),
        align: 'left',
        indents: { left: 0.5, first: 0, hanging: 0 },
        content: [{ type: 'text', text: 'Indented' }],
      }],
    })),
  });
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 9)));
    const cmd = splitParagraphKeepingFormat();
    assert.ok(cmd(view.state, view.dispatch.bind(view), view));
    const next = view.state.doc.child(1);
    assert.equal(Number(next.attrs.indentLeft ?? 0), 0);
    assert.equal(Number(next.attrs.indentFirst ?? 0), 0);
  } finally {
    view.destroy();
    restore();
  }
});

test('OBL-361: docked toolbar omits heading style choices', async () => {
  const { registerSharedTextFormatTools } = await loadRenderer(toolsUrl);
  const { BubbleToolbar } = await loadRenderer(toolbarUrl);
  const { document } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const toolbar = new BubbleToolbar({ ariaLabel: 'Document formatting', ownerDocument: document });
  registerSharedTextFormatTools(toolbar, document, () => {}, undefined, { includeHeadingStyles: false });
  const styleSelect = toolbar.root.querySelector('select[aria-label="Text style"]');
  assert.ok(styleSelect);
  assert.equal(styleSelect.options.length, 1);
  assert.equal(styleSelect.options[0].value, 'block-turn-into-text');
});