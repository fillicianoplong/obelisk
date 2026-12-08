import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { decodeObk } from '../../../dist/main/codec/decode.js';
import { encodeObk } from '../../../dist/main/codec/encode/index.js';
import { emptyManifest } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import { loadRenderer } from '../editor/load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const defaultUrl = new URL('../../../src/renderer/blocks/table/document.ts', import.meta.url);
const modelUrl = new URL('../../../src/renderer/blocks/table/model.ts', import.meta.url);
const sortUrl = new URL('../../../src/renderer/blocks/table/sort.ts', import.meta.url);
const commandsUrl = new URL('../../../src/renderer/blocks/table/commands.ts', import.meta.url);
const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
const slashUrl = new URL('../../../src/renderer/editor/slash/slash-commands.ts', import.meta.url);

const { defaultTableBody, tablePayloadFromBlock } = await loadRenderer(defaultUrl);
const model = await loadRenderer(modelUrl);
const { sortTableRows } = await loadRenderer(sortUrl);
const commands = await loadRenderer(commandsUrl);
const mapping = await loadRenderer(mappingUrl);
const slash = await loadRenderer(slashUrl);
const stateUrl = new URL('../../../src/renderer/editor/state.ts', import.meta.url);
const { createTabEditorState, insertText } = await loadRenderer(stateUrl);
const { setTableSelection } = await loadRenderer(new URL('../../../src/renderer/blocks/table/selection.ts', import.meta.url));
const { newBlockId, isBlockId } = await loadRenderer(new URL('../../../src/renderer/editor/block-id.ts', import.meta.url));

function textCell(text) {
  if (text === '') {
    return { kind: 'text', content: [] };
  }
  return { kind: 'text', content: [{ type: 'text', text }] };
}

function formula(source) {
  return { kind: 'formula', source };
}

function tableBlock(rows, options = {}) {
  const columns = rows[0]?.length ?? 1;
  return {
    type: 'table',
    id: newBlockId(),
    headerRow: options.headerRow === true,
    columnWidths: options.columnWidths ?? Array.from({ length: columns }, () => 2),
    rows: rows.map((line) => ({ cells: line.map((cell) => (cell.startsWith('=') ? formula(cell) : textCell(cell))) })),
  };
}

test('table payload converts empty formula cells to blank text cells on save', () => {
  const payload = tablePayloadFromBlock({
    headerRow: false,
    columnWidths: [2],
    rows: [{ cells: [formula(''), { kind: 'formula', source: '   ' }] }],
  });
  assert.equal(payload.rows[0].cells[0].kind, 'text');
  assert.deepEqual(payload.rows[0].cells[0].content, []);
  assert.equal(payload.rows[0].cells[1].kind, 'text');
});

test('tableBlockJsonFromAttrs sanitizes empty formula cells', () => {
  const blockId = newBlockId();
  const node = commands.createTableNode(
    createTabEditorState().schema,
    {
      type: 'table',
      id: blockId,
      headerRow: false,
      columnWidths: [2],
      rows: [{ cells: [formula('')] }],
    },
    blockId,
  );
  const json = commands.tableBlockJsonFromAttrs(blockId, node.attrs);
  assert.equal(json.rows[0].cells[0].kind, 'text');
  assert.deepEqual(json.rows[0].cells[0].content, []);
});

test('encode accepts a table whose empty formula cells were sanitized on export', async () => {
  const blockId = newBlockId();
  let state = createTabEditorState();
  const tableNode = commands.createTableNode(
    state.schema,
    {
      type: 'table',
      id: blockId,
      headerRow: false,
      columnWidths: [2],
      rows: [{ cells: [formula('')] }],
    },
    blockId,
  );
  state = state.apply(state.tr.replaceWith(0, state.doc.content.size, [tableNode]));
  const base = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [],
  };
  const built = mapping.documentFromEditorDoc(base, state.doc, newBlockId);
  const encoded = await encodeObk(built.document, emptyManifest('0.1.49.0'));
  assert.equal(encoded.ok, true, encoded.ok ? '' : encoded.message);
});

test('table payload strips empty text runs from cells on save', () => {
  const payload = tablePayloadFromBlock({
    headerRow: false,
    columnWidths: [2],
    rows: [{
      cells: [{
        kind: 'text',
        content: [{ type: 'text', text: '' }, { type: 'text', text: 'ok' }],
      }],
    }],
  });
  assert.deepEqual(payload.rows[0].cells[0].content, [{ type: 'text', text: 'ok' }]);
});

