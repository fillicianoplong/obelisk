import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadRenderer } from './load-renderer.mjs';

const fontUrl = new URL('../../../src/renderer/editor/font-dialog.ts', import.meta.url);

function hex(value) {
  assert.match(value, /^#[0-9A-Fa-f]{6}$/, value);
  const n = Number.parseInt(value.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function saturation({ r, g, b }) {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  if (max === 0) {
    return 0;
  }
  return (max - min) / max;
}

test('text and highlight swatches are full-strength open colors', async () => {
  const { FONT_TEXT_COLORS, FONT_HIGHLIGHT_COLORS, DEFAULT_TEXT_COLOR, DEFAULT_HIGHLIGHT_COLOR } =
    await loadRenderer(fontUrl);
  const text = new Set(FONT_TEXT_COLORS);
  for (const color of ['#000000', '#FFFFFF', '#6B7280', '#EF4444', '#F97316', '#22C55E', '#3B82F6', '#A855F7', '#EC4899']) {
    assert.equal(text.has(color), true, color);
  }
  assert.equal(text.has(DEFAULT_TEXT_COLOR), false);
  assert.equal(FONT_TEXT_COLORS.length, 16);
  const colorful = FONT_TEXT_COLORS.filter((color) => !['#000000', '#111827', '#6B7280', '#FFFFFF'].includes(color));
  for (const color of colorful) {
    assert.ok(saturation(hex(color)) >= 0.5, `${color} should stay saturated`);
  }
  const highlight = new Set(FONT_HIGHLIGHT_COLORS);
  for (const color of ['#FACC15', '#A3E635', '#60A5FA', '#C084FC']) {
    assert.equal(highlight.has(color), true, color);
  }
  assert.equal(highlight.has(DEFAULT_HIGHLIGHT_COLOR), false);
  assert.equal(FONT_HIGHLIGHT_COLORS.includes('#FDE68A'), false);
  assert.equal(FONT_HIGHLIGHT_COLORS.includes('#BBF7D0'), false);
});

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('the custom color input uses theme borders and hides the native white frame', async () => {
  const css = (await readFile(path.join(root, 'src/renderer/blocks/bubble/bubble.css'), 'utf8')).replaceAll('\r\n', '\n');
  assert.match(css, /\.bubble-color-input \{[^}]*appearance: none;[^}]*border: var\(--size-focus-inner\) solid var\(--color-border-control\);/);
  assert.match(css, /\.bubble-color-input::-webkit-color-swatch-wrapper \{[^}]*border: 0;[^}]*padding: 0;/);
  assert.match(css, /\.bubble-color-input::-webkit-color-swatch \{[^}]*border: 0;/);
});
