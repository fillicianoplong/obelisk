import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const rendererStyles = path.join(root, 'src', 'renderer');

/** Set at runtime or in a single component; not required in tokens.css. */
const RUNTIME_CUSTOM_PROPERTIES = new Set([
  '--block-handle-height',
  '--block-handle-left',
  '--block-handle-top',
  '--block-menu-left',
  '--block-menu-top',
  '--context-menu-left',
  '--context-menu-top',
  '--dir-font-list-row',
  '--font-list-face',
  '--font-swatch-color',
  '--link-bubble-left',
  '--link-bubble-top',
  '--link-tooltip-left',
  '--link-tooltip-top',
  '--menu-flyout-left',
  '--menu-flyout-top',
  '--page-pad-bottom',
  '--page-pad-left',
  '--page-pad-right',
  '--page-pad-top',
  '--page-scrollbar-block',
  '--page-scrollbar-inline',
  '--page-stack-height',
  '--page-zoom',
  '--image-draw-toolbar-stack',
  '--canvas-frame-height',
  '--canvas-frame-width',
]);

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

async function collectCssFiles(dir) {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectCssFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.css')) {
      files.push(full);
    }
  }
  return files.sort();
}

function declaredCustomProperties(css) {
  const found = new Set();
  for (const match of css.matchAll(/(--[A-Za-z0-9-]+)\s*:/g)) {
    found.add(match[1]);
  }
  return found;
}

function referencedCustomProperties(css) {
  const found = new Set();
  for (const match of css.matchAll(/var\(\s*(--[A-Za-z0-9-]+)/g)) {
    found.add(match[1]);
  }
  return found;
}

test('renderer CSS only references defined custom properties', async () => {
  const tokensPath = path.join(rendererStyles, 'styles', 'tokens.css');
  const tokensCss = stripComments(await readFile(tokensPath, 'utf8'));
  const tokenDefinitions = declaredCustomProperties(tokensCss);

  const cssFiles = await collectCssFiles(rendererStyles);
  const allDefinitions = new Set(tokenDefinitions);
  const allReferences = new Set();

  for (const file of cssFiles) {
    const css = stripComments(await readFile(file, 'utf8'));
    for (const name of declaredCustomProperties(css)) {
      allDefinitions.add(name);
    }
    for (const name of referencedCustomProperties(css)) {
      allReferences.add(name);
    }
  }

  const missing = [...allReferences]
    .filter((name) => !allDefinitions.has(name) && !RUNTIME_CUSTOM_PROPERTIES.has(name))
    .sort();

  assert.deepEqual(
    missing,
    [],
    `Undefined var() references:\n${missing.map((name) => `  ${name}`).join('\n')}`,
  );
});