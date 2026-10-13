import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection } from 'prosemirror-state';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const formatUrl = new URL('../../../src/renderer/editor/format-commands.ts', import.meta.url);
const paragraphUrl = new URL('../../../src/renderer/editor/paragraph-format-commands.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(text, blockId) {
  return {
    type: 'paragraph',
    id: blockId,
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [{ type: 'text', text }],
  };
}

async function stateWith(blocks) {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  return createTabEditorState(editorDocFromDocument({
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  }));
}

function run(state, command) {
  let next = state;
  const handled = command(state, (tr) => {
    next = state.apply(tr);
  });
  return { handled, state: next };
}

function caretInside(state, text) {
  let found = -1;
  state.doc.descendants((node, pos) => {
    if (found < 0 && node.isTextblock && node.textContent === text) {
      found = pos + 1;
    }
  });
  assert.ok(found >= 0, `text block ${text}`);
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, found)));
}

function levelsOf(state) {
  const levels = [];
  state.doc.descendants((node) => {
    if (node.type.name === 'list_item' || node.type.name === 'checklist_item') {
      levels.push(node.attrs.level);
    }
  });
  return levels;
}

const list = {
  type: 'list',
  id: id(5),
  style: 'bulleted',
  items: [
    { level: 0, content: [{ type: 'text', text: 'One' }] },
    { level: 0, content: [{ type: 'text', text: 'Two' }] },
  ],
};

test('Increase indent nests a list item and Decrease indent brings it back', async () => {
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  let state = caretInside(await stateWith([list]), 'Two');
  let step = run(state, formatMenuCommand('format-indent-increase'));
  assert.equal(step.handled, true);
  assert.deepEqual(levelsOf(step.state), [0, 1]);
  step = run(step.state, formatMenuCommand('format-indent-decrease'));
  assert.deepEqual(levelsOf(step.state), [0, 0]);
  assert.equal(run(step.state, formatMenuCommand('format-indent-decrease')).handled, false);
});

test('list nesting stops at five levels', async () => {
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  let state = caretInside(await stateWith([list]), 'Two');
  for (let n = 0; n < 8; n += 1) {
    state = run(state, formatMenuCommand('format-indent-increase')).state;
  }
  assert.deepEqual(levelsOf(state), [0, 5]);
});

test('Tab and Shift+Tab move a list item between levels', async () => {
  const { paragraphFormatKeymap } = await loadRenderer(paragraphUrl);
  const keys = paragraphFormatKeymap();
  let state = caretInside(await stateWith([list]), 'Two');
  state = run(state, keys.Tab).state;
  assert.deepEqual(levelsOf(state), [0, 1]);
  state = run(state, keys['Shift-Tab']).state;
  assert.deepEqual(levelsOf(state), [0, 0]);
});

test('Increase and Decrease indent step a paragraph', async () => {
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  let state = caretInside(await stateWith([paragraph('Body', id(3))]), 'Body');
  let step = run(state, formatMenuCommand('format-indent-increase'));
  assert.equal(step.handled, true);
  assert.ok(Number(step.state.doc.child(0).attrs.indentLeft) > 0, 'paragraph is indented');
  step = run(step.state, formatMenuCommand('format-indent-decrease'));
  assert.equal(Number(step.state.doc.child(0).attrs.indentLeft), 0);
});

test('Increase indent adds a tab inside a code block and Decrease removes it', async () => {
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const base = await stateWith([{ type: 'code', id: id(4), text: 'run()', language: 'cpp' }]);
  let state = base.apply(base.tr.setSelection(TextSelection.create(base.doc, 1)));
  let step = run(state, formatMenuCommand('format-indent-increase'));
  assert.equal(step.handled, true);
  assert.equal(step.state.doc.child(0).textContent, '\trun()');
  step = run(step.state, formatMenuCommand('format-indent-decrease'));
  assert.equal(step.state.doc.child(0).textContent, 'run()');
});

test('the shared tools end with an Indent section behind its own divider', async () => {
  const { BubbleToolbar } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url));
  const { registerSharedTextFormatTools } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/shared-text-format-tools.ts', import.meta.url));
  const { document } = parseHTML('<div id="host"></div>');
  const toolbar = new BubbleToolbar({ ariaLabel: 'Test', ownerDocument: document });
  document.getElementById('host').append(toolbar.root);
  const calls = [];
  registerSharedTextFormatTools(toolbar, document, (menuId) => calls.push(menuId));
  const ids = [...toolbar.root.querySelectorAll('[data-tool-id]')].map((node) => node.dataset.toolId);
  assert.ok(ids.indexOf('lists') < ids.indexOf('div-indent') && ids.indexOf('div-indent') < ids.indexOf('indent'), ids.join(','));
  const group = toolbar.root.querySelector('[role="group"][aria-label="Indent"]');
  assert.ok(group);
  const buttons = [...group.querySelectorAll('button')];
  assert.deepEqual(buttons.map((button) => button.getAttribute('aria-label')), ['Decrease indent', 'Increase indent']);
  for (const button of buttons) {
    button.click();
  }
  assert.deepEqual(calls, ['format-indent-decrease', 'format-indent-increase']);
});

function selectFromTo(state, startText, endText) {
  let from = -1;
  let to = -1;
  state.doc.descendants((node, pos) => {
    if (node.isTextblock && node.textContent === startText && from < 0) {
      from = pos + 1;
    }
    if (node.isTextblock && node.textContent === endText) {
      to = pos + node.content.size;
    }
  });
  assert.ok(from >= 0 && to >= from, `range ${startText}..${endText}`);
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
}

