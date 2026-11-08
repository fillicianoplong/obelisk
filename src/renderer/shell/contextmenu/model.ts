import type { MenuEntry, MenuItem } from '../menus/model.js';
import { isSeparator, itemLabel } from '../menus/model.js';
import { BLOCK_KIND_CHOICES } from '../../editor/slash/reference.js';

interface ItemInit {
  id: string;
  label: string;
  accessKey: string;
  accessOccurrence?: number;
  shortcut?: string;
  enabled?: boolean;
  ellipsis?: boolean;
  command?: string;
  submenu?: readonly MenuEntry[];
}

function item(init: ItemInit): MenuItem {
  return {
    enabled: false,
    ...init,
  };
}

function separator(id: string) {
  return { id, separator: true as const };
}

function submenu(id: string, label: string, accessKey: string, entries: readonly MenuEntry[], extra: Partial<ItemInit> = {}): MenuItem {
  return item({ id, label, accessKey, enabled: true, submenu: entries, ...extra });
}

const TURN_INTO_ITEMS: readonly MenuEntry[] = BLOCK_KIND_CHOICES.map((choice) => item({
  id: `block-turn-into-${choice.id}`,
  label: choice.label,
  accessKey: choice.accessKey,
  command: `block-turn-into-${choice.id}`,
}));

function insertBlockItems(side: 'above' | 'below'): readonly MenuEntry[] {
  return BLOCK_KIND_CHOICES.map((choice) => item({
    id: `insert-block-${side}-${choice.id}`,
    label: choice.label,
    accessKey: choice.accessKey,
    command: `insert-block-${side}-${choice.id}`,
  }));
}

export type InsertBlockSide = 'above' | 'below';

function blockActionItems(): MenuEntry[] {
  return [
    submenu('block-turn-into', 'Turn into', 'u', TURN_INTO_ITEMS),
    separator('ctx-block-actions-sep-1'),
    item({ id: 'edit-duplicate', label: 'Duplicate', accessKey: 'd', shortcut: 'Ctrl+Shift+D', command: 'edit-duplicate' }),
    separator('ctx-block-actions-sep-2'),
    submenu('block-insert', 'Insert', 'i', [
      item({ id: 'block-insert-above', label: 'Above', accessKey: 'a', command: 'block-insert-above' }),
      item({ id: 'block-insert-below', label: 'Below', accessKey: 'b', accessOccurrence: 1, command: 'block-insert-below' }),
      separator('block-insert-sep-types'),
      submenu('block-insert-above-types', 'Block above', 'o', insertBlockItems('above')),
      submenu('block-insert-below-types', 'Block below', 'w', insertBlockItems('below')),
    ]),
    separator('ctx-block-actions-sep-3'),
    item({
      id: 'block-move-up',
      label: 'Move up',
      accessKey: 'u',
      accessOccurrence: 1,
      shortcut: 'Alt+Shift+Up',
      command: 'block-move-up',
    }),
    item({
      id: 'block-move-down',
      label: 'Move down',
      accessKey: 'w',
      shortcut: 'Alt+Shift+Down',
      command: 'block-move-down',
    }),
    separator('ctx-block-actions-sep-4'),
    item({ id: 'block-delete', label: 'Delete', accessKey: 'e', shortcut: 'Del', command: 'block-delete' }),
  ];
}

export const TEXT_MENU_ENTRIES: readonly MenuEntry[] = [
  item({ id: 'ctx-spelling', label: 'Spelling suggestions', accessKey: 's' }),
  separator('ctx-text-sep-1'),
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
  item({ id: 'edit-select-all', label: 'Select all', accessKey: 'a', shortcut: 'Ctrl+A', command: 'edit-select-all' }),
  item({ id: 'insert-link', label: 'Link', accessKey: 'k', shortcut: 'Ctrl+K', ellipsis: true, command: 'insert-link' }),
  item({ id: 'format-clear', label: 'Clear formatting', accessKey: 'r', shortcut: 'Ctrl+Space', command: 'format-clear' }),
];

