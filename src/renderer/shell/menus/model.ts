// Menu bar model (FR-02). Key handling reads this data and does not name commands.
// Adding a Menus reference item is a new entry here, not a change to the keyboard code.
//
// enabled is false while the command does not exist. A submenu stays enabled so it
// can open; its children stay disabled until they apply. Should items (Columns,
// Diagram, Drawing, Signature, Date and time) are left out until they exist, and a
// group that would be empty drops its separator. ellipsis marks an item that asks
// for more input before it acts.

export interface MenuItem {
  id: string;
  label: string;
  /** One character, matched without regard to case. Empty when the label has no free character. */
  accessKey: string;
  /** Which copy of accessKey to underline when the label contains it more than once. */
  accessOccurrence?: number;
  shortcut?: string;
  enabled: boolean;
  ellipsis?: boolean;
  checked?: boolean;
  /** View > Pages and Pageless. Exactly one is checked. */
  radio?: boolean;
  command?: string;
  submenu?: readonly MenuEntry[];
}

export interface MenuSeparator {
  id: string;
  separator: true;
}

export type MenuEntry = MenuItem | MenuSeparator;

export interface AppMenu {
  id: string;
  label: string;
  accessKey: string;
  accessOccurrence?: number;
  entries: readonly MenuEntry[];
}

export function isSeparator(entry: MenuEntry): entry is MenuSeparator {
  return 'separator' in entry;
}

export function itemLabel(item: Pick<MenuItem, 'label' | 'ellipsis'>): string {
  return item.ellipsis === true ? `${item.label}…` : item.label;
}

/** Visible label, then the shortcut, so the shortcut is part of the accessible name. */
export function accessibleName(item: Pick<MenuItem, 'label' | 'ellipsis' | 'shortcut'>): string {
  const label = itemLabel(item);
  if (item.shortcut !== undefined && item.shortcut.length > 0) {
    return `${label} ${item.shortcut}`;
  }
  return label;
}

export function accessKeyIndex(label: string, accessKey: string, occurrence = 0): number {
  if (accessKey.length !== 1) {
    return -1;
  }
  const needle = accessKey.toLowerCase();
  let seen = 0;
  for (let index = 0; index < label.length; index += 1) {
    if (label.charAt(index).toLowerCase() !== needle) {
      continue;
    }
    if (seen === occurrence) {
      return index;
    }
    seen += 1;
  }
  return -1;
}

export interface AccessParts {
  before: string;
  key: string;
  after: string;
}

export function accessParts(label: string, accessKey: string, occurrence = 0): AccessParts | null {
  const index = accessKeyIndex(label, accessKey, occurrence);
  if (index < 0) {
    return null;
  }
  return {
    before: label.slice(0, index),
    key: label.slice(index, index + 1),
    after: label.slice(index + 1),
  };
}

interface ItemInit {
  id: string;
  label: string;
  accessKey: string;
  accessOccurrence?: number;
  shortcut?: string;
  enabled?: boolean;
  ellipsis?: boolean;
  checked?: boolean;
  radio?: boolean;
  command?: string;
  submenu?: readonly MenuEntry[];
}

function item(init: ItemInit): MenuItem {
  return {
    enabled: false,
    ...init,
  };
}

function formatItem(init: ItemInit & { id: string }): MenuItem {
  return item({ ...init, enabled: true, command: init.id });
}

function separator(id: string): MenuSeparator {
  return { id, separator: true };
}

function submenu(id: string, label: string, accessKey: string, entries: readonly MenuEntry[], extra: Partial<ItemInit> = {}): MenuItem {
  return item({ id, label, accessKey, enabled: true, submenu: entries, ...extra });
}

const FONT_ITEMS: readonly MenuEntry[] = [
  formatItem({ id: 'format-font-liberation-serif', label: 'Liberation Serif', accessKey: 'l' }),
  formatItem({ id: 'format-font-liberation-sans', label: 'Liberation Sans', accessKey: 's' }),
  formatItem({ id: 'format-font-liberation-mono', label: 'Liberation Mono', accessKey: 'm' }),
  formatItem({ id: 'format-font-caladea', label: 'Caladea', accessKey: 'c' }),
  formatItem({ id: 'format-font-carlito', label: 'Carlito', accessKey: 'a' }),
  formatItem({ id: 'format-font-libertine', label: 'Linux Libertine G', accessKey: 'x' }),
  formatItem({ id: 'format-font-biolinum', label: 'Linux Biolinum G', accessKey: 'b' }),
  formatItem({ id: 'format-font-noto-serif', label: 'Noto Serif', accessKey: 'n' }),
  formatItem({ id: 'format-font-noto-sans', label: 'Noto Sans', accessKey: 't' }),
  formatItem({ id: 'format-font-dancing', label: 'Dancing Script', accessKey: 'p' }),
];