test('insert-table builds a 3 by 4 table with a header row', () => {
  const body = defaultTableBody();
  assert.equal(body.headerRow, true);
  assert.equal(body.columnWidths.length, 3);
  assert.equal(body.rows.length, 4);
  assert.equal(body.rows[0].cells.length, 3);
});

test('slash table replaces the slash line with a structured table block', () => {
  let state = createTabEditorState();
  state = insertText(state, '/table');
  const slashPos = 1;
  const item = { id: 'table', label: 'Table', block: { kind: 'table' } };
  const tr = slash.applySlashMenuItem(state, slashPos, item);
  assert.ok(tr);
  const next = state.apply(tr);
  const block = next.doc.child(0);
  assert.equal(block.type.name, 'structured_block');
  assert.equal(block.attrs.blockType, 'table');
  const built = mapping.documentFromEditorDoc(
    { view: 'pages', page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } }, header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] }, footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] }, blocks: [] },
    next.doc,
    newBlockId,
  );
  const json = built.document.blocks[0];
  assert.equal(json.type, 'table');
  assert.equal(json.headerRow, true);
  assert.equal(json.rows.length, 4);
  assert.equal(json.columnWidths.length, 3);
});

test('adding and deleting rows and columns updates the grid', () => {
  let table = tableBlock([['a', 'b'], ['1', '=B1*2']], { headerRow: true });
  let next = model.applyStructureChange(table, { kind: 'insert-rows', row: 2 });
  assert.ok(next);
  assert.equal(next.rows.length, 3);
  table = next;
  next = model.applyStructureChange(table, { kind: 'insert-columns', column: 2 });
  assert.ok(next);
  assert.equal(next.rows[0].cells.length, 3);
  assert.equal(next.rows[2].cells[2].kind, 'formula');
  next = model.applyStructureChange(next, { kind: 'delete-rows', row: 3 });
  assert.ok(next);
  assert.equal(next.rows.length, 2);
});

test('inserting a row above a referenced cell rewrites the reference', () => {
  const table = tableBlock([['', ''], ['', '10'], ['', '=B2*2']]);
  const shifted = model.applyStructureChange(table, { kind: 'insert-rows', row: 2 });
  assert.ok(shifted);
  const formula = shifted.rows[3].cells[1];
  assert.equal(formula.kind, 'formula');
  assert.equal(formula.source, '=B3*2');
});

test('toggling the header row flips the flag', () => {
  const table = tableBlock([['H']], { headerRow: true });
  const off = model.toggleHeaderRow(table);
  assert.equal(off.headerRow, false);
  assert.equal(model.toggleHeaderRow(off).headerRow, true);
});

test('the table stylesheet does not give the header row a default tint or bold', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/table/table.css'), 'utf8');
  const viewSource = await readFile(path.join(root, 'src/renderer/blocks/table/view.ts'), 'utf8');
  assert.doesNotMatch(css, /\.table-header-row/);
  assert.doesNotMatch(css, /--color-surface-table-header/);
  assert.doesNotMatch(css, /font-weight:\s*700/);
  assert.doesNotMatch(viewSource, /table-header-row/);
});

test('table cell borders use a defined theme token', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/table/table.css'), 'utf8');
  const tokens = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  assert.match(css, /border:\s*1px solid var\(--color-table-grid\)/);
  assert.match(tokens, /--color-table-grid:/);
  assert.match(tokens, /@media \(forced-colors: active\)[\s\S]*--color-table-grid:/);
});

test('dark table gridlines stay visible on hover and when the table is selected', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/table/table.css'), 'utf8');
  const tokens = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  assert.doesNotMatch(tokens, /--color-table-grid:\s*#6E7785/i);
  assert.match(tokens, /:root\[data-theme="dark"\][\s\S]*--color-table-grid:\s*#8A8A8A/);
  assert.match(css, /background-clip:\s*padding-box/);
  assert.match(
    css,
    /\.table-block\.block-is-hovered \.obelisk-table td[\s\S]*border-color:\s*var\(--color-table-grid\)/,
  );
  assert.match(css, /\.pageless-sheet \.table-block\.block-is-selected::before/);
});

test('table and drawing blocks do not reserve a gap above the block', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/table/table.css'), 'utf8');
  const drawing = await readFile(path.join(root, 'src/renderer/blocks/drawing/drawing.css'), 'utf8');
  const layout = await readFile(path.join(root, 'src/renderer/editor/layout/paginate-plugin.ts'), 'utf8');
  assert.match(css, /\.page-sheet \.table-block\.block-bubble-host[\s\S]*margin-block:\s*0/);
  assert.match(drawing, /\.page-sheet \.drawing-block\.block-bubble-host[\s\S]*margin-block:\s*0/);
  assert.match(drawing, /\.drawing-block > \.bubble\.drawing-toolbar[\s\S]*bottom:\s*auto/);
  assert.match(layout, /closest\('\.page-flow-spacer, \.bubble, \.drawing-toolbar, \.bubble-layer'\)/);
});

