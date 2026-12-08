import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { landscapeSamplePng } from '../../../scripts/make-hostile-fixtures/images.mjs';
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
  focusPage,
} from '../electron-launch.mjs';
import { focusEditorSurface, typeText } from './cdp-editor.mjs';

const READY = `(() => {
  const editor = document.querySelector('[data-region="page-editor"]');
  if (!editor || editor.getAttribute('contenteditable') !== 'true') {
    return null;
  }
  return document.documentElement.dataset.shellCommands === 'ready' ? true : null;
})()`;

const CONTEXT_SNAPSHOT = `(() => {
  const host = document.querySelector('[data-region="context-menu"]');
  if (!host) {
    return { open: false };
  }
  const labels = [...host.querySelectorAll('.menu-panel--root .menu-item .menu-label')].map((n) => n.textContent?.trim());
  return {
    open: true,
    kind: host.getAttribute('data-context-kind'),
    labels,
  };
})()`;

const DOCKED_TOOLBAR = `((want) => {
  const row = document.querySelector('[data-global-toolbar-row]');
  const bubble = row && [...row.querySelectorAll('.bubble')].find((node) => {
    const style = getComputedStyle(node);
    return style.display !== 'none' && node.getBoundingClientRect().width > 0
      && (!want || node.getAttribute('aria-label') === want);
  });
  if (!bubble) {
    return { ok: false, labels: [], aria: null };
  }
  const labels = [...bubble.querySelectorAll('button, select')].map((el) => el.getAttribute('aria-label') || '');
  return { ok: true, aria: bubble.getAttribute('aria-label'), labels };
})`;

async function launchSession(t, env = {}) {
  const userDataDir = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-owner-'));
  const session = { child: undefined, client: undefined, userDataDir };
  bindLaunchedApp(t, session);
  const port = await freePort();
  session.child = await launchWithSandboxFallback({
    binary: electronBinary(),
    args: ['.', `--remote-debugging-port=${port}`, `--user-data-dir=${userDataDir}`],
    env,
    ready(running) {
      return waitFor(running, async () => {
        const page = (await debuggerTargets(port)).find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
        if (!page) {
          return null;
        }
        session.client = openCdp(page.webSocketDebuggerUrl);
        return (await evaluate(session.client, READY)) ? true : null;
      }, 25_000);
    },
  });
  await sleep(300);
  return session.client;
}

async function clickAt(client, point) {
  await focusPage(client);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await client.send('Input.dispatchMouseEvent', {
      type,
      x: point.x,
      y: point.y,
      button: 'left',
      clickCount: 1,
    });
  }
  await sleep(400);
}

async function rightClickAt(client, point) {
  await focusPage(client);
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'right',
    clickCount: 1,
  });
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'right',
    clickCount: 1,
  });
  await sleep(400);
}

async function waitForContext(client, predicate) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const snap = await evaluate(client, CONTEXT_SNAPSHOT);
    if (snap.open && predicate(snap)) {
      return snap;
    }
    await sleep(120);
  }
  return evaluate(client, CONTEXT_SNAPSHOT);
}

async function insertImage(client) {
  await evaluate(client, `(() => {
    const editor = document.querySelector('[data-region="page-editor"]');
    editor.focus();
    editor.editorCommands.runMenuCommand('insert-image');
    return true;
  })()`);
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    const ready = await evaluate(client, `(() => {
      const view = document.querySelector('[data-region="page-editor"]').editorView;
      let ok = false;
      view.state.doc.forEach((node) => {
        if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
          try {
            ok = typeof JSON.parse(node.attrs.payload).sha256 === 'string';
          } catch {
            ok = false;
          }
        }
      });
      return ok;
    })()`);
    if (ready) {
      break;
    }
    await sleep(200);
  }
}

