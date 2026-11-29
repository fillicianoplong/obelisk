// Full-window captures for the colour-token audit: export dialog, table block, shell dividers.
// Writes PNGs to OBELISK_ARTIFACT_DIR or /opt/cursor/artifacts.

import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ensureElectronBinary } from './electron-binary.mjs';
import {
  closeElectron,
  debuggerTargets,
  evaluate,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  repoRoot,
  sleep,
  waitFor,
} from '../tests/integration/electron-launch.mjs';

const root = repoRoot;
const artifactDir = process.env.OBELISK_ARTIFACT_DIR
  ? path.resolve(process.env.OBELISK_ARTIFACT_DIR)
  : '/opt/cursor/artifacts';
const WIDTH = 1280;
const HEIGHT = 800;
const SCENES = new Set(
  (process.env.OBELISK_COLOUR_SCENES ?? 'shell,table,export')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean),
);

const READY = `(() => {
  const title = document.querySelector('[data-region="title-bar"]');
  const page = document.querySelector('.page-sheet');
  const tab = document.querySelector('[role="tab"][aria-selected="true"]');
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!title || !page || !tab || !editor?.editorCommands || document.title !== 'Obelisk') {
    return null;
  }
  return true;
})()`;

async function openPage(port, session) {
  const page = (await debuggerTargets(port)).find(
    (target) => target.type === 'page' && target.webSocketDebuggerUrl,
  );
  if (!page) {
    return null;
  }
  if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
    session.client?.close();
    session.client = openCdp(page.webSocketDebuggerUrl);
  }
  return session.client;
}

async function capture(client, file) {
  const shot = await client.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  await writeFile(file, Buffer.from(shot.data, 'base64'));
}

async function openExportDialog(client) {
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'e',
    code: 'KeyE',
    windowsVirtualKeyCode: 69,
    modifiers: 4 | 8,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'e',
    code: 'KeyE',
    windowsVirtualKeyCode: 69,
    modifiers: 4 | 8,
  });
  await sleep(200);
  const open = await evaluate(client, '!!document.querySelector(\'[data-export-dialog]\')');
  if (!open) {
    throw new Error('Export dialog did not open.');
  }
}

async function insertGridCompare(client) {
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    if (!editor?.editorCommands) {
      throw new Error('Editor is not ready.');
    }
    editor.editorCommands.replaceText('');
    const region = document.querySelector('.page-region');
    if (!region) {
      throw new Error('Page region is missing.');
    }
    document.getElementById('obelisk-grid-compare')?.remove();
    const host = document.createElement('div');
    host.id = 'obelisk-grid-compare';
    host.setAttribute('data-colour-audit', 'grid-compare');
    host.style.cssText = [
      'align-items:flex-start',
      'box-sizing:border-box',
      'color:var(--color-text-secondary)',
      'display:flex',
      'font-family:var(--font-ui)',
      'font-size:var(--font-size-caption)',
      'gap:var(--space-xl)',
      'inset:0',
      'justify-content:center',
      'line-height:var(--line-height-caption)',
      'padding-top:calc(var(--page-gap) + var(--space-3xl))',
      'pointer-events:none',
      'position:absolute',
      'z-index:1',
    ].join(';');
    function makeStrip(title, token) {
      const wrap = document.createElement('div');
      wrap.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:var(--space-s)';
      const cap = document.createElement('p');
      cap.style.margin = '0';
      cap.textContent = title;
      const grid = document.createElement('div');
      grid.style.cssText = [
        'display:grid',
        'grid-template-columns:repeat(4,88px)',
        'grid-template-rows:repeat(3,48px)',
        'background:var(--color-surface-page)',
        'box-shadow:var(--shadow-page)',
      ].join(';');
      for (let i = 0; i < 12; i += 1) {
        const cell = document.createElement('div');
        cell.style.border = '1px solid var(' + token + ')';
        cell.style.boxSizing = 'border-box';
        grid.appendChild(cell);
      }
      wrap.appendChild(cap);
      wrap.appendChild(grid);
      return wrap;
    }
    host.appendChild(makeStrip('border-subtle (left)', '--color-border-subtle'));
    host.appendChild(makeStrip('table-grid (right)', '--color-table-grid'));
    region.appendChild(host);
  })()`);
  await sleep(200);
  const ok = await evaluate(client, '!!document.querySelector(\'[data-colour-audit="grid-compare"]\')');
  if (!ok) {
    throw new Error('Grid compare strip did not mount.');
  }
}

async function insertTable(client) {
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.editorCommands.replaceText('');
    editor.editorCommands.pasteBlock({
      type: 'table',
      id: 'audit-table',
      headerRow: true,
      columnWidths: [1, 1, 1],
      rows: [
        { cells: [{ kind: 'text', content: [{ type: 'text', text: 'Item' }] }, { kind: 'text', content: [{ type: 'text', text: 'Qty' }] }, { kind: 'text', content: [{ type: 'text', text: 'Price' }] }] },
        { cells: [{ kind: 'text', content: [{ type: 'text', text: 'Notebooks' }] }, { kind: 'text', content: [{ type: 'text', text: '3' }] }, { kind: 'text', content: [{ type: 'text', text: '12.50' }] }] },
        { cells: [{ kind: 'text', content: [{ type: 'text', text: 'Pens' }] }, { kind: 'text', content: [{ type: 'text', text: '=B2*2' }] }, { kind: 'text', content: [{ type: 'text', text: '5.00' }] }] },
      ],
    });
  })()`);
  await sleep(150);
  const hasTable = await evaluate(client, '!!document.querySelector(\'.obelisk-table\')');
  if (!hasTable) {
    throw new Error('Table block did not render.');
  }
}