/** Block grip menu: full flat action list (unchanged layout). */
export function blockHandleEntries(options: { omitTurnInto?: boolean } = {}): MenuEntry[] {
  const entries: MenuEntry[] = [
    item({ id: 'edit-cut', label: 'Cut', accessKey: 't', shortcut: 'Ctrl+X', command: 'edit-cut' }),
    item({ id: 'edit-copy', label: 'Copy', accessKey: 'c', shortcut: 'Ctrl+C', command: 'edit-copy' }),
    item({ id: 'edit-paste', label: 'Paste', accessKey: 'p', shortcut: 'Ctrl+V', command: 'edit-paste' }),
    item({ id: 'edit-duplicate', label: 'Duplicate', accessKey: 'd', shortcut: 'Ctrl+Shift+D', command: 'edit-duplicate' }),
    item({ id: 'block-delete', label: 'Delete', accessKey: 'e', command: 'block-delete' }),
  ];
  if (options.omitTurnInto !== true) {
    entries.push(submenu('block-turn-into', 'Turn into', 'u', TURN_INTO_ITEMS));
  }
  entries.push(
    submenu('block-insert', 'Insert', 'i', [
      item({ id: 'block-insert-above', label: 'Above', accessKey: 'a', command: 'block-insert-above' }),
      item({ id: 'block-insert-below', label: 'Below', accessKey: 'b', accessOccurrence: 1, command: 'block-insert-below' }),
    ]),
    item({ id: 'block-move-up', label: 'Move up', accessKey: 'u', accessOccurrence: 1, command: 'block-move-up' }),
    item({ id: 'block-move-down', label: 'Move down', accessKey: 'w', command: 'block-move-down' }),
  );
  return entries;
}

function blockActionsFlat(options: { omitTurnInto?: boolean } = {}): MenuEntry[] {
  const items = blockActionItems();
  return options.omitTurnInto === true
    ? items.filter((entry) => !isSeparator(entry) && entry.id !== 'block-turn-into')
    : items;
}

function blockSpecificSubmenu(label: string, own: readonly MenuEntry[]): MenuEntry[] {
  if (own.length === 0) {
    return [];
  }
  return [submenu('ctx-block-specific', label, 'o', own)];
}

/** Clipboard and text edits, the block's own items, then one Block submenu. */
export function unifiedBlockContextMenu(
  specificLabel: string,
  own: readonly MenuEntry[],
  options: { omitTurnInto?: boolean; insertSide?: InsertBlockSide } = {},
): MenuEntry[] {
  return joinSections([
    blockActionsFlat(options),
    TEXT_MENU_ENTRIES,
    blockSpecificSubmenu(specificLabel, own),
  ]);
}

function blockMenuWithClipboard(
  specificLabel: string,
  own: readonly MenuEntry[],
  options: { omitTurnInto?: boolean; insertSide?: InsertBlockSide } = {},
): MenuEntry[] {
  return unifiedBlockContextMenu(specificLabel, own, options);
}

/** Clipboard, optional block items, then Block submenu. */
export function blockContextEntries(options: { omitTurnInto?: boolean; insertSide?: InsertBlockSide } = {}): MenuEntry[] {
  return blockMenuWithClipboard('Paragraph', [], options);
}

const PARAGRAPH_FORMAT_ITEM: MenuItem = item({
  id: 'format-paragraph',
  label: 'Paragraph',
  accessKey: 'p',
  ellipsis: true,
  command: 'format-paragraph',
});

/** Text selection: spelling and clipboard first, then flat block actions and Paragraph…. */
export function paragraphBlockContextEntries(options: { omitTurnInto?: boolean; insertSide?: InsertBlockSide } = {}): MenuEntry[] {
  return joinSections([
    TEXT_MENU_ENTRIES,
    blockActionsFlat(options),
    blockSpecificSubmenu('Paragraph', [PARAGRAPH_FORMAT_ITEM]),
  ]);
}

