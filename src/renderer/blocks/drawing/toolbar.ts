import {
  DEFAULT_HIGHLIGHTER_COLOR,
  DEFAULT_HIGHLIGHTER_SIZE,
  DEFAULT_INK,
  DEFAULT_PEN_SIZE,
  HIGHLIGHTER_COLORS,
  HIGHLIGHTER_SIZE_PRESETS,
  HIGHLIGHTER_SIZE_RANGE,
  PEN_COLORS,
  PEN_SIZE_PRESETS,
  PEN_SIZE_RANGE,
  type DrawingTool,
  type PenWidthKey,
} from '../../../shared/drawing/strokes.js';
import { BubbleToolbar } from '../bubble/bubble-toolbar.js';
import { createLucideIcon } from '../bubble/lucide.js';
import { setBubbleColorButtonValue, trackNativeColorPicker } from '../bubble/color-swatch-menu.js';
import { placeMenuInFront, restoreParkedMenu } from '../bubble/place-floating-menu.js';
import { cloneToolIcon } from './icons.js';

const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;

export interface DrawingToolbarToolState {
  tool: DrawingTool;
  color: string;
  widthKey: PenWidthKey;
  /** Stroke width in document units; wins over widthKey. */
  width?: number;
}

export interface DrawingToolbarCallbacks {
  getState: () => DrawingToolbarToolState;
  setState: (patch: Partial<DrawingToolbarToolState>) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  ownerDocument: Document;
  /** Pen and highlighter only (for signature pads). */
  inkOnly?: boolean;
  /** Register ink tools on an existing toolbar instead of creating a new bubble. */
  hostToolbar?: BubbleToolbar;
  /** Called after the bubble is created and before the ink tools are registered. */
  prepare?: (bubble: BubbleToolbar) => void;
  /** Picking pen, highlighter, line, or eraser (for example to enter image draw mode). */
  onToolActivate?: () => void;
}

type InkTool = 'pen' | 'highlighter';

interface InkSettings {
  color: string;
  width: number;
}

function iconButton(doc: Document, label: string, tooltip: string): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'bubble-btn';
  button.setAttribute('aria-label', tooltip);
  button.title = tooltip;
  button.dataset.label = label;
  button.addEventListener('mousedown', (event) => event.preventDefault());
  return button;
}

export type DrawingToolbarPopover = InkTool | null;

const INK_LABEL: Record<InkTool, string> = { pen: 'Pen', highlighter: 'Highlighter' };

/** Pen, highlighter, line, and eraser. Ink tools open a compact colour and size popup from the tool icon. */
export class DrawingToolbar {
  readonly bubble: BubbleToolbar;

  private readonly callbacks: DrawingToolbarCallbacks;

  private readonly ownsBubble: boolean;

  private readonly toolButtons = new Map<DrawingTool, HTMLButtonElement>();

  private readonly hosts = new Map<InkTool, HTMLElement>();

  private readonly menus = new Map<InkTool, HTMLElement>();

  private readonly settings: Record<InkTool, InkSettings> = {
    pen: { color: DEFAULT_INK, width: DEFAULT_PEN_SIZE },
    highlighter: { color: DEFAULT_HIGHLIGHTER_COLOR, width: DEFAULT_HIGHLIGHTER_SIZE },
  };

  private openPopover: DrawingToolbarPopover = null;

  private outsidePopoverClose: ((event: PointerEvent) => void) | null = null;

  constructor(callbacks: DrawingToolbarCallbacks) {
    this.callbacks = callbacks;
    if (callbacks.hostToolbar !== undefined) {
      this.bubble = callbacks.hostToolbar;
      this.ownsBubble = false;
    } else {
      this.bubble = new BubbleToolbar({
        ariaLabel: 'Drawing tools',
        ownerDocument: callbacks.ownerDocument,
      });
      this.ownsBubble = true;
    }
    callbacks.prepare?.(this.bubble);
    this.build();
    this.sync();
  }