test('the table view sizes columns as percentages of the block width', async () => {
  const viewSource = await readFile(path.join(root, 'src/renderer/blocks/table/view.ts'), 'utf8');
  assert.doesNotMatch(viewSource, /\*\s*96\)px/);
  assert.match(viewSource, /columnWidthPercent/);
  const css = await readFile(path.join(root, 'src/renderer/blocks/table/table.css'), 'utf8');
  assert.match(css, /\.table-block-scroll/);
  assert.match(css, /\.table-block\.block-is-hovered/);
  assert.match(css, /\.table-block\.block-is-hovered \.obelisk-table td/);
  assert.match(css, /\.table-cell-in-range/);
  assert.doesNotMatch(css, /\.table-block\.block-is-hovered \.obelisk-table\s*\{/);
});

test('header row cells render as th with column scope', async () => {
  const view = await readFile(path.join(root, 'src/renderer/blocks/table/view.ts'), 'utf8');
  assert.match(view, /headerRow \? 'th' : 'td'/);
  assert.match(view, /setAttribute\('scope', 'col'\)/);
  const css = await readFile(path.join(root, 'src/renderer/blocks/table/table.css'), 'utf8');
  assert.match(css, /\.obelisk-table th \{[^}]*font-weight:\s*inherit/);
});

test('sort descending keeps row 1 and orders body rows', () => {
  const rows = [
    { cells: [textCell('Name'), textCell('Score')] },
    { cells: [textCell('c'), textCell('2')] },
    { cells: [textCell('a'), textCell('10')] },
    { cells: [textCell('b'), textCell('5')] },
  ];
  const sorted = sortTableRows(rows, true, 1, false);
  assert.equal(sorted[0].cells[0].content[0].text, 'Name');
  const names = sorted.slice(1).map((row) => row.cells[0].content[0]?.text);
  assert.deepEqual(names, ['a', 'b', 'c']);
});

test('sort ascending orders text and numbers in the active column', () => {
  const rows = [
    { cells: [textCell('z'), textCell('1')] },
    { cells: [textCell('a'), textCell('9')] },
  ];
  const sorted = sortTableRows(rows, false, 0, true);
  assert.deepEqual(sorted.map((row) => row.cells[0].content[0]?.text), ['a', 'z']);
});

test('a 200 by 26 table refuses another row or column', () => {
  const grid = Array.from({ length: 200 }, () => Array.from({ length: 26 }, () => ''));
  const block = tableBlock(grid);
  assert.equal(model.canGrowRows(block), false);
  assert.equal(model.canGrowColumns(block), false);
  assert.equal(model.applyStructureChange(block, { kind: 'insert-rows', row: 201 }), null);
  assert.equal(model.applyStructureChange(block, { kind: 'insert-columns', column: 27 }), null);
  let state = createTabEditorState(mapping.editorDocFromDocument({
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [block],
  }));
  state = state.apply(setTableSelection(state.tr, { blockIndex: 0, row: 0, col: 0 }));
  assert.equal(commands.tableInsertRowBelowCommand()(state), false);
  assert.equal(commands.tableInsertColumnRightCommand()(state), false);
});

test('table mapping round-trips through save and reopen', async () => {
  const block = defaultTableBody();
  const document = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [{
      type: 'table',
      id: newBlockId(),
      ...block,
      rows: [
        { cells: [textCell('Qty'), textCell('Price'), textCell('Total')] },
        { cells: [textCell('2'), textCell('3'), formula('=A2*B2')] },
        { cells: [textCell('1'), textCell('5'), formula('=A3*B3')] },
        { cells: [textCell(''), textCell(''), formula('=C2+C3')] },
      ],
    }],
  };
  const encoded = await encodeObk(document, emptyManifest('0.1.49.0'));
  assert.equal(encoded.ok, true, encoded.ok ? '' : encoded.message);
  const dir = await mkdtemp(path.join(tmpdir(), 'obelisk-table-'));
  const file = path.join(dir, 'sample.obk');
  await writeFile(file, encoded.bytes);
  const decoded = await decodeObk(file);
  await rm(dir, { recursive: true, force: true });
  assert.equal(decoded.ok, true);
  const roundTrip = decoded.document.blocks[0];
  assert.equal(roundTrip.type, 'table');
  assert.equal(roundTrip.rows.length, 4);
  assert.equal(roundTrip.rows[3].cells[2].source, '=C2+C3');
  const editorDoc = mapping.editorDocFromDocument(decoded.document);
  const built = mapping.documentFromEditorDoc(decoded.document, editorDoc, newBlockId);
  assert.equal(built.document.blocks[0].type, 'table');
  assert.equal(built.document.blocks[0].rows[3].cells[2].source, '=C2+C3');
  assert.ok(isBlockId(built.document.blocks[0].id));
});

