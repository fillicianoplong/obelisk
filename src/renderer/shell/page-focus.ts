// Chromium matches :focus-visible when a contenteditable is clicked.
// The page ring follows the input that moved focus, so a click leaves the caret as the indicator.

type InputModality = 'keyboard' | 'pointer' | 'command';

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta']);

let modality: InputModality = 'pointer';
let listening = false;

function elementFromTarget(target: EventTarget | null): Element | null {
  if (target instanceof Element) {
    return target;
  }
  if (target instanceof Node) {
    return target.parentElement;
  }
  return null;
}

function onKeyDown(event: KeyboardEvent): void {
  if (MODIFIER_KEYS.has(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) {
    return;
  }
  if (event.key === 'Tab' || event.key === 'F6' || event.key === 'Enter') {
    modality = 'keyboard';
  }
  if (event.key === 'Escape') {
    const target = elementFromTarget(event.target);
    if (target?.closest('[data-region="context-menu"]') === null) {
      modality = 'keyboard';
    }
  }
}

function onPointing(event: Event): void {
  modality = 'pointer';
  const page = elementFromTarget(event.target)?.closest('.page-sheet');
  if (page instanceof HTMLElement) {
    page.removeAttribute('data-focus-source');
  }
}

function installPageFocusModality(view: Window): void {
  if (listening) {
    return;
  }
  listening = true;
  view.addEventListener('keydown', onKeyDown, true);
  view.addEventListener('pointerdown', onPointing, true);
  view.addEventListener('mousedown', onPointing, true);
}

export function pageFocusIsKeyboard(): boolean {
  return modality === 'keyboard';
}

export function pageFocusRestoresCaret(): boolean {
  return modality === 'keyboard' || modality === 'command';
}

/** Open and Save return focus to the page without the keyboard ring. */
export function suppressPageFocusRing(): void {
  modality = 'command';
  const pages = document.querySelectorAll<HTMLElement>('.page-sheet');
  for (const page of pages) {
    page.removeAttribute('data-focus-source');
  }
}

/** After closing a transient overlay, return focus without the keyboard page ring. */
export function resetPageFocusToPointer(page: HTMLElement): void {
  modality = 'pointer';
  page.removeAttribute('data-focus-source');
}

export function applyPageFocusSource(page: HTMLElement): void {
  const focused = page.ownerDocument.activeElement === page || page.matches(':focus');
  if (modality === 'keyboard' && focused) {
    page.setAttribute('data-focus-source', 'keyboard');
  } else {
    page.removeAttribute('data-focus-source');
  }
}

// focus() does not fire a focus event when the page is already focused.
// Escape and F6 still moved here from the keyboard, so record that source.
export function commitPageKeyboardFocus(page: HTMLElement): void {
  if (!page.isConnected) {
    return;
  }
  const header = page.ownerDocument.querySelector<HTMLElement>('[data-header-editor="true"]');
  if (header !== null && page.ownerDocument.querySelector('[data-band-editing="true"]') !== null) {
    if (page.ownerDocument.activeElement !== header && !header.contains(page.ownerDocument.activeElement)) {
      header.focus({ preventScroll: true });
    }
    return;
  }
  if (page.ownerDocument.activeElement !== page) {
    page.focus({ preventScroll: true });
  }
  if (modality === 'keyboard' && page.ownerDocument.activeElement === page) {
    page.setAttribute('data-focus-source', 'keyboard');
  }
}

export function bindPageFocus(page: HTMLElement): () => void {
  const view = page.ownerDocument.defaultView;
  if (view !== null) {
    installPageFocusModality(view);
  }
  const onFocus = () => {
    applyPageFocusSource(page);
  };
  const onBlur = () => {
    page.removeAttribute('data-focus-source');
  };
  page.addEventListener('focus', onFocus);
  page.addEventListener('blur', onBlur);
  return () => {
    page.removeEventListener('focus', onFocus);
    page.removeEventListener('blur', onBlur);
  };
}