function leftIndentOf(state, text) {
  let value = null;
  state.doc.descendants((node) => {
    if (value === null && node.isTextblock && node.textContent === text) {
      value = Number(node.attrs.indentLeft ?? 0);
    }
  });
  assert.ok(value !== null, text);
  return value;
}

test('Increase indent and Tab indent a paragraph and nest list items in one selection', async () => {
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const { paragraphFormatKeymap } = await loadRenderer(paragraphUrl);
  const blocks = [paragraph('numbered list', id(3)), list];
  let state = selectFromTo(await stateWith(blocks), 'numbered list', 'Two');
  let step = run(state, formatMenuCommand('format-indent-increase'));
  assert.equal(step.handled, true);
  assert.ok(leftIndentOf(step.state, 'numbered list') > 0, 'paragraph is indented');
  assert.deepEqual(levelsOf(step.state), [1, 1]);
  step = run(step.state, formatMenuCommand('format-indent-decrease'));
  assert.equal(leftIndentOf(step.state, 'numbered list'), 0);
  assert.deepEqual(levelsOf(step.state), [0, 0]);

  const keys = paragraphFormatKeymap();
  state = selectFromTo(await stateWith(blocks), 'numbered list', 'Two');
  state = run(state, keys.Tab).state;
  assert.ok(leftIndentOf(state, 'numbered list') > 0, 'Tab indents the paragraph');
  assert.deepEqual(levelsOf(state), [1, 1]);
  state = run(state, keys['Shift-Tab']).state;
  assert.equal(leftIndentOf(state, 'numbered list'), 0);
  assert.deepEqual(levelsOf(state), [0, 0]);
});

function heading(text, blockId, level = 1) {
  return {
    type: 'heading',
    id: blockId,
    level,
    content: [{ type: 'text', text }],
  };
}

test('Increase and Decrease indent and Tab step a heading', async () => {
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const { paragraphFormatKeymap } = await loadRenderer(paragraphUrl);
  let state = caretInside(await stateWith([heading('Title', id(3))]), 'Title');
  let step = run(state, formatMenuCommand('format-indent-increase'));
  assert.equal(step.handled, true);
  assert.ok(Number(step.state.doc.child(0).attrs.indentLeft) > 0, 'heading is indented');
  step = run(step.state, formatMenuCommand('format-indent-decrease'));
  assert.equal(Number(step.state.doc.child(0).attrs.indentLeft), 0);

  const keys = paragraphFormatKeymap();
  state = caretInside(await stateWith([heading('Title', id(3))]), 'Title');
  state = run(state, keys.Tab).state;
  assert.ok(Number(state.doc.child(0).attrs.indentFirst) > 0, 'Tab at the start adds a first-line indent');
  assert.equal(Number(state.doc.child(0).attrs.indentLeft), 0);
  state = run(state, keys['Shift-Tab']).state;
  assert.equal(Number(state.doc.child(0).attrs.indentFirst), 0);
});

test('Tab and indent tools indent a heading, paragraph, and list in one selection', async () => {
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const { paragraphFormatKeymap } = await loadRenderer(paragraphUrl);
  const blocks = [heading('Title', id(3)), paragraph('Body', id(4)), list];
  let state = selectFromTo(await stateWith(blocks), 'Title', 'Two');
  let step = run(state, formatMenuCommand('format-indent-increase'));
  assert.equal(step.handled, true);
  assert.ok(leftIndentOf(step.state, 'Title') > 0, 'heading is indented');
  assert.ok(leftIndentOf(step.state, 'Body') > 0, 'paragraph is indented');
  assert.deepEqual(levelsOf(step.state), [1, 1]);
  step = run(step.state, formatMenuCommand('format-indent-decrease'));
  assert.equal(leftIndentOf(step.state, 'Title'), 0);
  assert.equal(leftIndentOf(step.state, 'Body'), 0);
  assert.deepEqual(levelsOf(step.state), [0, 0]);

  const keys = paragraphFormatKeymap();
  state = selectFromTo(await stateWith(blocks), 'Title', 'Two');
  state = run(state, keys.Tab).state;
  assert.ok(leftIndentOf(state, 'Title') > 0, 'Tab indents the heading');
  assert.ok(leftIndentOf(state, 'Body') > 0, 'Tab indents the paragraph');
  assert.deepEqual(levelsOf(state), [1, 1]);
  state = run(state, keys['Shift-Tab']).state;
  assert.equal(leftIndentOf(state, 'Title'), 0);
  assert.equal(leftIndentOf(state, 'Body'), 0);
  assert.deepEqual(levelsOf(state), [0, 0]);
});

test('heading indent is written back into the document JSON', async () => {
  const { formatMenuCommand } = await loadRenderer(formatUrl);
  const { documentFromEditorDoc, editorDocFromDocument } = await loadRenderer(mappingUrl);
  const source = {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [heading('Title', id(3))],
  };
  let state = caretInside(await stateWith(source.blocks), 'Title');
  state = run(state, formatMenuCommand('format-indent-increase')).state;
  const saved = documentFromEditorDoc(source, state.doc, () => id(9)).document;
  const left = Number(saved.blocks[0].indents.left);
  assert.ok(left > 0, 'saved heading keeps indent');
  const reloaded = editorDocFromDocument(saved);
  assert.equal(Number(reloaded.child(0).attrs.indentLeft), left);
});