// 11 pt and 18 pt borrow p and t from the "pt" suffix. 24, 28, and 48 have no
// character left that is not already an access key in this submenu.
const FONT_SIZE_ITEMS: readonly MenuEntry[] = [
  formatItem({ id: 'format-size-8', label: '8 pt', accessKey: '8' }),
  formatItem({ id: 'format-size-9', label: '9 pt', accessKey: '9' }),
  formatItem({ id: 'format-size-10', label: '10 pt', accessKey: '1' }),
  formatItem({ id: 'format-size-11', label: '11 pt', accessKey: 'p' }),
  formatItem({ id: 'format-size-12', label: '12 pt', accessKey: '2' }),
  formatItem({ id: 'format-size-14', label: '14 pt', accessKey: '4' }),
  formatItem({ id: 'format-size-16', label: '16 pt', accessKey: '6' }),
  formatItem({ id: 'format-size-18', label: '18 pt', accessKey: 't' }),
  formatItem({ id: 'format-size-20', label: '20 pt', accessKey: '0' }),
  formatItem({ id: 'format-size-24', label: '24 pt', accessKey: '' }),
  formatItem({ id: 'format-size-28', label: '28 pt', accessKey: '' }),
  formatItem({ id: 'format-size-36', label: '36 pt', accessKey: '3' }),
  formatItem({ id: 'format-size-48', label: '48 pt', accessKey: '' }),
  formatItem({ id: 'format-size-72', label: '72 pt', accessKey: '7' }),
];

const TEXT_ITEMS: readonly MenuEntry[] = [
  formatItem({ id: 'format-bold', label: 'Bold', accessKey: 'b', shortcut: 'Ctrl+B' }),
  formatItem({ id: 'format-italic', label: 'Italic', accessKey: 'i', shortcut: 'Ctrl+I' }),
  formatItem({ id: 'format-underline', label: 'Underline', accessKey: 'u', shortcut: 'Ctrl+U' }),
];

