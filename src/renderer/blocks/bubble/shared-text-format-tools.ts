import { BUNDLED_FONT_FAMILIES } from '../../../shared/fonts/manifest.js';
import { DEFAULT_FONT_SIZE, FONT_SIZE_PT } from '../../editor/format/reference.js';
import { BubbleToolbar, bubbleButton } from './bubble-toolbar.js';

export interface SharedTextFormatControls {
  fontSelect: HTMLSelectElement;
  sizeSelect: HTMLSelectElement;
}

export function registerSharedTextFormatTools(
  toolbar: BubbleToolbar,
  doc: Document,
  run: (menuId: string) => void,
): SharedTextFormatControls {
  const fontWrap = doc.createElement('span');
  fontWrap.className = 'select-wrap';
  const fontSelect = doc.createElement('select');
  fontSelect.className = 'bubble-select bubble-select--font';
  fontSelect.setAttribute('aria-label', 'Font');
  for (const row of BUNDLED_FONT_FAMILIES) {
    const option = doc.createElement('option');
    option.value = row.menuId;
    option.textContent = row.family;
    fontSelect.append(option);
  }
  fontSelect.addEventListener('change', () => run(fontSelect.value));
  fontWrap.append(fontSelect);
  toolbar.register({ id: 'font', node: fontWrap, overflowFirst: true });

  const sizeWrap = doc.createElement('span');
  sizeWrap.className = 'select-wrap';
  const sizeSelect = doc.createElement('select');
  sizeSelect.className = 'bubble-select bubble-select--size';
  sizeSelect.setAttribute('aria-label', 'Size');
  for (const pt of FONT_SIZE_PT) {
    const option = doc.createElement('option');
    option.value = `format-size-${pt}`;
    option.textContent = String(pt);
    sizeSelect.append(option);
  }
  sizeSelect.addEventListener('change', () => run(sizeSelect.value));
  const defaultSizeValue = `format-size-${DEFAULT_FONT_SIZE}`;
  for (const option of sizeSelect.options) {
    if (option.value === defaultSizeValue) {
      option.selected = true;
      break;
    }
  }
  sizeWrap.append(sizeSelect);
  toolbar.register({ id: 'size', node: sizeWrap, overflowFirst: true });

  for (const mark of [
    { id: 'bold', menu: 'format-bold', icon: 'Bold', title: 'Bold' },
    { id: 'italic', menu: 'format-italic', icon: 'Italic', title: 'Italic' },
    { id: 'underline', menu: 'format-underline', icon: 'Underline', title: 'Underline' },
  ] as const) {
    const btn = bubbleButton(doc, { label: mark.title, icon: mark.icon, title: mark.title });
    btn.addEventListener('mousedown', (event) => event.preventDefault());
    btn.addEventListener('click', () => run(mark.menu));
    toolbar.register({ id: mark.id, node: btn, overflowFirst: true });
  }

  const textColor = bubbleButton(doc, { label: 'Text colour', icon: 'Baseline', title: 'Text colour' });
  textColor.addEventListener('mousedown', (event) => event.preventDefault());
  textColor.addEventListener('click', () => run('format-text-color'));
  toolbar.register({ id: 'text-color', node: textColor, overflowFirst: true });

  const highlight = bubbleButton(doc, { label: 'Highlight', icon: 'Highlighter', title: 'Highlight' });
  highlight.addEventListener('mousedown', (event) => event.preventDefault());
  highlight.addEventListener('click', () => run('format-highlight'));
  toolbar.register({ id: 'highlight', node: highlight, overflowFirst: true });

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
    toolbar.register({ id: align.id, node: btn, overflowFirst: true });
  }

  const lists = doc.createElement('div');
  lists.className = 'bubble-seg';
  lists.setAttribute('role', 'group');
  lists.setAttribute('aria-label', 'Lists');
  for (const row of [
    { id: 'bullets', menu: 'insert-bulleted', icon: 'List', title: 'Bulleted list' },
    { id: 'numbered', menu: 'insert-numbered', icon: 'ListOrdered', title: 'Numbered list' },
    { id: 'checklist', menu: 'insert-checklist', icon: 'ListChecks', title: 'Checklist' },
  ] as const) {
    const btn = bubbleButton(doc, { label: row.title, icon: row.icon, title: row.title });
    btn.addEventListener('mousedown', (event) => event.preventDefault());
    btn.addEventListener('click', () => run(row.menu));
    lists.append(btn);
  }
  toolbar.register({ id: 'lists', node: lists, overflowFirst: true });

  return { fontSelect, sizeSelect };
}