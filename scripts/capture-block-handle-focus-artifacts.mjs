#!/usr/bin/env node
/** Captures Light and Dark screenshots in the real Obelisk window (1280x800). */

import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureElectronBinary } from './electron-binary.mjs';
import {
  closeElectron,
  debuggerTargets,
  evaluate,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  sleep,
  waitFor,
} from '../tests/integration/electron-launch.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = process.env.CURSOR_ARTIFACTS ?? '/opt/cursor/artifacts';
const MOD_CTRL_SHIFT = 2 | 8;

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || editor.getAttribute('contenteditable') !== 'true') {
    return null;
  }
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

const LINES = 'First paragraph text.\\nSecond paragraph with the caret.\\nThird paragraph text.\\nFourth paragraph text.';

async function openPage(port, session) {
  const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  if (!page) {
    return null;
  }
  if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
    session.client?.close();
    session.client = openCdp(page.webSocketDebuggerUrl);
  }
  return session.client;
}

async function pressKey(client, key, code, virtualKey, modifiers = 0) {
  const event = { key, code, windowsVirtualKeyCode: virtualKey, nativeVirtualKeyCode: virtualKey, modifiers };
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  await sleep(150);
}

async function capturePng(client, file) {
  await client.send('Page.enable').catch(() => {});
  const shot = await client.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(file, Buffer.from(shot.data, 'base64'));
}

async function prepareEditor(client) {
  await evaluate(client, 'window.resizeTo(1280, 800)');
  await sleep(100);
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.replaceText('${LINES}');
  })()`);
  await sleep(150);
  const point = await evaluate(client, `(() => {
    const block = document.querySelectorAll('[data-region="page-editor"] > p')[1];
    const rect = block.getBoundingClientRect();
    return { x: Math.round(rect.left + 40), y: Math.round(rect.top + rect.height / 2) };
  })()`);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1 });
  await sleep(100);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').focus()`);
}

async function runTheme(theme) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), `obelisk-handle-shot-${theme}-`));
  await writeFile(path.join(userDataDir, 'settings.json'), `${JSON.stringify({ theme })}\n`);
  const port = await freePort();
  const session = { child: undefined, client: undefined, userDataDir };
  const binary = ensureElectronBinary(root);
  try {
    session.child = await launchWithSandboxFallback({
      binary,
      args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
      ready(running) {
        return waitFor(
          running,
          async () => {
            const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
            if (pages.length !== 1 || pages[0].title !== 'Obelisk') {
              return null;
            }
            const client = await openPage(port, session);
            return client ? evaluate(client, READY) : null;
          },
          20_000,
        );
      },
    });
    const client = await openPage(port, session);
    await prepareEditor(client);
    await pressKey(client, '.', 'Period', 190, MOD_CTRL_SHIFT);
    await sleep(200);
    const focusPath = path.join(outDir, `block-handle-keyboard-focus-${theme}.png`);
    await capturePng(client, focusPath);

    await pressKey(client, 'Enter', 'Enter', 13);
    await sleep(200);
    const menuPath = path.join(outDir, `block-handle-keyboard-menu-${theme}.png`);
    await capturePng(client, menuPath);
    return { focus: focusPath, menu: menuPath };
  } finally {
    session.client?.close();
    await closeElectron(session.child, userDataDir);
  }
}

await mkdir(outDir, { recursive: true });
ensureElectronBinary(root);
const light = await runTheme('light');
const dark = await runTheme('dark');
console.log(JSON.stringify({ light, dark }));