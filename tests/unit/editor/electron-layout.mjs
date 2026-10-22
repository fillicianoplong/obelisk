import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const electronPath = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
export const hasElectron = existsSync(electronPath);

export function cssLinks(files) {
  return files.map((file) => `<link rel="stylesheet" href="${pathToFileURL(path.join(root, file)).href}">`).join('');
}

/** Lays out html in a hidden window and returns the JSON the expression yields. */
export async function measureInHiddenWindow(html, expression) {
  const dir = await mkdtemp(path.join(tmpdir(), 'obl-layout-'));
  const page = path.join(dir, 'page.html');
  const main = path.join(dir, 'main.cjs');
  await writeFile(page, html);
  await writeFile(main, `const { app, BrowserWindow } = require('electron');
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { backgroundThrottling: false } });
  await w.loadFile(${JSON.stringify(page)});
  const r = await w.webContents.executeJavaScript(${JSON.stringify(`(${expression})()`)});
  console.log('RESULT' + JSON.stringify(r));
  app.quit();
});`);
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [main], { encoding: 'utf8', timeout: 60000, env });
  const line = `${run.stdout}${run.stderr}`.split(/\r?\n/).find((entry) => entry.startsWith('RESULT'));
  if (!line) {
    throw new Error(`no measurement: ${run.stdout}${run.stderr}`);
  }
  return JSON.parse(line.slice('RESULT'.length));
}
