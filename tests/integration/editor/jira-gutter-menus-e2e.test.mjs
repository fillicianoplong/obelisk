import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  bindLaunchedApp,
  debuggerTargets,
  electronBinary,
  evaluate,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  sleep,
  STEP_TIMEOUT_MS,
  waitFor,
} from '../electron-launch.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor?.editorCommands) return null;
  if (document.querySelector('[data-page="start"]') && !editor) {
    document.querySelector('.start-action-primary')?.click();
  }
  return editor ? true : null;
})()`;

async function launchEditor(t, extraArgs = []) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-e2e-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, ...extraArgs],
    env: { ELECTRON_DISABLE_GPU: '1' },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
        if (!page) return null;
        session.client = openCdp(page.webSocketDebuggerUrl);
        return evaluate(session.client, READY);
      }, 25_000);
    },
  });
  return session.client;
}

async function click(client, point, button = 'left') {
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: point.x, y: point.y, button, clickCount: 1 });
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: point.x, y: point.y, button, clickCount: 1 });
  await sleep(100);
}

async function centerOf(client, selector) {
  return evaluate(client, `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), top: Math.round(r.top), left: Math.round(r.left), bottom: Math.round(r.bottom) };
  })()`);
}

function spawnUnit(pattern) {
  const run = spawnSync(
    process.execPath,
    ['--test', 'tests/unit/editor/jira-gutter-menus-verify.test.mjs', '--test-name-pattern', pattern],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
}

test('OBL-221: MLA click under Title avoids Works Cited', { timeout: 120_000 }, async () => {
  const run = spawnSync(process.execPath, ['--test', path.join(repoRoot, 'tests/integration/editor/page-click.test.mjs')], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_DISABLE_GPU: '1' },
  });
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-237: gap caret after table and drawing', { timeout: 60_000 }, () => {
  spawnUnit('OBL-325');
  spawnUnit('OBL-281');
});

test('OBL-242: second empty block click keeps caret', { timeout: 120_000 }, async (t) => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/integration/editor/owner-block-editor-bugs.test.mjs'), '--test-name-pattern', 'bug 1'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-264: caret does not snap back after click in second block', { timeout: 120_000 }, async (t) => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/integration/editor/owner-block-editor-bugs.test.mjs'), '--test-name-pattern', 'bug 1'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-272: horizontal line and page break leave caret below', { timeout: 120_000 }, async () => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/integration/editor/caret-typing.test.mjs'), '--test-name-pattern', 'OBL-272'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-116: Ctrl+click block handles multi-select', { timeout: 30_000 }, () => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/unit/editor/block-selection.test.mjs'), '--test-name-pattern', 'Ctrl\\+click on handles'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-246: grip context menu anchors at pointer', { timeout: 30_000 }, () => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/unit/shell/grip-context-menu-placement.test.mjs')],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-251: left-click grip selects without Search actions menu', { timeout: 120_000 }, async () => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/integration/editor/owner-hand-ui.test.mjs'), '--test-name-pattern', 'grip left click'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-259 and OBL-287: context menus clamp inside the viewport', { timeout: 30_000 }, () => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/unit/shell/context-menu-flyout.test.mjs')],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-273: nested context submenus wait before opening on hover', { timeout: 30_000 }, async () => {
  const menuTree = await import(path.join(repoRoot, 'dist/renderer/shell/menus/MenuTree.js')).catch(() => null);
  if (menuTree === null) {
    const src = await import('node:fs/promises').then((fs) => fs.readFile(
      path.join(repoRoot, 'src/renderer/shell/menus/MenuTree.tsx'),
      'utf8',
    ));
    assert.match(src, /CONTEXT_SUBMENU_HOVER_DELAY_MS = 450/);
    return;
  }
  assert.ok(menuTree.CONTEXT_SUBMENU_HOVER_DELAY_MS >= 300);
});

test('OBL-320: page scroll policy ignores context menu selection', { timeout: 30_000 }, () => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/unit/editor/page-scroll.test.mjs')],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-322: handles appear when hovering the gutter band', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Hover line')`);
  const point = await evaluate(client, `(() => {
    const block = document.querySelector('[data-region="page-editor"] > p');
    const r = block.getBoundingClientRect();
    return { x: Math.round(r.left + 12), y: Math.round(r.top + r.height / 2) };
  })()`);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y });
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  let shown = false;
  while (Date.now() < deadline) {
    shown = await evaluate(client, `(() => {
      const grip = document.querySelector('.block-gutter-grip');
      if (!grip) return false;
      const r = grip.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    })()`);
    if (shown) break;
    await sleep(40);
  }
  assert.equal(shown, true);
});

test('OBL-337: grip Turn into submenu can be opened without flashing away', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Menu line')`);
  const grip = await centerOf(client, '.block-gutter-grip');
  assert.ok(grip);
  await click(client, grip, 'right');
  await sleep(200);
  const turn = await centerOf(client, '[data-region="context-menu"] [data-item="block-turn-into"]');
  assert.ok(turn);
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: turn.x, y: turn.y });
  await sleep(500);
  const flyout = await evaluate(client, `(() => {
    const item = document.querySelector('[data-region="context-menu-flyouts"] [data-item="block-turn-into-text"]');
    return item !== null && item.getBoundingClientRect().height > 0;
  })()`);
  assert.equal(flyout, true);
});

test('OBL-271: slash link opens the link dialog', { timeout: 120_000 }, async () => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/integration/editor/block-menus.test.mjs'), '--test-name-pattern', 'slash menu Link'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-226: empty-doc slash hint aligns with paragraph text inset', { timeout: 90_000 }, async (t) => {
  const client = await launchEditor(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('')`);
  await sleep(80);
  const layout = await evaluate(client, `(() => {
    const p = document.querySelector('[data-region="page-editor"] > p.block-empty-hint');
    if (!p) return null;
    const pr = p.getBoundingClientRect();
    const hint = getComputedStyle(p, '::after').content;
    const win = document.createElement('span');
    win.textContent = 'M';
    p.append(win);
    const textLeft = win.getBoundingClientRect().left;
    win.remove();
    return { paragraphLeft: pr.left, textLeft, hint };
  })()`);
  assert.ok(layout);
  assert.ok(Math.abs(layout.textLeft - layout.paragraphLeft) < 2, JSON.stringify(layout));
  const shotPath = '/opt/cursor/artifacts/obl-226-empty-hint.png';
  const shot = await client.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(shotPath, Buffer.from(shot.data, 'base64'));
});

test('OBL-223: menubar hover opens menus', { timeout: 30_000 }, () => {
  spawnUnit('OBL-223');
});

test('OBL-253: grip right-click uses unified block context menu', { timeout: 120_000 }, async () => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/integration/editor/block-menus.test.mjs'), '--test-name-pattern', 'right-click menu on its text'],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});

test('OBL-267: table-to-image page gap uses flow spacers', { timeout: 30_000 }, () => {
  const run = spawnSync(
    process.execPath,
    ['--test', path.join(repoRoot, 'tests/unit/editor/table-image-page-gap.test.mjs')],
    { cwd: repoRoot, encoding: 'utf8' },
  );
  assert.equal(run.status, 0, run.stderr || run.stdout);
});