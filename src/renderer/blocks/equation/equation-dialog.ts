import {
  handleDialogTabKey,
  rememberActiveElement,
  restoreDialogFocus,
  retainDialogFocus,
  setShellInertExcept,
} from '../../shell/dialog/modal.js';
import { installDialogDrag } from '../../shell/dialog/dialog-drag.js';
import { paintFormulaPreview } from './preview.js';
import { createLucideIcon } from '../bubble/lucide.js';

export interface EquationDialogOptions {
  latex: string;
  ownerDocument?: Document;
  onApply: (latex: string) => void;
  onCancel: () => void;
}

export interface EquationDialogHandle {
  root: HTMLElement;
  close: () => void;
}

let openHandle: EquationDialogHandle | null = null;

export function closeEquationDialog(): void {
  openHandle?.close();
}

export function openEquationDialog(options: EquationDialogOptions): EquationDialogHandle {
  closeEquationDialog();
  const doc = options.ownerDocument ?? document;
  const prior = rememberActiveElement(doc);
  const backdrop = doc.createElement('div');
  backdrop.className = 'dir-layer dir-backdrop';
  backdrop.setAttribute('data-dir-modal', '');
  backdrop.setAttribute('data-equation-dialog', '');

  const panel = doc.createElement('form');
  panel.className = 'dir-dialog dir-dialog--form dir-form-stack equation-dialog';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  const titleId = 'equation-dialog-title';
  const fieldId = 'equation-dialog-source';
  panel.setAttribute('aria-labelledby', titleId);

  const header = doc.createElement('div');
  header.className = 'dir-header';
  const headerMain = doc.createElement('div');
  headerMain.className = 'dir-header-main';
  const title = doc.createElement('h2');
  title.id = titleId;
  title.className = 'dir-title';
  title.textContent = 'Equation';
  headerMain.append(title);
  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'dir-close';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.append(createLucideIcon('X', doc));
  header.append(headerMain, closeBtn);

  const label = doc.createElement('label');
  label.className = 'dir-col-label';
  label.htmlFor = fieldId;
  label.textContent = 'LaTeX';

  const field = doc.createElement('textarea');
  field.id = fieldId;
  field.className = 'dir-input dir-input--boxed equation-dialog-source';
  field.setAttribute('aria-label', 'LaTeX source');
  field.spellcheck = false;
  field.value = options.latex;
  field.rows = 4;

  const preview = doc.createElement('div');
  preview.className = 'equation-dialog-preview equation-preview';
  preview.setAttribute('aria-live', 'polite');
  paintFormulaPreview(preview, options.latex);

  const footer = doc.createElement('div');
  footer.className = 'dir-footer dir-footer--end';
  const actions = doc.createElement('div');
  actions.className = 'dir-actions';
  const cancelBtn = doc.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'dir-btn';
  cancelBtn.textContent = 'Cancel';
  const doneBtn = doc.createElement('button');
  doneBtn.type = 'submit';
  doneBtn.className = 'dir-btn dir-btn--primary';
  doneBtn.textContent = 'Done';
  actions.append(cancelBtn, doneBtn);
  footer.append(actions);

  panel.append(header, label, field, preview, footer);
  backdrop.append(panel);

  const host = doc.body ?? doc.documentElement;
  host.append(backdrop);

  let closed = false;
  const releaseInert = setShellInertExcept(backdrop);
  let releaseDrag: () => void = () => {};
  try {
    releaseDrag = installDialogDrag(backdrop);
  } catch {
    releaseDrag = () => {};
  }

  function close(): void {
    if (closed) {
      return;
    }
    closed = true;
    if (openHandle === handle) {
      openHandle = null;
    }
    doc.removeEventListener('keydown', onDocumentKeyDown, true);
    backdrop.remove();
    releaseDrag();
    releaseInert();
    restoreDialogFocus(prior, doc);
  }

  function syncDoneEnabled(): void {
    doneBtn.disabled = field.value.trim().length === 0;
  }

  function apply(): void {
    const latex = field.value.trim();
    if (latex.length === 0) {
      return;
    }
    close();
    options.onApply(latex);
  }

  function cancel(): void {
    close();
    options.onCancel();
  }

  field.addEventListener('input', () => {
    paintFormulaPreview(preview, field.value);
    syncDoneEnabled();
  });
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      if (!doneBtn.disabled) {
        apply();
      }
    }
  });
  syncDoneEnabled();
  closeBtn.addEventListener('click', () => cancel());
  cancelBtn.addEventListener('click', () => cancel());
  doneBtn.addEventListener('click', (event) => {
    event.preventDefault();
    apply();
  });
  panel.addEventListener('submit', (event) => {
    event.preventDefault();
    apply();
  });
  doc.addEventListener('keydown', onDocumentKeyDown, true);

  function onDocumentKeyDown(event: KeyboardEvent): void {
    if (closed || !backdrop.isConnected) {
      doc.removeEventListener('keydown', onDocumentKeyDown, true);
      return;
    }
    if (event.key === 'Escape') {
      if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      cancel();
      return;
    }
    if (event.key === 'Tab') {
      handleDialogTabKey(event, panel);
    }
  }

  queueMicrotask(() => {
    if (closed) {
      return;
    }
    retainDialogFocus(backdrop, { takeFromBody: true });
    if (typeof field.focus === 'function') {
      field.focus();
    }
    if (typeof field.setSelectionRange === 'function') {
      field.setSelectionRange(field.value.length, field.value.length);
    }
  });

  const handle: EquationDialogHandle = { root: backdrop, close };
  openHandle = handle;
  return handle;
}
