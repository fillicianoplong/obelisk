import type { EditorView } from 'prosemirror-view';
import type { EditorState } from 'prosemirror-state';
import { TextSelection } from 'prosemirror-state';
import { BUNDLED_FONT_FAMILIES } from '../../../shared/fonts/manifest.js';
import { fontDialogValueFromState } from '../../editor/font-dialog.js';
import { DEFAULT_FONT_SIZE, FONT_SIZE_PT } from '../../editor/format/reference.js';
import {
  attachColorSwatchMenu,
  FONT_HIGHLIGHT_COLORS,
  FONT_TEXT_COLORS,
  setBubbleColorButtonValue,
} from './color-swatch-menu.js';
import { DEFAULT_HIGHLIGHT_COLOR, DEFAULT_TEXT_COLOR } from '../../editor/font-dialog.js';
import { bubbleButton, type BubbleToolRegistration } from './bubble-toolbar.js';
import { caretInSharedFormatContext } from '../../editor/editor-chrome-state.js';

/** Where the common tools go: a docked toolbar's slots, or a plain bar. */
export interface CommonToolSink {
  register(tool: BubbleToolRegistration): void;
  divider(id: string, pinned?: boolean): void;
}

export interface SharedTextFormatControls {
  fontSelect: HTMLSelectElement;
  sizeSelect: HTMLSelectElement;
}

function rememberSelection(view: EditorView): { capture: () => void; restore: () => void } {
  let saved: { anchor: number; head: number } | null = null;
  return {
    capture() {
      const selection = view.state.selection;
      saved = { anchor: selection.anchor, head: selection.head };
    },
    restore() {
      if (saved === null) {
        return;
      }
      const doc = view.state.doc;
      const max = doc.content.size;
      const anchor = Math.max(0, Math.min(saved.anchor, max));
      const head = Math.max(0, Math.min(saved.head, max));
      try {
        const selection = TextSelection.create(doc, anchor, head);
        if (!view.state.selection.eq(selection)) {
          view.dispatch(view.state.tr.setSelection(selection));
        }
      } catch {
        return;
      }
      view.focus();
    },
  };
}


function asElement(node: EventTarget | Node | null | undefined): HTMLElement | null {
  if (node === null || node === undefined || typeof node !== 'object' || !('tagName' in node)) {
    return null;
  }
  return node as HTMLElement;
}

function listToolButton(root: HTMLElement, label: string): HTMLElement | null {
  const lists = asElement(root.querySelector('[data-tool-id="lists"]'));
  if (lists !== null) {
    return asElement(lists.querySelector(`button[aria-label="${label}"], .bubble-btn[aria-label="${label}"]`));
  }
  return asElement(root.querySelector(`button[aria-label="${label}"], .bubble-btn[aria-label="${label}"]`));
}

function toolButton(root: HTMLElement, id: string, label: string): HTMLElement | null {
  const slot = asElement(root.querySelector(`[data-tool-id="${id}"]`));
  const scope: ParentNode = slot ?? root;
  const labeled = asElement(scope.querySelector(`button[aria-label="${label}"], .bubble-btn[aria-label="${label}"]`));
  if (labeled !== null) {
    return labeled;
  }
  if (slot !== null) {
    if (slot.matches('button, .bubble-btn')) {
      return slot;
    }
    return asElement(slot.querySelector('button, .bubble-btn'));
  }
  return null;
}

export const STATIC_FORMAT_TOOL_ORDER = [
  'font',
  'size',
  'bold',
  'italic',
  'underline',
  'strikethrough',
  'text-color',
  'highlight',
  'link',
  'align-left',
  'align-center',
  'align-right',
  'align-justify',
  'lists',
  'indent',
  'clear-format',
] as const;

function setDisabled(control: HTMLElement | null, disabled: boolean): void {
  if (control === null) {
    return;
  }
  if ('disabled' in control) {
    (control as HTMLButtonElement).disabled = disabled;
    control.setAttribute('aria-disabled', disabled ? 'true' : 'false');
    control.classList.toggle('is-disabled', disabled);
  }
}

