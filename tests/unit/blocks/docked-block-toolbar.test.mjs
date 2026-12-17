import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';
import { prepareEditorDom } from '../editor/dom-test-helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const tableBubbleUrl = new URL('../../../src/renderer/blocks/table/table-bubble.ts', import.meta.url);
const diagramBubbleUrl = new URL('../../../src/renderer/blocks/diagram/diagram-bubble.ts', import.meta.url);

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

function documentWithBlocks(blocks) {
  return {
    view: 'pageless',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: id(1), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: id(2), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks,
  };
}

function mountShell(document) {
  const shell = document.createElement('div');
  shell.className = 'shell';
  shell.dataset.globalToolbar = 'on';
  const row = document.createElement('div');
  row.className = 'block-toolbar';
  row.setAttribute('data-global-toolbar-row', '');
  row.getBoundingClientRect = () => ({
    x: 0, y: 0, left: 0, top: 0, right: 900, bottom: 40, width: 900, height: 40, toJSON() { return {}; },
  });
  Object.defineProperty(row, 'clientWidth', { configurable: true, value: 900 });
  shell.append(row);
  document.body.append(shell);
  return row;
}

async function editorWith(blocks) {
  const { createTabEditorState } = await loadRenderer(stateUrl);
  const { editorDocFromDocument } = await loadRenderer(mappingUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  document.hasFocus = () => true;
  const row = mountShell(document);
  const page = document.createElement('div');
  page.className = 'page-sheet';
  document.body.append(page);
  const host = document.createElement('div');
  page.append(host);
  const state = createTabEditorState(editorDocFromDocument(documentWithBlocks(blocks)));
  const view = new EditorView(host, { state });
  return { view, document, row, restore };
}

function toolIds(toolbarRoot) {
  return [...toolbarRoot.querySelectorAll('.bubble-slot')].map((slot) => slot.dataset.toolId);
}

function stubSlotWidths(toolbarRoot, width) {
  for (const slot of toolbarRoot.querySelectorAll('.bubble-slot')) {
    Object.defineProperty(slot, 'offsetWidth', { configurable: true, get: () => width });
  }
}

test('docked row keeps the static format toolbar when the caret moves into a code block', async () => {
  const { view, row, document, restore } = await editorWith([
    paragraph('Hello'),
    { type: 'code', id: id(4), text: 'const n = 1;' },
  ]);
  try {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    const formatLabels = () => [...row.querySelectorAll('.text-format-bubble button, .text-format-bubble select')]
      .map((el) => el.getAttribute('aria-label'));
    assert.ok(formatLabels().includes('Font'), 'paragraph caret docks the shared text tools');
    assert.ok(formatLabels().includes('Bold'));
    const beforeOrder = formatLabels().join('|');
    const codePos = view.state.doc.child(0).nodeSize;
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, codePos)));
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    assert.equal(row.querySelector('[aria-label="Font"]') !== null, true, 'code block keeps the docked format toolbar');
    assert.equal(formatLabels().join('|'), beforeOrder, 'top toolbar order is unchanged in a code block');
    const codeBubble = document.querySelector('.bubble-layer .bubble[aria-label="Code"]');
    assert.ok(codeBubble?.classList.contains('bubble--portaled'), 'code tools float above the block');
    assert.equal(row.querySelector('[aria-label="Language"]') === null, true, 'language picker stays out of the top row');
  } finally {
    view.destroy();
    restore();
  }
});

test('code tools leave the row as soon as focus moves into another block', async () => {
  const { view, document, row, restore } = await editorWith([
    { type: 'code', id: id(4), text: 'const n = 1;', language: 'javascript' },
    paragraph('After', id(5)),
  ]);
  const tick = () => new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  const focusOn = async (element) => {
    Object.defineProperty(document, 'activeElement', { configurable: true, get: () => element });
    document.dispatchEvent(new document.defaultView.Event('focusin'));
    await tick();
  };
  try {
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2, 2)));
    await focusOn(view.dom);
    assert.ok(document.querySelector('.bubble[aria-label="Code"]'), 'code bubble shows while the caret is in the code block');
    const cell = document.createElement('input');
    // A table cell or column field lives inside the editor DOM. The editor reverts DOM it did not
    // render, so the stand-in is only reported as being inside it.
    const contains = view.dom.contains.bind(view.dom);
    view.dom.contains = (node) => node === cell || contains(node);
    await focusOn(cell);
    assert.equal(document.querySelector('.bubble[aria-label="Code"].bubble--shown') === null, true, 'code bubble hides on the first focus elsewhere');
    await focusOn(view.dom);
    assert.ok(document.querySelector('.bubble[aria-label="Code"].bubble--shown'), 'code bubble returns when focus is back in the code block');
  } finally {
    view.destroy();
    restore();
  }
});

