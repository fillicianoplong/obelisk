import { createLucideIcon } from './lucide.js';
import { bubbleLayoutPaused } from './bubble-pointer-lock.js';
import { destroyLineSpacingTool } from './line-spacing-menu.js';
import { placeMenuInFront, restoreParkedMenu } from './place-floating-menu.js';
import { scheduleFrame } from './schedule-frame.js';

export interface BubbleToolRegistration {
  id: string;
  node: HTMLElement;
  pinned?: boolean;
  /** When space is tight, hide these slots before other unpinned tools (never before pinned). */
  overflowFirst?: boolean;
}

export interface BubbleToolbarOptions {
  ariaLabel: string;
  ownerDocument?: Document;
}

interface Slot {
  id: string;
  node: HTMLElement;
  pinned: boolean;
  overflowFirst: boolean;
  slot: HTMLElement;
  measuredWidth?: number;
}

export class BubbleToolbar {
  readonly root: HTMLElement;

  private readonly doc: Document;

  private readonly slots = new Map<string, Slot>();

  private readonly ordered: string[] = [];

  private overflowHost: HTMLElement;

  private overflowMenu: HTMLElement;

  private moreButton: HTMLButtonElement;

  private moreOpen = false;

  private overflowedIds: string[] = [];

  private outsideClose: ((event: PointerEvent) => void) | null = null;

  private hostElement: HTMLElement | null = null;

  private resizeObserver: ResizeObserver | null = null;

  constructor(options: BubbleToolbarOptions) {
    this.doc = options.ownerDocument ?? document;
    this.root = this.doc.createElement('div');
    this.root.className = 'bubble';
    this.root.setAttribute('role', 'toolbar');
    this.root.setAttribute('aria-label', options.ariaLabel);
    this.overflowHost = this.doc.createElement('span');
    this.overflowHost.className = 'overflow-host bubble-overflow';
    this.overflowHost.hidden = true;
    this.moreButton = this.doc.createElement('button');
    this.moreButton.type = 'button';
    this.moreButton.className = 'bubble-btn bubble-more';
    this.moreButton.title = 'More';
    this.moreButton.setAttribute('aria-label', 'More');
    this.moreButton.setAttribute('aria-expanded', 'false');
    this.moreButton.setAttribute('aria-haspopup', 'menu');
    this.moreButton.append(createLucideIcon('ellipsis', this.doc));
    this.moreButton.addEventListener('mousedown', (event) => event.preventDefault());
    this.moreButton.addEventListener('click', (event) => {
      event.stopPropagation();
      this.setMoreOpen(!this.moreOpen);
    });
    this.overflowMenu = this.doc.createElement('div');
    this.overflowMenu.className = 'overflow-menu';
    this.overflowMenu.setAttribute('aria-label', `${options.ariaLabel} overflow`);
    this.overflowMenu.hidden = true;
    this.overflowHost.append(this.moreButton, this.overflowMenu);
    this.root.append(this.overflowHost);
    this.root.addEventListener('obelisk-bubble-layout', () => {
      this.layout();
    });
  }