function setPressed(button: HTMLElement | null, on: boolean): void {
  if (button === null) {
    return;
  }
  const pressed = on ? 'true' : 'false';
  if (button.getAttribute('aria-pressed') !== pressed) {
    button.setAttribute('aria-pressed', pressed);
  }
  button.classList.toggle('is-on', on);
}

function selectedOptionValue(select: HTMLSelectElement): string {
  for (let index = 0; index < select.options.length; index += 1) {
    const option = select.options[index];
    if (option.selected) {
      return option.value;
    }
  }
  try {
    return select.value;
  } catch {
    return '';
  }
}

function selectShowsValue(select: HTMLSelectElement, value: string): boolean {
  for (let index = 0; index < select.options.length; index += 1) {
    const option = select.options[index];
    if (option.selected && option.value === value) {
      return true;
    }
  }
  return false;
}

function setSelectValue(select: HTMLSelectElement, value: string): void {
  for (let index = 0; index < select.options.length; index += 1) {
    const option = select.options[index];
    if (option.value === value) {
      option.selected = true;
      break;
    }
  }
  try {
    select.value = value;
  } catch {
    // Some DOM stubs expose value as a getter until an option is selected.
  }
}

function currentAlign(state: EditorState): string {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      return typeof node.attrs.align === 'string' ? node.attrs.align : 'left';
    }
  }
  return 'left';
}

const TEXT_STYLE_TOOL_OPTIONS = [
  { menu: 'block-turn-into-text', label: 'Plain text' },
  { menu: 'block-turn-into-heading-1', label: 'Heading 1' },
  { menu: 'block-turn-into-heading-2', label: 'Heading 2' },
  { menu: 'block-turn-into-heading-3', label: 'Heading 3' },
] as const;

export interface SharedTextFormatToolsOptions {
  /** Docked document toolbar omits heading turns (slash and menus still offer them). */
  includeHeadingStyles?: boolean;
}

function currentTextStyleMenu(state: EditorState): string {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === 'heading') {
      const level = Number(node.attrs.level);
      if (level >= 1 && level <= 3) {
        return `block-turn-into-heading-${level}`;
      }
    }
    if (node.type.name === 'paragraph') {
      return 'block-turn-into-text';
    }
  }
  return 'block-turn-into-text';
}

function currentList(state: EditorState): 'bullets' | 'numbered' | 'checklist' | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (name === 'bullet_list') {
      return 'bullets';
    }
    if (name === 'ordered_list') {
      return 'numbered';
    }
    if (name === 'checklist') {
      return 'checklist';
    }
  }
  return null;
}