test('table bubble keeps structure tools and opens overflow', async () => {
  const { TableBubble } = await loadRenderer(tableBubbleUrl);
  const { view, document, restore } = await editorWith([paragraph('x')]);
  try {
    const host = document.createElement('div');
    host.getBoundingClientRect = () => ({
      x: 0, y: 0, left: 0, top: 0, right: 360, bottom: 40, width: 360, height: 40, toJSON() { return {}; },
    });
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 360 });
    document.body.append(host);
    const bubble = new TableBubble({
      view,
      blockIndex: () => 0,
      dom: host,
    });
    stubSlotWidths(bubble.toolbar.root, 48);
    bubble.toolbar.bindHost(host);
    bubble.toolbar.layout();
    const ids = toolIds(bubble.toolbar.root);
    assert.deepEqual(ids.slice(0, 4), ['div-structure', 'rows-menu', 'cols-menu', 'div-extra']);
    const rowsAt = ids.indexOf('rows-menu');
    const colsAt = ids.indexOf('cols-menu');
    assert.ok(rowsAt >= 0 && colsAt >= 0);
    assert.equal(ids.includes('font'), false, 'table bubble omits shared format tools');
    assert.equal(bubble.toolbar.root.querySelector('[data-bubble-section="Table"]'), null);
    assert.ok(bubble.toolbar.root.querySelector('[data-tool-id="div-structure"] .bubble-divider'));
    assert.equal(
      bubble.toolbar.root.querySelector('[data-tool-id="rows-menu"]').classList.contains('bubble-slot--hidden'),
      false,
    );
    const more = bubble.toolbar.root.querySelector('.bubble-more');
    assert.equal(more.parentElement.hidden, false);
    more.click();
    const menu = [...document.querySelectorAll('.overflow-menu')].find((node) => node.getAttribute('role') === 'menu');
    assert.ok(menu);
    assert.equal(menu.hidden, false);
    assert.equal(menu.parentElement?.nodeName, 'BODY');
    assert.ok(menu.querySelectorAll('[role="menuitem"]').length > 0);
    const overflowText = menu.textContent ?? '';
    assert.equal(overflowText.includes('Header row') || overflowText.includes('Delete table'), true);
    bubble.destroy();
  } finally {
    view.destroy();
    restore();
  }
});

test('diagram Code keeps the Mermaid source open and docks instead of floating', async () => {
  const viewSource = await readFile(path.join(root, 'src/renderer/blocks/diagram/view.ts'), 'utf8');
  const css = await readFile(path.join(root, 'src/renderer/shell/toolbar/global-block-toolbar.css'), 'utf8');
  assert.match(viewSource, /holdSourceEdit = true/);
  assert.match(viewSource, /if \(this\.holdSourceEdit \|\| document\.activeElement === this\.source\)/);
  assert.match(viewSource, /dockToolbar\(\)/);
  assert.match(viewSource, /ShapeDiagramSession/);
  assert.match(css, /\.diagram-block > \.bubble:not\(\.bubble--docked\)/);
  const diagramCss = await readFile(path.join(root, 'src/renderer/blocks/diagram/diagram.css'), 'utf8');
  assert.match(diagramCss, /\[data-mode="display"\] \.diagram-source \{\s*display:\s*none/);
});

test('docked toolbar css keeps the row visible and the overflow menu unclipped', async () => {
  const css = await readFile(path.join(root, 'src/renderer/shell/toolbar/global-block-toolbar.css'), 'utf8');
  assert.match(css, /\.diagram-block > \.bubble:not\(\.bubble--docked\)/);
  assert.match(css, /display:\s*flex\s*!important/);
  assert.match(css, /width:\s*max-content/);
  assert.match(css, /\[data-global-toolbar-row\] \.overflow-host \{\s*margin-inline-start:\s*0;/);
  const bubbleCss = await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble.css'), 'utf8');
  assert.match(bubbleCss, /\.overflow-menu\[hidden\][\s\S]*display:\s*none !important/);
});

test('DiagramBubble Code control is Mermaid source, not a shape tool', async () => {
  const { DiagramBubble } = await loadRenderer(diagramBubbleUrl);
  const { view, restore } = await editorWith([paragraph('x')]);
  try {
    let mode = 'display';
    const bubble = new DiagramBubble(view, {
      getMode: () => mode,
      setMode: (next) => {
        mode = next;
      },
      getZoom: () => 100,
      setZoom: () => {},
      applyTemplate: () => {},
    });
    const code = bubble.toolbar.root.querySelector('[aria-label="Code"]');
    code.dispatchEvent(new view.dom.ownerDocument.defaultView.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    assert.equal(mode, 'edit');
    assert.equal(bubble.toolbar.root.querySelector('[data-bubble-section="Diagram"]'), null);
    assert.ok(bubble.toolbar.root.querySelector('[data-tool-id="div-diagram"] .bubble-divider'));
    bubble.destroy();
  } finally {
    view.destroy();
    restore();
  }
});

