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
  freePort,
  launchWithSandboxFallback,
  openCdp,
  sleep,
  waitFor,
} from '../electron-launch.mjs';

const READY = `(() => {
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  const sheet = document.querySelector('.page-sheet');
  if (!sheet?.editorCommands) return null;
  if (document.querySelector('[data-page="start"]')) {
    document.querySelector('.start-action-primary')?.click();
  }
  return Boolean(document.querySelector('.page-sheet'));
})()`;

const ABSOLUTE_LAYOUT = `(() => {
  const canvas = document.querySelector('.page-canvas');
  if (!(canvas instanceof HTMLElement)) return null;
  const padTop = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-top')) || 96;
  const padBottom = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-bottom')) || 96;
  const band = (pageNumber) => {
    const frame = document.querySelector('.page-frame[data-page="' + pageNumber + '"]');
    if (!(frame instanceof HTMLElement)) return null;
    const f = frame.getBoundingClientRect();
    return {
      frameTop: Math.round(f.top),
      contentTop: Math.round(f.top + padTop),
      contentBottom: Math.round(f.bottom - padBottom),
    };
  };
  const offsetFromContentTop = (el, pageNumber) => {
    const b = band(pageNumber);
    if (!(el instanceof HTMLElement) || !b) return null;
    return Math.round(el.getBoundingClientRect().top - b.contentTop);
  };
  const centerBleedsInterPageGap = (el) => {
    const b1 = band(1);
    const b2 = band(2);
    if (!(el instanceof HTMLElement) || !b1 || !b2) return null;
    const gapTop = b1.contentBottom;
    const gapBottom = b2.contentTop;
    const center = (el.getBoundingClientRect().top + el.getBoundingClientRect().bottom) / 2;
    return center > gapTop + 1 && center < gapBottom - 1;
  };
  const blocksAfterBreak = () => {
    const breakEl = document.querySelector('.page-break');
    if (!(breakEl instanceof HTMLElement)) return null;
    const found = [];
    let after = breakEl.nextElementSibling;
    while (after instanceof HTMLElement) {
      if (after.classList.contains('page-flow-spacer')) {
        after = after.nextElementSibling;
        continue;
      }
      found.push({
        tag: after.tagName,
        className: after.className,
        hasDate: Boolean(after.querySelector('.date-time-item')),
        isColumns: after.classList.contains('columns-block'),
      });
      if (found.length >= 2) break;
      after = after.nextElementSibling;
    }
    return found;
  };
  return {
    padTop,
    padBottom,
    band,
    offsetFromContentTop,
    centerBleedsInterPageGap,
    blocksAfterBreak,
  };
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-page-break-obl351-'));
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
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') return null;
          session.client = openCdp(pages[0].webSocketDebuggerUrl);
          return evaluate(session.client, READY);
        },
        25_000,
      );
    },
  });
  return session;
}

async function layout(client) {
  await evaluate(client, `document.querySelector('.page-sheet').editorCommands.layoutPages()`);
  await sleep(80);
}

async function fillLines(client, count) {
  await evaluate(
    client,
    `(() => {
      const line = 'Cool roofs and street trees lower urban heat on a long city block. ';
      document.querySelector('.page-sheet').editorCommands.replaceText(Array(${count}).fill(line).join('\\n'));
      return true;
    })()`,
  );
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

async function insertBreakAfterBlock(client, blockIndex) {
  await evaluate(
    client,
    `(() => {
      const view = document.querySelector('.page-sheet').editorView;
      const block = view.state.doc.child(${blockIndex});
      const len = block.textContent.length;
      document.querySelector('.page-sheet').editorCommands.setParagraphCaret(${blockIndex}, len);
      return len;
    })()`,
  );
  await pressKey(client, 'Enter', 'Enter', 13, 2);
  await sleep(200);
  await evaluate(
    client,
    `(() => {
      const view = document.querySelector('.page-sheet').editorView;
      let tr = view.state.tr;
      let changed = false;
      view.state.doc.forEach((node, offset, index) => {
        if (index >= view.state.doc.childCount - 1) return;
        if (node.type.name !== 'page_break') return;
        const next = view.state.doc.child(index + 1);
        if (next.type.name === 'paragraph' && next.content.size === 0) {
          const pos = offset + node.nodeSize;
          tr = tr.delete(pos, pos + next.nodeSize);
          changed = true;
        }
      });
      if (changed) view.dispatch(tr);
      return changed;
    })()`,
  );
}

async function insertDateChip(client) {
  await evaluate(
    client,
    `(() => {
      const sheet = document.querySelector('.page-sheet');
      const view = sheet?.editorView;
      if (!view) return false;
      let breakIndex = -1;
      view.state.doc.forEach((node, _offset, index) => {
        if (node.type.name === 'page_break') breakIndex = index;
      });
      if (breakIndex < 0) return false;
      const blockIndex = Math.min(breakIndex + 1, view.state.doc.childCount - 1);
      sheet.editorCommands.setParagraphCaret(blockIndex, 0);
      sheet.focus();
      view.focus();
      const win = sheet.ownerDocument.defaultView;
      win?.dispatchEvent(new CustomEvent('obelisk:editor-shell-command', {
        detail: { command: 'insert-date-time' },
      }));
      return true;
    })()`,
  );
  let opened = false;
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    opened = await evaluate(client, `(() => {
      const panel = document.querySelector('.date-time-dialog');
      if (!(panel instanceof HTMLElement)) return false;
      const rect = panel.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    })()`);
    if (opened) break;
    await sleep(40);
  }
  assert.equal(opened, true, 'date dialog');
  await evaluate(
    client,
    `document.querySelector('[data-date-time-ok]')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))`,
  );
  await sleep(300);
}

test('OBL-351: manual break keeps post-break paragraph and columns inside page content bands', { timeout: 120_000 }, async (t) => {
  const { client } = await launchEditor(t);
  await fillLines(client, 48);
  await layout(client);
  await insertBreakAfterBlock(client, 11);
  await insertDateChip(client);
  await evaluate(
    client,
    `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-columns')`,
  );
  await sleep(250);
  await layout(client);

  const report = await evaluate(
    client,
    `(() => {
      const abs = ${ABSOLUTE_LAYOUT};
      const breakEl = document.querySelector('.page-break');
      if (!abs || !(breakEl instanceof HTMLElement)) return null;
      const b2 = abs.band(2);
      if (!b2) return null;
      let after = breakEl.nextElementSibling;
      while (after instanceof HTMLElement && after.classList.contains('page-flow-spacer')) {
        after = after.nextElementSibling;
      }
      const para = after instanceof HTMLElement && after.tagName === 'P' ? after : null;
      let columns = null;
      let node = after?.nextElementSibling ?? null;
      while (node instanceof HTMLElement) {
        if (node.classList.contains('page-flow-spacer')) {
          node = node.nextElementSibling;
          continue;
        }
        if (node.classList.contains('columns-block')) {
          columns = node;
          break;
        }
        node = node.nextElementSibling;
      }
      if (!(para instanceof HTMLElement) || !(columns instanceof HTMLElement)) {
        return { blocks: abs.blocksAfterBreak(), para: Boolean(para), columns: Boolean(columns) };
      }
      const natural = abs.band(2);
      return {
        para: {
          offset: abs.offsetFromContentTop(para, 2),
          bleedsGap: abs.centerBleedsInterPageGap(para),
          hasDate: Boolean(para.querySelector('.date-time-item')),
          top: Math.round(para.getBoundingClientRect().top),
        },
        columns: {
          offset: abs.offsetFromContentTop(columns, 2),
          bleedsGap: abs.centerBleedsInterPageGap(columns),
          top: Math.round(columns.getBoundingClientRect().top),
        },
        page2ContentTop: natural.contentTop,
        spacerAfterBreak: (() => {
          const sp = breakEl.nextElementSibling;
          return sp instanceof HTMLElement && sp.classList.contains('page-flow-spacer')
            ? Math.round(sp.getBoundingClientRect().height)
            : null;
        })(),
      };
    })()`,
  );

  assert.ok(report?.para && report?.columns, JSON.stringify(report));
  t.diagnostic(JSON.stringify(report));
  assert.ok(report.para.hasDate, 'paragraph should include a date chip');
  assert.equal(report.para.bleedsGap, false, JSON.stringify(report));
  assert.equal(report.columns.bleedsGap, false, JSON.stringify(report));
  assert.ok(
    report.para.top >= report.page2ContentTop - 1,
    `paragraph top ${report.para.top} should be on or below page 2 content top ${report.page2ContentTop}`,
  );
  assert.ok(
    report.columns.top >= report.page2ContentTop - 1,
    `columns top ${report.columns.top} should be on or below page 2 content top ${report.page2ContentTop}`,
  );
  assert.ok(
    Math.abs(report.para.offset - report.columns.offset) <= 24
      || report.columns.offset >= 0,
    JSON.stringify(report),
  );
});