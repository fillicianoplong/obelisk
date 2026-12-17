import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const placementUrl = new URL(
  '../../../src/renderer/shell/contextmenu/context-menu-placement.ts',
  import.meta.url,
);

test('context menu placement stays at the pointer, not the left viewport edge', async () => {
  const {
    placeContextMenuAtPointer,
    provisionalContextMenuPoint,
    applyContextMenuHostPoint,
  } = await loadRenderer(placementUrl);
  const { document, window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  globalThis.window = window;
  globalThis.document = document;
  globalThis.HTMLElement = window.HTMLElement;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
  Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 1200 });
  Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 800 });

  const host = document.createElement('div');
  host.className = 'context-menu-host';
  document.body.append(host);
  const panel = document.createElement('div');
  panel.className = 'menu-panel menu-panel--root';
  panel.style.width = '220px';
  panel.style.height = '180px';
  panel.innerHTML = '<button type="button" class="menu-item">Cut</button>';
  panel.getBoundingClientRect = () => ({
    width: 220,
    height: 180,
    top: 0,
    left: 0,
    right: 220,
    bottom: 180,
    x: 0,
    y: 0,
    toJSON() {
      return {};
    },
  });
  host.append(panel);

  const clientX = 520;
  const clientY = 340;
  applyContextMenuHostPoint(
    host,
    provisionalContextMenuPoint(clientX, clientY, window),
    window,
  );
  const provisionalLeft = Number.parseFloat(host.style.getPropertyValue('--context-menu-left'));
  assert.ok(Math.abs(provisionalLeft - clientX) < 2, `provisional left ${provisionalLeft}`);

  const point = placeContextMenuAtPointer(host, clientX, clientY, null, window);
  assert.ok(point !== null);
  assert.ok(point.left > 100, `menu docked too far left: ${point.left}`);
  assert.ok(Math.abs(point.left - clientX) < 4, `expected near pointer, got ${point.left}`);
  assert.ok(Math.abs(point.top - clientY) < 4, `expected near pointer, got ${point.top}`);
});

test('inflated menu width must not clamp a mid-screen pointer to the left margin', async () => {
  const { clampedMenuPoint } = await loadRenderer(
    new URL('../../../src/renderer/shell/menus/place-menu.ts', import.meta.url),
  );
  const clientX = 600;
  const clientY = 400;
  const reasonable = clampedMenuPoint(clientX, clientY, 240, 200, 1200, 800, 8);
  assert.ok(reasonable.left > 200);
  const inflated = clampedMenuPoint(clientX, clientY, 1180, 200, 1200, 800, 8);
  assert.equal(inflated.left, 8);
  assert.ok(reasonable.left > inflated.left);
});

test('the context menu portals to document.body and seeds pointer coordinates', async () => {
  const tsx = await readFile(
    path.join(root, 'src/renderer/shell/contextmenu/ContextMenu.tsx'),
    'utf8',
  );
  assert.match(tsx, /createPortal\(/);
  assert.match(tsx, /document\.body/);
  assert.match(tsx, /provisionalContextMenuPoint/);
  assert.match(tsx, /placeContextMenuAtPointer/);

  const css = await readFile(path.join(root, 'src/renderer/shell/shell.css'), 'utf8');
  assert.match(css, /\.context-menu-host\s*\{[^}]*position:\s*fixed/);
  assert.doesNotMatch(css, /\.context-menu-host\s*\{[^}]*justify-self:/);
});