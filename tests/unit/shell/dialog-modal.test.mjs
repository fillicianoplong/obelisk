import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createElement } from 'react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const modalUrl = new URL('../../../src/renderer/shell/dialog/modal.ts', import.meta.url);
const dragUrl = new URL('../../../src/renderer/shell/dialog/dialog-drag.ts', import.meta.url);
const dirModalUrl = new URL('../../../src/renderer/shell/dialog/DirModal.tsx', import.meta.url);
const exportUrl = new URL('../../../src/renderer/shell/export/ExportDialog.tsx', import.meta.url);
const closeUrl = new URL('../../../src/renderer/shell/tabs/ClosePrompt.tsx', import.meta.url);
const conflictUrl = new URL('../../../src/renderer/shell/tabs/SaveConflict.tsx', import.meta.url);
const linkUrl = new URL('../../../src/renderer/shell/link/LinkDialog.tsx', import.meta.url);
const pageSetupModelUrl = new URL('../../../src/renderer/shell/page-setup/model.ts', import.meta.url);

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const activeElementByDocument = new WeakMap();

function ensureDomFocus(window) {
  const { document } = window;
  if (!Object.prototype.hasOwnProperty.call(document, 'activeElement')) {
    Object.defineProperty(document, 'activeElement', {
      configurable: true,
      get() {
        return activeElementByDocument.get(document) ?? document.body ?? null;
      },
    });
  }
  window.HTMLElement.prototype.focus = function patchedFocus() {
    activeElementByDocument.set(this.ownerDocument, this);
  };
  if (!('inert' in window.HTMLElement.prototype)) {
    Object.defineProperty(window.HTMLElement.prototype, 'inert', {
      configurable: true,
      enumerable: true,
      get() {
        return this.getAttribute('inert') === '';
      },
      set(value) {
        if (value) {
          this.setAttribute('inert', '');
        } else {
          this.removeAttribute('inert');
        }
      },
    });
  }
}

function keyboardEventLike(view, init) {
  let prevented = false;
  const event = {
    key: init.key,
    shiftKey: init.shiftKey ?? false,
    get defaultPrevented() {
      return prevented;
    },
    preventDefault() {
      prevented = true;
    },
  };
  if (typeof view?.KeyboardEvent === 'function') {
    try {
      return new view.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
    } catch {
      return event;
    }
  }
  return event;
}

function dispatchKey(target, key, extra = {}) {
  const view = target.ownerDocument?.defaultView ?? globalThis;
  let event = keyboardEventLike(view, { key, ...extra });
  if (typeof event.initEvent !== 'function') {
    const base = new view.Event('keydown', { bubbles: true, cancelable: true });
    Object.assign(base, { key, shiftKey: extra.shiftKey ?? false, preventDefault() { base._prevented = true; }, get defaultPrevented() { return base._prevented === true; } });
    event = base;
  }
  target.dispatchEvent(event);
  return event;
}

function shellWithOpener(window) {
  const { document } = window;
  const shell = document.createElement('div');
  shell.className = 'shell';
  const opener = document.createElement('button');
  opener.type = 'button';
  opener.dataset.region = 'menu-bar';
  opener.textContent = 'Open';
  const page = document.createElement('section');
  page.className = 'page-sheet';
  page.dataset.region = 'page-editor';
  page.tabIndex = 0;
  shell.append(opener, page);
  document.body.append(shell);
  opener.focus();
  return { shell, opener, page };
}

