import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const shellCss = path.join(root, 'src/renderer/shell/shell.css');
const startCss = path.join(root, 'src/renderer/shell/start/start.css');

test('start screen pins the start page to the content row when the toolbar is off', async () => {
  const css = await readFile(shellCss, 'utf8');
  assert.doesNotMatch(
    css,
    /\.shell:not\(\[data-global-toolbar='on'\]\)\s*\{[^}]*\b0px\b/,
    'the off state must not reserve a zero-height toolbar row',
  );
  assert.match(css, /\.shell:not\(\[data-global-toolbar='on'\]\)\s*>\s*\.start-page[\s\S]*grid-row:\s*4/);
  assert.match(css, /\.shell:not\(\[data-global-toolbar='on'\]\)\s*\.tab-strip[\s\S]*grid-row:\s*3/);
  assert.match(
    css,
    /\.shell:not\(\[data-global-toolbar='on'\]\)\s*\{[^}]*grid-template-rows:[^;]*minmax\(0,\s*1fr\)/,
  );
  assert.match(css, /\.shell\s*>\s*\.start-page[\s\S]*overflow-y:\s*auto/);
  assert.match(css, /\.shell\s*>\s*\.page-area[\s\S]*overflow:\s*hidden/);
});

test('OBL-347: start page scroll stays inside the content row below the tab strip', async () => {
  const css = await readFile(startCss, 'utf8');
  assert.match(css, /\.start-page\s*\{[^}]*overflow-y:\s*auto/);
  assert.match(css, /\.start-page\s*\{[^}]*overflow-x:\s*hidden/);
  assert.doesNotMatch(css, /\.start-panel[\s\S]*transform:\s*translateY/);
});