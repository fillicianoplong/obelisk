import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import {
  dispatchEditorKeyDown,
  dispatchEditorTextInput,
  prepareEditorDom,
  syntheticMouseDown,
} from './dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const slashUrl = new URL('../../../src/renderer/editor/slash/slash-menu-plugin.ts', import.meta.url);
const referenceUrl = new URL('../../../src/renderer/editor/slash/reference.ts', import.meta.url);
const blockHandleUrl = new URL('../../../src/renderer/editor/block-handle-plugin.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(content = [], extra = {}) {
  return {
    type: 'paragraph',
    id: id(3),
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content,
    ...extra,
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

async function editorViewFromBlocks(blocks) {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const tokensCss = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  const editorCss = await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8');
  const { document, window } = parseHTML('<!DOCTYPE html><html><head></head><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const style = document.createElement('style');
  style.textContent = `${tokensCss}\n${editorCss}`;
  document.head.append(style);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(baseDocument(blocks)));
  const view = new EditorView(host, {
    state,
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  });
  return { view, restore, document };
}

function menuLabels(view) {
  return [...view.dom.parentElement.querySelectorAll('.slash-menu-option')].map((node) => node.textContent);
}

/** Mock slash-menu geometry so overflow scrolling is observable in linkedom. */
function mockScrollableSlashMenu(view, { visibleHeight, itemHeight }) {
  const panel = view.dom.parentElement.querySelector('.slash-menu-panel');
  assert.ok(panel, 'slash menu panel');
  let scrollTop = 0;
  const layoutOptions = () => {
    const list = panel.querySelector('.slash-menu-list');
    assert.ok(list);
    for (const [index, option] of [...panel.querySelectorAll('.slash-menu-option')].entries()) {
      Object.defineProperty(option, 'offsetTop', { value: index * itemHeight, configurable: true });
      Object.defineProperty(option, 'offsetHeight', { value: itemHeight, configurable: true });
      Object.defineProperty(option, 'offsetParent', { value: list, configurable: true });
    }
    Object.defineProperty(list, 'offsetTop', { value: 0, configurable: true });
    Object.defineProperty(list, 'offsetParent', { value: panel, configurable: true });
  };
  Object.defineProperty(panel, 'clientHeight', { value: visibleHeight, configurable: true });
  Object.defineProperty(panel, 'scrollTop', {
    get() {
      return scrollTop;
    },
    set(value) {
      scrollTop = value;
    },
    configurable: true,
  });
  layoutOptions();
  return { panel, layoutOptions, get scrollTop() { return scrollTop; } };
}

async function drainSlashMenuScrollTurns(turns = 8) {
  for (let step = 0; step < turns; step += 1) {
    await Promise.resolve();
  }
}

function activeOptionInView(panel) {
  const selected = panel.querySelector('.slash-menu-option[aria-selected="true"]');
  assert.ok(selected, 'highlighted slash menu option');
  let optionTop = 0;
  let node = selected;
  while (node !== null && node !== panel) {
    optionTop += node.offsetTop;
    node = node.offsetParent;
  }
  const viewTop = panel.scrollTop;
  const viewBottom = viewTop + panel.clientHeight;
  const optionBottom = optionTop + selected.offsetHeight;
  return optionTop >= viewTop && optionBottom <= viewBottom;
}

test('typing / on an empty line opens the slash menu with reference items', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { SLASH_MENU_ITEM_LABELS } = await loadRenderer(referenceUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    assert.equal(slashMenuState(view.state).open, true);
    assert.deepEqual(menuLabels(view), [...SLASH_MENU_ITEM_LABELS]);
    const list = view.dom.parentElement.querySelector('.slash-menu-list');
    assert.equal(list?.getAttribute('role'), 'listbox');
    assert.ok(list?.getAttribute('aria-activedescendant'));
    assert.equal(view.dom.textContent, '/');
    for (const element of view.dom.parentElement.querySelectorAll('.slash-menu-host *')) {
      assert.equal(element.hasAttribute('style'), false);
    }
  } finally {
    view.destroy();
    restore();
  }
});

test('typing / mid-text opens the slash menu for inline commands', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([
    paragraph([{ type: 'text', text: 'Hello' }]),
  ]);
  try {
    const end = view.state.doc.child(0).nodeSize - 1;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
    dispatchEditorTextInput(view, '/');
    assert.equal(slashMenuState(view.state).open, true);
    assert.equal(view.dom.textContent, 'Hello/');
    assert.equal(view.dom.parentElement.querySelector('.slash-menu-host')?.dataset.open, 'true');
  } finally {
    view.destroy();
    restore();
  }
});

test('Backspace on the slash closes the menu', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    dispatchEditorKeyDown(view, 'Backspace');
    assert.equal(slashMenuState(view.state).open, false);
    assert.equal(view.dom.textContent, '');
  } finally {
    view.destroy();
    restore();
  }
});