test('menu sort descending reorders the stored rows in one step', () => {
  const block = tableBlock([['h', 'n'], ['b', '2'], ['a', '10'], ['c', '5']], { headerRow: true });
  const doc = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [block],
  };
  let state = createTabEditorState(mapping.editorDocFromDocument(doc));
  state = state.apply(setTableSelection(state.tr, { blockIndex: 0, row: 1, col: 1 }));
  let sortTr = null;
  assert.equal(commands.tableSortDescendingCommand()(state, (tr) => { sortTr = tr; }), true);
  assert.ok(sortTr);
  const next = state.apply(sortTr);
  const saved = mapping.documentFromEditorDoc(doc, next.doc, newBlockId).document.blocks[0];
  const labels = saved.rows.slice(1).map((row) => row.cells[0].content[0]?.text);
  assert.deepEqual(labels, ['a', 'c', 'b']);
});

test('table selection range normalizes anchor and head', async () => {
  const selection = await loadRenderer(new URL('../../../src/renderer/blocks/table/selection.ts', import.meta.url));
  let state = createTabEditorState();
  state = state.apply(setTableSelection(state.tr, {
    active: { blockIndex: 0, row: 2, col: 1 },
    anchor: { blockIndex: 0, row: 0, col: 0 },
    head: { blockIndex: 0, row: 2, col: 2 },
  }));
  assert.deepEqual(selection.tableSelectionRange(state), {
    blockIndex: 0,
    top: 0,
    bottom: 2,
    left: 0,
    right: 2,
  });
});

test('OBL-317: selected table cells use the range fill token, not hover or text selection color', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/table/table.css'), 'utf8');
  const tokens = await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8');
  const viewSource = await readFile(path.join(root, 'src/renderer/blocks/table/view.ts'), 'utf8');
  assert.match(tokens, /--color-table-cell-range/);
  assert.match(css, /\.table-cell-in-range \.table-cell-input[^}]*--color-table-cell-range/);
  assert.doesNotMatch(
    css,
    /\.table-block\.block-is-hovered \.obelisk-table td\.table-cell-in-range[\s\S]*color-mix/,
  );
  assert.doesNotMatch(css, /\.table-cell-in-range[^}]*--color-selection/);
  assert.match(css, /\.table-cell-in-range \.table-cell-input/);
  assert.match(css, /min-height:\s*100%/);
  assert.match(viewSource, /event\.button !== 0/);
  assert.match(viewSource, /keepsRange/);
  assert.match(viewSource, /this\.view\.dispatch\(tr\)/);
});

test('toggle bold applies to every cell in the table range', async () => {
  const format = await loadRenderer(new URL('../../../src/renderer/blocks/table/format.ts', import.meta.url));
  const block = tableBlock([['a', 'b'], ['c', 'd']]);
  const range = { blockIndex: 0, top: 0, bottom: 0, left: 0, right: 1 };
  const next = format.toggleMarkOnRange(block, range, 'bold');
  assert.equal(next.rows[0].cells[0].content[0]?.marks?.bold, true);
  assert.equal(next.rows[0].cells[1].content[0]?.marks?.bold, true);
  assert.equal(next.rows[1].cells[0].content[0]?.marks?.bold, undefined);
});

test('OBL-318: Mod-b bolds every cell in a multi-cell table range from the editor keymap', async () => {
  const { editorFormatKeymap } = await loadRenderer(
    new URL('../../../src/renderer/editor/format-commands.ts', import.meta.url),
  );
  const { parseTablePayload } = await loadRenderer(defaultUrl);
  const block = tableBlock([['a', 'b'], ['c', 'd']]);
  const doc = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [block],
  };
  let state = createTabEditorState(mapping.editorDocFromDocument(doc));
  state = state.apply(setTableSelection(state.tr, {
    active: { blockIndex: 0, row: 0, col: 0 },
    anchor: { blockIndex: 0, row: 0, col: 0 },
    head: { blockIndex: 0, row: 0, col: 1 },
  }));
  const boldKey = editorFormatKeymap()['Mod-b'];
  assert.equal(typeof boldKey, 'function');
  let dispatched = false;
  assert.equal(boldKey(state, (tr) => {
    dispatched = true;
    state = state.apply(tr);
  }), true);
  assert.ok(dispatched);
  const table = parseTablePayload(state.doc.child(0).attrs);
  assert.equal(table.rows[0].cells[0].content[0]?.marks?.bold, true);
  assert.equal(table.rows[0].cells[1].content[0]?.marks?.bold, true);
  assert.equal(table.rows[1].cells[0].content[0]?.marks?.bold, undefined);
});

