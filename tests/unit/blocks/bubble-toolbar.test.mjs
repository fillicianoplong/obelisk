import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('bubble css positions toolbars 8px above the block with overlay radius', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble.css'), 'utf8');
  assert.match(css, /\.bubble\s*\{[^}]*bottom:\s*calc\(100% \+ 8px\)/);
  assert.match(css, /\.block-focus\s*\{[^}]*color-mix\(in srgb, var\(--color-accent\) 45%/);
});

test('BubbleToolbar keeps pinned Rows and Columns dropdowns when overflowing', async () => {
  const { BubbleToolbar } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url));
  const { BubbleDropdown } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/bubble-dropdown.ts', import.meta.url));
  const { document } = parseHTML('<div id="host" style="width:120px"></div>');
  const host = document.getElementById('host');
  const bubble = new BubbleToolbar({ ariaLabel: 'Table', ownerDocument: document });
  host.append(bubble.root);
  bubble.bindHost(host);
  for (let i = 0; i < 6; i += 1) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bubble-btn';
    btn.style.minWidth = '40px';
    btn.textContent = `T${i}`;
    bubble.register({ id: `tool-${i}`, node: btn });
  }
  const rows = new BubbleDropdown({
    label: 'Rows',
    ownerDocument: document,
    pinned: true,
    items: [{ id: 'table-insert-row-above', label: 'Insert above', icon: 'arrow-up-to-line', onChoose: () => {} }],
  });
  bubble.register({ id: 'rows-menu', node: rows.root, pinned: true });
  const cols = new BubbleDropdown({
    label: 'Columns',
    ownerDocument: document,
    pinned: true,
    items: [{ id: 'table-insert-column-left', label: 'Insert left', icon: 'arrow-left-to-line', onChoose: () => {} }],
  });
  bubble.register({ id: 'columns-menu', node: cols.root, pinned: true });
  bubble.layout();
  assert.equal(host.querySelector('[data-bubble-pinned="true"]') !== null, true);
  const rowsSlot = host.querySelector('[data-tool-id="rows-menu"]');
  const colsSlot = host.querySelector('[data-tool-id="columns-menu"]');
  assert.ok(rowsSlot);
  assert.ok(colsSlot);
  assert.equal(rowsSlot.classList.contains('bubble-slot--hidden'), false);
  assert.equal(colsSlot.classList.contains('bubble-slot--hidden'), false);
  assert.equal(rowsSlot.textContent?.includes('Rows'), true);
  assert.equal(colsSlot.textContent?.includes('Columns'), true);
});

test('BubbleDropdown menu is not a modal dialog', async () => {
  const { BubbleDropdown } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/bubble-dropdown.ts', import.meta.url));
  const { document, window } = parseHTML('<!doctype html><html><body></body></html>');
  const { prepareEditorDom } = await import('../editor/dom-test-helpers.mjs');
  const restore = prepareEditorDom(document, window);
  const menu = new BubbleDropdown({
    label: 'Rows',
    ownerDocument: document,
    items: [
      { id: 'table-insert-row-above', label: 'Insert above', icon: 'arrow-up-to-line', onChoose: () => {} },
    ],
  });
  try {
    document.body.append(menu.root);
    const panel = menu.root.querySelector('.bubble-dropdown-menu');
    assert.ok(panel);
    assert.equal(panel.getAttribute('role'), null);
    assert.equal(panel.hidden, true);
    menu.setOpen(true);
    assert.equal(panel.getAttribute('role'), 'menu');
  } finally {
    menu.destroy();
    restore();
  }
  assert.equal(document.querySelector('[role="dialog"]'), null);
});