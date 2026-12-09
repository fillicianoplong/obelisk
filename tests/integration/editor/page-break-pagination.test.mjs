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

const PAGE_GEOMETRY = `(() => {
  const canvas = document.querySelector('.page-canvas');
  const sheet = document.querySelector('.page-sheet');
  if (!canvas || !sheet) return null;
  const padTop = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-top')) || 96;
  const padBottom = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-bottom')) || 96;
  const frameFor = (el) => {
  const rect = el.getBoundingClientRect();
    const center = (rect.top + rect.bottom) / 2;
    return [...document.querySelectorAll('.page-frame')].find((frame) => {
      const f = frame.getBoundingClientRect();
      const top = f.top + padTop;
      const bottom = f.bottom - padBottom;
      return center >= top - 1 && center <= bottom + 1;
    }) ?? null;
  };
  const offsetFromPageTop = (el) => {
    const frame = frameFor(el);
    if (!(el instanceof HTMLElement) || !(frame instanceof HTMLElement)) return null;
    return Math.round(el.getBoundingClientRect().top - (frame.getBoundingClientRect().top + padTop));
  };
  const overflows = () => {
    const problems = [];
    for (const frame of document.querySelectorAll('.page-frame')) {
      const f = frame.getBoundingClientRect();
      const contentBottom = f.bottom - padBottom;
      for (const block of sheet.children) {
        if (!(block instanceof HTMLElement) || block.classList.contains('page-flow-spacer')) continue;
        const center = (block.getBoundingClientRect().top + block.getBoundingClientRect().bottom) / 2;
        if (center < f.top || center > f.bottom) continue;
        if (block.getBoundingClientRect().bottom > contentBottom + 1) {
          problems.push({
            tag: block.tagName,
            className: block.className,
            bottom: Math.round(block.getBoundingClientRect().bottom),
            limit: Math.round(contentBottom),
            page: frame.getAttribute('data-page'),
          });
        }
      }
    }
    return problems;
  };
  const firstBlockIndexOnPage = (pageNumber) => {
    const frame = document.querySelector('.page-frame[data-page="' + pageNumber + '"]');
    if (!(sheet instanceof HTMLElement) || !(frame instanceof HTMLElement)) return null;
    const f = frame.getBoundingClientRect();
    const bandTop = f.top + padTop;
    const bandBottom = f.bottom - padBottom;
    const blocks = [...sheet.children];
    let bestIndex = null;
    let bestOffset = null;
    for (let index = 0; index < blocks.length; index += 1) {
      const block = blocks[index];
      if (!(block instanceof HTMLElement) || block.classList.contains('page-flow-spacer')) continue;
      if (block.classList.contains('page-break')) continue;
      if (block.textContent.trim() === '') continue;
      const top = block.getBoundingClientRect().top;
      if (top < bandTop - 1 || top > bandBottom + 1) continue;
      const offset = Math.round(top - bandTop);
      if (bestOffset !== null && offset >= bestOffset) continue;
      bestOffset = offset;
      bestIndex = index;
    }
    return bestIndex;
  };
  return { padTop, padBottom, offsetFromPageTop, overflows, firstBlockIndexOnPage };
})()`;

async function launchEditor(t) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-page-break-pagination-'));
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
  return evaluate(client, `document.querySelector('.page-sheet').editorCommands.layoutPages()`);
}