  bindHost(host: HTMLElement): void {
    this.hostElement = host;
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver?.disconnect();
      this.resizeObserver = new ResizeObserver(() => this.layout());
      this.resizeObserver.observe(host);
    }
    scheduleFrame(this.doc, () => this.layout());
  }

  register(tool: BubbleToolRegistration): void {
    if (this.slots.has(tool.id)) {
      return;
    }
    const slot = this.doc.createElement('div');
    slot.className = 'bubble-slot';
    slot.dataset.toolId = tool.id;
    if (tool.pinned) {
      slot.dataset.bubblePinned = 'true';
    }
    slot.append(tool.node);
    this.root.insertBefore(slot, this.overflowHost);
    this.slots.set(tool.id, {
      id: tool.id,
      node: tool.node,
      pinned: tool.pinned === true,
      overflowFirst: tool.overflowFirst === true,
      slot,
    });
    this.ordered.push(tool.id);
    scheduleFrame(this.doc, () => this.layout());
  }

  divider(id: string, pinned = false): void {
    const el = this.doc.createElement('span');
    el.className = 'bubble-divider';
    el.setAttribute('aria-hidden', 'true');
    this.register({ id, node: el, pinned });
  }

  /** Named group that stays with the block tools after the shared text tools. */
  section(id: string, label: string): void {
    const el = this.doc.createElement('span');
    el.className = 'bubble-section';
    el.dataset.bubbleSection = label;
    el.textContent = label;
    this.register({ id, node: el, pinned: true });
  }

  setPortaledVisible(visible: boolean): void {
    this.root.classList.toggle('bubble--shown', visible);
    if (this.root.hasAttribute('hidden')) {
      this.root.removeAttribute('hidden');
    }
  }

  /** The docked toolbar already fits, so a later layout must not unhide and rehide its slots. */
  private layoutAlreadyFits(maxW: number): boolean {
    if (this.ordered.length === 0) {
      return false;
    }
    if (this.root.style.maxWidth !== `${maxW}px` || this.root.style.width !== 'max-content') {
      return false;
    }
    if (this.root.scrollWidth > maxW + 1) {
      return false;
    }
    for (const id of this.ordered) {
      const row = this.slots.get(id);
      if (row === undefined) {
        return false;
      }
      const hidden = row.slot.classList.contains('bubble-slot--hidden') || row.slot.style.display === 'none';
      if (hidden && (row.measuredWidth ?? 0) <= 0) {
        return false;
      }
    }
    return true;
  }

  layout(): void {
    if (bubbleLayoutPaused()) {
      return;
    }
    const host = this.hostElement;
    const hostBox = host?.getBoundingClientRect().width ?? 0;
    const hostClient = host?.clientWidth ?? 0;
    const minLayout = host !== null ? Number(host.dataset.bubbleLayoutMinWidth) : 0;
    const minW = Number.isFinite(minLayout) && minLayout > 0 ? minLayout : 0;
    const dockRow = this.root.classList.contains('bubble--docked') ? this.root.parentElement : null;
    const dockWidth = dockRow?.clientWidth ?? 0;
    const maxW = dockWidth > 0
      ? dockWidth
      : host !== null
        ? Math.max(hostBox, hostClient, minW)
        : this.root.parentElement?.clientWidth ?? 0;
    if (maxW <= 0) {
      return;
    }
    if (this.layoutAlreadyFits(maxW)) {
      return;
    }
    this.root.style.maxWidth = `${maxW}px`;
    this.root.style.width = 'max-content';
    const ids = [...this.ordered];
    const widths = new Map<string, number>();
    for (const id of ids) {
      const row = this.slots.get(id);
      if (row === undefined) {
        continue;
      }
      row.slot.classList.remove('bubble-slot--hidden');
      row.slot.style.removeProperty('display');
      const width = row.slot.offsetWidth || row.slot.getBoundingClientRect().width;
      if (width > 0) {
        row.measuredWidth = width;
      }
      widths.set(id, width);
    }
    const anyWidth = [...widths.values()].some((width) => width > 0);
    if (!anyWidth) {
      this.overflowHost.hidden = true;
      this.overflowMenu.replaceChildren();
      if (this.moreOpen) {
        this.setMoreOpen(false);
      }
      return;
    }
    const moreWidth = Math.ceil(this.moreButton.getBoundingClientRect().width) || 36;
    const padding = 16;
    let gap = 0;
    try {
      const raw = this.root.ownerDocument.defaultView?.getComputedStyle(this.root).columnGap ?? '';
      const parsed = Number.parseFloat(raw);
      if (Number.isFinite(parsed) && parsed > 0) {
        gap = parsed;
      }
    } catch {
      gap = 0;
    }
    for (const id of ids) {
      const row = this.slots.get(id);
      if (row === undefined) {
        continue;
      }
      row.slot.classList.remove('bubble-slot--hidden');
      row.slot.style.removeProperty('display');
    }
    this.overflowHost.hidden = true;
    const overflowed: string[] = [];
    const visibleWidth = (): number => {
      let total = padding;
      let count = 0;
      for (const id of ids) {
        const row = this.slots.get(id);
        if (row === undefined || row.slot.classList.contains('bubble-slot--hidden')) {
          continue;
        }
        total += widths.get(id) ?? 0;
        count += 1;
      }
      if (overflowed.length > 0) {
        total += moreWidth;
        count += 1;
      }
      if (count > 1 && gap > 0) {
        total += gap * (count - 1);
      }
      return total;
    };
    const neverOverflow = new Set(['rows-menu', 'cols-menu']);
    const pickVictim = (overflowFirstOnly: boolean): string | null => {
      for (let index = ids.length - 1; index >= 0; index -= 1) {
        const id = ids[index];
        const row = this.slots.get(id);
        if (
          row === undefined
          || row.slot.classList.contains('bubble-slot--hidden')
          || row.pinned
          || neverOverflow.has(id)
        ) {
          continue;
        }
        if (overflowFirstOnly && !row.overflowFirst) {
          continue;
        }
        return id;
      }
      return null;
    };
    const hideVictim = (victim: string): void => {
      const row = this.slots.get(victim);
      if (row === undefined) {
        return;
      }
      overflowed.unshift(victim);
      row.slot.classList.add('bubble-slot--hidden');
      row.slot.style.display = 'none';
      this.overflowHost.hidden = false;
    };
    const hideOne = (): boolean => {
      const victim = pickVictim(true) ?? pickVictim(false);
      if (victim === null) {
        return false;
      }
      const widthBefore = visibleWidth();
      hideVictim(victim);
      return visibleWidth() < widthBefore;
    };
    while (visibleWidth() > maxW) {
      if (!hideOne()) {
        break;
      }
    }
    let guard = ids.length;
    while (guard > 0 && this.root.scrollWidth > maxW + 1) {
      guard -= 1;
      const before = this.root.scrollWidth;
      if (!hideOne()) {
        break;
      }
      if (this.root.scrollWidth >= before) {
        break;
      }
    }
    for (const id of neverOverflow) {
      const row = this.slots.get(id);
      if (row === undefined) {
        continue;
      }
      row.slot.classList.remove('bubble-slot--hidden');
      row.slot.style.removeProperty('display');
      const index = overflowed.indexOf(id);
      if (index >= 0) {
        overflowed.splice(index, 1);
      }
    }
    this.paintOverflow(overflowed);
  }

  private isDividerSlot(row: Slot): boolean {
    const id = row.id;
    return row.node.classList.contains('bubble-divider')
      || row.node.getAttribute('aria-hidden') === 'true' && row.node.classList.contains('bubble-divider')
      || id.startsWith('div-')
      || id.endsWith('-div')
      || id === 'motion-div';
  }

  private overflowSetUnchanged(overflowed: string[]): boolean {
    return this.overflowedIds.length === overflowed.length
      && this.overflowedIds.every((id, index) => id === overflowed[index]);
  }

  private paintOverflow(overflowed: string[]): void {
    // Rebuilding the menu on layout between pointerup and click drops the item
    // and the browser never fires the click.
    if (
      this.moreOpen
      && this.overflowSetUnchanged(overflowed)
      && this.overflowMenu.childElementCount > 0
    ) {
      placeMenuInFront(this.overflowMenu, this.moreButton);
      return;
    }
    this.overflowedIds = [...overflowed];
    this.overflowMenu.replaceChildren();
    if (overflowed.length === 0) {
      this.overflowHost.hidden = true;
      this.setMoreOpen(false);
      return;
    }
    this.overflowHost.hidden = false;
    let lastWasSeparator = true;
    for (const id of overflowed) {
      const row = this.slots.get(id);
      if (row === undefined) {
        continue;
      }
      if (this.isDividerSlot(row)) {
        if (lastWasSeparator) {
          continue;
        }
        const separator = this.doc.createElement('div');
        separator.className = 'overflow-separator';
        separator.setAttribute('role', 'separator');
        separator.setAttribute('aria-hidden', 'true');
        this.overflowMenu.append(separator);
        lastWasSeparator = true;
        continue;
      }
      const controls = this.overflowControls(row);
      if (controls.length === 0) {
        continue;
      }
      for (const control of controls) {
        this.overflowMenu.append(this.cloneOverflowControl(control));
        lastWasSeparator = false;
      }
    }
    const last = this.overflowMenu.lastElementChild;
    if (last !== null && last.getAttribute('role') === 'separator') {
      last.remove();
    }
    if (this.overflowMenu.childElementCount === 0) {
      this.overflowHost.hidden = true;
      this.setMoreOpen(false);
      return;
    }
    if (this.moreOpen) {
      placeMenuInFront(this.overflowMenu, this.moreButton);
    }
  }

  private overflowControls(row: Slot): HTMLElement[] {
    const node = row.node;
    const tag = node.tagName;
    if (tag === 'BUTTON' || tag === 'SELECT') {
      return [node];
    }
    return [...node.querySelectorAll('button, select')] as HTMLElement[];
  }

  private cloneOverflowControl(interactive: HTMLElement): HTMLElement {
    const item = this.doc.createElement('button');
    item.type = 'button';
    item.className = 'overflow-item';
    item.setAttribute('role', 'menuitem');
    const label = interactive.getAttribute('aria-label')
      ?? interactive.getAttribute('title')
      ?? interactive.textContent?.trim()
      ?? '';
    const icon = interactive.querySelector('svg') ?? interactive.parentElement?.querySelector('svg');
    if (icon !== null && icon !== undefined) {
      item.append(icon.cloneNode(true));
    }
    if (label.length > 0) {
      item.append(this.doc.createTextNode(label));
    }
    item.title = label;
    item.addEventListener('mousedown', (event) => event.preventDefault());
    item.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      interactive.click();
      this.setMoreOpen(false);
    });
    return item;
  }

  setMoreOpen(open: boolean): void {
    this.moreOpen = open;
    this.moreButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    this.moreButton.classList.toggle('is-on', open);
    if (!open) {
      this.overflowMenu.removeAttribute('role');
      this.unbindOutsideMore();
      restoreParkedMenu(this.overflowMenu, this.overflowHost);
      return;
    }
    if (this.overflowMenu.childElementCount === 0) {
      this.moreOpen = false;
      this.moreButton.setAttribute('aria-expanded', 'false');
      this.moreButton.classList.remove('is-on');
      return;
    }
    this.overflowMenu.setAttribute('role', 'menu');
    placeMenuInFront(this.overflowMenu, this.moreButton);
    this.bindOutsideMore();
  }

  private bindOutsideMore(): void {
    if (this.outsideClose !== null) {
      return;
    }
    this.outsideClose = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && (this.overflowHost.contains(target) || this.overflowMenu.contains(target))) {
        return;
      }
      this.setMoreOpen(false);
    };
    scheduleFrame(this.doc, () => {
      if (this.outsideClose !== null) {
        this.doc.addEventListener('pointerdown', this.outsideClose, true);
      }
    });
  }

  private unbindOutsideMore(): void {
    if (this.outsideClose === null) {
      return;
    }
    this.doc.removeEventListener('pointerdown', this.outsideClose, true);
    this.outsideClose = null;
  }

  syncHorizontalClamp(column: HTMLElement | null): void {
    if (column === null) {
      this.root.style.transform = 'translateX(-50%)';
      return;
    }
    const columnRect = column.getBoundingClientRect();
    const toolbarRect = this.root.getBoundingClientRect();
    let shift = 0;
    if (toolbarRect.left < columnRect.left) {
      shift = columnRect.left - toolbarRect.left;
    } else if (toolbarRect.right > columnRect.right) {
      shift = columnRect.right - toolbarRect.right;
    }
    this.root.style.transform = shift !== 0 ? `translateX(calc(-50% + ${shift}px))` : 'translateX(-50%)';
  }

  placeAboveOrBelow(roomAbove: number, toolbarHeight: number, gap = 8): void {
    this.root.classList.toggle('bubble--below', roomAbove < toolbarHeight + gap);
  }

  destroy(): void {
    for (const slot of this.slots.values()) {
      if (slot.node.classList.contains('bubble-line-spacing-host')) {
        destroyLineSpacingTool(slot.node);
      }
    }
    this.resizeObserver?.disconnect();
    this.unbindOutsideMore();
  }
}

export function bubbleButton(
  doc: Document,
  options: { label: string; title?: string; shortcut?: string; pressed?: boolean; icon?: string },
): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'bubble-btn';
  button.setAttribute('aria-label', options.label);
  const title = options.title ?? options.label;
  button.title = options.shortcut !== undefined && options.shortcut.length > 0
    ? `${title} (${options.shortcut})`
    : title;
  if (options.pressed === true) {
    button.setAttribute('aria-pressed', 'true');
    button.classList.add('is-on');
  } else if (options.pressed === false) {
    button.setAttribute('aria-pressed', 'false');
  }
  if (options.icon !== undefined) {
    button.append(createLucideIcon(options.icon, doc));
  } else {
    button.textContent = options.label;
  }
  return button;
}