const TABLE_CELL_TRIM_WHEN_EMPTY = new Set([
  'edit-cut',
  'edit-copy',
  'format-clear',
  'insert-link',
  'edit-paste-plain',
]);

/** Table cell context: row/column actions first, then clipboard and block actions. */
export function tableCellContextEntries(
  options: {
    omitTurnInto?: boolean;
    insertSide?: InsertBlockSide;
    selectionEmpty?: boolean;
    tableCellEmpty?: boolean;
  } = {},
): MenuEntry[] {
  const trimText = options.selectionEmpty === true && options.tableCellEmpty === true;
  const textEntries = trimText
    ? []
    : TEXT_MENU_ENTRIES;
  return joinSections([
    [...TABLE_OWN],
    textEntries,
    blockActionsFlat(options),
  ]);
}

export function pruneContextMenuForTarget(
  entries: readonly MenuEntry[],
  kind: ContextTargetKind,
  options: { selectionEmpty?: boolean; tableCellEmpty?: boolean },
): MenuEntry[] {
  if (kind !== 'table-cell' || options.selectionEmpty !== true || options.tableCellEmpty !== true) {
    return [...entries];
  }
  const out: MenuEntry[] = [];
  for (const entry of entries) {
    if (!isSeparator(entry) && TABLE_CELL_TRIM_WHEN_EMPTY.has(entry.id)) {
      continue;
    }
    out.push(entry);
  }
  return out;
}

const TABLE_OWN: readonly MenuEntry[] = [
  item({ id: 'table-insert-row-above', label: 'Insert row above', accessKey: 'a', command: 'table-insert-row-above' }),
  item({ id: 'table-insert-row-below', label: 'Insert row below', accessKey: 'b', command: 'table-insert-row-below' }),
  item({ id: 'table-insert-column-left', label: 'Insert column left', accessKey: 'l', command: 'table-insert-column-left' }),
  item({ id: 'table-insert-column-right', label: 'Insert column right', accessKey: 'r', command: 'table-insert-column-right' }),
  separator('table-sep-1'),
  item({ id: 'table-delete-row', label: 'Delete row', accessKey: 'd', command: 'table-delete-row' }),
  item({ id: 'table-delete-column', label: 'Delete column', accessKey: 'e', command: 'table-delete-column' }),
  item({ id: 'table-delete-table', label: 'Delete table', accessKey: 't', command: 'table-delete-table' }),
  separator('table-sep-2'),
  item({ id: 'table-sort-ascending', label: 'Sort ascending', accessKey: 's', command: 'table-sort-ascending' }),
  item({ id: 'table-sort-descending', label: 'Sort descending', accessKey: 'o', command: 'table-sort-descending' }),
  item({ id: 'table-header-row', label: 'Header row', accessKey: 'h', command: 'table-header-row' }),
];

const IMAGE_OWN: readonly MenuEntry[] = [
  item({ id: 'image-alt-text', label: 'Alt text', accessKey: 'a', ellipsis: true, command: 'image-alt-text' }),
  item({ id: 'image-rotate-left', label: 'Rotate left', accessKey: 'l', command: 'image-rotate-left' }),
  item({ id: 'image-rotate-right', label: 'Rotate right', accessKey: 'r', command: 'image-rotate-right' }),
  item({ id: 'image-flip-horizontal', label: 'Flip horizontal', accessKey: 'h', command: 'image-flip-horizontal' }),
  item({ id: 'image-flip-vertical', label: 'Flip vertical', accessKey: 'v', command: 'image-flip-vertical' }),
  item({ id: 'image-draw', label: 'Draw on image', accessKey: 'w', command: 'image-draw' }),
  item({ id: 'image-reset-size', label: 'Reset size', accessKey: 's', command: 'image-reset-size' }),
  item({ id: 'image-replace', label: 'Replace', accessKey: 'p', ellipsis: true, command: 'image-replace' }),
];