  get root(): HTMLElement {
    return this.bubble.root;
  }

  bindHost(host: HTMLElement): void {
    this.bubble.bindHost(host);
  }

  layout(): void {
    this.bubble.layout();
  }

  popoverOpen(): DrawingToolbarPopover {
    return this.openPopover;
  }

  closePopover(): void {
    this.setPopover(null);
  }

  destroy(): void {
    this.unbindOutsidePopover();
    for (const menu of this.menus.values()) {
      menu.remove();
    }
    if (this.ownsBubble) {
      this.bubble.destroy();
    }
  }

  sync(): void {
    const state = this.callbacks.getState();
    for (const [tool, button] of this.toolButtons) {
      button.setAttribute('aria-pressed', tool === state.tool ? 'true' : 'false');
    }
    for (const tool of ['pen', 'highlighter'] as const) {
      const button = this.toolButtons.get(tool);
      if (button !== undefined) {
        const fallback = tool === 'highlighter' ? DEFAULT_HIGHLIGHTER_COLOR : DEFAULT_INK;
        setBubbleColorButtonValue(button, this.settings[tool].color, fallback);
      }
    }
  }

  private applyTool(tool: DrawingTool): void {
    if (tool === 'pen' || tool === 'highlighter') {
      const { color, width } = this.settings[tool];
      this.callbacks.setState({ tool, color, width });
    } else {
      this.callbacks.setState({ tool });
    }
    this.callbacks.onToolActivate?.();
  }

  private pushInk(tool: InkTool): void {
    if (this.callbacks.getState().tool === tool) {
      const { color, width } = this.settings[tool];
      this.callbacks.setState({ color, width });
    }
    this.sync();
    this.renderMenu(tool);
  }

