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

test('overflow menu runs commands and renders dividers, not raw ids', async () => {
  const { BubbleToolbar, bubbleButton } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url));
  const { document } = parseHTML('<div id="host" style="width:80px"></div>');
  const host = document.getElementById('host');
  const bubble = new BubbleToolbar({ ariaLabel: 'Image', ownerDocument: document });
  host.append(bubble.root);
  Object.defineProperty(host, 'clientWidth', { configurable: true, get: () => 80 });
  Object.defineProperty(host, 'getBoundingClientRect', { configurable: true, value: () => ({ width: 80, left: 0, right: 80, top: 0, bottom: 36, height: 36 }) });
  bubble.bindHost(host);
  const clicks = [];
  const rotate = bubbleButton(document, { label: 'Rotate left', icon: 'RotateCcw', title: 'Rotate left' });
  rotate.addEventListener('click', () => clicks.push('rotate'));
  bubble.register({ id: 'rotate-left', node: rotate });
  bubble.divider('div-1');
  const flip = bubbleButton(document, { label: 'Flip horizontal', icon: 'FlipHorizontal2', title: 'Flip horizontal' });
  flip.addEventListener('click', () => clicks.push('flip'));
  bubble.register({ id: 'flip-h', node: flip });
  bubble.divider('div-edit');
  // Force every unpinned slot into overflow.
  for (const slot of bubble.root.querySelectorAll('[data-tool-id]')) {
    slot.classList.add('bubble-slot--hidden');
  }
  if (typeof bubble.layout === 'function') {
    // Fall back to calling the private painter through a narrow layout by
    // making slots report a large width.
    for (const slot of bubble.root.querySelectorAll('.bubble-slot, [data-tool-id]')) {
      Object.defineProperty(slot, 'offsetWidth', { configurable: true, get: () => 80 });
      Object.defineProperty(slot, 'getBoundingClientRect', { configurable: true, value: () => ({ width: 80, left: 0, right: 80, top: 0, bottom: 36, height: 36 }) });
    }
    Object.defineProperty(bubble.root, 'parentElement', { configurable: true, get: () => host });
    bubble.layout();
  }
  const menu = bubble.root.querySelector('.overflow-menu') || document.querySelector('.overflow-menu');
  assert.ok(menu, 'overflow menu exists');
  const text = menu.textContent ?? '';
  assert.equal(text.includes('div-1'), false, text);
  assert.equal(text.includes('div-edit'), false, text);
  assert.ok((menu.textContent ?? '').includes('Rotate left') || menu.querySelector('[title="Rotate left"]') || menu.querySelector('[aria-label="Rotate left"]') || [...menu.querySelectorAll('button')].some((btn) => (btn.textContent ?? '').includes('Rotate')), menu.innerHTML);
  const separator = menu.querySelector('[role="separator"], .overflow-separator');
  assert.ok(separator, 'divider is a separator, not a label');
  const item = [...menu.querySelectorAll('button')].find((btn) => (btn.textContent ?? '').includes('Rotate') || btn.title === 'Rotate left');
  assert.ok(item, 'rotate item is in the overflow');
  item.click();
  assert.deepEqual(clicks, ['rotate']);
});

test('clicking an overflow item still runs its command after a layout during pointerup', async () => {
  const { BubbleToolbar, bubbleButton } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url));
  const { document } = parseHTML('<div id="host" style="width:80px"></div>');
  const host = document.getElementById('host');
  const bubble = new BubbleToolbar({ ariaLabel: 'Code', ownerDocument: document });
  host.append(bubble.root);
  Object.defineProperty(host, 'clientWidth', { configurable: true, get: () => 80 });
  Object.defineProperty(host, 'getBoundingClientRect', { configurable: true, value: () => ({ width: 80, left: 0, right: 80, top: 0, bottom: 36, height: 36 }) });
  bubble.bindHost(host);
  const clicks = [];
  const bullets = bubbleButton(document, { label: 'Bulleted list', icon: 'List', title: 'Bulleted list' });
  bullets.addEventListener('click', () => clicks.push('bullets'));
  bubble.register({ id: 'lists', node: bullets });
  for (const slot of bubble.root.querySelectorAll('.bubble-slot, [data-tool-id]')) {
    Object.defineProperty(slot, 'offsetWidth', { configurable: true, get: () => 80 });
    Object.defineProperty(slot, 'getBoundingClientRect', { configurable: true, value: () => ({ width: 80, left: 0, right: 80, top: 0, bottom: 36, height: 36 }) });
  }
  Object.defineProperty(bubble.root, 'parentElement', { configurable: true, get: () => host });
  bubble.layout();
  const more = bubble.root.querySelector('.bubble-more');
  assert.ok(more);
  more.click();
  const menu = [...document.querySelectorAll('.overflow-menu')].find((node) => node.getAttribute('role') === 'menu');
  assert.ok(menu, 'overflow menu is open');
  const item = [...menu.querySelectorAll('button')].find((btn) => (btn.textContent ?? '').includes('Bulleted list') || btn.title === 'Bulleted list');
  assert.ok(item, 'list item is in the overflow');
  item.dispatchEvent(new document.defaultView.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  item.dispatchEvent(new document.defaultView.MouseEvent('pointerup', { bubbles: true, cancelable: true }));
  // The dock plugin layouts the toolbar in a microtask after pointerup.
  bubble.layout();
  assert.equal(item.isConnected, true, 'layout during pointerup must keep the overflow item');
  item.dispatchEvent(new document.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.deepEqual(clicks, ['bullets']);
});

test('bubbleButton sets a tooltip from the label and optional shortcut', async () => {
  const { bubbleButton } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url));
  const { document } = parseHTML('<div></div>');
  const plain = bubbleButton(document, { label: 'Rotate left', icon: 'RotateCcw' });
  assert.equal(plain.title, 'Rotate left');
  const withShortcut = bubbleButton(document, { label: 'Bold', icon: 'Bold', shortcut: 'Ctrl+B' });
  assert.equal(withShortcut.title, 'Bold (Ctrl+B)');
});