test('a click outside the menu closes it and keeps the slash', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore, document } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    const outside = document.createElement('button');
    outside.textContent = 'Outside';
    document.body.append(outside);
    outside.dispatchEvent(syntheticMouseDown());
    assert.equal(slashMenuState(view.state).open, false);
    assert.equal(view.dom.textContent, '/');
  } finally {
    view.destroy();
    restore();
  }
});

test('typing / with block selection or in a code block inserts a normal slash', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { selectBlockByIndex } = await loadRenderer(blockHandleUrl);
  const { view, restore } = await editorViewFromBlocks([
    paragraph([{ type: 'text', text: 'Body' }]),
    {
      type: 'code',
      id: id(4),
      content: [{ type: 'text', text: '' }],
    },
  ]);
  try {
    const blockTr = selectBlockByIndex(view.state, 0, false);
    assert.ok(blockTr);
    view.dispatch(blockTr);
    dispatchEditorTextInput(view, '/');
    assert.equal(slashMenuState(view.state).open, false);

    const codePos = view.state.doc.child(0).nodeSize + 1;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, codePos)));
    dispatchEditorTextInput(view, '/');
    assert.equal(slashMenuState(view.state).open, false);
    assert.match(view.state.doc.textBetween(codePos, codePos + 1), /\//);
  } finally {
    view.destroy();
    restore();
  }
});

test('ArrowDown moves the highlighted slash menu option', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    const before = slashMenuState(view.state).activeIndex;
    dispatchEditorKeyDown(view, 'ArrowDown');
    assert.equal(slashMenuState(view.state).activeIndex, before + 1);
    await drainSlashMenuScrollTurns();
  } finally {
    view.destroy();
    restore();
  }
});

test('ArrowDown scrolls the slash menu highlight into view', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    const scrollable = mockScrollableSlashMenu(view, { visibleHeight: 100, itemHeight: 40 });
    for (let step = 0; step < 8; step += 1) {
      dispatchEditorKeyDown(view, 'ArrowDown');
      scrollable.layoutOptions();
      await Promise.resolve();
    }
    assert.equal(activeOptionInView(scrollable.panel), true);
    assert.ok(scrollable.scrollTop > 0, 'the list scrolls after keyboard navigation');
    assert.ok(slashMenuState(view.state).activeIndex > 2);
    await drainSlashMenuScrollTurns();
  } finally {
    view.destroy();
    restore();
  }
});

test('ArrowUp wrapping from the first item scrolls the last item into view', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    assert.equal(slashMenuState(view.state).activeIndex, 0);
    const scrollable = mockScrollableSlashMenu(view, { visibleHeight: 100, itemHeight: 40 });
    dispatchEditorKeyDown(view, 'ArrowUp');
    scrollable.layoutOptions();
    await Promise.resolve();
    assert.ok(slashMenuState(view.state).activeIndex > 0, 'wrap selects the last enabled item');
    assert.ok(scrollable.scrollTop > 0, 'wrap-around scrolls to the end of the list');
    assert.equal(activeOptionInView(scrollable.panel), true);
    await drainSlashMenuScrollTurns();
  } finally {
    view.destroy();
    restore();
  }
});

test('mouse hover on a slash menu option does not scroll the list', async () => {
  const { view, restore, document } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    const scrollable = mockScrollableSlashMenu(view, { visibleHeight: 100, itemHeight: 40 });
    scrollable.panel.scrollTop = 80;
    assert.equal(scrollable.scrollTop, 80);
    const quote = scrollable.panel.querySelector('.slash-menu-option[data-item-id="quote"]');
    assert.ok(quote);
    const win = document.defaultView ?? view.dom.ownerDocument.defaultView;
    assert.ok(win?.MouseEvent, 'editor defaultView exposes MouseEvent');
    quote.dispatchEvent(new win.MouseEvent('mouseover', { bubbles: true }));
    await Promise.resolve();
    scrollable.layoutOptions();
    assert.equal(scrollable.scrollTop, 80, 'hover keeps the scroll offset');
    assert.equal(
      scrollable.panel.querySelector('.slash-menu-option[data-item-id="quote"]')?.getAttribute('aria-selected'),
      'true',
    );
    await drainSlashMenuScrollTurns();
  } finally {
    view.destroy();
    restore();
  }
});

test('Enter converts the current line into the selected slash item', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    dispatchEditorKeyDown(view, 'Enter');
    assert.equal(slashMenuState(view.state).open, false);
    assert.equal(view.state.doc.child(0).type.name, 'paragraph');
    assert.equal(view.dom.textContent, '');
    assert.equal(view.state.selection.head, 1);
  } finally {
    view.destroy();
    restore();
  }
});

