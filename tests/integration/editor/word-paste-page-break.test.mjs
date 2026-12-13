import assert from 'node:assert/strict';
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

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const editor = document.querySelector('[data-region="page-editor"]');
  return editor?.editorCommands ? true : null;
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-word-paste-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'],
    env: { ELECTRON_DISABLE_GPU: '1' },
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
        if (!page || page.title !== 'Obelisk') return null;
        const client = openCdp(page.webSocketDebuggerUrl);
        const ready = await evaluate(client, READY);
        if (ready !== true) return null;
        session.client = client;
        return true;
      }, 25_000);
    },
  });
  await focusPage(session.client);
  return { session, finish };
}

test('Word paste keeps headings, pictures, and indented code', { timeout: 90_000 }, async (t) => {
  const launched = await launchEditor(t);
  const html = [
    '<p class="MsoHeading1" style="mso-style-name:Heading 1;mso-outline-level:1">Chapter</p>',
    `<p><img alt="Canvas" src="data:image/png;base64,${PNG}"></p>`,
    `<p><img alt="Formula" src="data:image/png;base64,${PNG}"></p>`,
    '<p class="obelisk-code language-javascript" style="white-space:pre-wrap;font-family:Consolas,monospace">  const value = 1;</p>',
  ].join('');
  await evaluate(launched.session.client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const data = new DataTransfer();
    data.setData('text/html', ${JSON.stringify(html)});
    data.setData('text/plain', 'Chapter');
    editor.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
    return true;
  })()`);
  const pasted = await waitFor(launched.session.child, async () => evaluate(launched.session.client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]')?.editorView;
    if (!view) return null;
    const blocks = [];
    view.state.doc.forEach((node) => {
      blocks.push({
        type: node.type.name,
        level: node.attrs.level ?? null,
        language: node.attrs.language ?? '',
        text: node.textContent,
        blockType: node.attrs.blockType ?? '',
      });
    });
    if (!blocks.some((block) => block.type === 'heading')) return null;
    return blocks;
  })()`), 8_000);
  assert.equal(pasted[0].type, 'heading');
  assert.equal(pasted[0].level, 1);
  assert.equal(pasted[0].text, 'Chapter');
  const pictures = pasted.filter((block) => block.blockType === 'image');
  assert.equal(pictures.length, 2, JSON.stringify(pasted));
  const code = pasted.find((block) => block.type === 'code_block');
  assert.equal(code?.language, 'javascript');
  assert.equal(code?.text, '  const value = 1;');
  await launched.finish();
});

test('clicking the gap after a page break selects it without adding a page', { timeout: 90_000 }, async (t) => {
  const launched = await launchEditor(t);
  const client = launched.session.client;
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.editorCommands.replaceText('Before the break');
    editor.editorCommands.runMenuCommand('insert-page-break');
    editor.editorCommands.layoutPages();
    return true;
  })()`);
  await sleep(200);
  const before = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const types = [];
    editor.editorView.state.doc.forEach((node) => types.push(node.type.name));
    return { types, pages: editor.editorCommands.pageSnapshot().pageCount };
  })()`);
  assert.ok(before.types.includes('page_break'), JSON.stringify(before));
  const point = await evaluate(client, `(() => {
    const breakEl = document.querySelector('.page-break');
    const spacer = document.querySelector('.page-break + .page-flow-spacer');
    if (!(breakEl instanceof HTMLElement) || !(spacer instanceof HTMLElement)) return null;
    breakEl.scrollIntoView({ block: 'center' });
    const breakRect = breakEl.getBoundingClientRect();
    const spacerRect = spacer.getBoundingClientRect();
    const x = Math.round(breakRect.left + breakRect.width / 2);
    const y = Math.round(Math.min(breakRect.bottom + 12, spacerRect.bottom - 4));
    if (y < 8 || y > window.innerHeight - 8 || x < 8 || x > window.innerWidth - 8) return null;
    if (y < spacerRect.top || y > spacerRect.bottom) return null;
    return { x, y };
  })()`);
  assert.ok(point, 'page break gap is not clickable');
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1,
  });
  await sleep(150);
  const after = await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    const view = editor.editorView;
    const types = [];
    view.state.doc.forEach((node) => types.push(node.type.name));
    const selected = view.state.selection;
    return {
      types,
      pages: editor.editorCommands.pageSnapshot().pageCount,
      selected: selected.node?.type?.name ?? selected.constructor.name,
    };
  })()`);
  assert.deepEqual(after.types, before.types, `click added a block ${JSON.stringify(after)}`);
  assert.equal(after.pages, before.pages, `click added a page ${JSON.stringify(after)}`);
  assert.equal(after.selected, 'page_break', JSON.stringify(after));
  await launched.finish();
});
