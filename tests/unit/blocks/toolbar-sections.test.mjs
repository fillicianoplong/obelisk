import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

async function sharedToolbar() {
  const { BubbleToolbar } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/bubble-toolbar.ts', import.meta.url));
  const { registerSharedTextFormatTools } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/shared-text-format-tools.ts', import.meta.url));
  const { document } = parseHTML('<div id="host"></div>');
  const toolbar = new BubbleToolbar({ ariaLabel: 'Test', ownerDocument: document });
  document.getElementById('host').append(toolbar.root);
  registerSharedTextFormatTools(toolbar, document, () => {});
  return { toolbar, document };
}

test('list buttons sit in a plain group, not a bordered segment', async () => {
  const { toolbar } = await sharedToolbar();
  const lists = toolbar.root.querySelector('[role="group"][aria-label="Lists"]');
  assert.ok(lists);
  assert.equal(lists.classList.contains('bubble-seg'), false);
  assert.equal(lists.querySelectorAll('button').length, 3);
});

test('docked toolbar css clears the border on segmented buttons', async () => {
  const css = await readFile(path.join(root, 'src/renderer/shell/toolbar/global-block-toolbar.css'), 'utf8');
  assert.match(css, /bubble--docked \.bubble-seg \{[^}]*border: 0;/);
});

test('shared text tools are grouped into sections with a divider between each', async () => {
  const { toolbar } = await sharedToolbar();
  const ids = [...toolbar.root.querySelectorAll('[data-tool-id]')].map((node) => node.dataset.toolId);
  const at = (id) => ids.indexOf(id);
  assert.ok(at('font') >= 0 && at('size') === at('font') + 1, ids.join(','));
  assert.ok(at('div-style') === at('size') + 1 && at('div-style') < at('bold'), ids.join(','));
  assert.ok(at('strikethrough') > at('underline') && at('highlight') < at('div-link') && at('link') < at('div-align'), ids.join(','));
  assert.ok(at('div-align') < at('align-left') && at('align-justify') < at('div-lists'), ids.join(','));
  assert.ok(at('div-lists') < at('lists') && at('clear-format') > at('indent'), ids.join(','));
  for (const id of ['div-style', 'div-link', 'div-align', 'div-lists', 'div-indent', 'div-clear']) {
    assert.ok(toolbar.root.querySelector(`[data-tool-id="${id}"] .bubble-divider`), id);
  }
});

test('a divider inside a slot is a visible vertical line', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble.css'), 'utf8');
  assert.match(css, /\.bubble-slot > \.bubble-divider \{[^}]*display: block;[^}]*height: var\(--size-control\);/);
});

test('the font and size fields are only as wide as their text', async () => {
  const css = await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble.css'), 'utf8');
  assert.match(css, /\.bubble \.bubble-select--font \{[^}]*min-width: 0;[^}]*width: 8\.5rem;/);
  assert.match(css, /\.bubble \.bubble-select--size \{[^}]*min-width: 0;[^}]*width: 3\.75rem;/);
});

test('the common tools can go into a plain bar for a block with its own tools', async () => {
  const { registerSharedTextFormatTools } = await loadRenderer(new URL('../../../src/renderer/blocks/bubble/shared-text-format-tools.ts', import.meta.url));
  const { document } = parseHTML('<div id="bar"></div>');
  const bar = document.getElementById('bar');
  registerSharedTextFormatTools(
    {
      register: (tool) => bar.append(tool.node),
      divider: () => {
        const rule = document.createElement('span');
        rule.className = 'drawing-toolbar-divider';
        bar.append(rule);
      },
    },
    document,
    () => {},
  );
  const labels = [...bar.querySelectorAll('[aria-label]')].map((node) => node.getAttribute('aria-label'));
  assert.ok(labels.includes('Font') && labels.includes('Bold') && labels.includes('Lists'), labels.join(','));
  assert.ok(labels.indexOf('Font') > labels.indexOf('Text style'), labels.join(','));
  assert.ok(labels.includes('Increase indent') && labels.includes('Decrease indent'), labels.join(','));
  assert.equal(bar.querySelectorAll('.drawing-toolbar-divider').length, 6);
});


test('docked font and size fields use the small control height', async () => {
  const css = await readFile(path.join(root, 'src/renderer/shell/toolbar/global-block-toolbar.css'), 'utf8');
  assert.match(css, /bubble--docked \.bubble-select \{[^}]*height: var\(--size-control-small\);/);
  assert.doesNotMatch(css, /bubble--docked \.bubble-select \{[^}]*height: calc\(var\(--size-block-toolbar\) - var\(--space-xs\)\);/);
});
