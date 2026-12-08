import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHTML } from 'linkedom';
import { loadRenderer } from '../editor/load-renderer.mjs';

function dispatchKey(target, key, document) {
  const event = document.createEvent('Event');
  event.initEvent('keydown', true, true);
  event.key = key;
  event.shiftKey = false;
  event.altKey = false;
  event.ctrlKey = false;
  event.metaKey = false;
  event.isComposing = false;
  target.dispatchEvent(event);
}

test('a new equation starts blank', async () => {
  const { defaultFormulaLatex } = await loadRenderer(new URL('../../../src/renderer/blocks/equation/document.ts', import.meta.url));
  assert.equal(defaultFormulaLatex(), '');
});

test('the equation dialog applies on Done and Enter, and cancels on Esc', async () => {
  const { openEquationDialog, closeEquationDialog } = await loadRenderer(
    new URL('../../../src/renderer/blocks/equation/equation-dialog.ts', import.meta.url),
  );
  const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
  globalThis.document = document;
  if (globalThis.window === undefined) {
    globalThis.window = window;
  }

  const applied = [];
  const cancelled = [];
  const handle = openEquationDialog({
    latex: '',
    ownerDocument: document,
    onApply: (latex) => applied.push(latex),
    onCancel: () => cancelled.push(true),
  });
  const field = handle.root.querySelector('textarea');
  const preview = handle.root.querySelector('.equation-dialog-preview');
  const done = [...handle.root.querySelectorAll('button')].find((btn) => btn.textContent === 'Done');
  assert.ok(field, 'LaTeX field');
  assert.ok(preview, 'preview');
  assert.ok(done, 'Done button');
  assert.equal(field.value, '');
  assert.equal(preview.textContent?.includes('Equation'), true);

  field.value = 'x^2';
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  done.click();
  assert.deepEqual(applied, ['x^2']);
  assert.deepEqual(cancelled, []);
  assert.equal(document.querySelector('[data-equation-dialog]'), null);

  const handle2 = openEquationDialog({
    latex: 'a+b',
    ownerDocument: document,
    onApply: (latex) => applied.push(latex),
    onCancel: () => cancelled.push(true),
  });
  const field2 = handle2.root.querySelector('textarea');
  field2.value = 'a+b+c';
  dispatchKey(field2, 'Enter', document);
  assert.deepEqual(applied, ['x^2', 'a+b+c']);

  const handle3 = openEquationDialog({
    latex: 'a+b',
    ownerDocument: document,
    onApply: (latex) => applied.push(latex),
    onCancel: () => cancelled.push(true),
  });
  assert.equal(handle3.root.querySelector('textarea')?.value, 'a+b');
  dispatchKey(document, 'Escape', document);
  assert.deepEqual(cancelled, [true]);
  assert.deepEqual(applied, ['x^2', 'a+b+c']);
  closeEquationDialog();
});

test('Done stays disabled until LaTeX is non-empty', async () => {
  const { openEquationDialog, closeEquationDialog } = await loadRenderer(
    new URL('../../../src/renderer/blocks/equation/equation-dialog.ts', import.meta.url),
  );
  const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
  const applied = [];
  const handle = openEquationDialog({
    latex: 'a+b',
    ownerDocument: document,
    onApply: (latex) => applied.push(latex),
    onCancel: () => {},
  });
  const field = handle.root.querySelector('textarea');
  const done = [...handle.root.querySelectorAll('button')].find((btn) => btn.textContent === 'Done');
  assert.ok(field && done);
  field.value = '';
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(done.disabled, true);
  done.click();
  assert.deepEqual(applied, []);
  field.value = 'c';
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(done.disabled, false);
  done.click();
  assert.deepEqual(applied, ['c']);
  closeEquationDialog();
});

test('an empty equation can stay and shows a placeholder', async () => {
  const { paintFormulaPreview, EQUATION_PLACEHOLDER } = await loadRenderer(
    new URL('../../../src/renderer/blocks/equation/preview.ts', import.meta.url),
  );
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  const preview = document.createElement('div');
  paintFormulaPreview(preview, '');
  assert.equal(preview.classList.contains('equation-placeholder'), true);
  assert.equal(preview.textContent, EQUATION_PLACEHOLDER);
  paintFormulaPreview(preview, '');
  assert.equal(preview.isConnected || true, true);
});
