import { FONT_HIGHLIGHT_COLORS, FONT_TEXT_COLORS } from '../../editor/font-dialog.js';
import { placeMenuInFront, restoreParkedMenu } from './place-floating-menu.js';

export { FONT_HIGHLIGHT_COLORS, FONT_TEXT_COLORS };

const PICKER_FLAG = 'colorPickerOpen';

/** True while the native colour dialog of a Custom swatch is up, so a toolbar tied to focus stays put. */
export function colorPickerOpen(doc: Document): boolean {
  return doc.documentElement.dataset[PICKER_FLAG] === '1';
}

/** Keep block toolbars up while this input's native colour dialog is open. */
export function trackNativeColorPicker(input: HTMLInputElement): void {
  const doc = input.ownerDocument;
  const win = doc.defaultView;
  const clear = (): void => {
    delete doc.documentElement.dataset[PICKER_FLAG];
    win?.removeEventListener('focus', onWindowFocus);
    doc.removeEventListener('pointerdown', onOtherPointer, true);
  };
  const onWindowFocus = (): void => {
    win?.setTimeout(clear, 200);
  };
  const onOtherPointer = (event: Event): void => {
    if (event.target !== input) {
      clear();
    }
  };
  const arm = (): void => {
    doc.documentElement.dataset[PICKER_FLAG] = '1';
    win?.addEventListener('focus', onWindowFocus);
    doc.addEventListener('pointerdown', onOtherPointer, true);
  };
  input.addEventListener('mousedown', arm);
  input.addEventListener('click', arm);
  input.addEventListener('focus', arm);
}

const COLOR_BAR_CLASS = 'bubble-color-bar';

function normalizeHex(color: string | null | undefined): string | null {
  if (typeof color !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(color)) {
    return null;
  }
  return color.toLowerCase();
}

function syncSwatchSelection(menu: HTMLElement, current: string | null): void {
  for (const swatch of menu.querySelectorAll<HTMLButtonElement>('.bubble-color-swatch')) {
    const picked = normalizeHex(swatch.title);
    const selected = picked !== null && current !== null && picked === current;
    swatch.setAttribute('aria-selected', selected ? 'true' : 'false');
    swatch.classList.toggle('is-selected', selected);
  }
}

export function setBubbleColorButtonValue(button: HTMLElement, color: string | null, fallback: string): void {
  const normalized = normalizeHex(color) ?? normalizeHex(fallback) ?? '#000000';
  if (button.dataset.currentColor === normalized && button.querySelector(`.${COLOR_BAR_CLASS}`) !== null) {
    return;
  }
  let bar = button.querySelector<HTMLElement>(`.${COLOR_BAR_CLASS}`);
  if (bar === null) {
    bar = button.ownerDocument.createElement('span');
    bar.className = COLOR_BAR_CLASS;
    bar.setAttribute('aria-hidden', 'true');
    button.append(bar);
  }
  bar.style.backgroundColor = normalized;
  button.dataset.currentColor = normalized;
  const menu = button.querySelector<HTMLElement>('.bubble-color-menu');
  if (menu !== null) {
    syncSwatchSelection(menu, normalized);
  }
}

export function attachColorSwatchMenu(
  button: HTMLButtonElement,
  colors: readonly string[],
  onPick: (color: string) => void,
  fallbackColor: string,
): void {
  const doc = button.ownerDocument;
  button.classList.add('bubble-color-btn');
  button.setAttribute('aria-haspopup', 'true');
  button.setAttribute('aria-expanded', 'false');
  setBubbleColorButtonValue(button, fallbackColor, fallbackColor);
  const menu = doc.createElement('div');
  menu.className = 'bubble-color-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', button.getAttribute('aria-label') ?? 'Colors');
  for (const color of colors) {
    const swatch = doc.createElement('button');
    swatch.type = 'button';
    swatch.className = 'bubble-color-swatch';
    swatch.style.backgroundColor = color;
    swatch.title = color;
    swatch.setAttribute('role', 'option');
    swatch.setAttribute('aria-selected', 'false');
    swatch.setAttribute('aria-label', color);
    swatch.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    swatch.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      setBubbleColorButtonValue(button, color, fallbackColor);
      onPick(color);
      close();
    });
    menu.append(swatch);
  }
  const custom = doc.createElement('label');
  custom.className = 'bubble-color-custom';
  const input = doc.createElement('input');
  input.type = 'color';
  input.className = 'bubble-color-input';
  input.value = colors[0] ?? '#000000';
  input.setAttribute('aria-label', 'Custom color');
  input.addEventListener('mousedown', (event) => {
    event.stopPropagation();
  });
  trackNativeColorPicker(input);
  input.addEventListener('input', () => {
    const picked = input.value.toLowerCase();
    setBubbleColorButtonValue(button, picked, fallbackColor);
    onPick(picked);
  });
  const caption = doc.createElement('span');
  caption.textContent = 'Custom';
  custom.append(input, caption);
  menu.append(custom);
  button.append(menu);

  const close = (): void => {
    if (menu.hidden && button.getAttribute('aria-expanded') !== 'true') {
      return;
    }
    button.setAttribute('aria-expanded', 'false');
    restoreParkedMenu(menu, button);
  };
  const open = (): void => {
    const current = normalizeHex(button.dataset.currentColor);
    syncSwatchSelection(menu, current);
    placeMenuInFront(menu, button);
    button.setAttribute('aria-expanded', 'true');
  };
  button.addEventListener('click', (event) => {
    const target = event.target;
    const closest = target !== null && typeof target === 'object' && 'closest' in target && typeof target.closest === 'function'
      ? target.closest('.bubble-color-menu')
      : null;
    if (closest !== null) {
      return;
    }
    event.stopPropagation();
    if (menu.hidden) {
      open();
    } else {
      close();
    }
  });
  const onPointerDown = (event: PointerEvent): void => {
    if (!button.isConnected) {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      return;
    }
    const target = event.target;
    if (!(target instanceof Node)) {
      return;
    }
    if (button.contains(target) || menu.contains(target)) {
      return;
    }
    close();
  };
  doc.addEventListener('pointerdown', onPointerDown, true);
}