async function closeExportDialog(client) {
  await evaluate(client, `(() => {
    const buttons = document.querySelectorAll('[data-export-dialog] .dir-btn');
    for (const btn of buttons) {
      if (btn.textContent?.trim() === 'Cancel') {
        btn.click();
        return;
      }
    }
  })()`);
  await sleep(100);
}

async function runTheme(theme) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-colour-audit-'));
  await writeFile(path.join(userDataDir, 'settings.json'), `${JSON.stringify({ theme })}\n`);
  const port = await freePort();
  const session = { userDataDir, client: undefined, child: undefined };
  const binary = ensureElectronBinary(root);
  const outputs = [];
  try {
    session.child = await launchWithSandboxFallback({
      binary,
      args: [
        '--force-device-scale-factor=1',
        '.',
        `--remote-debugging-port=${port}`,
        `--user-data-dir=${userDataDir}`,
      ],
      ready(running) {
        return waitFor(
          running,
          async () => {
            const client = await openPage(port, session);
            if (!client) {
              return null;
            }
            return evaluate(client, READY);
          },
          25_000,
        );
      },
    });
    await session.client.send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(100);

    if (SCENES.has('shell')) {
      const shellFile = path.join(artifactDir, `colour-audit-shell-borders-${theme}.png`);
      await capture(session.client, shellFile);
      outputs.push(shellFile);
    }

    if (SCENES.has('table')) {
      const tableFile = path.join(artifactDir, `colour-audit-table-${theme}.png`);
      await insertTable(session.client);
      await capture(session.client, tableFile);
      outputs.push(tableFile);
    }

    if (SCENES.has('export')) {
      const exportFile = path.join(artifactDir, `colour-audit-export-dialog-${theme}.png`);
      await openExportDialog(session.client);
      await capture(session.client, exportFile);
      outputs.push(exportFile);
      await closeExportDialog(session.client);
    }

    if (SCENES.has('grid-compare')) {
      const compareFile = path.join(artifactDir, `table-grid-compare-${theme}.png`);
      await insertGridCompare(session.client);
      await capture(session.client, compareFile);
      outputs.push(compareFile);
    }
  } finally {
    session.client?.close();
    await closeElectron(session.child, userDataDir);
  }
  return outputs;
}

const built = path.join(root, 'dist', 'main', 'index.js');
const { access } = await import('node:fs/promises');
try {
  await access(built);
} catch {
  console.error('Build the app before colour-audit-screenshots.mjs.');
  process.exit(1);
}

await mkdir(artifactDir, { recursive: true });
const paths = [];
for (const theme of ['light', 'dark']) {
  console.log(`Theme: ${theme}`);
  paths.push(...await runTheme(theme));
}
console.log(paths.join('\n'));