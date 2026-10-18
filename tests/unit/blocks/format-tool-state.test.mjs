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
const formatUrl = new URL('../../../src/renderer/editor/format-commands.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(text, extra = {}) {
  return {
    type: 'paragraph',
    id: id(3),
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [{ type: 'text', text, marks: extra.marks }],
    ...extra.block,
  };
}

async function mount(blocks) {
  const { BubbleToolbar } = await loadRenderer(toolbarUrl);
  const { registerSharedTextFormatTools, syncSharedTextFormatTools } = await loadRenderer(toolsUrl);
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const { document } = parseHTML('<div id="host"></div>');
  const toolbar = new BubbleToolbar({ ariaLabel: 'Test', ownerDocument: document });
  document.getElementById('host').append(toolbar.root);
  registerSharedTextFormatTools(toolbar, document, (menuId) => {
    const command = formatMenuCommand(menuId);
    if (command === undefined || command === null) {
      return;
    }
    command(view.state, view.dispatch.bind(view));
    syncSharedTextFormatTools(toolbar.root, view.state);
  });
  const state = createTabEditorState(editorDocFromDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  }));
  const view = {
    state,
    dispatch(tr) {
      view.state = view.state.apply(tr);
    },
    focus() {},
  };
  const caret = (text) => {
    let found = -1;
    view.state.doc.descendants((node, pos) => {
      if (found < 0 && node.isText && node.text === text) {
        found = pos;
      }
    });
    assert.ok(found >= 0, text);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, found, found + text.length)));
    syncSharedTextFormatTools(toolbar.root, view.state);
  };
  return { toolbar, document, view, caret, formatMenuCommand };
}

function pressed(toolbar, label) {
  return toolbar.root.querySelector(`button[aria-label="${label}"]`)?.getAttribute('aria-pressed') === 'true';
}

test('Bold, Italic, and alignment show as on for the selection', async () => {
  const { toolbar, view, caret } = await mount([
    paragraph('Bolded', { marks: { bold: true } }),
  ]);
  caret('Bolded');
  assert.equal(pressed(toolbar, 'Bold'), true);
  assert.equal(pressed(toolbar, 'Italic'), false);
  const italic = toolbar.root.querySelector('button[aria-label="Italic"]');
  italic.click();
  assert.equal(view.state.doc.textContent.includes('Bolded'), true);
  assert.equal(pressed(toolbar, 'Italic'), true);
  assert.equal(pressed(toolbar, 'Bold'), true);
  const center = toolbar.root.querySelector('button[aria-label="Align center"]');
  center.click();
  assert.equal(pressed(toolbar, 'Align center'), true);
  assert.equal(pressed(toolbar, 'Align left'), false);
});

test('list buttons show as on in a bulleted list', async () => {
  const { toolbar, caret } = await mount([{
    type: 'list',
    id: id(5),
    style: 'bulleted',
    items: [{ level: 0, content: [{ type: 'text', text: 'Item' }] }],
  }]);
  caret('Item');
  assert.equal(pressed(toolbar, 'Bulleted list'), true);
  assert.equal(pressed(toolbar, 'Numbered list'), false);
});

test('toolbar buttons have hover, pressed, and on styles from theme tokens', async () => {
  const css = (await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble.css'), 'utf8')).replaceAll('\r\n', '\n');
  assert.match(css, /\.bubble-btn:hover \{[^}]*background: var\(--color-control-fill-hover\);/);
  assert.match(css, /\.bubble-btn:active \{[^}]*background: var\(--color-control-fill-pressed\);/);
  assert.match(css, /\.bubble-btn\[aria-pressed="true"\],\s*\.bubble-btn\.is-on \{[^}]*background: var\(--color-accent-subtle\);/);
});
