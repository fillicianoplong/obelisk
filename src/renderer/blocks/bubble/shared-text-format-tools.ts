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
import { isLineSpacingRule } from '../../../shared/schema/line-spacing.js';
import { bubbleButton, type BubbleToolRegistration } from './bubble-toolbar.js';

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

function setPressed(button: HTMLElement | null, on: boolean): void {
  if (button === null) {
    return;
  }
  button.setAttribute('aria-pressed', on ? 'true' : 'false');
  button.classList.toggle('is-on', on);
}

function setSelectValue(select: HTMLSelectElement, value: string): void {
  for (const option of select.querySelectorAll('option')) {
    option.selected = option.value === value;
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

const LINE_SPACING_TOOL_OPTIONS = [
  { menu: 'format-line-single', label: '1.0', value: 'single' },
  { menu: 'format-line-115', label: '1.15', value: '1.15' },
  { menu: 'format-line-150', label: '1.5', value: '1.5' },
  { menu: 'format-line-double', label: '2.0', value: 'double' },
] as const;

const SPACE_TOOL_OPTIONS = [
  { menu: 'format-space-before-0', label: 'Before 0 pt', group: 'before', value: 0 },
  { menu: 'format-space-before-12', label: 'Before 12 pt', group: 'before', value: 12 },
  { menu: 'format-space-after-0', label: 'After 0 pt', group: 'after', value: 0 },
  { menu: 'format-space-after-12', label: 'After 12 pt', group: 'after', value: 12 },
] as const;

function defaultLineSpacingFromRoot(root: HTMLElement): string {
  const sheet = root.closest('.page-sheet, .page-region');
  const value = sheet?.getAttribute('data-default-line-spacing');
  return typeof value === 'string' && value.length > 0 ? value : 'single';
}

function currentParagraphAttrs(state: EditorState, root: HTMLElement): {
  lineSpacing: string;
  spaceBefore: number;
  spaceAfter: number;
} | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === 'paragraph' || node.type.name === 'heading') {
      const lineSpacing = typeof node.attrs.lineSpacing === 'string' && isLineSpacingRule(node.attrs.lineSpacing)
        ? node.attrs.lineSpacing
        : defaultLineSpacingFromRoot(root);
      return {
        lineSpacing,
        spaceBefore: Number(node.attrs.spaceBefore ?? 0),
        spaceAfter: Number(node.attrs.spaceAfter ?? 0),
      };
    }
  }
  return null;
}

function lineSpacingMenuValue(lineSpacing: string): string {
  const row = LINE_SPACING_TOOL_OPTIONS.find((entry) => entry.value === lineSpacing);
  return row?.menu ?? 'format-line-single';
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
  const align = currentAlign(state);
  setPressed(toolButton(root, 'align-left', 'Align left'), align === 'left');
  setPressed(toolButton(root, 'align-center', 'Align center'), align === 'center');
  setPressed(toolButton(root, 'align-right', 'Align right'), align === 'right');
  setPressed(toolButton(root, 'align-justify', 'Justify'), align === 'justify');
  const list = currentList(state);
  setPressed(toolButton(root, 'lists', 'Bulleted list'), list === 'bullets');
  setPressed(toolButton(root, 'lists', 'Numbered list'), list === 'numbered');
  setPressed(toolButton(root, 'lists', 'Checklist'), list === 'checklist');

  const fontMenu = BUNDLED_FONT_FAMILIES.find((row) => row.family === format.family)?.menuId;
  const fontSelect = root.querySelector<HTMLSelectElement>('[data-tool-id="font"] select, select[aria-label="Font"]');
  if (fontSelect !== null && fontMenu !== undefined && fontSelect.value !== fontMenu) {
    setSelectValue(fontSelect, fontMenu);
  }
  const sizeValue = `format-size-${format.sizePt}`;
  const sizeSelect = root.querySelector<HTMLSelectElement>('[data-tool-id="size"] select, select[aria-label="Size"]');
  if (sizeSelect !== null && [...sizeSelect.options].some((option) => option.value === sizeValue)) {
    setSelectValue(sizeSelect, sizeValue);
  }
  const paragraph = currentParagraphAttrs(state, root);
  const lineSelect = root.querySelector<HTMLSelectElement>('[data-tool-id="line-spacing"] select, select[aria-label="Line spacing"]');
  if (lineSelect !== null && paragraph !== null) {
    setSelectValue(lineSelect, lineSpacingMenuValue(paragraph.lineSpacing));
  }
  const spaceSelect = root.querySelector<HTMLSelectElement>('[data-tool-id="paragraph-space"] select, select[aria-label="Paragraph spacing"]');
  if (spaceSelect !== null && paragraph !== null) {
    const before = SPACE_TOOL_OPTIONS.find((entry) => entry.group === 'before' && entry.value === paragraph.spaceBefore);
    const after = SPACE_TOOL_OPTIONS.find((entry) => entry.group === 'after' && entry.value === paragraph.spaceAfter);
    const menu = before?.menu ?? 'format-space-before-0';
    const combined = `${menu}|${after?.menu ?? 'format-space-after-0'}`;
    if ([...spaceSelect.options].some((option) => option.value === combined)) {
      setSelectValue(spaceSelect, combined);
    }
  }
  const textColorBtn = toolButton(root, 'text-color', 'Text colour');
  if (textColorBtn !== null) {
    setBubbleColorButtonValue(textColorBtn, format.textColor, DEFAULT_TEXT_COLOR);
  }
  const highlightBtn = toolButton(root, 'highlight', 'Highlight');
  if (highlightBtn !== null) {
    setBubbleColorButtonValue(highlightBtn, format.highlight, DEFAULT_HIGHLIGHT_COLOR);
  }
}

