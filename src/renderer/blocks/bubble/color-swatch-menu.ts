import { FONT_HIGHLIGHT_COLORS, FONT_TEXT_COLORS } from '../../editor/font-dialog.js';
import { placeMenuInFront, restoreParkedMenu } from './place-floating-menu.js';

export { FONT_HIGHLIGHT_COLORS, FONT_TEXT_COLORS };

export function attachColorSwatchMenu(
  button: HTMLButtonElement,
  colors: readonly string[],
  onPick: (color: string) => void,
): void {
  const doc = button.ownerDocument;
  button.classList.add('bubble-color-btn');
  button.setAttribute('aria-haspopup', 'true');
  button.setAttribute('aria-expanded', 'false');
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
    swatch.setAttribute('aria-label', color);
    swatch.addEventListener('mousedown', (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    swatch.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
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
  input.addEventListener('input', () => {
    onPick(input.value.toLowerCase());
  });
  const caption = doc.createElement('span');
  caption.textContent = 'Custom';
  custom.append(input, caption);
  menu.append(custom);
  button.append(menu);

  const close = (): void => {
    button.setAttribute('aria-expanded', 'false');
    restoreParkedMenu(menu, button);
  };
  const open = (): void => {
    placeMenuInFront(menu, button);
    button.setAttribute('aria-expanded', 'true');
  };
  button.addEventListener('click', (event) => {
    const target = event.target;
    if (target instanceof Element && target.closest('.bubble-color-menu') !== null) {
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
