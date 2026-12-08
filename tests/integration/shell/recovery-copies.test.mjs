import assert from 'node:assert/strict';
import { mkdtemp, readdir } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import test from 'node:test';
import {
  bindLaunchedApp,
  closeElectron,
  debuggerTargets,
  electronBinary,
  evaluate,
  focusPage,
  freePort,
  launchWithSandboxFallback,
  openCdp,
  sleep,
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || document.documentElement.dataset.shellCommands !== 'ready') return null;
  return true;
})()`;

const RECOVERY_PROMPT = `(() => {
  const dialog = document.querySelector('[data-recovery-prompt]');
  if (!dialog) return null;
  const names = [...dialog.querySelectorAll('.recovery-dialog-row-name')].map((node) => node.textContent?.trim());
  return { names, count: names.length };
})()`;

async function openPage(port, session) {
  const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  assert.ok(page, 'page DevTools socket');
  if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
    session.client?.close();
    session.client = openCdp(page.webSocketDebuggerUrl);
  }
  return session.client;
}

async function launchReady(session, port) {
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${session.userDataDir}`],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') return null;
          const client = await openPage(port, session);
          return evaluate(client, READY);
        },
        30_000,
      );
    },
  });
  return openPage(port, session);
}

test('OBL-79: recovery copies reopen after restart via the prompt', { timeout: 120_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-recovery-e2e-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const probe = 'Recovery copy probe text';
  const client = await launchReady(session, await freePort());
  await focusPage(client);
  await evaluate(client, `document.querySelector('.page-sheet').editorCommands.replaceText(${JSON.stringify(probe)});`);
  await sleep(100);
  const recoveryId = await evaluate(client, `
    (async () => {
      const body = document.querySelector('.page-sheet').editorView.state.doc.textContent;
      const payload = {
        view: 'pages',
        page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
        header: { id: '00000000-0000-4000-8000-000000000010', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
        footer: { id: '00000000-0000-4000-8000-000000000011', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [] },
        blocks: [{
          type: 'paragraph',
          id: '00000000-0000-4000-8000-000000000012',
          align: 'left',
          lineSpacing: 'single',
          spaceBefore: 0,
          spaceAfter: 0,
          indents: { left: 0, first: 0, hanging: 0 },
          content: [{ type: 'text', text: body }],
        }],
      };
      const result = await window.obelisk['recovery:put']({
        recoveryId: null,
        document: payload,
        firstLine: body.trim().slice(0, 80) || 'Untitled',
        images: [],
      });
      return result.status === 'ok' ? result.recoveryId : null;
    })()
  `);
  assert.ok(typeof recoveryId === 'string' && recoveryId.length > 0, `recovery put failed`);

  const recoveryDir = path.join(userDataDir, 'recovery');
  const recoveryFiles = await readdir(recoveryDir);
  assert.ok(recoveryFiles.some((name) => name.endsWith('.obk')), recoveryFiles.join(','));

  await closeElectron(session.child, undefined);
  session.client?.close();
  session.child = undefined;
  session.client = undefined;

  const client2 = await launchReady(session, await freePort());
  const prompt = await waitFor(
    session.child,
    async () => evaluate(client2, RECOVERY_PROMPT),
    20_000,
  );
  assert.ok(prompt.count >= 1, JSON.stringify(prompt));

  await evaluate(client2, `document.querySelector('[data-recovery-id="${recoveryId}"][data-recovery-choice="restore"]')?.click();`);
  const restored = await waitFor(
    session.child,
    async () => {
      const text = await evaluate(client2, `document.querySelector('.page-sheet')?.editorView?.state?.doc?.textContent ?? ''`);
      return text.includes(probe) ? text : null;
    },
    20_000,
  );
  assert.match(restored, new RegExp(probe.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});