test('OBL-307: right-click on an image opens the image context menu, not the text menu', { timeout: 120_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-img-rc-'));
  const pngPath = path.join(work, 'sample.png');
  await writeFile(pngPath, landscapeSamplePng(200, 120));
  const client = await launchSession(t, { OBELISK_IMAGE_PICK_PATH: pngPath });
  await insertImage(client);
  const point = await evaluate(client, `(() => {
    const img = document.querySelector('.image-block-img');
  if (!img) return null;
    const r = img.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  assert.ok(point);
  await rightClickAt(client, point);
  const menu = await waitForContext(client, (snap) => snap.kind === 'image');
  assert.equal(menu.kind, 'image');
  assert.ok(menu.labels.includes('Alt text…') || menu.labels.includes('Rotate left'), menu.labels.join(','));
  assert.equal(menu.labels.includes('Clear formatting'), false);
  assert.equal(menu.labels.includes('Link…'), false);
});

test('OBL-306: Replace image swaps the picture bytes', { timeout: 120_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-replace-'));
  const pngA = path.join(work, 'a.png');
  const pngB = path.join(work, 'b.png');
  await writeFile(pngA, landscapeSamplePng(120, 80));
  await writeFile(pngB, landscapeSamplePng(200, 140));
  const client = await launchSession(t, { OBELISK_IMAGE_PICK_PATHS: `${pngA}|${pngB}` });
  await insertImage(client, pngA);
  const before = await evaluate(client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    let sha = null;
    view.state.doc.forEach((node) => {
      if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
        try {
          sha = JSON.parse(node.attrs.payload).sha256;
        } catch {
          sha = null;
        }
      }
    });
    return sha;
  })()`);
  await evaluate(client, `(() => {
    const row = document.querySelector('[data-global-toolbar-row]');
    const btn = row && [...row.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Replace image');
    btn?.click();
    return true;
  })()`);
  await sleep(800);
  const after = await evaluate(client, `(() => {
    const view = document.querySelector('[data-region="page-editor"]').editorView;
    let sha = null;
    view.state.doc.forEach((node) => {
      if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
        try {
          sha = JSON.parse(node.attrs.payload).sha256;
        } catch {
          sha = null;
        }
      }
    });
    return sha;
  })()`);
  assert.ok(before);
  assert.ok(after);
  assert.notEqual(before, after);
});