/** Reflect the selection's marks, alignment, and list type on the common tools. */
export function syncSharedTextFormatTools(root: HTMLElement, state: EditorState): void {
  const format = fontDialogValueFromState(state);
  setPressed(toolButton(root, 'bold', 'Bold'), format.style === 'bold' || format.style === 'bold-italic');
  setPressed(toolButton(root, 'italic', 'Italic'), format.style === 'italic' || format.style === 'bold-italic');
  setPressed(toolButton(root, 'underline', 'Underline'), format.underline);
  setPressed(toolButton(root, 'strikethrough', 'Strikethrough'), format.strike);
  const align = currentAlign(state);
  setPressed(toolButton(root, 'align-left', 'Align left'), align === 'left');
  setPressed(toolButton(root, 'align-center', 'Align center'), align === 'center');
  setPressed(toolButton(root, 'align-right', 'Align right'), align === 'right');
  setPressed(toolButton(root, 'align-justify', 'Justify'), align === 'justify');
  const list = currentList(state);
  setPressed(listToolButton(root, 'Bulleted list'), list === 'bullets');
  setPressed(listToolButton(root, 'Numbered list'), list === 'numbered');
  setPressed(listToolButton(root, 'Checklist'), list === 'checklist');

  const textColorBtn = toolButton(root, 'text-color', 'Text colour');
  if (textColorBtn !== null) {
    setBubbleColorButtonValue(textColorBtn, format.textColor, DEFAULT_TEXT_COLOR);
  }
  const highlightBtn = toolButton(root, 'highlight', 'Highlight');
  if (highlightBtn !== null) {
    setBubbleColorButtonValue(highlightBtn, format.highlight, DEFAULT_HIGHLIGHT_COLOR);
  }
  const styleMenu = currentTextStyleMenu(state);
  syncToolbarSelect(root, '[data-tool-id="text-style"] select, select[aria-label="Text style"]', styleMenu);
  const fontMenu = BUNDLED_FONT_FAMILIES.find((row) => row.family === format.family)?.menuId;
  if (fontMenu !== undefined) {
    syncToolbarSelect(root, '[data-tool-id="font"] select, select[aria-label="Font"]', fontMenu);
  }
  syncToolbarSelect(root, '[data-tool-id="size"] select, select[aria-label="Size"]', `format-size-${format.sizePt}`);
  syncSharedTextFormatToolAvailability(root, state);
}

function slotControls(slot: Element | null): HTMLElement[] {
  if (slot === null) {
    return [];
  }
  if (slot.matches('button, select')) {
    return [slot as HTMLElement];
  }
  return [...slot.querySelectorAll('button, select')] as HTMLElement[];
}

/** Keep every universal tool in the row; disable controls that do not apply to the current selection. */
export function syncSharedTextFormatToolAvailability(root: HTMLElement, state: EditorState): void {
  const active = caretInSharedFormatContext(state);
  for (const id of STATIC_FORMAT_TOOL_ORDER) {
    for (const control of slotControls(root.querySelector(`[data-tool-id="${id}"]`))) {
      setDisabled(control, !active);
    }
  }
}

function syncToolbarSelect(root: HTMLElement, selector: string, value: string): void {
  const select = root.querySelector<HTMLSelectElement>(selector);
  if (select === null) {
    return;
  }
  if (![...select.options].some((option) => option.value === value)) {
    return;
  }
  if (selectShowsValue(select, value)) {
    return;
  }
  setSelectValue(select, value);
}

