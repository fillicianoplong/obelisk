import type { EditorState } from 'prosemirror-state';
import { spacingToolbarSnapshot } from '../../editor/paragraph-format-commands.js';
import { lineSpacingFieldsFromMenuId } from '../../editor/format/reference.js';
import { bubbleButton } from './bubble-toolbar.js';
import { createLucideIcon } from './lucide.js';
import { placeMenuInFront, restoreParkedMenu } from './place-floating-menu.js';

const LINE_SPACING_ROWS = [
  { menu: 'format-line-single', label: '1.0' },
  { menu: 'format-line-115', label: '1.15' },
  { menu: 'format-line-150', label: '1.5' },
  { menu: 'format-line-double', label: '2.0' },
  { menu: 'format-line-250', label: '2.5' },
  { menu: 'format-line-300', label: '3.0' },
] as const;

export interface LineSpacingMenuOptions {
  ownerDocument: Document;
  run: (menuId: string) => void;
  onMoreOptions: () => void;
  getState?: () => EditorState | null;
}

function documentSpacingSource(doc: Document): { defaultLineSpacing?: string } {
  const sheet = doc.querySelector('.page-sheet, .pageless-sheet');
  const value = sheet?.getAttribute('data-default-line-spacing');
  return typeof value === 'string' && value.length > 0 ? { defaultLineSpacing: value } : {};
}

function syncMenuLabels(menu: HTMLElement, state: EditorState | null, doc: Document): void {
  const snapshot = state === null
    ? {
        lineSpacingMenuId: null,
        allSameLineSpacing: false,
        showAddSpaceBefore: true,
        showAddSpaceAfter: true,
      }
    : spacingToolbarSnapshot(state, documentSpacingSource(doc));
  for (const row of menu.querySelectorAll<HTMLButtonElement>('[data-line-spacing-menu]')) {
    const selected = snapshot.allSameLineSpacing
      && snapshot.lineSpacingMenuId !== null
      && row.dataset.lineSpacingMenu === snapshot.lineSpacingMenuId;
    const checked = selected ? 'true' : 'false';
    if (row.getAttribute('aria-checked') !== checked) {
      row.setAttribute('aria-checked', checked);
    }
    row.classList.toggle('is-selected', selected);
  }
  const before = menu.querySelector<HTMLButtonElement>('[data-space-toggle="before"]');
  if (before !== null) {
    const beforeLabel = snapshot.showAddSpaceBefore
      ? 'Add space before paragraph'
      : 'Remove space before paragraph';
    if (before.textContent !== beforeLabel) {
      before.textContent = beforeLabel;
    }
  }
  const after = menu.querySelector<HTMLButtonElement>('[data-space-toggle="after"]');
  if (after !== null) {
    const afterLabel = snapshot.showAddSpaceAfter
      ? 'Add space after paragraph'
      : 'Remove space after paragraph';
    if (after.textContent !== afterLabel) {
      after.textContent = afterLabel;
    }
  }
}

