/** Slash menu entries in SRS order (six groups, separators between groups). */

export type SlashMenuBlockRef =
  | { kind: 'paragraph' }
  | { kind: 'heading'; level: 1 | 2 | 3 }
  | { kind: 'bulleted-list' }
  | { kind: 'numbered-list' }
  | { kind: 'checklist' }
  | { kind: 'quote' }
  | { kind: 'code' }
  | { kind: 'divider' }
  | { kind: 'page-break' }
  | { kind: 'table' }
  | { kind: 'equation' }
  | { kind: 'image' }
  | { kind: 'diagram' }
  | { kind: 'drawing' }
  | { kind: 'signature' }
  | { kind: 'canvas' }
  | { kind: 'columns'; count?: number };

export interface SlashMenuItem {
  id: string;
  label: string;
  block: SlashMenuBlockRef | null;
  /** A shell command the item runs instead of inserting a block, such as the Link dialog. */
  command?: 'insert-link' | 'insert-date-time' | 'insert-image-dialog';
}

export interface SlashMenuRow {
  type: 'item';
  item: SlashMenuItem;
  enabled: boolean;
}

export interface SlashMenuSeparator {
  type: 'separator';
}

export type SlashMenuEntry = SlashMenuRow | SlashMenuSeparator;

const EXISTING: SlashMenuItem[] = [
  { id: 'text', label: 'Text', block: { kind: 'paragraph' } },
  { id: 'heading-1', label: 'Heading 1', block: { kind: 'heading', level: 1 } },
  { id: 'heading-2', label: 'Heading 2', block: { kind: 'heading', level: 2 } },
  { id: 'heading-3', label: 'Heading 3', block: { kind: 'heading', level: 3 } },
  { id: 'bulleted-list', label: 'Bulleted list', block: { kind: 'bulleted-list' } },
  { id: 'numbered-list', label: 'Numbered list', block: { kind: 'numbered-list' } },
  { id: 'checklist', label: 'Checklist', block: { kind: 'checklist' } },
  { id: 'quote', label: 'Quote', block: { kind: 'quote' } },
  { id: 'code-block', label: 'Code block', block: { kind: 'code' } },
  { id: 'columns', label: 'Columns', block: { kind: 'columns', count: 2 } },
  { id: 'table', label: 'Table', block: { kind: 'table' } },
  { id: 'equation', label: 'Equation', block: { kind: 'equation' } },
  { id: 'image', label: 'Image', block: null, command: 'insert-image-dialog' },
  { id: 'diagram', label: 'Diagram', block: { kind: 'diagram' } },
  { id: 'drawing', label: 'Drawing', block: { kind: 'drawing' } },
  { id: 'signature', label: 'Signature', block: { kind: 'signature' } },
  { id: 'canvas', label: 'Canvas', block: { kind: 'canvas' } },
  { id: 'date', label: 'Date', block: null, command: 'insert-date-time' },
  { id: 'link', label: 'Link', block: null, command: 'insert-link' },
  { id: 'horizontal-line', label: 'Horizontal line', block: { kind: 'divider' } },
  { id: 'page-break', label: 'Page break', block: { kind: 'page-break' } },
];

function group(items: SlashMenuItem[]): SlashMenuEntry[] {
  return items.map((item) => ({
    type: 'item' as const,
    item,
    enabled: item.block !== null || item.command !== undefined,
  }));
}

/** Flat menu model with separators between the six SRS groups. */
export const SLASH_MENU_ENTRIES: readonly SlashMenuEntry[] = [
  ...group(EXISTING.slice(0, 4)),
  { type: 'separator' },
  ...group(EXISTING.slice(4, 7)),
  { type: 'separator' },
  ...group(EXISTING.slice(7, 9)),
  { type: 'separator' },
  ...group(EXISTING.slice(9, 10)),
  { type: 'separator' },
  ...group(EXISTING.slice(10, 17)),
  { type: 'separator' },
  ...group(EXISTING.slice(17, 19)),
  { type: 'separator' },
  ...group(EXISTING.slice(19, 21)),
];

export const SLASH_MENU_ITEM_LABELS: readonly string[] = EXISTING.map((item) => item.label);

/** Block types a paragraph can become, and that Insert block can add. */
export interface BlockKindChoice {
  id: string;
  label: string;
  accessKey: string;
  ref: SlashMenuBlockRef;
}

export const BLOCK_KIND_CHOICES: readonly BlockKindChoice[] = [
  { id: 'text', label: 'Text', accessKey: 'x', ref: { kind: 'paragraph' } },
  { id: 'heading-1', label: 'Heading 1', accessKey: '1', ref: { kind: 'heading', level: 1 } },
  { id: 'heading-2', label: 'Heading 2', accessKey: '2', ref: { kind: 'heading', level: 2 } },
  { id: 'heading-3', label: 'Heading 3', accessKey: '3', ref: { kind: 'heading', level: 3 } },
  { id: 'bulleted', label: 'Bulleted list', accessKey: 'b', ref: { kind: 'bulleted-list' } },
  { id: 'numbered', label: 'Numbered list', accessKey: 'n', ref: { kind: 'numbered-list' } },
  { id: 'checklist', label: 'Checklist', accessKey: 'k', ref: { kind: 'checklist' } },
  { id: 'quote', label: 'Quote', accessKey: 'q', ref: { kind: 'quote' } },
  { id: 'code', label: 'Code block', accessKey: 'c', ref: { kind: 'code' } },
  { id: 'horizontal', label: 'Horizontal line', accessKey: 'h', ref: { kind: 'divider' } },
  { id: 'page-break', label: 'Page break', accessKey: 'p', ref: { kind: 'page-break' } },
  { id: 'table', label: 'Table', accessKey: 't', ref: { kind: 'table' } },
  { id: 'equation', label: 'Equation', accessKey: 'e', ref: { kind: 'equation' } },
  { id: 'image', label: 'Image', accessKey: 'g', ref: { kind: 'image' } },
  { id: 'diagram', label: 'Diagram', accessKey: 'd', ref: { kind: 'diagram' } },
  { id: 'drawing', label: 'Drawing', accessKey: 'w', ref: { kind: 'drawing' } },
  { id: 'signature', label: 'Signature', accessKey: 's', ref: { kind: 'signature' } },
  { id: 'canvas', label: 'Canvas', accessKey: 'v', ref: { kind: 'canvas' } },
  { id: 'columns', label: 'Columns', accessKey: 'o', ref: { kind: 'columns', count: 2 } },
];

/** Lowercase search aliases from the Slash menu reference. */
export const SLASH_ITEM_SEARCH_WORDS: Readonly<Record<string, readonly string[]>> = {
  text: ['paragraph', 'p'],
  'heading-1': ['h1', 'title'],
  'heading-2': ['h2'],
  'heading-3': ['h3'],
  'bulleted-list': ['ul', 'list'],
  'numbered-list': ['ol'],
  checklist: ['todo'],
  quote: ['blockquote'],
  'code-block': ['code'],
  columns: ['column', 'side by side'],
  table: ['grid', 'tab'],
  equation: ['equation', 'math', 'latex', 'formula'],
  image: ['picture', 'photo', 'img'],
  diagram: ['mermaid', 'flowchart', 'chart'],
  drawing: ['draw', 'sketch', 'pad'],
  signature: ['sign'],
  canvas: ['graphics'],
  date: ['date', 'time', 'today', 'now'],
  link: ['url', 'hyperlink', 'web', 'address'],
  'horizontal-line': ['hr', 'line', 'divider'],
  'page-break': ['break', 'new page'],
};
