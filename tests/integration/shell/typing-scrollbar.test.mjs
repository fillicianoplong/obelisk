import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';

const PREFERENCES = (view) => `${JSON.stringify({
  version: 1,
  theme: 'match-windows',
  spelling: true,
  defaultFont: 'Liberation Serif',
  defaultSize: 12,
  restoreTabs: false,
  showPageEdges: true,
  zoom: 100,
  view,
})}\n`;
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  bindLaunchedApp,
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

const SCROLLBARS = `(() => {
  const region = document.querySelector('.page-region');
  if (!region) return null;
  const nested = [...region.querySelectorAll('*')].filter((node) => {
    if (!(node instanceof HTMLElement)) return false;
    const oy = getComputedStyle(node).overflowY;
    if (oy !== 'auto' && oy !== 'scroll') return false;
    return node.scrollHeight > node.clientHeight + 4;
  }).map((node) => node.className || node.tagName);
  const bar = Math.max(0, region.offsetWidth - region.clientWidth);
  return {
    regionBar: bar,
    nested,
    nestedCount: nested.length,
    scrollable: region.scrollHeight > region.clientHeight,
  };
})()`;

const BLOCKS = [
  { name: 'paragraph', setup: `editor.editorCommands.replaceText('Paragraph seed. '.repeat(80));` },
  { name: 'heading', setup: `editor.editorCommands.replaceText(''); editor.editorCommands.insertBlock('heading', { level: 1, text: 'Title' }); editor.editorCommands.insertBlock('paragraph'); editor.editorCommands.replaceText('Under heading '.repeat(60));` },
  { name: 'code', setup: `editor.editorCommands.replaceText(''); editor.editorCommands.insertBlock('code'); editor.editorCommands.focusBlock(0); editor.editorView.dispatch(editor.editorView.state.tr.insertText('line '.repeat(40)));` },
  { name: 'quote', setup: `editor.editorCommands.replaceText(''); editor.editorCommands.insertBlock('quote'); editor.editorCommands.focusBlock(0); editor.editorCommands.replaceText('Quote line '.repeat(50));` },
  { name: 'list', setup: `editor.editorCommands.replaceText(''); editor.editorCommands.insertBlock('bulleted-list'); editor.editorCommands.focusBlock(0); editor.editorCommands.replaceText('List item '.repeat(40));` },
  { name: 'table', setup: `editor.editorCommands.replaceText(''); editor.editorCommands.pasteBlock({ type: 'table', id: '00000000-0000-4000-8000-00000000c1', headerRow: true, columnWidths: [3,3], rows: [{ cells: [{ kind: 'text', content: [{ type: 'text', text: 'Cell A' }] }, { kind: 'text', content: [{ type: 'text', text: 'Cell B' }] }] }, { cells: [{ kind: 'text', content: [{ type: 'text', text: '1' }] }, { kind: 'text', content: [{ type: 'text', text: '2' }] }] }] }); editor.editorCommands.replaceText('After table '.repeat(40));` },
];

async function openPage(port, session) {
  const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  assert.ok(page, 'page DevTools socket');
  if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
    session.client?.close();
    session.client = openCdp(page.webSocketDebuggerUrl);
  }
  return session.client;
}

async function sampleWhileTyping(client, blockName) {
  const bars = [];
  const nestedCounts = [];
  for (let step = 0; step < 6; step += 1) {
    await client.send('Input.insertText', { text: ' x' });
    await sleep(35);
    const sample = await evaluate(client, SCROLLBARS);
    bars.push(sample.regionBar);
    nestedCounts.push(sample.nestedCount);
  }
  return {
    blockName,
    uniqueBars: [...new Set(bars)],
    maxNested: Math.max(...nestedCounts),
  };
}

for (const viewMode of ['pages', 'pageless']) {
  test(`OBL-336: typing does not flash a second scrollbar in ${viewMode} view`, { timeout: 180_000 }, async (t) => {
    const userDataDir = await mkdtemp(path.join(tmpdir(), `obelisk-scroll-blocks-${viewMode}-`));
    await writeFile(path.join(userDataDir, 'preferences.json'), PREFERENCES(viewMode));
    const artifacts = path.join(tmpdir(), 'obelisk-artifacts-scroll');
    await mkdir(artifacts, { recursive: true });
    const session = { child: undefined, client: undefined, userDataDir };
    bindLaunchedApp(t, session);
    const port = await freePort();
    session.child = await launchWithSandboxFallback({
      binary: electronBinary(),
      args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
      ready(running) {
        return waitFor(
          running,
          async () => {
            const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
            if (pages.length !== 1) return null;
            const client = await openPage(port, session);
            const ready = await evaluate(client, READY);
            const mode = await evaluate(client, `document.querySelector('.page-region')?.getAttribute('data-page-view')`);
            return ready && mode === viewMode ? true : null;
          },
          30_000,
        );
      },
    });
    const client = await openPage(port, session);
    await evaluate(client, 'window.resizeTo(1024, 700)');
    await focusPage(client);

    for (const block of BLOCKS) {
      await evaluate(client, `(() => {
        const editor = document.querySelector('.page-sheet');
        ${block.setup}
        editor.focus();
        return true;
      })()`);
      await sleep(100);
      const result = await sampleWhileTyping(client, block.name);
      assert.equal(result.uniqueBars.length, 1, `${viewMode}/${block.name} scrollbar width flicker: ${result.uniqueBars.join(',')}`);
      assert.equal(result.maxNested, 0, `${viewMode}/${block.name} nested scrollports: ${result.maxNested}`);
    }

    const shot = await client.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(artifacts, `obl-336-${viewMode}.png`), Buffer.from(shot.data, 'base64'));
    t.diagnostic(`screenshot: ${path.join(artifacts, `obl-336-${viewMode}.png`)}`);
  });
}