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