export function createLineSpacingTool(options: LineSpacingMenuOptions): HTMLElement {
  const doc = options.ownerDocument;
  const button = bubbleButton(doc, {
    label: 'Line and paragraph spacing',
    icon: 'AlignVerticalSpaceAround',
    title: 'Line and paragraph spacing',
  });
  button.classList.add('bubble-line-spacing-btn');
  const host = doc.createElement('span');
  host.className = 'overflow-host bubble-line-spacing-host';
  const menu = doc.createElement('div');
  menu.className = 'bubble-dropdown-menu bubble-line-spacing-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Line and paragraph spacing');
  menu.hidden = true;

  let open = false;
  let outsideClose: ((event: PointerEvent) => void) | null = null;

  const unbindOutside = (): void => {
    if (outsideClose === null) {
      return;
    }
    doc.removeEventListener('pointerdown', outsideClose, true);
    outsideClose = null;
  };

  const setOpen = (next: boolean): void => {
    open = next;
    button.setAttribute('aria-expanded', next ? 'true' : 'false');
    button.classList.toggle('is-on', next);
    if (!next) {
      menu.hidden = true;
      unbindOutside();
      restoreParkedMenu(menu, host);
      return;
    }
    syncMenuLabels(menu, options.getState?.() ?? null, doc);
    menu.hidden = false;
    placeMenuInFront(menu, button);
    const bindOutside = (): void => {
      if (outsideClose !== null) {
        return;
      }
      outsideClose = (event: PointerEvent) => {
        const target = event.target;
        if (!(target instanceof Node)) {
          return;
        }
        if (host.contains(target) || menu.contains(target)) {
          return;
        }
        setOpen(false);
      };
      const view = doc.defaultView ?? globalThis;
      view.setTimeout(() => {
        if (outsideClose !== null) {
          doc.addEventListener('pointerdown', outsideClose, true);
        }
      }, 0);
    };
    bindOutside();
  };

  for (const row of LINE_SPACING_ROWS) {
    const item = doc.createElement('button');
    item.type = 'button';
    item.className = 'bubble-dropdown-item bubble-line-spacing-option';
    item.setAttribute('role', 'menuitemradio');
    item.dataset.lineSpacingMenu = row.menu;
    const check = doc.createElement('span');
    check.className = 'bubble-line-spacing-check';
    check.setAttribute('aria-hidden', 'true');
    check.append(createLucideIcon('Check', doc));
    item.append(check, doc.createTextNode(row.label));
    item.addEventListener('click', (event) => {
      event.stopPropagation();
      if (lineSpacingFieldsFromMenuId(row.menu) === null) {
        return;
      }
      options.run(row.menu);
      setOpen(false);
    });
    menu.append(item);
  }

  const divider = (kind: string) => {
    const rule = doc.createElement('div');
    rule.className = 'bubble-line-spacing-divider';
    rule.setAttribute('role', 'separator');
    rule.dataset.divider = kind;
    menu.append(rule);
  };

  divider('spacing');
  const before = doc.createElement('button');
  before.type = 'button';
  before.className = 'bubble-dropdown-item';
  before.setAttribute('role', 'menuitem');
  before.dataset.spaceToggle = 'before';
  before.textContent = 'Add space before paragraph';
  before.addEventListener('click', (event) => {
    event.stopPropagation();
    options.run('format-toggle-space-before');
    setOpen(false);
  });
  menu.append(before);

  const after = doc.createElement('button');
  after.type = 'button';
  after.className = 'bubble-dropdown-item';
  after.setAttribute('role', 'menuitem');
  after.dataset.spaceToggle = 'after';
  after.textContent = 'Add space after paragraph';
  after.addEventListener('click', (event) => {
    event.stopPropagation();
    options.run('format-toggle-space-after');
    setOpen(false);
  });
  menu.append(after);

  divider('more');
  const more = doc.createElement('button');
  more.type = 'button';
  more.className = 'bubble-dropdown-item';
  more.setAttribute('role', 'menuitem');
  more.textContent = 'Line spacing options…';
  more.addEventListener('click', (event) => {
    event.stopPropagation();
    options.onMoreOptions();
    setOpen(false);
  });
  menu.append(more);

  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('mousedown', (event) => {
    if (event.target instanceof Element && event.target.closest('.bubble-line-spacing-menu') !== null) {
      return;
    }
    event.preventDefault();
  });
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    setOpen(!open);
  });

  const destroy = (): void => {
    setOpen(false);
    if (menu.parentElement === doc.body) {
      menu.remove();
    }
  };
  host.dataset.lineSpacingTool = 'true';
  (host as HTMLElement & { __destroyLineSpacingTool?: () => void }).__destroyLineSpacingTool = destroy;

  host.append(button, menu);
  return host;
}

export function destroyLineSpacingTool(host: HTMLElement): void {
  const destroy = (host as HTMLElement & { __destroyLineSpacingTool?: () => void }).__destroyLineSpacingTool;
  if (destroy !== undefined) {
    destroy();
    return;
  }
  const menu = host.querySelector<HTMLElement>('.bubble-line-spacing-menu');
  if (menu !== null && menu.parentElement === host.ownerDocument.body) {
    menu.remove();
  }
}

export function syncLineSpacingMenuButton(
  root: HTMLElement,
  state: EditorState,
  doc: Document,
): void {
  const menu = root.querySelector<HTMLElement>('.bubble-line-spacing-menu');
  if (menu === null) {
    return;
  }
  syncMenuLabels(menu, state, doc);
}

export function syncLineSpacingMenuInToolbar(
  toolbarRoot: HTMLElement,
  state: EditorState,
): void {
  const slot = toolbarRoot.querySelector('[data-tool-id="line-spacing"]');
  if (slot === null || typeof slot !== 'object' || !('tagName' in slot)) {
    return;
  }
  syncLineSpacingMenuButton(slot as HTMLElement, state, toolbarRoot.ownerDocument);
}