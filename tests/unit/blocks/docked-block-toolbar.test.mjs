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
  const host = document.createElement('div');
  document.body.append(host);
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

test('docked row shows shared text tools for a paragraph and a code block', async () => {
  const { view, row, restore } = await editorWith([
    paragraph('Hello'),
    { type: 'code', id: id(4), text: 'const n = 1;' },
  ]);
  try {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    const labels = () => [...row.querySelectorAll('button, select')].map((el) => el.getAttribute('aria-label'));
    assert.ok(labels().includes('Font'), 'paragraph caret docks the shared text tools');
    assert.ok(labels().includes('Bold'));
    assert.equal(labels().indexOf('Font') < labels().indexOf('Bold'), true);
    const codePos = view.state.doc.child(0).nodeSize;
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, codePos)));
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    assert.equal(row.querySelector('[aria-label="Font"]') !== null, true, 'code block keeps the docked text tools');
    assert.equal(row.querySelector('.bubble')?.isConnected, true);
    const ordered = [...row.querySelectorAll('.bubble-slot')].map((slot) => (
      slot.querySelector('[data-bubble-section]')?.getAttribute('data-bubble-section')
      || slot.querySelector('[aria-label]')?.getAttribute('aria-label')
    ));
    const fontAt = ordered.indexOf('Font');
    const codeAt = ordered.indexOf('Code');
    const languageAt = ordered.indexOf('Language');
    assert.ok(codeAt >= 0, 'code block section is in the docked row');
    assert.ok(languageAt >= 0, 'language picker is in the docked row');
    assert.ok(fontAt >= 0 && fontAt < codeAt && codeAt < languageAt, ordered.join(','));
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
    assert.equal(row.querySelector('[aria-label="Language"]') !== null, true, 'code tools show while the caret is in the code block');
    const cell = document.createElement('input');
    // A table cell or column field lives inside the editor DOM. The editor reverts DOM it did not
    // render, so the stand-in is only reported as being inside it.
    const contains = view.dom.contains.bind(view.dom);
    view.dom.contains = (node) => node === cell || contains(node);
    await focusOn(cell);
    assert.equal(row.querySelector('[aria-label="Language"]') === null, true, 'code tools leave on the first focus elsewhere');
    await focusOn(view.dom);
    assert.equal(row.querySelector('[aria-label="Language"]') !== null, true, 'code tools return when focus is back in the code block');
  } finally {
    view.destroy();
    restore();
  }
});

test('table row leads with shared text tools, then a divider, and opens overflow', async () => {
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
    assert.deepEqual(ids.slice(0, 5), ['text-style', 'font', 'size', 'div-style', 'bold']);
    const dividerAt = ids.indexOf('div-structure');
    const rowsAt = ids.indexOf('rows-menu');
    const colsAt = ids.indexOf('cols-menu');
    assert.ok(dividerAt > ids.indexOf('lists'));
    assert.ok(rowsAt > dividerAt && colsAt > rowsAt);
    assert.equal(bubble.toolbar.root.querySelector('[data-bubble-section="Table"]'), null);
    assert.ok(bubble.toolbar.root.querySelector('[data-tool-id="div-structure"] .bubble-divider'));
    assert.equal(
      bubble.toolbar.root.querySelector('[data-tool-id="font"]').classList.contains('bubble-slot--hidden'),
      false,
    );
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

test('shape diagram tools follow shared text tools in the Diagram section', async () => {
  const { DiagramBubble } = await loadRenderer(diagramBubbleUrl);
  const { view, restore } = await editorWith([paragraph('x')]);
  try {
    let tool = 'select';
    const bubble = new DiagramBubble(view, {
      getTool: () => tool,
      setTool: (next) => {
        tool = next;
      },
      getColors: () => ({ fill: '#FFFFFF', stroke: '#1F2630', textColor: '#1F2630' }),
      setColor: () => {},
      getConnectorStyle: () => ({ strokeWidth: 2, arrow: 'end' }),
      setConnectorStyle: () => {},
      deleteSelection: () => {},
    });
    const root = bubble.toolbar.root;
    const order = [...root.querySelectorAll('[data-tool-id]')].map((node) => node.dataset.toolId);
    const font = order.indexOf('font');
    const divider = order.indexOf('div-diagram');
    const rectangle = order.indexOf('tool-rectangle');
    assert.ok(font >= 0 && divider > font && rectangle > divider, order.join(','));
    assert.equal(root.querySelector('[data-bubble-section="Diagram"]'), null);
    assert.equal(root.querySelector('[data-tool-id="line-spacing"]'), null);
    assert.ok(root.querySelector('[aria-label="Rectangle"]'));
    for (const label of ['Rounded rectangle', 'Ellipse', 'Diamond', 'Parallelogram', 'Cylinder', 'Text', 'Connector', 'Fill', 'Line', 'Text', 'Delete shape']) {
      assert.ok(root.querySelector(`[aria-label="${label}"]`), label);
    }
    root.querySelector('[aria-label="Rectangle"]').dispatchEvent(new view.dom.ownerDocument.defaultView.MouseEvent('click', { bubbles: true }));
    assert.equal(tool, 'rectangle');
    bubble.destroy();
  } finally {
    view.destroy();
    restore();
  }
});
