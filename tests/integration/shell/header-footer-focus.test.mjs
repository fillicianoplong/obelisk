import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { inflateSync } from 'node:zlib';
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
  const sheet = document.querySelector('.page-sheet');
  const band = document.querySelector('[data-page-part="header"]');
  if (!sheet || !sheet.editorCommands || !band) return null;
  if (document.documentElement.dataset.shellCommands !== 'ready') return null;
  return true;
})()`;

const SNAPSHOT = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  const view = editor?.editorView;
  const blocks = [];
  if (view) {
    view.state.doc.forEach((node) => {
      blocks.push({ type: node.type.name, text: node.textContent });
    });
  }
  const active = document.activeElement;
  const header = document.querySelector('[data-header-editor="true"]');
  const band = document.querySelector('[data-page-part="header"][data-editing="true"]');
  return {
    blocks,
    activeTag: active ? active.tagName : '',
    activeInHeader: header !== null && active instanceof HTMLElement && header.contains(active),
    activeInPage: editor !== null && active instanceof HTMLElement && editor.contains(active),
    editing: band !== null,
    headerPresent: header !== null,
  };
})()`;

async function openPage(port, session) {
  const page = (await debuggerTargets(port)).find((target) => target.type === 'page' && target.webSocketDebuggerUrl);
  assert.ok(page, 'the page has no DevTools socket');
  if (!session.client || session.client.url !== page.webSocketDebuggerUrl) {
    session.client?.close();
    session.client = openCdp(page.webSocketDebuggerUrl);
  }
  return session.client;
}