test('a plain table cell click focuses the cell on mouseup instead of deferred reaffirm', async () => {
  const viewSource = await readFile(path.join(root, 'src/renderer/blocks/table/view.ts'), 'utf8');
  assert.doesNotMatch(viewSource, /reaffirmTableSelection/);
  assert.match(viewSource, /pendingClick !== null[\s\S]*this\.focusCell\(pendingClick\.row, pendingClick\.col, false,/);
  assert.match(viewSource, /this\.dragAnchor = \{ row, col \};/);
  assert.doesNotMatch(viewSource, /mousedown[\s\S]*setTimeout\(\(\) => {\s*reaffirmTableSelection/);
});

test('OBL-245: a second table cell click does not block-select the table', async () => {
  const { EditorView } = await import('prosemirror-view');
  const { parseHTML } = await import('linkedom');
  const { prepareEditorDom } = await import('../editor/dom-test-helpers.mjs');
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const restore = prepareEditorDom(document, window);
  const { structuredNodeViews } = await loadRenderer(new URL('../../../src/renderer/blocks/table/view.ts', import.meta.url));
  const block = tableBlock([['Alpha', 'Beta'], ['One', 'Two']]);
  const state = createTabEditorState(mapping.editorDocFromDocument({
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [block],
  }));
  const host = document.createElement('div');
  host.className = 'page-sheet';
  document.body.append(host);
  const view = new EditorView(host, { state, nodeViews: structuredNodeViews() });
  try {
    const input = view.dom.querySelector('.table-cell-input');
    assert.ok(input);
    const text = input.firstChild;
    assert.ok(text);
    const blockEl = view.dom.querySelector('.table-block');
    const spec = blockEl.pmViewDesc?.spec;
    assert.equal(typeof spec?.stopEvent, 'function');
    assert.equal(spec.stopEvent({ type: 'mousedown', target: text, button: 0 }), true);
    assert.equal(spec.stopEvent({ type: 'mouseup', target: text, button: 0 }), true);
    const outside = document.createElement('div');
    assert.equal(spec.stopEvent({ type: 'mousedown', target: outside, button: 0 }), false);
  } finally {
    view.destroy();
    restore();
  }
});

test('insert and delete rows and columns work from a selected table block', async () => {
  const { NodeSelection } = await import('prosemirror-state');
  const block = tableBlock([['a', 'b'], ['c', 'd']]);
  const shell = {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [block],
  };
  let state = createTabEditorState(mapping.editorDocFromDocument(shell));
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, 0)));
  let inserted = null;
  assert.equal(commands.tableInsertRowBelowCommand()(state, (tr) => { inserted = tr; }), true);
  assert.ok(inserted);
  const grown = state.apply(inserted);
  const rows = mapping.documentFromEditorDoc({ ...shell, blocks: [] }, grown.doc, newBlockId).document.blocks[0];
  assert.equal(rows.type, 'table');
  assert.equal(rows.rows.length, 3);
  let removed = null;
  assert.equal(commands.tableDeleteColumnCommand()(grown, (tr) => { removed = tr; }), true);
  const shrunk = grown.apply(removed);
  const cols = mapping.documentFromEditorDoc({ ...shell, blocks: [] }, shrunk.doc, newBlockId).document.blocks[0];
  assert.equal(cols.rows[0].cells.length, 1);
});

test('insert row below keeps the table selection on the new geometry', async () => {
  const selection = await loadRenderer(new URL('../../../src/renderer/blocks/table/selection.ts', import.meta.url));
  const block = tableBlock([['a'], ['b']]);
  let state = createTabEditorState(mapping.editorDocFromDocument({
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    footer: { id: newBlockId(), align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
    blocks: [block],
  }));
  state = state.apply(setTableSelection(state.tr, { blockIndex: 0, row: 0, col: 0 }));
  let tr = null;
  assert.equal(commands.tableInsertRowBelowCommand()(state, (next) => { tr = next; }), true);
  assert.ok(tr);
  const after = state.apply(tr);
  assert.equal(selection.tableSelectionState(after).active?.row, 0);
});