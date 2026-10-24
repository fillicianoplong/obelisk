import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { globSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  MOTION_DURATION_MS,
  REDUCED_MOTION_QUERY,
  applyReducedMotion,
  durationMs,
  editorAnimatedImagePlays,
  readReducedMotion,
} from '../../../dist/shared/reduced-motion.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('OBL-80: Windows animations off zeroes motion duration tokens (NFR-20)', async () => {
  const tokens = stripComments(await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8'));
  for (const marker of ['@media (prefers-reduced-motion: reduce)', ':root[data-reduced-motion]']) {
    const start = tokens.indexOf(marker);
    assert.ok(start !== -1, marker);
    const block = tokens.slice(start, tokens.indexOf('}', tokens.indexOf('{', start)) + 1);
    assert.match(block, /--duration-fast:\s*0ms/);
    assert.match(block, /--duration-normal:\s*0ms/);
    assert.match(block, /--duration-slow:\s*0ms/);
  }
});

test('OBL-80: Windows animations on keeps designed transition durations (NFR-20)', async () => {
  const tokens = stripComments(await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8'));
  const rootBlock = tokens.slice(0, tokens.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(rootBlock, /--duration-fast:\s*83ms/);
  assert.match(rootBlock, /--duration-normal:\s*167ms/);
  assert.match(rootBlock, /--duration-slow:\s*250ms/);
  assert.equal(durationMs('normal', false), MOTION_DURATION_MS.normal);
  assert.equal(durationMs('normal', true), 0);
});

test('OBL-80: reduced motion stops GIF playback paths (NFR-20, AC-30)', async () => {
  const imageCss = await readFile(path.join(root, 'src/renderer/blocks/image/image.css'), 'utf8');
  assert.match(imageCss, /@media \(prefers-reduced-motion: reduce\)[\s\S]*animation:\s*none/);
  assert.match(imageCss, /:root\[data-reduced-motion\][\s\S]*animation:\s*none/);
  assert.equal(editorAnimatedImagePlays(3, true), false);
  assert.equal(editorAnimatedImagePlays(3, false), true);
});

test('OBL-80: matchMedia and data-reduced-motion stay aligned', () => {
  let matches = false;
  const rootNode = { dataset: {} };
  const win = {
    matchMedia(query) {
      assert.equal(query, REDUCED_MOTION_QUERY);
      return { matches };
    },
  };
  applyReducedMotion(rootNode, false);
  assert.equal('reducedMotion' in rootNode.dataset, false);
  matches = true;
  assert.equal(readReducedMotion(win), true);
  applyReducedMotion(rootNode, true);
  assert.equal(rootNode.dataset.reducedMotion, '');
});

test('OBL-80: renderer transitions use duration tokens only', async () => {
  const allowed = /^var\(--duration-(?:instant|fast|normal|slow)\)$/;
  for (const relative of globSync('src/renderer/**/*.css', { cwd: root }).sort()) {
    if (relative.endsWith('tokens.css')) {
      continue;
    }
    const css = stripComments(await readFile(path.join(root, relative), 'utf8'));
    for (const match of css.matchAll(/transition-duration\s*:\s*([^;}\n]+)/g)) {
      const value = match[1].trim();
      assert.ok(allowed.test(value), `${relative} uses ${value}`);
    }
  }
});