async function launchApp(session, port) {
  const binary = electronBinary();
  session.child = await launchWithSandboxFallback({
    binary,
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${session.userDataDir}`, '--force-device-scale-factor=1'],
    ready(running) {
      return waitFor(
        running,
        async () => {
          const pages = (await debuggerTargets(port)).filter((target) => target.type === 'page');
          if (pages.length !== 1 || pages[0].title !== 'Obelisk') {
            return null;
          }
          const client = await openPage(port, session);
          return evaluate(client, READY);
        },
        20_000,
      );
    },
  });
  return openPage(port, session);
}

async function click(client, x, y, clickCount = 1) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    clickCount,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    clickCount,
  });
}

async function clickSelector(client, selector) {
  const point = await evaluate(
    client,
    `(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return null;
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point, `${selector} is not visible`);
  await click(client, point.x, point.y);
}

async function doubleClickSelector(client, selector) {
  const point = await evaluate(
    client,
    `(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      if (!node) return null;
      const rect = node.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return null;
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point, `${selector} is not visible`);
  await click(client, point.x, point.y, 1);
  await click(client, point.x, point.y, 2);
}

async function clickMenu(client, label) {
  const point = await evaluate(
    client,
    `(() => {
      const button = [...document.querySelectorAll('.menu-button')].find((node) => (node.textContent || '').trim().startsWith(${JSON.stringify(label)}));
      if (!button) return null;
      const rect = button.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    })()`,
  );
  assert.ok(point, `${label} menu is missing`);
  await click(client, point.x, point.y);
}

async function openHeaderFromMenu(client, session, menuLabel, itemSelector) {
  await clickMenu(client, menuLabel);
  await sleep(40);
  await clickSelector(client, itemSelector);
  return waitFor(
    session.child,
    async () => {
      const snap = await evaluate(client, SNAPSHOT);
      return snap.headerPresent && snap.editing ? snap : null;
    },
    5_000,
  );
}

function assertHeaderFocused(snap, label) {
  assert.equal(snap.editing, true, `${label} band ${JSON.stringify(snap)}`);
  assert.equal(snap.headerPresent, true, `${label} editor ${JSON.stringify(snap)}`);
  assert.equal(snap.activeInHeader, true, `${label} focus ${JSON.stringify(snap)}`);
  assert.equal(snap.activeTag, 'DIV', `${label} active ${JSON.stringify(snap)}`);
  assert.notEqual(snap.activeTag, 'BODY', `${label} focus stayed on the page body`);
}

test('Insert and View header commands and a double-click focus the page header', { timeout: 90_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-header-focus-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const port = await freePort();
    const client = await launchApp(session, port);
    await evaluate(
      client,
      `(() => {
        document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('First paragraph');
        return true;
      })()`,
    );
    const before = await evaluate(client, SNAPSHOT);
    assert.equal(before.blocks.length, 1, JSON.stringify(before));

    const fromInsert = await openHeaderFromMenu(client, session, 'Insert', '[data-item="insert-header-footer"]');
    await sleep(80);
    const insertFocus = await evaluate(client, SNAPSHOT);
    assert.deepEqual(insertFocus.blocks, before.blocks, `insert added a block ${JSON.stringify(insertFocus)}`);
    assertHeaderFocused(insertFocus, 'insert');
    assert.equal(fromInsert.headerPresent, true);
    await client.send('Input.insertText', { text: 'Campus' });
    await sleep(60);
    const typed = await evaluate(
      client,
      `(() => {
        const header = document.querySelector('[data-header-editor="true"]')?.textContent || '';
        const body = document.querySelector('[data-region="page-editor"]')?.textContent || '';
        return { header, body };
      })()`,
    );
    assert.match(typed.header, /Campus/, `typed into the header ${JSON.stringify(typed)}`);
    assert.equal(typed.body.includes('Campus'), false, `typed into the body ${JSON.stringify(typed)}`);

    await clickSelector(client, '[data-insert-close]');
    await waitFor(
      session.child,
      async () => {
        const snap = await evaluate(client, SNAPSHOT);
        return snap.headerPresent ? null : snap;
      },
      5_000,
    );

    const fromView = await openHeaderFromMenu(client, session, 'View', '[data-item="view-header-footer"]');
    await sleep(80);
    const viewFocus = await evaluate(client, SNAPSHOT);
    assert.deepEqual(viewFocus.blocks, before.blocks, `view added a block ${JSON.stringify(viewFocus)}`);
    assertHeaderFocused(viewFocus, 'view');
    assert.equal(fromView.headerPresent, true);

    await clickSelector(client, '[data-insert-close]');
    await waitFor(
      session.child,
      async () => {
        const snap = await evaluate(client, SNAPSHOT);
        return snap.headerPresent ? null : true;
      },
      5_000,
    );
    await clickSelector(client, '[data-region="page-editor"] p');
    await sleep(40);
    const body = await evaluate(client, SNAPSHOT);
    assert.equal(body.activeInPage, true, JSON.stringify(body));

    await doubleClickSelector(client, '[data-page-band-page="1"][data-page-part="header"] .page-band-hit');
    const doubled = await waitFor(
      session.child,
      async () => {
        const snap = await evaluate(client, SNAPSHOT);
        return snap.headerPresent && snap.activeInHeader ? snap : null;
      },
      5_000,
    );
    assert.deepEqual(doubled.blocks, before.blocks, JSON.stringify(doubled));
    assertHeaderFocused(doubled, 'double-click');
  } finally {
    await finish();
  }
});

const CARET = `(() => {
  const header = document.querySelector('[data-header-editor="true"]');
  const band = document.querySelector('.page-band-header[data-editing="true"][data-page-part="header"]');
  const sel = document.getSelection();
  const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
  const rects = range ? [...range.getClientRects()].map((rect) => ({
    left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height,
  })) : [];
  const bandRect = band ? band.getBoundingClientRect() : null;
  const paragraph = header?.querySelector('p');
  const editorStyle = header ? getComputedStyle(header) : null;
  const active = document.activeElement;
  const viewport = document.documentElement.clientHeight;
  const box = range ? range.getBoundingClientRect() : null;
  const caret = rects.find((rect) => rect.height >= 8 && rect.bottom > 0 && rect.top < viewport) ?? null;
  const onBand = caret !== null && bandRect !== null
    && caret.left <= bandRect.right && caret.right >= bandRect.left
    && caret.top <= bandRect.bottom && caret.bottom >= bandRect.top;
  const caretColor = editorStyle ? editorStyle.caretColor : '';
  const transparent = caretColor === 'transparent' || caretColor === 'rgba(0, 0, 0, 0)';
  const paragraphHeight = paragraph ? paragraph.getBoundingClientRect().height : 0;
  const bandOnScreen = bandRect !== null && bandRect.height >= 8 && bandRect.bottom > 0 && bandRect.top < viewport;
  return {
    ok: header !== null
      && band !== null
      && header.classList.contains('page-band-editor')
      && band.contains(header)
      && active instanceof HTMLElement
      && header.contains(active)
      && header.getAttribute('contenteditable') === 'true'
      && header.classList.contains('ProseMirror-hideselection') === false
      && sel !== null
      && sel.isCollapsed
      && range !== null
      && header.contains(range.startContainer)
      && !transparent
      && paragraphHeight >= 8
      && bandOnScreen,
    activeClass: active && active.className ? String(active.className).slice(0, 140) : '',
    editable: header ? header.getAttribute('contenteditable') : null,
    hide: header ? header.classList.contains('ProseMirror-hideselection') : null,
    collapsed: sel ? sel.isCollapsed : null,
    inHeader: !!(range && header && header.contains(range.startContainer)),
    caretColor,
    caret,
    rects,
    box: box ? { left: box.left, top: box.top, width: box.width, height: box.height } : null,
    anchor: sel && sel.anchorNode ? sel.anchorNode.nodeName : null,
    anchorOffset: sel ? sel.anchorOffset : null,
    html: paragraph ? paragraph.innerHTML.slice(0, 180) : null,
    band: bandRect ? { left: bandRect.left, top: bandRect.top, right: bandRect.right, bottom: bandRect.bottom, height: bandRect.height } : null,
    paragraphHeight: paragraph ? paragraph.getBoundingClientRect().height : null,
    page: band ? band.getAttribute('data-page-band-page') : null,
  };
})()`;

function paethPredictor(left, up, upLeft) {
  const estimate = left + up - upLeft;
  const leftDistance = Math.abs(estimate - left);
  const upDistance = Math.abs(estimate - up);
  const upLeftDistance = Math.abs(estimate - upLeft);
  if (leftDistance <= upDistance && leftDistance <= upLeftDistance) {
    return left;
  }
  if (upDistance <= upLeftDistance) {
    return up;
  }
  return upLeft;
}

function decodePng(buffer) {
  let offset = 8;
  let width = 0;
  let height = 0;
  let colorType = 0;
  const chunks = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      chunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  const channels = colorType === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const rows = [];
  let cursor = 0;
  let previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[cursor];
    cursor += 1;
    const row = Buffer.from(raw.subarray(cursor, cursor + stride));
    cursor += stride;
    for (let index = 0; index < stride; index += 1) {
      const left = index >= channels ? row[index - channels] : 0;
      const up = previous[index];
      const upLeft = index >= channels ? previous[index - channels] : 0;
      if (filter === 1) {
        row[index] = (row[index] + left) & 255;
      } else if (filter === 2) {
        row[index] = (row[index] + up) & 255;
      } else if (filter === 3) {
        row[index] = (row[index] + ((left + up) >> 1)) & 255;
      } else if (filter === 4) {
        row[index] = (row[index] + paethPredictor(left, up, upLeft)) & 255;
      }
    }
    rows.push(row);
    previous = row;
  }
  return { width, height, channels, rows };
}

function pngHasCaretBar(buffer) {
  const { width, height, channels, rows } = decodePng(buffer);
  for (let x = 0; x < width; x += 1) {
    let run = 0;
    for (let y = 0; y < height; y += 1) {
      const index = x * channels;
      const dark = rows[y][index] < 80 && rows[y][index + 1] < 80 && rows[y][index + 2] < 90;
      run = dark ? run + 1 : 0;
      if (run >= 8) {
        return true;
      }
    }
  }
  return false;
}

async function typeChar(client, char) {
  const letter = char.toUpperCase();
  const key = char.toLowerCase();
  const code = `Key${letter}`;
  const virtualKey = letter.charCodeAt(0);
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key,
    code,
    text: char,
    windowsVirtualKeyCode: virtualKey,
    nativeVirtualKeyCode: virtualKey,
  });
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key,
    code,
    windowsVirtualKeyCode: virtualKey,
    nativeVirtualKeyCode: virtualKey,
  });
}

async function expectHeaderCaret(client, session, label) {
  const probe = await waitFor(
    session.child,
    async () => {
      const next = await evaluate(client, CARET);
      return next?.ok ? next : null;
    },
    4_000,
  ).catch(async (error) => {
    const last = await evaluate(client, CARET);
    assert.fail(`${label} caret was not visible: ${JSON.stringify(last)} (${error.message})`);
  });
  assert.equal(probe.ok, true, `${label} caret ${JSON.stringify(probe)}`);
  const clip = await evaluate(client, `(() => {
    const band = document.querySelector('[data-page-part="header"][data-editing="true"]');
    const rect = band.getBoundingClientRect();
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  })()`);
  let painted = false;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const image = await client.send('Page.captureScreenshot', {
      format: 'png',
      clip: {
        x: clip.x,
        y: clip.y,
        width: Math.max(1, clip.width),
        height: Math.max(1, clip.height),
        scale: 1,
      },
    });
    if (pngHasCaretBar(Buffer.from(image.data, 'base64'))) {
      painted = true;
      break;
    }
    await sleep(140);
  }
  assert.equal(painted, true, `${label} header band has no visible caret`);
  return probe;
}

async function expectTypedIntoHeader(client, session, char) {
  await typeChar(client, char);
  const typed = await waitFor(
    session.child,
    async () => {
      const next = await evaluate(
        client,
        `(() => {
          const header = document.querySelector('[data-header-editor="true"]')?.textContent || '';
          const body = document.querySelector('[data-region="page-editor"]')?.textContent || '';
          return { header, body };
        })()`,
      );
      return next.header.includes(char) ? next : null;
    },
    3_000,
  ).catch(async (error) => {
    const last = await evaluate(
      client,
      `(() => ({
        header: document.querySelector('[data-header-editor="true"]')?.textContent || '',
        body: document.querySelector('[data-region="page-editor"]')?.textContent || '',
        active: document.activeElement && document.activeElement.className,
      }))()`,
    );
    assert.fail(`${char} was not typed into the header: ${JSON.stringify(last)} (${error.message})`);
  });
  assert.equal(typed.body.includes(char), false, `${char} landed in the body ${JSON.stringify(typed)}`);
}

async function closeHeader(client, session) {
  await clickSelector(client, '[data-insert-close]');
  await waitFor(
    session.child,
    async () => {
      const snap = await evaluate(client, SNAPSHOT);
      return snap.headerPresent ? null : true;
    },
    5_000,
  );
}

test('header commands show a caret and take typing on a blank doc and a multi-page doc', { timeout: 120_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-header-caret-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  try {
    const port = await freePort();
    const client = await launchApp(session, port);
    await focusPage(client);
    await evaluate(client, 'window.resizeTo(1440, 900)');
    await sleep(80);

    const blank = await evaluate(client, `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      return { pages: document.querySelectorAll('.page-frame').length, text: view.state.doc.textContent };
    })()`);
    assert.equal(blank.pages, 1, JSON.stringify(blank));
    assert.equal(blank.text, '', JSON.stringify(blank));

    await openHeaderFromMenu(client, session, 'Insert', '[data-item="insert-header-footer"]');
    await expectHeaderCaret(client, session, 'blank insert');
    await expectTypedIntoHeader(client, session, 'Q');
    await closeHeader(client, session);

    await openHeaderFromMenu(client, session, 'View', '[data-item="view-header-footer"]');
    await expectHeaderCaret(client, session, 'blank view');
    await expectTypedIntoHeader(client, session, 'Z');
    await closeHeader(client, session);

    await evaluate(client, `(() => {
      const editor = document.querySelector('[data-region="page-editor"]');
      editor.editorCommands.replaceText('First page of the letter');
      editor.editorCommands.runMenuCommand('insert-page-break');
      editor.editorCommands.insertText('Second page of the letter');
      return document.querySelectorAll('.page-frame').length;
    })()`);
    await sleep(120);
    const pages = await evaluate(client, `document.querySelectorAll('.page-frame').length`);
    assert.ok(pages >= 2, `expected two pages, saw ${pages}`);

    await openHeaderFromMenu(client, session, 'Insert', '[data-item="insert-header-footer"]');
    const onLaterPage = await expectHeaderCaret(client, session, 'multi-page insert');
    assert.ok(onLaterPage.page === '1' || onLaterPage.page === '2', JSON.stringify(onLaterPage));
    await expectTypedIntoHeader(client, session, 'J');
    await closeHeader(client, session);

    const first = await evaluate(client, `(() => {
      const paragraphs = [...document.querySelectorAll('[data-region="page-editor"] p')];
      const node = paragraphs.find((paragraph) => (paragraph.textContent || '').includes('First page'));
      if (!node) return null;
      node.scrollIntoView({ block: 'center' });
      const rect = node.getBoundingClientRect();
      return { x: Math.round(rect.left + Math.min(24, rect.width / 2)), y: Math.round(rect.top + rect.height / 2) };
    })()`);
    assert.ok(first, 'first page paragraph is missing');
    await click(client, first.x, first.y);
    await sleep(80);
    await openHeaderFromMenu(client, session, 'View', '[data-item="view-header-footer"]');
    const onFirstPage = await expectHeaderCaret(client, session, 'first page view');
    assert.equal(onFirstPage.page, '1', JSON.stringify(onFirstPage));
    await expectTypedIntoHeader(client, session, 'K');
  } finally {
    await finish();
  }
});

test('Insert and View header focus the band editor on a document that already has body text', { timeout: 120_000 }, async (t) => {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-header-existing-text-'));
  const session = { child: undefined, client: undefined, userDataDir };
  const finish = bindLaunchedApp(t, session);
  const markerInsert = '±';
  const markerView = '¶';
  try {
    const port = await freePort();
    const client = await launchApp(session, port);
    await evaluate(
      client,
      `document.querySelector('[data-region="page-editor"]').editorCommands.replaceText('Starting text for the letter.')`,
    );
    await sleep(80);
    const bodyPt = await evaluate(
      client,
      `(() => {
        const paragraph = document.querySelector('[data-region="page-editor"] p');
        if (!paragraph) return null;
        paragraph.scrollIntoView({ block: 'center' });
        const rect = paragraph.getBoundingClientRect();
        return { x: Math.round(rect.left + 16), y: Math.round(rect.top + rect.height / 2) };
      })()`,
    );
    assert.ok(bodyPt, 'body paragraph is missing');
    await click(client, bodyPt.x, bodyPt.y);
    await sleep(100);

    const before = await evaluate(client, SNAPSHOT);
    assert.equal(before.blocks.length, 1, JSON.stringify(before));
    assert.match(before.blocks[0]?.text || '', /Starting text/, JSON.stringify(before));

    await openHeaderFromMenu(client, session, 'Insert', '[data-item="insert-header-footer"]');
    await expectHeaderCaret(client, session, 'existing text insert');
    await expectTypedIntoHeader(client, session, markerInsert);
    const afterInsert = await evaluate(client, SNAPSHOT);
    assert.deepEqual(afterInsert.blocks, before.blocks, `insert must not add a body block ${JSON.stringify(afterInsert)}`);
    await closeHeader(client, session);

    await openHeaderFromMenu(client, session, 'View', '[data-item="view-header-footer"]');
    await expectHeaderCaret(client, session, 'existing text view');
    await expectTypedIntoHeader(client, session, markerView);
    const afterView = await evaluate(client, SNAPSHOT);
    assert.deepEqual(afterView.blocks, before.blocks, `view must not add a body block ${JSON.stringify(afterView)}`);
  } finally {
    await finish();
  }
});