const EQUATION_BLOCK_OWN: readonly MenuEntry[] = [
  item({ id: 'equation-edit-latex', label: 'Edit LaTeX', accessKey: 'e' }),
  item({ id: 'equation-copy-latex', label: 'Copy LaTeX', accessKey: 'c' }),
];

const COLUMN_OWN: readonly MenuEntry[] = [
  item({ id: 'column-add', label: 'Add column', accessKey: 'a', command: 'column-add' }),
  item({ id: 'column-remove', label: 'Remove column', accessKey: 'r', command: 'column-remove' }),
  item({ id: 'column-even-widths', label: 'Even widths', accessKey: 'e', command: 'column-even-widths' }),
];

const DRAWING_OWN: readonly MenuEntry[] = [
  item({ id: 'drawing-clear', label: 'Clear drawing', accessKey: 'c', command: 'drawing-clear' }),
  item({ id: 'drawing-reset-size', label: 'Reset size', accessKey: 's', command: 'drawing-reset-size' }),
];

const DIAGRAM_OWN: readonly MenuEntry[] = [
  item({ id: 'diagram-edit-source', label: 'Edit source', accessKey: 'e' }),
  item({ id: 'diagram-copy-source', label: 'Copy source', accessKey: 'c' }),
];

const SIGNATURE_OWN: readonly MenuEntry[] = [
  item({ id: 'signature-change', label: 'Change signature', accessKey: 'c', ellipsis: true, command: 'signature-change' }),
  item({ id: 'signature-edit-labels', label: 'Edit line and labels', accessKey: 'e', ellipsis: true, command: 'signature-edit-labels' }),
  item({ id: 'signature-blank-mode', label: 'Blank mode', accessKey: 'b', command: 'signature-blank-mode' }),
  item({ id: 'signature-reset-size', label: 'Reset size', accessKey: 's', command: 'signature-reset-size' }),
];

const LINK_OWN: readonly MenuEntry[] = [
  item({ id: 'link-open', label: 'Open link', accessKey: 'o', command: 'link-open' }),
  item({ id: 'link-edit', label: 'Edit link', accessKey: 'e', ellipsis: true, command: 'link-edit' }),
  item({ id: 'link-remove', label: 'Remove link', accessKey: 'r', command: 'link-remove' }),
];

const INLINE_EQUATION_OWN: readonly MenuEntry[] = [
  item({ id: 'inline-equation-edit', label: 'Edit LaTeX', accessKey: 'e' }),
  item({ id: 'inline-equation-copy', label: 'Copy LaTeX', accessKey: 'c' }),
];

const DATE_TIME_OWN: readonly MenuEntry[] = [
  item({ id: 'date-time-edit', label: 'Edit date and time', accessKey: 'e', ellipsis: true, command: 'date-time-edit' }),
  item({ id: 'date-time-format', label: 'Change format', accessKey: 'f', command: 'date-time-format' }),
  item({ id: 'date-time-convert', label: 'Convert to text', accessKey: 't', command: 'date-time-convert' }),
  item({ id: 'date-time-remove', label: 'Remove', accessKey: 'r', command: 'date-time-remove' }),
];

export type ContextTargetKind =
  | 'text'
  | 'block'
  | 'table-cell'
  | 'image'
  | 'equation-block'
  | 'column-row'
  | 'drawing-pad'
  | 'diagram'
  | 'signature'
  | 'link'
  | 'inline-equation'
  | 'date-time';

function joinSections(sections: readonly (readonly MenuEntry[])[]): MenuEntry[] {
  const out: MenuEntry[] = [];
  for (const section of sections) {
    if (section.length === 0) {
      continue;
    }
    if (out.length > 0) {
      out.push(separator(`ctx-sep-${out.length}`));
    }
    out.push(...section);
  }
  return out;
}