export function registerSharedTextFormatTools(
  toolbar: CommonToolSink,
  doc: Document,
  run: (menuId: string) => void,
  view?: EditorView,
): SharedTextFormatControls {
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
  fontSelect.addEventListener('change', () => run(fontSelect.value));
  if (view !== undefined) {
    const fontMemory = rememberSelection(view);
    fontSelect.addEventListener('mousedown', () => {
      fontMemory.capture();
    });
    fontSelect.addEventListener('change', () => {
      fontMemory.restore();
    }, true);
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
  sizeSelect.addEventListener('change', () => run(sizeSelect.value));
  if (view !== undefined) {
    const sizeMemory = rememberSelection(view);
    sizeSelect.addEventListener('mousedown', () => {
      sizeMemory.capture();
    });
    sizeSelect.addEventListener('change', () => {
      sizeMemory.restore();
    }, true);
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
  ] as const) {
    const btn = bubbleButton(doc, { label: mark.title, icon: mark.icon, title: mark.title, shortcut: mark.shortcut });
    btn.addEventListener('mousedown', (event) => event.preventDefault());
    btn.addEventListener('click', () => run(mark.menu));
    toolbar.register({ id: mark.id, node: btn });
  }

  const colorMemory = view === undefined ? null : rememberSelection(view);
  const textColor = bubbleButton(doc, { label: 'Text colour', icon: 'Baseline', title: 'Text colour' });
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

  const lineWrap = doc.createElement('span');
  lineWrap.className = 'select-wrap';
  const lineSelect = doc.createElement('select');
  lineSelect.className = 'bubble-select bubble-select--line-spacing';
  lineSelect.setAttribute('aria-label', 'Line spacing');
  lineSelect.title = 'Line spacing';
  for (const row of LINE_SPACING_TOOL_OPTIONS) {
    const option = doc.createElement('option');
    option.value = row.menu;
    option.textContent = row.label;
    lineSelect.append(option);
  }
  lineSelect.addEventListener('change', () => run(lineSelect.value));
  if (view !== undefined) {
    const lineMemory = rememberSelection(view);
    lineSelect.addEventListener('mousedown', () => {
      lineMemory.capture();
    });
    lineSelect.addEventListener('change', () => {
      lineMemory.restore();
    }, true);
  }
  lineWrap.append(lineSelect);
  toolbar.register({ id: 'line-spacing', node: lineWrap });

  const spaceWrap = doc.createElement('span');
  spaceWrap.className = 'select-wrap';
  const spaceSelect = doc.createElement('select');
  spaceSelect.className = 'bubble-select bubble-select--paragraph-space';
  spaceSelect.setAttribute('aria-label', 'Paragraph spacing');
  spaceSelect.title = 'Spacing before and after';
  for (const before of SPACE_TOOL_OPTIONS.filter((row) => row.group === 'before')) {
    for (const after of SPACE_TOOL_OPTIONS.filter((row) => row.group === 'after')) {
      const option = doc.createElement('option');
      option.value = `${before.menu}|${after.menu}`;
      option.textContent = `${before.label}, ${after.label.toLowerCase()}`;
      spaceSelect.append(option);
    }
  }
  spaceSelect.addEventListener('change', () => {
    const [beforeMenu, afterMenu] = spaceSelect.value.split('|');
    if (beforeMenu !== undefined && beforeMenu.length > 0) {
      run(beforeMenu);
    }
    if (afterMenu !== undefined && afterMenu.length > 0) {
      run(afterMenu);
    }
  });
  if (view !== undefined) {
    const spaceMemory = rememberSelection(view);
    spaceSelect.addEventListener('mousedown', () => {
      spaceMemory.capture();
    });
    spaceSelect.addEventListener('change', () => {
      spaceMemory.restore();
    }, true);
  }
  spaceWrap.append(spaceSelect);
  toolbar.register({ id: 'paragraph-space', node: spaceWrap });

  toolbar.divider('div-align');

  for (const align of [
    { id: 'align-left', menu: 'format-align-left', icon: 'AlignLeft', title: 'Align left' },
    { id: 'align-center', menu: 'format-align-center', icon: 'AlignCenter', title: 'Align center' },
    { id: 'align-right', menu: 'format-align-right', icon: 'AlignRight', title: 'Align right' },
    { id: 'align-justify', menu: 'format-align-justify', icon: 'AlignJustify', title: 'Justify' },
  ] as const) {
    const btn = bubbleButton(doc, { label: align.title, icon: align.icon, title: align.title });
    btn.addEventListener('mousedown', (event) => event.preventDefault());
    btn.addEventListener('click', () => run(align.menu));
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

  return { fontSelect, sizeSelect };
}