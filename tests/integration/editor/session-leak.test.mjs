import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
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
  waitFor,
} from '../electron-launch.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fullTestObk = path.join(root, 'tests', 'fixtures', 'layered-sample.obk');

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const tab = document.querySelector('[role="tab"]');
  if (tab?.getAttribute('data-title') !== 'layered-sample.obk') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorView ? true : null;
})()`;

const METRICS = `(() => {
  const mem = performance.memory;
  const sheet = document.querySelector('.page-sheet');
  return {
    domNodes: sheet ? sheet.querySelectorAll('*').length : 0,
    spacers: document.querySelectorAll('.page-flow-spacer').length,
    handles: document.querySelectorAll('.block-handle-layer .block-handle').length,
    heap: mem ? mem.usedJSHeapSize : null,
  };
})()`;

const KEYSTROKE_MS = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor?.editorView;
  if (!view) return null;
  const start = performance.now();
  const pos = Math.max(1, view.state.selection.head);
  view.dispatch(view.state.tr.insertText('z', pos, pos));
  editor.editorCommands.layoutPages();
  return performance.now() - start;
})()`;

function countDescendantProcesses(rootPid) {
  if (!Number.isFinite(rootPid) || rootPid <= 0) {
    return 0;
  }
  let total = 1;
  let childText = '';
  try {
    childText = execSync(`ps -o pid= --ppid ${rootPid}`, { encoding: 'utf8' });
  } catch {
    return total;
  }
  for (const line of childText.split('\n')) {
    const pid = Number.parseInt(line.trim(), 10);
    if (Number.isFinite(pid)) {
      total += countDescendantProcesses(pid);
    }
  }
  return total;
}

async function launchFullTest(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-session-leak-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: [
      '.',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      '--force-device-scale-factor=1',
      fullTestObk,
    ],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') return null;
          session.client = openCdp(pages[0].webSocketDebuggerUrl);
          return evaluate(session.client, READY);
        },
        90_000,
      );
    },
  });
  return session;
}

async function pressKey(client, key, code, virtualKey, modifiers = 0) {
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    windowsVirtualKeyCode: virtualKey,
    nativeVirtualKeyCode: virtualKey,
    modifiers,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: virtualKey,
    nativeVirtualKeyCode: virtualKey,
    modifiers,
  });
}

test('OBL-350: a stressed editor session does not leak DOM nodes or spacers', { timeout: 180_000 }, async (t) => {
  const session = await launchFullTest(t);
  const { client } = session;
  await evaluate(client, `document.querySelector('.page-sheet').editorCommands.layoutPages()`);
  for (let warm = 0; warm < 15; warm += 1) {
    await evaluate(
      client,
      `(() => {
        const view = document.querySelector('[data-region="page-editor"]').editorView;
        const pos = Math.max(1, view.state.selection.head);
        view.dispatch(view.state.tr.insertText('w', pos, pos));
        document.querySelector('.page-sheet').editorCommands.layoutPages();
        return true;
      })()`,
    );
  }
  const baseline = await evaluate(client, METRICS);
  const processBaseline = session.child?.pid ? countDescendantProcesses(session.child.pid) : null;
  const keystrokeStart = await evaluate(client, KEYSTROKE_MS);
  assert.ok(baseline, 'baseline metrics');
  assert.ok(keystrokeStart !== null, 'keystroke timing');

  for (let index = 0; index < 40; index += 1) {
    await evaluate(
      client,
      `(() => {
        const view = document.querySelector('[data-region="page-editor"]').editorView;
        const pos = Math.max(1, view.state.selection.head);
        view.dispatch(view.state.tr.insertText('a', pos, pos));
        return true;
      })()`,
    );
    if (index % 8 === 7) {
      await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.setParagraphCaret(12, 0)`);
      await pressKey(client, 'Enter', 'Enter', 13, 2);
      await sleep(80);
      await evaluate(
        client,
        `(() => {
          const view = document.querySelector('[data-region="page-editor"]').editorView;
          let breakIndex = -1;
          view.state.doc.forEach((node, _offset, blockIndex) => {
            if (node.type.name === 'page_break') breakIndex = blockIndex;
          });
          if (breakIndex < 0) return false;
          let pos = 0;
          for (let i = 0; i < breakIndex + 1; i += 1) pos += view.state.doc.child(i).nodeSize;
          pos += 1;
          view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc, pos)));
          view.focus();
          return true;
        })()`,
      );
      await pressKey(client, 'Backspace', 'Backspace', 8);
      await sleep(80);
    }
    if (index % 5 === 4) {
      const region = await evaluate(
        client,
        `(() => {
          const node = document.querySelector('.page-region');
          if (node instanceof HTMLElement) {
            node.scrollTop += 240;
            return node.scrollTop;
          }
          return 0;
        })()`,
      );
      assert.ok(typeof region === 'number');
    }
    if (index % 10 === 9) {
      await client.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: 420,
        y: 380 + (index % 3) * 20,
        button: 'none',
      });
      await evaluate(client, `document.querySelector('.page-sheet').editorCommands.layoutPages()`);
    }
  }

  const after = await evaluate(client, METRICS);
  const processAfter = session.child?.pid ? countDescendantProcesses(session.child.pid) : null;
  const keystrokeEnd = await evaluate(client, KEYSTROKE_MS);
  assert.ok(after, 'after metrics');
  assert.ok(keystrokeEnd !== null, 'keystroke timing after');

  const domGrowth = after.domNodes - baseline.domNodes;
  const spacerGrowth = after.spacers - baseline.spacers;
  const handleGrowth = after.handles - baseline.handles;
  const heapGrowth = baseline.heap !== null && after.heap !== null
    ? after.heap - baseline.heap
    : null;

  const processGrowth = processBaseline !== null && processAfter !== null
    ? processAfter - processBaseline
    : null;

  t.diagnostic(JSON.stringify({
    baseline,
    after,
    domGrowth,
    spacerGrowth,
    handleGrowth,
    heapGrowth,
    processBaseline,
    processAfter,
    processGrowth,
    keystrokeStart,
    keystrokeEnd,
  }));

  assert.ok(domGrowth <= 250, `page-sheet DOM nodes grew by ${domGrowth}`);
  assert.ok(Math.abs(spacerGrowth) <= 8, `page-flow spacers drifted by ${spacerGrowth}`);
  assert.ok(handleGrowth <= 1, `block handles grew by ${handleGrowth}`);
  if (heapGrowth !== null) {
    assert.ok(heapGrowth < 80 * 1024 * 1024, `heap grew by ${heapGrowth} bytes`);
  }
  assert.ok(
    keystrokeEnd <= keystrokeStart * 2.5 + 12,
    `keystroke slowed from ${keystrokeStart}ms to ${keystrokeEnd}ms`,
  );
  if (processGrowth !== null) {
    assert.ok(processGrowth <= 1, `process tree grew by ${processGrowth} (${processBaseline} -> ${processAfter})`);
  }
});