async function fillLines(client, count) {
  await evaluate(
    client,
    `(() => {
      const line = 'Street trees and cool roofs lower urban heat on a long block. ';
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

const FIRST_BLOCK_TOP_OFFSET = `((pageNumber) => {
  const geo = ${PAGE_GEOMETRY};
  if (geo === null) return null;
  const sheet = document.querySelector('.page-sheet');
  const frame = document.querySelector('.page-frame[data-page="' + pageNumber + '"]');
  if (!(sheet instanceof HTMLElement) || !(frame instanceof HTMLElement)) return null;
  const padTop = geo.padTop;
  const f = frame.getBoundingClientRect();
  const bandTop = f.top + padTop;
  const bandBottom = f.bottom - geo.padBottom;
  let best = null;
  for (const block of sheet.children) {
    if (!(block instanceof HTMLElement) || block.classList.contains('page-flow-spacer')) continue;
    if (block.classList.contains('page-break')) continue;
    if (block.textContent.trim() === '') continue;
    const top = block.getBoundingClientRect().top;
    if (top < bandTop - 1 || top > bandBottom + 1) continue;
    const offset = Math.round(top - bandTop);
    if (best !== null && offset >= best.offset) continue;
    let spacerHeight = null;
    let prev = block.previousElementSibling;
    while (prev instanceof HTMLElement && prev.classList.contains('page-flow-spacer')) {
      spacerHeight = Math.round(prev.getBoundingClientRect().height);
      break;
    }
    best = {
      offset,
      spacerHeight,
      tag: block.tagName,
      effectiveSpaceBefore: block.dataset.effectiveSpaceBefore ?? null,
    };
  }
  return best;
})`;

test('OBL-348: manual page break matches natural page-start block offset', { timeout: 90_000 }, async (t) => {
  const { client } = await launchEditor(t);
  await fillLines(client, 55);
  await layout(client);
  const natural = await evaluate(client, `${FIRST_BLOCK_TOP_OFFSET}(2)`);
  assert.ok(natural?.offset !== null && natural?.offset !== undefined, JSON.stringify(natural));

  const breakAt = await evaluate(
    client,
    `(() => {
      const geo = ${PAGE_GEOMETRY};
      const frame = document.querySelector('.page-frame[data-page="2"]');
      const view = document.querySelector('.page-sheet').editorView;
      if (!geo || !frame || !view) return null;
      const bandTop = frame.getBoundingClientRect().top + geo.padTop;
      const bandBottom = frame.getBoundingClientRect().bottom - geo.padBottom;
      let firstOnPage2 = null;
      let pos = 0;
      view.state.doc.forEach((node, offset, blockIndex) => {
        if (firstOnPage2 !== null || node.type.name === 'page_break') return;
        const dom = view.nodeDOM(offset);
        if (!(dom instanceof HTMLElement) || node.textContent.trim() === '') return;
        const top = dom.getBoundingClientRect().top;
        if (top < bandTop - 1 || top > bandBottom + 1) return;
        const offsetTop = Math.round(top - bandTop);
        if (firstOnPage2 !== null && offsetTop >= firstOnPage2.offset) return;
        firstOnPage2 = { blockIndex, offset: offsetTop };
      });
      if (firstOnPage2 === null || firstOnPage2.blockIndex < 1) return null;
      const prev = view.state.doc.child(firstOnPage2.blockIndex - 1);
      return {
        blockIndex: firstOnPage2.blockIndex - 1,
        len: prev.textContent.length,
        firstOnPage2,
      };
    })()`,
  );
  assert.ok(breakAt, JSON.stringify({ natural, breakAt }));
  await evaluate(
    client,
    `document.querySelector('.page-sheet').editorCommands.setParagraphCaret(${breakAt.blockIndex}, ${breakAt.len})`,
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
      if (changed) {
        view.dispatch(tr);
      }
      return changed;
    })()`,
  );
  await layout(client);
  await sleep(100);
  const manual = await evaluate(client, `${FIRST_BLOCK_TOP_OFFSET}(2)`);
  assert.ok(manual?.offset !== null && manual?.offset !== undefined, JSON.stringify(manual));
  const gap = Math.abs(manual.offset - natural.offset);
  t.diagnostic(JSON.stringify({ natural, manual, gap }));
  assert.ok(gap <= 1, `manual offset ${manual.offset}px vs natural ${natural.offset}px`);

  const absolute = await evaluate(
    client,
    `(() => {
      const canvas = document.querySelector('.page-canvas');
      const frame = document.querySelector('.page-frame[data-page="2"]');
      const breakEl = document.querySelector('.page-break');
      if (!(canvas instanceof HTMLElement) || !(frame instanceof HTMLElement) || !(breakEl instanceof HTMLElement)) {
        return null;
      }
      const padTop = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-top')) || 96;
      const contentTop = Math.round(frame.getBoundingClientRect().top + padTop);
      let after = breakEl.nextElementSibling;
      while (after instanceof HTMLElement && after.classList.contains('page-flow-spacer')) {
        after = after.nextElementSibling;
      }
      if (!(after instanceof HTMLElement) || after.textContent.trim() === '') return null;
      const top = Math.round(after.getBoundingClientRect().top);
      const gapBleed = (() => {
        const b1 = document.querySelector('.page-frame[data-page="1"]');
        const padBottom = Number.parseFloat(getComputedStyle(canvas).getPropertyValue('--page-pad-bottom')) || 96;
        if (!(b1 instanceof HTMLElement)) return false;
        const gapTop = b1.getBoundingClientRect().bottom - padBottom;
        const center = (after.getBoundingClientRect().top + after.getBoundingClientRect().bottom) / 2;
        return center > gapTop + 1 && center < contentTop - 1;
      })();
      return { contentTop, blockTop: top, offset: top - contentTop, gapBleed };
    })()`,
  );
  assert.ok(absolute, JSON.stringify(absolute));
  assert.equal(absolute.gapBleed, false, JSON.stringify(absolute));
  assert.ok(absolute.offset >= -1 && absolute.offset <= 24, JSON.stringify(absolute));
});