export interface SpellingMenuInfo {
  word: string;
  suggestions: readonly string[];
}

function spellingSuggestionEntries(info: SpellingMenuInfo): MenuEntry[] {
  const rows: MenuEntry[] = info.suggestions.slice(0, 5).map((suggestion, index) => item({
    id: `ctx-spelling-${index}`,
    label: suggestion,
    accessKey: '',
    enabled: true,
    command: `spell-replace:${index}`,
  }));
  if (rows.length === 0) {
    rows.push(item({
      id: 'ctx-spelling-none',
      label: 'No suggestions',
      accessKey: '',
      enabled: false,
    }));
  }
  rows.push(item({
    id: 'ctx-spelling-add',
    label: 'Add to dictionary',
    accessKey: '',
    enabled: true,
    command: 'spell-add',
  }));
  return rows;
}

export function withSpellingSuggestions(
  entries: readonly MenuEntry[],
  info: SpellingMenuInfo | null,
): MenuEntry[] {
  if (info === null || info.word.length === 0) {
    return [...entries];
  }
  const out: MenuEntry[] = [];
  for (const entry of entries) {
    if (!isSeparator(entry) && entry.id === 'ctx-spelling') {
      out.push(...spellingSuggestionEntries(info));
      continue;
    }
    out.push(entry);
  }
  return out;
}

export function composeContextMenu(
  kind: ContextTargetKind,
  options: {
    insertSide?: InsertBlockSide;
    selectionEmpty?: boolean;
    tableCellEmpty?: boolean;
  } = {},
): readonly MenuEntry[] {
  const insertSide = options.insertSide ?? 'below';
  const pruneOpts = {
    selectionEmpty: options.selectionEmpty,
    tableCellEmpty: options.tableCellEmpty,
  };
  switch (kind) {
    case 'text':
      return paragraphBlockContextEntries({ insertSide });
    case 'block':
      return unifiedBlockContextMenu('Paragraph', [PARAGRAPH_FORMAT_ITEM], { insertSide });
    case 'table-cell':
      return pruneContextMenuForTarget(
        tableCellContextEntries({ insertSide, ...pruneOpts }),
        kind,
        pruneOpts,
      );
    case 'image':
      return joinSections([
        [...IMAGE_OWN],
        blockActionsFlat(),
      ]);
    case 'equation-block':
      return blockMenuWithClipboard('Equation', EQUATION_BLOCK_OWN, { insertSide });
    case 'column-row':
      return blockMenuWithClipboard('Columns', COLUMN_OWN, { insertSide });
    case 'drawing-pad':
      return blockMenuWithClipboard('Drawing', DRAWING_OWN, { insertSide });
    case 'diagram':
      return blockMenuWithClipboard('Diagram', DIAGRAM_OWN, { insertSide });
    case 'signature':
      return blockMenuWithClipboard('Signature', SIGNATURE_OWN, { omitTurnInto: true, insertSide });
    case 'link':
      return unifiedBlockContextMenu('Link', LINK_OWN, { insertSide });
    case 'inline-equation':
      return unifiedBlockContextMenu('Equation', INLINE_EQUATION_OWN, { insertSide });
    case 'date-time':
      return unifiedBlockContextMenu('Date and time', DATE_TIME_OWN, { insertSide });
    default: {
      const leftover: never = kind;
      void leftover;
      return paragraphBlockContextEntries({ insertSide });
    }
  }
}

export function menuEntryLabels(entries: readonly MenuEntry[]): string[] {
  const labels: string[] = [];
  for (const entry of entries) {
    if (isSeparator(entry)) {
      continue;
    }
    labels.push(itemLabel(entry));
    if (entry.submenu !== undefined) {
      labels.push(...menuEntryLabels(entry.submenu));
    }
  }
  return labels;
}