export function registerSharedTextFormatTools(
  toolbar: CommonToolSink,
  doc: Document,
  run: (menuId: string) => void,
  view?: EditorView,
  options: SharedTextFormatToolsOptions = {},
): SharedTextFormatControls {
  const includeHeadingStyles = options.includeHeadingStyles !== false;
  const textStyleRows = includeHeadingStyles ? TEXT_STYLE_TOOL_OPTIONS : [];
  let styleSelect: HTMLSelectElement | null = null;
  if (textStyleRows.length > 0) {
    const styleWrap = doc.createElement('span');
    styleWrap.className = 'select-wrap';
    styleSelect = doc.createElement('select');
    styleSelect.className = 'bubble-select bubble-select--text-style';
    styleSelect.setAttribute('aria-label', 'Text style');
    styleSelect.title = 'Text style';
    for (const row of textStyleRows) {
      const option = doc.createElement('option');
      option.value = row.menu;
      option.textContent = row.label;
      styleSelect.append(option);
    }
    if (textStyleRows.length === 1) {
      styleSelect.disabled = true;
    }
    const styleSelectEl = styleSelect;
    styleSelectEl.addEventListener('change', () => run(selectedOptionValue(styleSelectEl)));
    styleWrap.append(styleSelectEl);
    toolbar.register({ id: 'text-style', node: styleWrap });
  }

  const fontWrap = doc.createElement('span');
  fontWrap.className = 'select-wrap';
  const fontSelect = doc.createElement('select');
  fontSelect.className = 'bubble-select bubble-select--font';
  fontSelect.setAttribute('aria-label', 'Font');
  fontSelect.title = 'Font';
  for (const row of BUNDLED_FONT_FAMILIES) {
    const option = doc.createElement('option');
    option.value = row.menuId;
    option.textContent = row.family;
    fontSelect.append(option);
  }
  if (view !== undefined) {
    const fontMemory = rememberSelection(view);
    fontSelect.addEventListener('mousedown', () => {
      fontMemory.capture();
    });
    fontSelect.addEventListener('change', () => {
      const menuId = selectedOptionValue(fontSelect);
      fontMemory.restore();
      run(menuId);
    });
  } else {
    fontSelect.addEventListener('change', () => run(selectedOptionValue(fontSelect)));
  }
  fontWrap.append(fontSelect);
  toolbar.register({ id: 'font', node: fontWrap });

  const sizeWrap = doc.createElement('span');
  sizeWrap.className = 'select-wrap';
  const sizeSelect = doc.createElement('select');
  sizeSelect.className = 'bubble-select bubble-select--size';
  sizeSelect.setAttribute('aria-label', 'Size');
  sizeSelect.title = 'Size';
  for (const pt of FONT_SIZE_PT) {
    const option = doc.createElement('option');
    option.value = `format-size-${pt}`;
    option.textContent = String(pt);
    sizeSelect.append(option);
  }
  if (view !== undefined) {
    const sizeMemory = rememberSelection(view);
    sizeSelect.addEventListener('mousedown', () => {
      sizeMemory.capture();
    });
    sizeSelect.addEventListener('change', () => {
      const menuId = selectedOptionValue(sizeSelect);
      sizeMemory.restore();
      run(menuId);
    });
  } else {
    sizeSelect.addEventListener('change', () => run(selectedOptionValue(sizeSelect)));
  }
  const defaultSizeValue = `format-size-${DEFAULT_FONT_SIZE}`;
  for (const option of sizeSelect.options) {
    if (option.value === defaultSizeValue) {
      option.selected = true;
      break;
    }
  }
  sizeWrap.append(sizeSelect);
  toolbar.register({ id: 'size', node: sizeWrap });

  toolbar.divider('div-style');

  for (const mark of [
    { id: 'bold', menu: 'format-bold', icon: 'Bold', title: 'Bold', shortcut: 'Ctrl+B' },
    { id: 'italic', menu: 'format-italic', icon: 'Italic', title: 'Italic', shortcut: 'Ctrl+I' },
    { id: 'underline', menu: 'format-underline', icon: 'Underline', title: 'Underline', shortcut: 'Ctrl+U' },
    { id: 'strikethrough', menu: 'format-strikethrough', icon: 'Strikethrough', title: 'Strikethrough', shortcut: 'Ctrl+Shift+X' },
  ] as const) {
    const btn = bubbleButton(doc, { label: mark.title, icon: mark.icon, title: mark.title, shortcut: mark.shortcut });
    btn.addEventListener('mousedown', (event) => event.preventDefault());
    btn.addEventListener('click', () => run(mark.menu));
    toolbar.register({ id: mark.id, node: btn });
  }

  const colorMemory = view === undefined ? null : rememberSelection(view);
  const textColor = bubbleButton(doc, { label: 'Text colour', icon: 'ALargeSmall', title: 'Text colour' });
  textColor.addEventListener('mousedown', (event) => {
    if (event.target instanceof Element && event.target.closest('input, .bubble-color-menu') !== null) {
      return;
    }
    event.preventDefault();
    colorMemory?.capture();
  });
  attachColorSwatchMenu(textColor, FONT_TEXT_COLORS, (color) => {
    colorMemory?.restore();
    run(`format-text-color:${color}`);
  }, DEFAULT_TEXT_COLOR);
  toolbar.register({ id: 'text-color', node: textColor });

  const highlight = bubbleButton(doc, { label: 'Highlight', icon: 'Highlighter', title: 'Highlight' });
  highlight.addEventListener('mousedown', (event) => {
    if (event.target instanceof Element && event.target.closest('input, .bubble-color-menu') !== null) {
      return;
    }
    event.preventDefault();
    colorMemory?.capture();
  });
  attachColorSwatchMenu(highlight, FONT_HIGHLIGHT_COLORS, (color) => {
    colorMemory?.restore();
    run(`format-highlight:${color}`);
  }, DEFAULT_HIGHLIGHT_COLOR);
  toolbar.register({ id: 'highlight', node: highlight });

  toolbar.divider('div-link');

  const link = bubbleButton(doc, { label: 'Link', icon: 'Link', title: 'Link', shortcut: 'Ctrl+K' });
  link.addEventListener('mousedown', (event) => event.preventDefault());
  link.addEventListener('click', () => run('insert-link'));
  toolbar.register({ id: 'link', node: link });

  toolbar.divider('div-align');

  for (const align of [
    { id: 'align-left', menu: 'format-align-left', icon: 'AlignLeft', title: 'Align left' },
    { id: 'align-center', menu: 'format-align-center', icon: 'AlignCenter', title: 'Align center' },
    { id: 'align-right', menu: 'format-align-right', icon: 'AlignRight', title: 'Align right' },
    { id: 'align-justify', menu: 'format-align-justify', icon: 'AlignJustify', title: 'Justify' },
  ] as const) {
    const btn = bubbleButton(doc, { label: align.title, icon: align.icon, title: align.title });
    btn.dataset.obeliskMenu = align.menu;
    btn.addEventListener('click', (event) => {
      event.preventDefault();
      run(align.menu);
    });
    toolbar.register({ id: align.id, node: btn });
  }

  toolbar.divider('div-lists');

  const lists = doc.createElement('div');
  lists.className = 'bubble-group';
  lists.setAttribute('role', 'group');
  lists.setAttribute('aria-label', 'Lists');
  for (const row of [
    { id: 'bullets', menu: 'block-turn-into-bulleted', icon: 'List', title: 'Bulleted list' },
    { id: 'numbered', menu: 'block-turn-into-numbered', icon: 'ListOrdered', title: 'Numbered list' },
    { id: 'checklist', menu: 'block-turn-into-checklist', icon: 'ListChecks', title: 'Checklist' },
  ] as const) {
    const btn = bubbleButton(doc, { label: row.title, icon: row.icon, title: row.title });
    btn.addEventListener('mousedown', (event) => event.preventDefault());
    btn.addEventListener('click', () => run(row.menu));
    lists.append(btn);
  }
  toolbar.register({ id: 'lists', node: lists });

  toolbar.divider('div-indent');

  const indent = doc.createElement('div');
  indent.className = 'bubble-group';
  indent.setAttribute('role', 'group');
  indent.setAttribute('aria-label', 'Indent');
  for (const row of [
    { menu: 'format-indent-decrease', icon: 'IndentDecrease', title: 'Decrease indent', shortcut: 'Shift+Tab' },
    { menu: 'format-indent-increase', icon: 'IndentIncrease', title: 'Increase indent', shortcut: 'Tab' },
  ] as const) {
    const btn = bubbleButton(doc, { label: row.title, icon: row.icon, title: row.title, shortcut: row.shortcut });
    btn.addEventListener('mousedown', (event) => event.preventDefault());
    btn.addEventListener('click', () => run(row.menu));
    indent.append(btn);
  }
  toolbar.register({ id: 'indent', node: indent });

  toolbar.divider('div-clear');

  const clearFormat = bubbleButton(doc, {
    label: 'Clear formatting',
    icon: 'RemoveFormatting',
    title: 'Clear formatting',
    shortcut: 'Ctrl+Space',
  });
  clearFormat.addEventListener('mousedown', (event) => event.preventDefault());
  clearFormat.addEventListener('click', () => run('format-clear'));
  toolbar.register({ id: 'clear-format', node: clearFormat });

  return { fontSelect, sizeSelect };
}