import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const editorCss = path.join(root, 'src/renderer/editor/editor.css');
const pluginPath = path.join(root, 'src/renderer/editor/layout/paginate-plugin.ts');

test('OBL-348: Pages view keeps page breaks at a fixed height and gaps in flow spacers', async () => {
  const css = await readFile(editorCss, 'utf8');
  assert.match(
    css,
    /\.page-canvas\[data-page-view='pages'\]\s+\.page-break\s*\{[^}]*--page-break-chrome-height/,
  );
  assert.match(css, /pointer-events:\s*auto/);
  const source = await readFile(pluginPath, 'utf8');
  assert.doesNotMatch(
    source,
    /spacer\.where === 'break'[\s\S]*Decoration\.node[\s\S]*style:\s*`height:/,
  );
  assert.match(
    source,
    /spacer\.where === 'break'[\s\S]*Decoration\.widget[\s\S]*page-gap/,
  );
});