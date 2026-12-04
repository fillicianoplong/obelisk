import assert from 'node:assert/strict';
import test from 'node:test';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from './load-renderer.mjs';
import { prepareEditorDom } from './dom-test-helpers.mjs';

const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const menuUrl = new URL('../../../src/renderer/editor/menu-commands.ts', import.meta.url);
const columnsViewUrl = new URL('../../../src/renderer/blocks/columns/view.ts', import.meta.url);

function id(n) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function paragraph(text, blockId = id(3)) {
  return {
    type: 'paragraph',
    id: blockId,
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: text.length > 0 ? [{ type: 'text', text }] : [],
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

function blockTypes(doc) {
  const names = [];
  doc.forEach((node) => {
    names.push(node.type.name);
  });
  return names;
}

async function editorView(blocks, options = {}) {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  if (typeof window.requestAnimationFrame !== 'function') {
    window.requestAnimationFrame = (callback) => {
      callback(0);
      return 1;
    };
  }
  if (typeof window.cancelAnimationFrame !== 'function') {
    window.cancelAnimationFrame = () => {};
  }
  const restore = prepareEditorDom(document, window);
  const host = document.createElement('div');
  document.body.append(host);
  const state = createTabEditorState(editorDocFromDocument(baseDocument(blocks)));
  const viewOptions = {
    state,
    attributes: { class: 'page-sheet', 'data-region': 'page-editor' },
  };
  if (options.nodeViews === true) {
    const { ColumnsBlockView } = await loadRenderer(columnsViewUrl);
    viewOptions.nodeViews = {
      structured_block(node, editorView, getPos) {
        if (node.attrs.blockType === 'columns') {
          return new ColumnsBlockView(node, editorView, getPos);
        }
        const dom = document.createElement('div');
        return { dom, update: () => false };
      },
    };
  }
  const view = new EditorView(host, viewOptions);
  return { view, restore, window };
}

function caretAtEndOfFirstBlock(view) {
  const size = view.state.doc.child(0).content.size;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1 + size)));
}

test('OBL-272: inserting a horizontal line leaves the caret on a paragraph underneath', async () => {
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  const { view, restore } = await editorView([paragraph('Above')]);
  try {
    caretAtEndOfFirstBlock(view);
    const command = editorMenuCommand('insert-horizontal');
    assert.equal(typeof command, 'function');
    assert.equal(command(view.state, (tr) => {
      view.dispatch(tr);
    }, view), true);
    assert.deepEqual(blockTypes(view.state.doc), ['paragraph', 'horizontal_rule', 'paragraph']);
    assert.equal(view.state.doc.child(0).textContent, 'Above');
    assert.equal(view.state.selection.$from.index(0), 2);
    assert.equal(view.state.selection.$from.parent.type.name, 'paragraph');
    assert.equal(view.state.selection.$from.parentOffset, 0);
    const typed = view.state.apply(view.state.tr.insertText('Under'));
    assert.equal(typed.doc.child(0).textContent, 'Above');
    assert.equal(typed.doc.child(2).textContent, 'Under');
  } finally {
    view.destroy();
    restore();
  }
});

test('OBL-272: inserting a page break leaves the caret in the block underneath', async () => {
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  const { view, restore } = await editorView([paragraph('Above')]);
  try {
    caretAtEndOfFirstBlock(view);
    const command = editorMenuCommand('insert-page-break');
    assert.equal(command(view.state, (tr) => {
      view.dispatch(tr);
    }, view), true);
    const types = blockTypes(view.state.doc);
    const breakAt = types.indexOf('page_break');
    assert.ok(breakAt >= 0, types.join(','));
    assert.ok(breakAt < types.length - 1, `nothing under the page break: ${types.join(',')}`);
    assert.equal(view.state.selection.empty, true);
    assert.equal(view.state.selection.$from.index(0), breakAt + 1);
    assert.equal(view.state.selection.$from.parent.isTextblock || view.state.selection.$from.parent.type.name === 'heading', true);
    const typed = view.state.apply(view.state.tr.insertText('Under'));
    assert.equal(typed.doc.child(0).textContent, 'Above');
    assert.equal(typed.doc.textContent.includes('Under'), true);
    assert.equal(typed.doc.child(0).textContent.includes('Under'), false);
  } finally {
    view.destroy();
    restore();
  }
});

test('OBL-260: inserting columns leaves a paragraph underneath the column block', async () => {
  const { editorMenuCommand } = await loadRenderer(menuUrl);
  const { view, restore } = await editorView([paragraph('Above')]);
  try {
    caretAtEndOfFirstBlock(view);
    const command = editorMenuCommand('insert-columns');
    assert.equal(command(view.state, (tr) => {
      view.dispatch(tr);
    }, view), true);
    assert.deepEqual(blockTypes(view.state.doc), ['paragraph', 'structured_block', 'paragraph']);
    assert.equal(view.state.doc.child(1).attrs.blockType, 'columns');
    assert.equal(view.state.selection.$from.index(0), 2);
    assert.equal(view.state.selection.$from.parent.type.name, 'paragraph');
    const typed = view.state.apply(view.state.tr.insertText('Under'));
    assert.equal(typed.doc.child(2).textContent, 'Under');
  } finally {
    view.destroy();
    restore();
  }
});

test('OBL-260: Enter inside a column adds a line inside that column', async () => {
  const { view, restore, window } = await editorView([
    {
      type: 'columns',
      id: id(8),
      columns: [
        {
          share: 0.5,
          blocks: [paragraph('Left', id(9))],
        },
        {
          share: 0.5,
          blocks: [paragraph('', id(10))],
        },
      ],
    },
  ], { nodeViews: true });
  try {
    const stacks = view.dom.querySelectorAll('.column-stack');
    const field = stacks[0]?.querySelector('[data-nested-editable]');
    assert.ok(field, 'column field missing');
    field.textContent = 'Left';
    field.focus();
    field.dispatchEvent(new window.KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    }));
    const fields = view.dom.querySelectorAll('.column-stack')[0]?.querySelectorAll('[data-nested-editable]');
    assert.equal(fields?.length, 2, 'Enter did not add a line inside the column');
    assert.equal(fields[0].textContent, 'Left');
    assert.equal((fields[1].textContent ?? '').length, 0);
  } finally {
    view.destroy();
    restore();
  }
});
