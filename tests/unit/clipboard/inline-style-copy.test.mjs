import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

const serializerUrl = new URL('../../../src/renderer/clipboard/inline-style-serializer.ts', import.meta.url);

test('copied editor DOM keeps h1 to h6 and carries color, highlight, font and size inline', async () => {
  const { inlineClipboardStyles } = await loadRenderer(serializerUrl);
  const { document } = parseHTML('<!doctype html><html><body><div id="r">'
    + '<h1 data-level="1" data-align="center" data-indent-left="0.5"><span data-text-color="#ff0000"><span data-highlight="#ffff00"><span data-font-family="Georgia"><span data-font-size="24">Title</span></span></span></span></h1>'
    + '<h6 data-level="6">Small</h6><p data-align="right"><span data-underline="true">u</span></p>'
    + '</div></body></html>');
  const root = document.getElementById('r');
  inlineClipboardStyles(root);
  assert.ok(root.querySelector('h1'));
  assert.ok(root.querySelector('h6'));
  const h1 = root.querySelector('h1').getAttribute('style');
  assert.match(h1, /text-align: center/);
  assert.match(h1, /margin-left: 0\.5in/);
  assert.match(root.querySelector('[data-text-color]').getAttribute('style'), /color: #ff0000/);
  const hl = root.querySelector('[data-highlight]').getAttribute('style');
  assert.match(hl, /background-color: #ffff00/);
  assert.match(hl, /mso-highlight: #ffff00/);
  assert.match(root.querySelector('[data-font-family]').getAttribute('style'), /font-family: Georgia/);
  assert.match(root.querySelector('[data-font-size]').getAttribute('style'), /font-size: 24pt/);
  assert.match(root.querySelector('[data-underline]').getAttribute('style'), /text-decoration: underline/);
  assert.match(root.querySelector('p').getAttribute('style'), /text-align: right/);
});