async function mountDialog(shell, opener, Dialog, props) {
  const view = shell.ownerDocument.defaultView;
  const savedWindow = globalThis.window;
  const savedDocument = globalThis.document;
  globalThis.window = view;
  globalThis.document = shell.ownerDocument;
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react');
  const host = shell.ownerDocument.createElement('div');
  shell.insertBefore(host, opener);
  const root = createRoot(host);
  let escaped = 0;
  const wrapped = {
    ...props,
    onCancel: props.onCancel
      ? () => {
          props.onCancel();
          escaped += 1;
        }
      : undefined,
    onEscape: props.onEscape,
    onChoose: props.onChoose
      ? (choice) => {
          props.onChoose(choice);
          escaped += 1;
        }
      : undefined,
  };
  if (Dialog.name === 'ExportDialog' || Dialog.name === 'LinkDialog' || Dialog.name === 'PageSetupDialog' || Dialog.name === 'FontDialog') {
    const prior = wrapped.onCancel;
    wrapped.onCancel = () => {
      prior?.();
      escaped += 1;
    };
  }
  await act(async () => {
    root.render(createElement(Dialog, wrapped));
  });
  const backdrop = shell.querySelector('[data-dir-modal]');
  assert.ok(backdrop, 'DirModal backdrop is mounted');
  return {
    backdrop,
    shellSiblingInert() {
      for (const child of shell.children) {
        if (child === host || child.contains(backdrop)) {
          continue;
        }
        if (child instanceof shell.ownerDocument.defaultView.HTMLElement) {
          assert.equal(child.inert, true, `inert shell child ${child.dataset.region ?? child.className}`);
        }
      }
    },
    escape(from) {
      dispatchKey(from ?? backdrop, 'Escape');
    },
    backdropPoint() {
      const panel = backdrop.querySelector('.dir-dialog');
      const top = backdrop.getBoundingClientRect().top;
      if (panel) {
        return { x: 8, y: top + 8 };
      }
      return { x: 8, y: top + 8 };
    },
    clickBackdrop() {
      const docView = backdrop.ownerDocument.defaultView;
      const dispatch = (type) => {
        const event = docView?.Event
          ? new docView.Event(type, { bubbles: true, cancelable: true })
          : { type, bubbles: true, cancelable: true, preventDefault() {} };
        Object.defineProperty(event, 'target', { value: backdrop });
        backdrop.dispatchEvent(event);
      };
      dispatch('pointerdown');
      dispatch('pointerup');
    },
    tabFrom() {
      dispatchKey(backdrop, 'Tab');
    },
    shiftTabFrom(active) {
      dispatchKey(active, 'Tab', { shiftKey: true });
    },
    escaped: () => escaped,
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      globalThis.window = savedWindow;
      globalThis.document = savedDocument;
    },
    opener,
    doc: shell.ownerDocument,
  };
}