test('OBL-306: selected image toolbar shows image tools only and Replace image is present', { timeout: 120_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-img-bar-'));
  const pngPath = path.join(work, 'sample.png');
  await writeFile(pngPath, landscapeSamplePng(200, 120));
  const client = await launchSession(t, { OBELISK_IMAGE_PICK_PATH: pngPath });
  await insertImage(client);
  const point = await evaluate(client, `(() => {
    const img = document.querySelector('.image-block-img');
    if (!img) return null;
    const r = img.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  await clickAt(client, point);
  const bar = await evaluate(client, `${DOCKED_TOOLBAR}('Image')`);
  assert.equal(bar.ok, true);
  assert.equal(bar.labels.includes('Font'), false);
  assert.equal(bar.labels.includes('Bold'), false);
  assert.ok(bar.labels.includes('Replace image'));
  assert.ok(bar.labels.includes('Rotate left'));
});

test('OBL-88: drawing pad focus shows pen tools without text formatting tools', { timeout: 120_000 }, async (t) => {
  const client = await launchSession(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-drawing')`);
  await sleep(800);
  const point = await evaluate(client, `(() => {
    const canvas = document.querySelector('.drawing-block canvas, .drawing-block .drawing-surface');
    if (!canvas) return null;
    const r = canvas.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  assert.ok(point);
  await clickAt(client, point);
  const bar = await evaluate(client, `${DOCKED_TOOLBAR}('Drawing tools')`);
  assert.equal(bar.ok, true);
  assert.ok(bar.labels.includes('Pen'));
  assert.equal(bar.labels.includes('Bold'), false);
  assert.equal(bar.labels.includes('Font'), false);
});

test('OBL-288/268: new diagram shows shape tools and an empty canvas, not a Mermaid preview', { timeout: 120_000 }, async (t) => {
  const client = await launchSession(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-diagram')`);
  await sleep(1200);
  const point = await evaluate(client, `(() => {
    const surface = document.querySelector('.diagram-surface');
    if (!surface) return null;
    const r = surface.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  assert.ok(point);
  await clickAt(client, point);
  const bar = await evaluate(client, `${DOCKED_TOOLBAR}('Diagram')`);
  assert.equal(bar.ok, true);
  assert.ok(bar.labels.includes('Rectangle'));
  assert.equal(bar.labels.includes('Code'), false);
  const canvas = await evaluate(client, `(() => {
    const block = document.querySelector('[data-diagram-editor="shapes"]');
    const placeholder = document.querySelector('.diagram-placeholder');
    const preview = document.querySelector('.diagram-preview');
    return {
      shapeEditor: block !== null,
      placeholderVisible: placeholder ? !placeholder.hidden : false,
      mermaidPreview: preview !== null && !preview.hidden,
    };
  })()`);
  assert.equal(canvas.shapeEditor, true);
  assert.equal(canvas.mermaidPreview, false);
});

test('OBL-343: selected signature shows signature tools, not code tools', { timeout: 120_000 }, async (t) => {
  const client = await launchSession(t);
  const bytes = [...landscapeSamplePng(32, 16)];
  await evaluate(client, `(async () => {
    const editor = document.querySelector('[data-region="page-editor"]');
    return editor.editorCommands.insertSignaturePng(new Uint8Array(${JSON.stringify(bytes)}));
  })()`);
  await sleep(500);
  const point = await evaluate(client, `(() => {
    const block = document.querySelector('.signature-block');
    if (!block) return null;
    const r = block.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  assert.ok(point);
  await clickAt(client, point);
  const bar = await evaluate(client, `${DOCKED_TOOLBAR}('Signature')`);
  assert.equal(bar.ok, true);
  assert.ok(bar.labels.includes('Redraw signature'));
  assert.ok(bar.labels.includes('Saved signatures'));
  assert.equal(bar.labels.includes('Language'), false);
});

const EQUATION_LATEX = `(() => {
  const view = document.querySelector('[data-region="page-editor"]').editorView;
  let latex = null;
  view.state.doc.forEach((node) => {
    if (node.type.name === 'structured_block' && node.attrs.blockType === 'formula') {
      try {
        latex = JSON.parse(node.attrs.payload).latex;
      } catch {
        latex = null;
      }
    }
  });
  return latex;
})()`;

const DIALOG_STATE = `(() => {
  const host = document.querySelector('[data-equation-dialog]');
  const field = host?.querySelector('textarea');
  const done = host && [...host.querySelectorAll('button')].find((btn) => btn.textContent?.trim() === 'Done');
  return {
    open: host !== null,
    fieldValue: field instanceof HTMLTextAreaElement ? field.value : null,
    doneDisabled: done instanceof HTMLButtonElement ? done.disabled : null,
  };
})()`;

async function confirmEquationDialog(client, latex) {
  await evaluate(client, `(() => {
    const field = document.querySelector('[data-equation-dialog] textarea');
    if (!(field instanceof HTMLTextAreaElement)) return false;
    field.value = ${JSON.stringify(latex)};
    field.dispatchEvent(new Event('input', { bubbles: true }));
    const done = [...document.querySelectorAll('[data-equation-dialog] button')].find((btn) => btn.textContent?.trim() === 'Done');
    if (!(done instanceof HTMLButtonElement) || done.disabled) return false;
    done.click();
    return true;
  })()`);
  await sleep(300);
}

async function pressKey(client, key, code, virtualKey) {
  await focusPage(client);
  await client.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: virtualKey });
  await client.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtualKey });
  await sleep(200);
}