export const APP_MENUS: readonly AppMenu[] = [
  {
    id: 'file',
    label: 'File',
    accessKey: 'f',
    entries: [
      item({ id: 'file-new', label: 'New', accessKey: 'n', shortcut: 'Ctrl+N', enabled: true, command: 'new' }),
      submenu('file-template', 'New from template', 't', [
        item({ id: 'file-template-mla', label: 'MLA', accessKey: 'm', command: 'new-mla' }),
      ]),
      item({
        id: 'file-open',
        label: 'Open',
        accessKey: 'o',
        shortcut: 'Ctrl+O',
        ellipsis: true,
        enabled: true,
        command: 'open',
      }),
      separator('file-sep-1'),
      item({
        id: 'file-save',
        label: 'Save',
        accessKey: 's',
        shortcut: 'Ctrl+S',
        enabled: true,
        command: 'save',
      }),
      item({
        id: 'file-save-as',
        label: 'Save as',
        accessKey: 'a',
        accessOccurrence: 1,
        shortcut: 'Ctrl+Shift+S',
        ellipsis: true,
        enabled: true,
        command: 'save-as',
      }),
      separator('file-sep-2'),
      item({
        id: 'file-print',
        label: 'Print',
        accessKey: 'p',
        shortcut: 'Ctrl+P',
        ellipsis: true,
        command: 'print',
      }),
      submenu('file-export', 'Export', 'e', [
        item({ id: 'file-export-pdf', label: 'PDF', accessKey: 'p', ellipsis: true, command: 'export-pdf' }),
        item({ id: 'file-export-word', label: 'Word', accessKey: 'w', ellipsis: true, command: 'export-word' }),
        item({ id: 'file-export-markdown', label: 'Markdown', accessKey: 'm', ellipsis: true, command: 'export-markdown' }),
      ], { shortcut: 'Ctrl+Shift+E', command: 'export' }),
      separator('file-sep-3'),
      item({
        id: 'file-close',
        label: 'Close tab',
        accessKey: 'c',
        shortcut: 'Ctrl+W',
        enabled: true,
        command: 'close-tab',
      }),
      item({ id: 'file-exit', label: 'Exit', accessKey: 'x', enabled: true, command: 'exit' }),
    ],
  },
  {
    id: 'edit',
    label: 'Edit',
    accessKey: 'e',
    entries: [
      item({ id: 'edit-undo', label: 'Undo', accessKey: 'u', shortcut: 'Ctrl+Z', command: 'edit-undo' }),
      item({ id: 'edit-redo', label: 'Redo', accessKey: 'r', shortcut: 'Ctrl+Y', command: 'edit-redo' }),
      separator('edit-sep-1'),
      item({ id: 'edit-cut', label: 'Cut', accessKey: 't', shortcut: 'Ctrl+X', command: 'edit-cut' }),
      item({ id: 'edit-copy', label: 'Copy', accessKey: 'c', shortcut: 'Ctrl+C', command: 'edit-copy' }),
      item({ id: 'edit-paste', label: 'Paste', accessKey: 'p', shortcut: 'Ctrl+V', command: 'edit-paste' }),
      item({
        id: 'edit-paste-plain',
        label: 'Paste as plain text',
        accessKey: 'l',
        shortcut: 'Ctrl+Shift+V',
        command: 'edit-paste-plain',
      }),
      item({ id: 'edit-duplicate', label: 'Duplicate', accessKey: 'd', shortcut: 'Ctrl+Shift+D', command: 'edit-duplicate' }),
      item({ id: 'edit-select-all', label: 'Select all', accessKey: 's', shortcut: 'Ctrl+A', command: 'edit-select-all' }),
      separator('edit-sep-2'),
      item({ id: 'edit-find', label: 'Find', accessKey: 'f', shortcut: 'Ctrl+F', command: 'edit-find' }),
      item({ id: 'edit-replace', label: 'Replace', accessKey: 'e', shortcut: 'Ctrl+H', command: 'edit-replace' }),
    ],
  },
  {
    id: 'insert',
    label: 'Insert',
    accessKey: 'i',
    entries: [
      item({ id: 'insert-text', label: 'Text', accessKey: 'x', command: 'insert-text' }),
      item({ id: 'insert-heading-1', label: 'Heading 1', accessKey: '1', command: 'insert-heading-1' }),
      item({ id: 'insert-heading-2', label: 'Heading 2', accessKey: '2', command: 'insert-heading-2' }),
      item({ id: 'insert-heading-3', label: 'Heading 3', accessKey: '3', command: 'insert-heading-3' }),
      separator('insert-sep-1'),
      item({ id: 'insert-bulleted', label: 'Bulleted list', accessKey: 'b', command: 'insert-bulleted' }),
      item({ id: 'insert-numbered', label: 'Numbered list', accessKey: 'n', command: 'insert-numbered' }),
      item({ id: 'insert-checklist', label: 'Checklist', accessKey: 'k', command: 'insert-checklist' }),
      separator('insert-sep-2'),
      item({ id: 'insert-quote', label: 'Quote', accessKey: 'q', command: 'insert-quote' }),
      item({ id: 'insert-code', label: 'Code block', accessKey: 'c', command: 'insert-code' }),
      separator('insert-sep-3'),
      item({ id: 'insert-columns', label: 'Columns', accessKey: 'm', command: 'insert-columns' }),
      separator('insert-sep-4'),
      item({ id: 'insert-table', label: 'Table', accessKey: 't', command: 'insert-table' }),
      item({ id: 'insert-image', label: 'Image', accessKey: 'i', ellipsis: true, command: 'insert-image' }),
      item({ id: 'insert-equation', label: 'Equation', accessKey: 'e', command: 'insert-equation' }),
      item({ id: 'insert-diagram', label: 'Diagram', accessKey: 'g', command: 'insert-diagram' }),
      item({ id: 'insert-drawing', label: 'Drawing', accessKey: 'w', command: 'insert-drawing' }),
      item({ id: 'insert-signature', label: 'Signature', accessKey: 'u', command: 'insert-signature' }),
      item({
        id: 'insert-date-time',
        label: 'Date and time',
        accessKey: 'a',
        ellipsis: true,
        command: 'insert-date-time',
      }),
      separator('insert-sep-5'),
      item({ id: 'insert-link', label: 'Link', accessKey: 'l', shortcut: 'Ctrl+K', ellipsis: true, command: 'insert-link' }),
      separator('insert-sep-6'),
      item({ id: 'insert-horizontal', label: 'Horizontal line', accessKey: 'h', command: 'insert-horizontal' }),
      item({ id: 'insert-page-break', label: 'Page break', accessKey: 'p', shortcut: 'Ctrl+Enter', command: 'insert-page-break' }),
      separator('insert-sep-7'),
      submenu('insert-page-number', 'Page number', 'r', [
        item({ id: 'insert-page-number-decimal', label: '1, 2, 3', accessKey: '1', command: 'insert-page-number-decimal' }),
        item({ id: 'insert-page-number-roman', label: 'i, ii, iii', accessKey: 'i', command: 'insert-page-number-roman' }),
        item({ id: 'insert-page-number-page-of-n', label: 'Page 1 of N', accessKey: 'p', command: 'insert-page-number-page-of-n' }),
      ]),
      item({ id: 'insert-page-count', label: 'Page count', accessKey: 'o', command: 'insert-page-count' }),
    ],
  },
  {
    id: 'format',
    label: 'Format',
    accessKey: 'o',
    entries: [
      formatItem({
        id: 'format-font-dialog',
        label: 'Font',
        accessKey: 'f',
        ellipsis: true,
        shortcut: 'Ctrl+D',
        command: 'format-font-dialog',
      }),
      submenu('format-text', 'Text', 't', TEXT_ITEMS),
      submenu('format-font', 'Font family', 'm', FONT_ITEMS),
      submenu('format-size', 'Font size', 'z', FONT_SIZE_ITEMS),
      item({
        id: 'format-paragraph',
        label: 'Paragraph',
        accessKey: 'a',
        ellipsis: true,
        command: 'format-paragraph',
      }),
      separator('format-align-sep'),
      formatItem({ id: 'format-align-left', label: 'Align left', accessKey: 'l', shortcut: 'Ctrl+L' }),
      formatItem({ id: 'format-align-center', label: 'Align center', accessKey: 'e', shortcut: 'Ctrl+E' }),
      formatItem({ id: 'format-align-right', label: 'Align right', accessKey: 'r', shortcut: 'Ctrl+R' }),
      formatItem({ id: 'format-align-justify', label: 'Justify', accessKey: 'j', shortcut: 'Ctrl+J' }),
      formatItem({ id: 'format-indent-increase', label: 'Increase indent', accessKey: 'i', shortcut: 'Tab' }),
      formatItem({ id: 'format-indent-decrease', label: 'Decrease indent', accessKey: 'd', shortcut: 'Shift+Tab' }),
      formatItem({ id: 'format-clear', label: 'Clear formatting', accessKey: 'c', shortcut: 'Ctrl+Space' }),
      separator('format-sep-1'),
      item({ id: 'format-picture', label: 'Picture', accessKey: 'p', ellipsis: true, command: 'format-picture' }),
      item({ id: 'format-page-setup', label: 'Page setup', accessKey: 'u', ellipsis: true, command: 'format-page-setup' }),
      item({ id: 'format-header', label: 'Header and footer', accessKey: 'h', command: 'format-header' }),
    ],
  },
  {
    id: 'tools',
    label: 'Tools',
    accessKey: 't',
    entries: [
      item({ id: 'tools-spelling', label: 'Spell check', accessKey: 'p', checked: true, command: 'tools-spelling' }),
      item({
        id: 'tools-settings',
        label: 'Settings',
        accessKey: 's',
        shortcut: 'Ctrl+comma',
        enabled: true,
        command: 'settings',
      }),
    ],
  },
  {
    id: 'view',
    label: 'View',
    accessKey: 'v',
    entries: [
      item({ id: 'view-pages', label: 'Pages', accessKey: 'p', command: 'view-pages', radio: true }),
      item({ id: 'view-pageless', label: 'Pageless', accessKey: 'g', command: 'view-pageless', radio: true }),
      separator('view-pageless-width-sep'),
      item({
        id: 'view-pageless-width-narrow',
        label: 'Narrow',
        accessKey: 'a',
        command: 'view-pageless-width-narrow',
        radio: true,
      }),
      item({
        id: 'view-pageless-width-medium',
        label: 'Medium',
        accessKey: 'e',
        command: 'view-pageless-width-medium',
        radio: true,
      }),
      item({
        id: 'view-pageless-width-wide',
        label: 'Wide',
        accessKey: 'w',
        command: 'view-pageless-width-wide',
        radio: true,
      }),
      separator('view-sep-1'),
      item({ id: 'view-zoom-in', label: 'Zoom in', accessKey: 'i', shortcut: 'Ctrl++', command: 'view-zoom-in' }),
      item({ id: 'view-zoom-out', label: 'Zoom out', accessKey: 'o', accessOccurrence: 2, shortcut: 'Ctrl+-', command: 'view-zoom-out' }),
      item({ id: 'view-zoom-100', label: 'Zoom to 100%', accessKey: '1', shortcut: 'Ctrl+0', command: 'view-zoom-100' }),
    ],
  },
  {
    id: 'help',
    label: 'Help',
    accessKey: 'h',
    entries: [
      item({ id: 'help-shortcuts', label: 'Keyboard shortcuts', accessKey: 'k', command: 'shortcuts' }),
      item({ id: 'help-about', label: 'About Obelisk', accessKey: 'a', command: 'about' }),
    ],
  },
];

export function menuHasCheck(entries: readonly MenuEntry[]): boolean {
  return entries.some((entry) => !isSeparator(entry) && entry.checked === true);
}