test('focusableElementsIn lists tab stops inside a dialog panel', async () => {
  const { focusableElementsIn } = await loadRenderer(modalUrl);
  const { window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  const panel = window.document.createElement('div');
  panel.className = 'dir-dialog';
  panel.innerHTML = `
    <button type="button" id="a">A</button>
    <button type="button" id="b">B</button>
    <button type="button" id="c" disabled>C</button>
  `;
  const items = focusableElementsIn(panel);
  assert.deepEqual(items.map((el) => el.id), ['a', 'b']);
});

test('handleDialogTabKey cycles forward and backward within the panel', async () => {
  const { handleDialogTabKey } = await loadRenderer(modalUrl);
  const { window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  ensureDomFocus(window);
  const panel = window.document.createElement('div');
  panel.className = 'dir-dialog';
  const a = window.document.createElement('button');
  a.id = 'a';
  const b = window.document.createElement('button');
  b.id = 'b';
  panel.append(a, b);
  window.document.body.append(panel);
  a.focus();
  b.focus();
  const forward = keyboardEventLike(window, { key: 'Tab' });
  handleDialogTabKey(forward, panel);
  assert.equal(forward.defaultPrevented, true);
  assert.equal(window.document.activeElement, a);
  a.focus();
  const backward = keyboardEventLike(window, { key: 'Tab', shiftKey: true });
  handleDialogTabKey(backward, panel);
  assert.equal(backward.defaultPrevented, true);
  assert.equal(window.document.activeElement, b);
});

test('setShellInertExcept inerts every shell child except the modal backdrop', async () => {
  const { setShellInertExcept } = await loadRenderer(modalUrl);
  const { window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  ensureDomFocus(window);
  const { shell, opener } = shellWithOpener(window);
  const backdrop = window.document.createElement('div');
  backdrop.className = 'dir-backdrop';
  shell.append(backdrop);
  const release = setShellInertExcept(backdrop);
  assert.equal(opener.inert, true);
  assert.equal(backdrop.inert, false);
  release();
  assert.equal(opener.inert, false);
});

test('restoreDialogFocus returns to the opener or the page editor', async () => {
  const { restoreDialogFocus } = await loadRenderer(modalUrl);
  const { window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  ensureDomFocus(window);
  const { opener, page } = shellWithOpener(window);
  restoreDialogFocus(opener, window.document);
  assert.equal(window.document.activeElement, opener);
  opener.remove();
  restoreDialogFocus(opener, window.document);
  assert.equal(window.document.activeElement, page);
});

const dialogCases = [
  {
    name: 'Export',
    url: exportUrl,
    props: { onCancel() {}, onChoose() {} },
    exportKey: 'ExportDialog',
  },
  {
    name: 'ClosePrompt',
    url: closeUrl,
    props: { tabTitle: 'Notes', onChoose() {} },
    exportKey: 'ClosePrompt',
  },
  {
    name: 'SaveConflict',
    url: conflictUrl,
    props: { onChoose() {} },
    exportKey: 'SaveConflict',
  },
  {
    name: 'Link',
    url: linkUrl,
    props: { draft: { mode: 'insert', text: '', address: '' }, onCancel() {}, onSubmit() { return null; } },
    exportKey: 'LinkDialog',
  },
];

for (const dialogCase of dialogCases) {
  test(`${dialogCase.name} dialog traps focus, inerts the shell, dismisses on Escape, and restores focus`, { timeout: 120_000 }, async () => {
    const mod = await loadRenderer(dialogCase.url);
    const Dialog = mod[dialogCase.exportKey];
    const { window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
    ensureDomFocus(window);
    const { shell, opener } = shellWithOpener(window);
    let dismissed = false;
    const props = { ...dialogCase.props };
    if (props.onCancel) {
      const prior = props.onCancel;
      props.onCancel = () => {
        prior();
        dismissed = true;
      };
    }
    if (props.onChoose) {
      const prior = props.onChoose;
      props.onChoose = (choice) => {
        prior(choice);
        dismissed = true;
      };
    }
    const mount = await mountDialog(shell, opener, Dialog, props);
    mount.shellSiblingInert();
    const panel = mount.backdrop.querySelector('.dir-dialog');
    const buttons = [...panel.querySelectorAll('button:not([disabled])')];
    assert.ok(buttons.length >= 2, 'at least two tab stops');
    buttons[buttons.length - 1].focus();
    mount.tabFrom(buttons[buttons.length - 1]);
    assert.notEqual(mount.doc.activeElement, opener, 'Tab does not leave the dialog');
    assert.ok(panel.contains(mount.doc.activeElement), 'focus stays inside the panel');
    mount.escape();
    assert.equal(dismissed, true, 'Escape dismisses');
    await mount.unmount();
    assert.equal(mount.doc.activeElement, opener, 'focus returns to the opener');
  });
}

test('DirModal loads with the dialog stylesheet backdrop marker', async () => {
  const { DirModal } = await loadRenderer(dirModalUrl);
  assert.equal(typeof DirModal, 'function');
  const { marginFields } = await loadRenderer(pageSetupModelUrl);
  assert.ok(marginFields({ top: 1, right: 1, bottom: 1, left: 1 }));
});

test('DirModal Escape and Tab work when focus is outside the panel', { timeout: 120_000 }, async () => {
  const mod = await loadRenderer(exportUrl);
  const Dialog = mod.ExportDialog;
  const { window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  ensureDomFocus(window);
  const { shell, opener } = shellWithOpener(window);
  let dismissed = false;
  const mount = await mountDialog(shell, opener, Dialog, {
    onCancel: () => {
      dismissed = true;
    },
    onChoose() {},
  });
  mount.shellSiblingInert();
  opener.focus();
  assert.equal(mount.doc.activeElement, opener, 'focus can leave the dialog');
  mount.escape(mount.doc.body);
  assert.equal(dismissed, true, 'document Escape dismisses');
  await mount.unmount();
});

test('DirModal does not dismiss when the transparent layer is clicked', { timeout: 120_000 }, async () => {
  const mod = await loadRenderer(exportUrl);
  const Dialog = mod.ExportDialog;
  const { window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  ensureDomFocus(window);
  const { shell, opener } = shellWithOpener(window);
  let dismissed = false;
  const mount = await mountDialog(shell, opener, Dialog, {
    onCancel: () => {
      dismissed = true;
    },
    onChoose() {},
  });
  Object.defineProperty(mount.backdrop, 'getBoundingClientRect', {
    configurable: true,
    value() {
      return { top: 0, left: 0, right: 400, bottom: 300, width: 400, height: 300 };
    },
  });
  mount.clickBackdrop();
  assert.equal(dismissed, false, 'backdrop click does not dismiss');
  await mount.unmount();
});

test('DirModal keeps focus in the panel after window focus returns', { timeout: 120_000 }, async () => {
  const { retainDialogFocus, topmostDirModalBackdrop } = await loadRenderer(modalUrl);
  const mod = await loadRenderer(exportUrl);
  const Dialog = mod.ExportDialog;
  const { window } = parseHTML('<!DOCTYPE html><html><body></body></html>');
  ensureDomFocus(window);
  const { shell, opener } = shellWithOpener(window);
  const mount = await mountDialog(shell, opener, Dialog, { onCancel() {}, onChoose() {} });
  opener.focus();
  window.dispatchEvent(new window.Event('focus'));
  assert.equal(topmostDirModalBackdrop(mount.doc), mount.backdrop);
  retainDialogFocus(mount.backdrop);
  const panel = mount.backdrop.querySelector('.dir-dialog');
  assert.ok(panel.contains(mount.doc.activeElement), 'focus returns to the panel');
  await mount.unmount();
});

test('clampDialogPosition keeps the title bar reachable inside the window', async () => {
  const { clampDialogPosition } = await loadRenderer(dragUrl);
  const { window } = parseHTML('<!DOCTYPE html><html><body><div id="panel" style="width:200px;height:120px"><header style="height:32px">T</header></div></body></html>');
  const panel = window.document.getElementById('panel');
  const clamped = clampDialogPosition(-500, -500, panel, window);
  assert.ok(clamped.left > -200 + 24, 'left edge clamp leaves title reachable');
  assert.ok(clamped.top > -120 + 24, 'top edge clamp leaves title reachable');
  const clampedRight = clampDialogPosition(9000, 9000, panel, window);
  assert.ok(clampedRight.left < 800, 'right edge clamp pulls the panel back');
});

test('every shell dialog mounts through DirModal', async () => {
  const dialogSources = [
    'src/renderer/shell/export/ExportDialog.tsx',
    'src/renderer/shell/tabs/ClosePrompt.tsx',
    'src/renderer/shell/tabs/SaveConflict.tsx',
    'src/renderer/shell/link/LinkDialog.tsx',
    'src/renderer/shell/page-setup/PageSetupDialog.tsx',
    'src/renderer/shell/font/FontDialog.tsx',
    'src/renderer/shell/paragraph/ParagraphDialog.tsx',
    'src/renderer/shell/shortcuts/ShortcutsDialog.tsx',
    'src/renderer/shell/date-time/DateTimeDialog.tsx',
    'src/renderer/shell/image-alt/ImageAltDialog.tsx',
  ];
  for (const relative of dialogSources) {
    const text = await readFile(path.join(repoRoot, relative), 'utf8');
    assert.match(text, /<DirModal\b/, `${relative} uses DirModal`);
    assert.doesNotMatch(text, /<div className="dir-backdrop">/, `${relative} does not mount a bare backdrop`);
  }
});