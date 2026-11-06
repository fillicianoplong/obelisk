import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { mkdtemp } from 'node:fs/promises';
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

const SCROLLBAR_SAMPLE = `(() => {
  const region = document.querySelector('.page-region');
  if (!region) return null;
  const bar = Math.max(0, region.offsetWidth - region.clientWidth);
  const track = Math.max(0, region.offsetHeight - region.clientHeight);
  const inline = region.style.getPropertyValue('--page-scrollbar-inline') || getComputedStyle(region).getPropertyValue('--page-scrollbar-inline');
  const block = region.style.getPropertyValue('--page-scrollbar-block') || getComputedStyle(region).getPropertyValue('--page-scrollbar-block');
  return {
    bar,
    track,
    inline: inline.trim(),
    block: block.trim(),
    scrollHeight: region.scrollHeight,
    clientHeight: region.clientHeight,
  };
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

test('OBL-336: typing keeps one stable vertical scrollbar gutter', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-scroll-flash-'));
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
          return evaluate(client, READY);
        },
        30_000,
      );
    },
  });
  const client = await openPage(port, session);
  await focusPage(client);
  await evaluate(
    client,
    `(() => {
      const line = 'Scroll probe line with enough words to wrap in pageless view. ';
      document.querySelector('.page-sheet').editorCommands.replaceText(line.repeat(120));
      return true;
    })()`,
  );
  await sleep(120);
  const samples = [];
  for (let step = 0; step < 8; step += 1) {
    await client.send('Input.insertText', { text: ` typing${step}` });
    await sleep(40);
    samples.push(await evaluate(client, SCROLLBAR_SAMPLE));
  }
  const bars = samples.map((sample) => sample.bar);
  const uniqueBars = [...new Set(bars)];
  assert.equal(uniqueBars.length, 1, `scrollbar width changed while typing: ${bars.join(', ')}`);
  assert.ok(samples[0].scrollHeight > samples[0].clientHeight, JSON.stringify(samples[0]));

  const shot = await client.send('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(artifacts, 'obl-336-typing-scrollbar.png'), Buffer.from(shot.data, 'base64'));
  t.diagnostic(`screenshot: ${path.join(artifacts, 'obl-336-typing-scrollbar.png')}`);
});