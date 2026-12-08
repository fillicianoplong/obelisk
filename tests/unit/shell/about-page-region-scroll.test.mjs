import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('OBL-224: About content does not create an inset scrollport on the page column', () => {
  const css = readFileSync(path.join(root, 'src/renderer/shell/about/about.css'), 'utf8');
  const block = css.match(/\.about-page\s*\{([^}]*)\}/s);
  assert.ok(block, 'missing .about-page rule');
  const body = block[1];
  assert.equal(/\bheight\s*:\s*100%/.test(body), false);
  assert.equal(/\boverflow\s*:\s*auto/.test(body), false);
});