  private renderMenu(tool: InkTool): void {
    const doc = this.callbacks.ownerDocument;
    const menu = this.menus.get(tool);
    if (menu === undefined) {
      return;
    }
    menu.replaceChildren();
    const current = this.settings[tool];
    const palette = tool === 'highlighter' ? HIGHLIGHTER_COLORS : PEN_COLORS;
    const fallback = tool === 'highlighter' ? DEFAULT_HIGHLIGHTER_COLOR : DEFAULT_INK;

    const body = doc.createElement('div');
    body.className = 'drawing-popover-body';

    const colorPanel = doc.createElement('div');
    colorPanel.className = 'bubble-color-menu drawing-popover-colors';
    colorPanel.setAttribute('role', 'listbox');
    for (const color of palette) {
      const swatch = doc.createElement('button');
      swatch.type = 'button';
      swatch.className = 'bubble-color-swatch';
      swatch.style.backgroundColor = color;
      swatch.title = color;
      swatch.setAttribute('aria-label', color);
      swatch.setAttribute('role', 'option');
      const selected = current.color.toLowerCase() === color.toLowerCase();
      swatch.setAttribute('aria-selected', selected ? 'true' : 'false');
      swatch.classList.toggle('is-selected', selected);
      swatch.addEventListener('mousedown', (event) => event.preventDefault());
      swatch.addEventListener('click', (event) => {
        event.stopPropagation();
        this.settings[tool].color = color;
        this.pushInk(tool);
      });
      colorPanel.append(swatch);
    }
    const customRow = doc.createElement('label');
    customRow.className = 'bubble-color-custom';
    const customInput = doc.createElement('input');
    customInput.type = 'color';
    customInput.className = 'bubble-color-input';
    customInput.value = COLOR_PATTERN.test(current.color) ? current.color.toLowerCase() : fallback;
    customInput.setAttribute('aria-label', 'Custom color');
    customInput.addEventListener('mousedown', (event) => event.stopPropagation());
    trackNativeColorPicker(customInput);
    customInput.addEventListener('input', () => {
      this.settings[tool].color = customInput.value.toLowerCase();
      if (this.callbacks.getState().tool === tool) {
        this.callbacks.setState({ color: this.settings[tool].color });
      }
      this.sync();
    });
    customRow.append(customInput, doc.createTextNode('Custom'));
    colorPanel.append(customRow);
    body.append(colorPanel);

    const sizeRow = doc.createElement('div');
    sizeRow.className = 'drawing-popover-size-row';
    const presets = tool === 'highlighter' ? HIGHLIGHTER_SIZE_PRESETS : PEN_SIZE_PRESETS;
    const sizes = doc.createElement('div');
    sizes.className = 'drawing-popover-sizes';
    for (const size of presets) {
      const option = doc.createElement('button');
      option.type = 'button';
      option.className = 'drawing-popover-size';
      option.dataset.size = String(size);
      option.title = `${size}`;
      option.setAttribute('aria-label', `Size ${size}`);
      option.setAttribute('aria-pressed', current.width === size ? 'true' : 'false');
      const dot = doc.createElement('span');
      dot.className = tool === 'highlighter' ? 'drawing-popover-size-bar' : 'drawing-popover-size-dot';
      const visual = Math.min(size, 22);
      if (tool === 'highlighter') {
        dot.style.height = `${Math.max(3, Math.round(visual / 2))}px`;
        dot.style.width = '24px';
      } else {
        dot.style.height = `${Math.max(2, visual)}px`;
        dot.style.width = `${Math.max(2, visual)}px`;
      }
      option.append(dot);
      option.addEventListener('mousedown', (event) => event.preventDefault());
      option.addEventListener('click', (event) => {
        event.stopPropagation();
        this.settings[tool].width = size;
        this.pushInk(tool);
      });
      sizes.append(option);
    }
    sizeRow.append(sizes);

    const range = tool === 'highlighter' ? HIGHLIGHTER_SIZE_RANGE : PEN_SIZE_RANGE;
    const slider = doc.createElement('input');
    slider.type = 'range';
    slider.className = 'drawing-popover-slider';
    slider.min = String(range.min);
    slider.max = String(range.max);
    slider.step = '0.5';
    slider.value = String(current.width);
    slider.setAttribute('aria-label', `${INK_LABEL[tool]} size`);
    slider.addEventListener('input', () => {
      this.settings[tool].width = Number(slider.value);
      if (this.callbacks.getState().tool === tool) {
        this.callbacks.setState({ width: this.settings[tool].width });
      }
      sizes.querySelectorAll<HTMLButtonElement>('.drawing-popover-size').forEach((button) => {
        button.setAttribute('aria-pressed', Number(button.dataset.size) === this.settings[tool].width ? 'true' : 'false');
      });
    });
    sizeRow.append(slider);
    body.append(sizeRow);
    menu.append(body);
  }

