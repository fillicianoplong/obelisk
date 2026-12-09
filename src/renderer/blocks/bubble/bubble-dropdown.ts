import { createLucideIcon } from './lucide.js';
import { placeMenuInFront, restoreParkedMenu } from './place-floating-menu.js';

export interface BubbleDropdownItem {
  id: string;
  label: string;
  icon?: string;
  onChoose: () => void;
}

export interface BubbleDropdownOptions {
  label: string;
  ariaLabel?: string;
  /** When set, the trigger is icon-only; label becomes the tooltip. */
  triggerIcon?: string;
  items: BubbleDropdownItem[];
  ownerDocument?: Document;
  pinned?: boolean;
}

/**
 * Text button with a non-modal menu (overflow-menu styling), for Rows / Columns clusters.
 */
export class BubbleDropdown {
  readonly root: HTMLElement;

  private readonly button: HTMLButtonElement;

  private readonly menu: HTMLElement;

  private readonly doc: Document;

  private open = false;

  private outsideClose: ((event: PointerEvent) => void) | null = null;

  readonly pinned: boolean;

  constructor(options: BubbleDropdownOptions) {
    this.doc = options.ownerDocument ?? document;
    this.pinned = options.pinned === true;
    const host = this.doc.createElement('span');
    host.className = 'overflow-host bubble-dropdown-host';
    if (this.pinned) {
      host.dataset.bubblePinned = 'true';
    }
    this.button = this.doc.createElement('button');
    this.button.type = 'button';
    this.button.className = 'bubble-btn bubble-dropdown-btn';
    if (options.triggerIcon !== undefined) {
      this.button.classList.add('bubble-dropdown-btn--icon-only');
      this.button.title = options.label;
      this.button.append(createLucideIcon(options.triggerIcon, this.doc));
    } else {
      this.button.textContent = options.label;
      this.button.append(createLucideIcon('ChevronDown', this.doc));
    }
    this.button.setAttribute('aria-haspopup', 'menu');
    this.button.setAttribute('aria-expanded', 'false');
    this.button.setAttribute('aria-label', options.ariaLabel ?? options.label);
    this.menu = this.doc.createElement('div');
    this.menu.className = 'bubble-dropdown-menu';
    this.menu.setAttribute('aria-label', options.ariaLabel ?? options.label);
    this.menu.hidden = true;
    for (const item of options.items) {
      const row = this.doc.createElement('button');
      row.type = 'button';
      row.className = 'bubble-dropdown-item';
      row.setAttribute('role', 'menuitem');
      row.dataset.itemId = item.id;
      if (item.icon !== undefined) {
        row.append(createLucideIcon(item.icon, this.doc));
      }
      row.append(this.doc.createTextNode(item.label));
      row.addEventListener('click', (event) => {
        event.stopPropagation();
        item.onChoose();
        this.setOpen(false);
      });
      this.menu.append(row);
    }
    this.button.addEventListener('click', (event) => {
      event.stopPropagation();
      this.setOpen(!this.open);
    });
    host.append(this.button, this.menu);
    this.root = host;
  }

  setOpen(next: boolean): void {
    this.open = next;
    this.button.setAttribute('aria-expanded', next ? 'true' : 'false');
    this.button.classList.toggle('is-on', next);
    if (!next) {
      this.menu.removeAttribute('role');
      this.unbindOutside();
      restoreParkedMenu(this.menu, this.root);
      return;
    }
    this.menu.setAttribute('role', 'menu');
    placeMenuInFront(this.menu, this.button);
    this.bindOutside();
  }

  close(): void {
    this.setOpen(false);
  }

  setTriggerIcon(icon: string): void {
    if (!this.button.classList.contains('bubble-dropdown-btn--icon-only')) {
      return;
    }
    this.button.replaceChildren(createLucideIcon(icon, this.doc));
    this.button.append(createLucideIcon('ChevronDown', this.doc));
  }

  setTriggerContent(primary: Node): void {
    if (!this.button.classList.contains('bubble-dropdown-btn--icon-only')) {
      return;
    }
    this.button.replaceChildren(primary, createLucideIcon('ChevronDown', this.doc));
  }

  private bindOutside(): void {
    if (this.outsideClose !== null) {
      return;
    }
    this.outsideClose = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (this.root.contains(target) || this.menu.contains(target)) {
        return;
      }
      this.setOpen(false);
    };
    const view = this.doc.defaultView ?? globalThis;
    view.setTimeout(() => {
      if (this.outsideClose !== null) {
        this.doc.addEventListener('pointerdown', this.outsideClose, true);
      }
    }, 0);
  }

  private unbindOutside(): void {
    if (this.outsideClose === null) {
      return;
    }
    this.doc.removeEventListener('pointerdown', this.outsideClose, true);
    this.outsideClose = null;
  }

  destroy(): void {
    this.unbindOutside();
  }
}