test('typing after / filters the slash menu', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    view.dispatch(view.state.tr.insertText('li', 2));
    assert.equal(slashMenuState(view.state).open, true);
    const labels = menuLabels(view);
    assert.ok(labels.includes('Bulleted list'));
    assert.equal(labels.includes('Table'), false);
    const panel = view.dom.parentElement.querySelector('.slash-menu-panel');
    const options = view.dom.parentElement.querySelectorAll('.slash-menu-option');
    assert.ok(panel);
    const optionHeight = 40;
    assert.ok(
      panel.getBoundingClientRect().height <= options.length * optionHeight + 24,
      `panel height ${panel.getBoundingClientRect().height} for ${options.length} options`,
    );
    assert.equal(panel.querySelectorAll('.slash-menu-separator').length, 0);
  } finally {
    view.destroy();
    restore();
  }
});

test('clicking a slash item converts the current block', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    const list = view.dom.parentElement.querySelector('.slash-menu-option[data-item-id="quote"]');
    assert.ok(list);
    list.dispatchEvent(syntheticMouseDown());
    assert.equal(slashMenuState(view.state).open, false);
    assert.equal(view.state.doc.child(0).type.name, 'blockquote');
  } finally {
    view.destroy();
    restore();
  }
});

test('/list and Space convert in place', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    view.dispatch(view.state.tr.insertText('list', 2));
    dispatchEditorTextInput(view, ' ');
    assert.equal(slashMenuState(view.state).open, false);
    assert.equal(view.state.doc.child(0).type.name, 'bullet_list');
    assert.equal(view.dom.textContent, '');
  } finally {
    view.destroy();
    restore();
  }
});

test('Escape closes the slash menu and leaves the typed slash', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    dispatchEditorKeyDown(view, 'Escape');
    assert.equal(slashMenuState(view.state).open, false);
    assert.equal(view.dom.textContent, '/');
  } finally {
    view.destroy();
    restore();
  }
});

test('the slash menu lists Link right after Date, in the same group', async () => {
  const { SLASH_MENU_ENTRIES } = await loadRenderer(referenceUrl);
  const ids = SLASH_MENU_ENTRIES.map((entry) => (entry.type === 'item' ? entry.item.id : '|'));
  const date = ids.indexOf('date');
  assert.ok(date >= 0);
  assert.equal(ids[date + 1], 'link');
  const link = SLASH_MENU_ENTRIES[date + 1];
  assert.equal(link.item.label, 'Link');
  assert.equal(link.enabled, true);
});

async function linkCommandRequests(view, run) {
  const { EDITOR_SHELL_COMMAND } = await loadRenderer(
    new URL('../../../src/renderer/editor/editor-command-event.ts', import.meta.url),
  );
  const win = view.dom.ownerDocument.defaultView;
  const seen = [];
  const listener = (event) => {
    seen.push(event.detail?.command);
  };
  win.addEventListener(EDITOR_SHELL_COMMAND, listener);
  try {
    run();
  } finally {
    win.removeEventListener(EDITOR_SHELL_COMMAND, listener);
  }
  return seen;
}

test('choosing Link removes /link and inserts an inline link', async () => {
  const { slashMenuState } = await loadRenderer(slashUrl);
  const { view, restore } = await editorViewFromBlocks([paragraph([{ type: 'text', text: 'See ' }])]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.doc.content.size - 1)));
    dispatchEditorTextInput(view, '/');
    for (const ch of 'link') {
      dispatchEditorTextInput(view, ch);
    }
    const seen = await linkCommandRequests(view, () => {
      dispatchEditorKeyDown(view, 'Enter');
    });
    assert.deepEqual(seen, []);
    assert.equal(slashMenuState(view.state).open, false);
    assert.match(view.dom.textContent, /See link/);
    let linkAddress = null;
    view.state.doc.child(0).forEach((node) => {
      if (!node.isText) {
        return;
      }
      const mark = node.marks.find((m) => m.type.name === 'link');
      if (mark !== undefined) {
        linkAddress = mark.attrs.address;
      }
    });
    assert.equal(linkAddress, 'https://example.com');
  } finally {
    view.destroy();
    restore();
  }
});

test('clicking the Link item inserts an inline link', async () => {
  const { view, restore } = await editorViewFromBlocks([paragraph()]);
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
    dispatchEditorTextInput(view, '/');
    const option = view.dom.parentElement.querySelector('.slash-menu-option[data-item-id="link"]');
    assert.ok(option);
    const seen = await linkCommandRequests(view, () => {
      option.dispatchEvent(syntheticMouseDown());
    });
    assert.deepEqual(seen, []);
    assert.equal(view.dom.textContent, 'link');
  } finally {
    view.destroy();
    restore();
  }
});