  private setPopover(next: DrawingToolbarPopover): void {
    const previous = this.openPopover;
    this.openPopover = next;
    for (const tool of ['pen', 'highlighter'] as const) {
      const menu = this.menus.get(tool);
      const host = this.hosts.get(tool);
      const button = this.toolButtons.get(tool);
      if (menu === undefined || host === undefined || button === undefined) {
        continue;
      }
      const open = next === tool;
      button.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) {
        this.renderMenu(tool);
        placeMenuInFront(menu, button);
      } else if (previous === tool || !menu.hidden) {
        restoreParkedMenu(menu, host);
      }
    }
    if (next === null) {
      this.unbindOutsidePopover();
    } else {
      this.bindOutsidePopover();
    }
  }

  private bindOutsidePopover(): void {
    if (this.outsidePopoverClose !== null) {
      return;
    }
    this.outsidePopoverClose = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) {
        return;
      }
      if (this.root.contains(target)) {
        const onInk = [...this.hosts.values()].some((host) => host.contains(target))
          || [...this.menus.values()].some((menu) => menu.contains(target));
        if (onInk) {
          return;
        }
        this.setPopover(null);
        return;
      }
      for (const menu of this.menus.values()) {
        if (menu.contains(target)) {
          return;
        }
      }
      this.setPopover(null);
    };
    const view = this.callbacks.ownerDocument.defaultView ?? globalThis;
    view.setTimeout(() => {
      if (this.outsidePopoverClose !== null) {
        this.callbacks.ownerDocument.addEventListener('pointerdown', this.outsidePopoverClose, true);
      }
    }, 0);
  }

  private unbindOutsidePopover(): void {
    if (this.outsidePopoverClose === null) {
      return;
    }
    this.callbacks.ownerDocument.removeEventListener('pointerdown', this.outsidePopoverClose, true);
    this.outsidePopoverClose = null;
  }

  private build(): void {
    const doc = this.callbacks.ownerDocument;

    const buildInk = (tool: InkTool): void => {
      const host = doc.createElement('span');
      host.className = 'drawing-ink-host';
      const button = iconButton(doc, tool, INK_LABEL[tool]);
      button.classList.add('drawing-ink-btn', 'bubble-color-btn');
      button.append(cloneToolIcon(tool, doc));
      button.dataset.tool = tool;
      button.setAttribute('aria-haspopup', 'true');
      button.setAttribute('aria-expanded', 'false');
      const fallback = tool === 'highlighter' ? DEFAULT_HIGHLIGHTER_COLOR : DEFAULT_INK;
      setBubbleColorButtonValue(button, this.settings[tool].color, fallback);
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        this.applyTool(tool);
        this.setPopover(this.openPopover === tool ? null : tool);
        this.sync();
      });
      const menu = doc.createElement('div');
      menu.className = 'drawing-popover';
      menu.setAttribute('aria-label', `${INK_LABEL[tool]} color and size`);
      menu.hidden = true;
      host.append(button, menu);
      this.toolButtons.set(tool, button);
      this.hosts.set(tool, host);
      this.menus.set(tool, menu);
      this.bubble.register({ id: `tool-${tool}`, node: host, pinned: this.ownsBubble });
    };

    buildInk('pen');
    buildInk('highlighter');

    if (this.callbacks.inkOnly === true) {
      return;
    }

    const sizeBtn = iconButton(doc, 'ink-size', 'Stroke width');
    sizeBtn.append(createLucideIcon('Spline', doc));
    sizeBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      const active = this.callbacks.getState().tool;
      const ink = active === 'highlighter' ? 'highlighter' : 'pen';
      this.applyTool(ink);
      this.setPopover(ink);
      this.sync();
    });
    this.bubble.register({ id: 'ink-size', node: sizeBtn, pinned: this.ownsBubble });

    for (const tool of [
      { id: 'line' as const, tooltip: 'Line' },
      { id: 'eraser' as const, tooltip: 'Eraser' },
    ]) {
      const button = iconButton(doc, tool.id, tool.tooltip);
      button.append(cloneToolIcon(tool.id, doc));
      button.dataset.tool = tool.id;
      button.addEventListener('click', () => {
        this.applyTool(tool.id);
        this.setPopover(null);
        this.sync();
      });
      this.toolButtons.set(tool.id, button);
      this.bubble.register({ id: `tool-${tool.id}`, node: button });
    }

    this.bubble.divider('drawing-undo-divider');

    const undo = iconButton(doc, 'undo', 'Undo');
    undo.append(cloneToolIcon('undo', doc));
    undo.addEventListener('click', () => this.callbacks.onUndo());
    this.bubble.register({ id: 'undo', node: undo });
    const redo = iconButton(doc, 'redo', 'Redo');
    redo.append(cloneToolIcon('redo', doc));
    redo.addEventListener('click', () => this.callbacks.onRedo());
    this.bubble.register({ id: 'redo', node: redo });
    const clear = iconButton(doc, 'clear', 'Clear drawing');
    clear.append(cloneToolIcon('clear', doc));
    clear.addEventListener('click', () => this.callbacks.onClear());
    this.bubble.register({ id: 'clear', node: clear });
  }
}