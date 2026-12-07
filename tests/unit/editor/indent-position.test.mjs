import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const electron = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');

function childEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

const css = ['src/renderer/styles/tokens.css', 'src/renderer/editor/editor.css', 'src/renderer/editor/format/csp-format.css']
  .map((file) => `<link rel="stylesheet" href="${pathToFileURL(path.join(root, file)).href}">`)
  .join('');

function page() {
  const paragraphs = [0, 1, 2, 3].map((n) => `<p id="p${n}" data-indent-left="${n * 0.5}" data-indent-first="0" data-indent-hanging="0">text</p>`).join('');
  const heading = '<h1 id="h2" data-indent-left="1" data-indent-first="0" data-indent-hanging="0">text</h1>';
  const items = (id, style) => [0, 1, 2, 3].map((n) => `<li ${style} data-level="${n}" id="${id}${n}">text</li>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8">${css}</head><body><div class="page-sheet" id="s" style="width:6.5in">`
    + `${paragraphs}${heading}`
    + `<ul data-list-style="bulleted">${items('b', 'data-list-item="true"')}</ul>`
    + `<ol data-list-style="numbered">${items('n', 'data-list-item="true"')}</ol>`
    + '</div></body></html>';
}

const mainScript = (file) => `
const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { backgroundThrottling: false } });
  await w.loadFile(${JSON.stringify(file)});
  const r = await w.webContents.executeJavaScript(\`(() => {
    const left = document.getElementById('s').getBoundingClientRect().left;
    const out = {};
    for (const el of document.querySelectorAll('[id]')) {
      if (el.id === 's') continue;
      const range = document.createRange(); range.selectNodeContents(el);
      out[el.id] = Math.round((range.getClientRects()[0].left - left) * 100) / 100;
    }
    return out; })()\`);
  console.log('RESULT' + JSON.stringify(r));
  app.quit();
});`;

test('paragraph, heading and list item text start at the same x for the same Tab count', { skip: !existsSync(electron) }, async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'obl-indent-'));
  const html = path.join(dir, 'page.html');
  const main = path.join(dir, 'main.cjs');
  await writeFile(html, page());
  await writeFile(main, mainScript(html));
  const run = spawnSync(electron, [main], { encoding: 'utf8', timeout: 60000, env: childEnv() });
  const line = `${run.stdout}${run.stderr}`.split(/\r?\n/).find((entry) => entry.startsWith('RESULT'));
  assert.ok(line, `no measurement: ${run.stdout}${run.stderr}`);
  const x = JSON.parse(line.slice('RESULT'.length));
  for (let n = 0; n <= 3; n += 1) {
    assert.ok(Math.abs(x[`p${n}`] - x[`b${n}`]) < 0.5, `bulleted level ${n}: ${x[`b${n}`]} vs paragraph ${x[`p${n}`]}`);
    assert.ok(Math.abs(x[`p${n}`] - x[`n${n}`]) < 0.5, `numbered level ${n}: ${x[`n${n}`]} vs paragraph ${x[`p${n}`]}`);
  }
  assert.ok(Math.abs(x.h2 - x.p2) < 0.5);
  assert.ok(Math.abs(x.p1 - x.p0 - 48) < 0.5);
});