test('OBL-349: deleting a page break repaginates without footer overflow', { timeout: 90_000 }, async (t) => {
  const { client } = await launchEditor(t);
  await fillLines(client, 55);
  await layout(client);
  await evaluate(client, `document.querySelector('.page-sheet').editorCommands.setParagraphCaret(10, 0)`);
  await pressKey(client, 'Enter', 'Enter', 13, 2);
  await sleep(150);
  await evaluate(client, `document.querySelector('.page-sheet').editorCommands.setParagraphCaret(22, 0)`);
  await pressKey(client, 'Enter', 'Enter', 13, 2);
  await sleep(150);
  await layout(client);
  const beforeDelete = await evaluate(
    client,
    `(() => {
      const geo = ${PAGE_GEOMETRY};
      const layout = document.querySelector('.page-sheet').editorCommands.layoutPages();
      return {
        breaks: document.querySelectorAll('.page-break').length,
        pageCount: layout.pageCount,
        overflows: geo?.overflows() ?? [],
      };
    })()`,
  );
  assert.ok(beforeDelete.breaks >= 2, JSON.stringify(beforeDelete));
  await evaluate(
    client,
    `(() => {
      const view = document.querySelector('.page-sheet').editorView;
      let breakIndex = -1;
      view.state.doc.forEach((node, _offset, index) => {
        if (node.type.name === 'page_break') breakIndex = index;
      });
      let pos = 0;
      for (let index = 0; index < breakIndex + 1; index += 1) pos += view.state.doc.child(index).nodeSize;
      pos += 1;
      view.dispatch(view.state.tr.setSelection(view.state.selection.constructor.create(view.state.doc, pos)));
      view.focus();
      return breakIndex;
    })()`,
  );
  await pressKey(client, 'Backspace', 'Backspace', 8);
  await sleep(200);
  await layout(client);
  const afterDelete = await evaluate(
    client,
    `(() => {
      const geo = ${PAGE_GEOMETRY};
      const layout = document.querySelector('.page-sheet').editorCommands.layoutPages();
      return {
        breaks: document.querySelectorAll('.page-break').length,
        pageCount: layout.pageCount,
        overflows: geo?.overflows() ?? [],
      };
    })()`,
  );
  assert.equal(afterDelete.breaks, beforeDelete.breaks - 1, JSON.stringify(afterDelete));
  assert.ok(afterDelete.pageCount <= beforeDelete.pageCount, JSON.stringify({ beforeDelete, afterDelete }));
  const worsened = afterDelete.overflows.filter((row) => {
    const before = beforeDelete.overflows.find((item) => item.page === row.page);
    if (before === undefined) return row.bottom - row.limit > 8;
    return row.bottom - row.limit > before.bottom - before.limit + 8;
  });
  assert.deepEqual(worsened, [], JSON.stringify({ beforeDelete, afterDelete }));
  assert.ok(afterDelete.pageCount <= beforeDelete.pageCount, JSON.stringify({ beforeDelete, afterDelete }));
});