test('OBL-64: clearing the modal field leaves the dialog open and does not change the document', { timeout: 120_000 }, async (t) => {
  const client = await launchSession(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-equation')`);
  await sleep(400);
  await confirmEquationDialog(client, 'E=mc^2');
  await evaluate(client, `(() => {
    const block = document.querySelector('.equation-block');
    block?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    return true;
  })()`);
  await sleep(300);
  const before = await evaluate(client, EQUATION_LATEX);
  assert.equal(before, 'E=mc^2');
  await evaluate(client, `(() => {
    const field = document.querySelector('[data-equation-dialog] textarea');
    if (!(field instanceof HTMLTextAreaElement)) return false;
    field.value = '';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  const dialog = await evaluate(client, DIALOG_STATE);
  assert.equal(dialog.open, true);
  assert.equal(dialog.fieldValue, '');
  assert.equal(dialog.doneDisabled, true);
  const after = await evaluate(client, EQUATION_LATEX);
  assert.equal(after, 'E=mc^2');
});

test('OBL-64: cancel in the equation modal keeps the previous LaTeX', { timeout: 120_000 }, async (t) => {
  const client = await launchSession(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-equation')`);
  await sleep(400);
  await confirmEquationDialog(client, 'a+b');
  await evaluate(client, `(() => {
    document.querySelector('.equation-block')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    return true;
  })()`);
  await sleep(300);
  await evaluate(client, `(() => {
    const field = document.querySelector('[data-equation-dialog] textarea');
    if (!(field instanceof HTMLTextAreaElement)) return false;
    field.value = 'changed';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await evaluate(client, `(() => {
    const cancel = [...document.querySelectorAll('[data-equation-dialog] button')].find((btn) => btn.textContent?.trim() === 'Cancel');
    cancel?.click();
    return true;
  })()`);
  await sleep(200);
  const open = await evaluate(client, `document.querySelector('[data-equation-dialog]') === null`);
  assert.equal(open, true);
  const latex = await evaluate(client, EQUATION_LATEX);
  assert.equal(latex, 'a+b');
});

test('OBL-64: Delete removes a selected equation block', { timeout: 120_000 }, async (t) => {
  const client = await launchSession(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-equation')`);
  await sleep(400);
  await confirmEquationDialog(client, 'x^2');
  await evaluate(client, `(() => {
    const index = document.querySelector('[data-region="page-editor"]').editorCommands.blockSnapshot()
      .findIndex((b) => b.type === 'formula');
    document.querySelector('[data-region="page-editor"]').editorCommands.selectBlockAtIndex(index);
    return index;
  })()`);
  await sleep(200);
  await pressKey(client, 'Delete', 'Delete', 46);
  const count = await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.blockSnapshot()
    .filter((b) => b.type === 'formula').length`);
  assert.equal(count, 0);
});

test('OBL-64: Backspace removes a selected equation block', { timeout: 120_000 }, async (t) => {
  const client = await launchSession(t);
  await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.runMenuCommand('insert-equation')`);
  await sleep(400);
  await confirmEquationDialog(client, 'y^2');
  await evaluate(client, `(() => {
    const index = document.querySelector('[data-region="page-editor"]').editorCommands.blockSnapshot()
      .findIndex((b) => b.type === 'formula');
    document.querySelector('[data-region="page-editor"]').editorCommands.selectBlockAtIndex(index);
    return index;
  })()`);
  await sleep(200);
  await pressKey(client, 'Backspace', 'Backspace', 8);
  const count = await evaluate(client, `document.querySelector('[data-region="page-editor"]').editorCommands.blockSnapshot()
    .filter((b) => b.type === 'formula').length`);
  assert.equal(count, 0);
});

test('OBL-63: rotated image selection frame wraps the visible picture', { timeout: 120_000 }, async (t) => {
  const work = await mkdtemp(path.join(tmpdir(), 'obelisk-jira-rotate-'));
  const pngPath = path.join(work, 'sample.png');
  await writeFile(pngPath, landscapeSamplePng(240, 160));
  const client = await launchSession(t, { OBELISK_IMAGE_PICK_PATH: pngPath });
  await insertImage(client);
  const imgPoint = await evaluate(client, `(() => {
    const img = document.querySelector('.image-block-img');
    if (!img) return null;
    const r = img.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  await clickAt(client, imgPoint);
  await evaluate(client, `(() => {
    const row = document.querySelector('[data-global-toolbar-row]');
    const btn = row && [...row.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Rotate right');
    btn?.click();
    return true;
  })()`);
  await sleep(300);
  await clickAt(client, imgPoint);
  const fit = await evaluate(client, `(() => {
    const frame = document.querySelector('.image-block-frame');
    const img = document.querySelector('.image-block-img');
    if (!frame || !img) return { ok: false };
    const f = frame.getBoundingClientRect();
    const i = img.getBoundingClientRect();
    const contains = f.left <= i.left + 1 && f.right >= i.right - 1 && f.top <= i.top + 1 && f.bottom >= i.bottom - 1;
    return { ok: contains, frame: [f.width, f.height], img: [i.width, i.height] };
  })()`);
  assert.equal(fit.ok, true, JSON.stringify(fit));
});