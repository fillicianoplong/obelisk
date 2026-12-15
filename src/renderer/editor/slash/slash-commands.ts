import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorState, Transaction } from 'prosemirror-state';
import { TextSelection } from 'prosemirror-state';
import { blockIndexAtPos, blockPosAtIndex } from '../block-handle-plugin.js';
import { createEquationNode } from '../../blocks/equation/commands.js';
import { defaultFormulaLatex } from '../../blocks/equation/document.js';
import { createCanvasNode, canvasBodyForKind } from '../../blocks/canvas/commands.js';
import { stringifyPayload } from '../../blocks/structured/payload.js';
import { newShapeDiagramPayload, diagramPayloadJson } from '../../blocks/diagram/document.js';
import { defaultDrawingBody, drawingPayloadFromBlock } from '../../blocks/drawing/document.js';
import { DEFAULT_SIGNATURE_WIDTH, signaturePayloadFromBlock } from '../../blocks/signature/document.js';
import type { SignatureBlock } from '../../../shared/schema/types.js';
import type { JsonObject } from '../../../shared/ipc/types.js';
import { createImageNode } from '../../blocks/image/commands.js';
import { createTableNode, focusFirstTableCellAfterInsert } from '../../blocks/table/commands.js';
import { defaultTableBody } from '../../blocks/table/document.js';
import { createColumnsNode } from '../../blocks/columns/commands.js';
import { defaultColumnsBody } from '../../blocks/columns/document.js';
import { caretInsideBlock, createTextBlockNode } from '../block-commands.js';
import {
  finishStructuredBlockInsert,
  pageBreakNeedsTrailingParagraph,
  selectInsertedComplexBlock,
  withTrailingParagraphAfterStructured,
} from '../structured-block-trailing.js';
import { isComplexBlockGapCaret } from '../block-gap-caret.js';
import { newBlockId } from '../block-id.js';
import type { TextBlockKind } from '../schema/index.js';
import {
  SLASH_MENU_ENTRIES,
  SLASH_ITEM_SEARCH_WORDS,
  type SlashMenuBlockRef,
  type SlashMenuItem,
  type SlashMenuRow,
} from './reference.js';
function selectableRows(): SlashMenuRow[] {
  return SLASH_MENU_ENTRIES.filter((entry): entry is SlashMenuRow => entry.type === 'item');
}

/**
 * Where the filter text starts. A typed slash menu filters on the text after the '/'.
 * The slash menu opened from + has no '/', so it filters from its anchor.
 */
export function slashQueryStart(slashPos: number, typed = true): number {
  return typed ? slashPos + 1 : slashPos;
}

export function slashTypedQuery(state: EditorState, slashPos: number, typed = true): string {
  return slashTypedQueryFromSelection(state.doc, state.selection, slashPos, typed);
}

export function slashTypedQueryFromSelection(
  doc: ProseNode,
  selection: EditorState['selection'],
  slashPos: number,
  typed = true,
): string {
  const { head } = selection;
  const start = slashQueryStart(slashPos, typed);
  if (!(selection instanceof TextSelection) || !selection.empty || head <= start) {
    return '';
  }
  return doc.textBetween(start, head, '\0', '\0');
}

export function slashMenuContextActive(
  doc: ProseNode,
  selection: EditorState['selection'],
  slashPos: number,
  typed = true,
): boolean {
  if (!(selection instanceof TextSelection) || !selection.empty) {
    return false;
  }
  if (typed) {
    if (selection.head <= slashPos || doc.textBetween(slashPos, slashPos + 1, '\0', '\0') !== '/') {
      return false;
    }
  } else {
    // The menu from + stays open while the caret stays in its block at or after the anchor.
    if (slashPos > doc.content.size || selection.head < slashPos
      || !doc.resolve(slashPos).sameParent(selection.$head)) {
      return false;
    }
  }
  const query = doc.textBetween(slashQueryStart(slashPos, typed), selection.head, '\0', '\0');
  return /^[\w-]*$/i.test(query);
}

function rowMatchesQuery(row: SlashMenuRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0) {
    return true;
  }
  const { item } = row;
  const tokens = [item.id.replace(/-/g, ' '), item.label, ...(SLASH_ITEM_SEARCH_WORDS[item.id] ?? [])];
  return tokens.some((token) => token.toLowerCase().includes(needle) || token.toLowerCase().startsWith(needle));
}

export function filteredSlashMenuRows(query: string): SlashMenuRow[] {
  const enabled = selectableRows().filter((row) => row.enabled);
  if (query.length === 0) {
    return enabled;
  }
  return enabled.filter((row) => rowMatchesQuery(row, query));
}

export function firstFilteredIndex(query: string): number {
  const rows = selectableRows();
  const filtered = filteredSlashMenuRows(query);
  const first = filtered[0];
  if (first === undefined) {
    return 0;
  }
  return rows.findIndex((row) => row.item.id === first.item.id);
}

const EXACT_SLASH_IDS: Readonly<Record<string, string>> = {
  p: 'text',
  paragraph: 'text',
  text: 'text',
  h1: 'heading-1',
  h2: 'heading-2',
  h3: 'heading-3',
  title: 'heading-1',
  list: 'bulleted-list',
  ul: 'bulleted-list',
  ol: 'numbered-list',
  todo: 'checklist',
  quote: 'quote',
  blockquote: 'quote',
  code: 'code-block',
  hr: 'horizontal-line',
  line: 'horizontal-line',
  divider: 'horizontal-line',
  break: 'page-break',
  table: 'table',
  grid: 'table',
  tab: 'table',
  equation: 'equation',
  math: 'equation',
  latex: 'equation',
  formula: 'equation',
  image: 'image',
  img: 'image',
  picture: 'image',
  photo: 'image',
  column: 'columns',
  draw: 'drawing',
  drawing: 'drawing',
  sketch: 'drawing',
  pad: 'drawing',
  diagram: 'diagram',
  mermaid: 'diagram',
  flowchart: 'diagram',
  chart: 'diagram',
  sign: 'signature',
  signature: 'signature',
  graphics: 'canvas',
  canvas: 'canvas',
  link: 'link',
};

function slashItemById(itemId: string): SlashMenuItem | null {
  const row = selectableRows().find((entry) => entry.item.id === itemId);
  return row?.item ?? null;
}

export function exactSlashCommandItem(
  state: EditorState,
  slashPos: number,
  typed = true,
): SlashMenuItem | null {
  const query = slashTypedQuery(state, slashPos, typed).trim().toLowerCase();
  if (query.length === 0) {
    return null;
  }
  const mapped = EXACT_SLASH_IDS[query];
  if (mapped !== undefined) {
    return slashItemById(mapped);
  }
  return slashItemById(query);
}

function blockRefToKind(ref: SlashMenuBlockRef): { kind: TextBlockKind; level?: number } {
  switch (ref.kind) {
    case 'paragraph':
      return { kind: 'paragraph' };
    case 'heading':
      return { kind: 'heading', level: ref.level };
    case 'bulleted-list':
      return { kind: 'bulleted-list' };
    case 'numbered-list':
      return { kind: 'numbered-list' };
    case 'checklist':
      return { kind: 'checklist' };
    case 'quote':
      return { kind: 'quote' };
    case 'code':
      return { kind: 'code' };
    case 'divider':
      return { kind: 'divider' };
    case 'page-break':
      return { kind: 'page-break' };
    case 'table':
      return { kind: 'paragraph' };
    case 'equation':
    case 'image':
    case 'diagram':
    case 'drawing':
    case 'signature':
    case 'canvas':
    case 'columns':
      return { kind: 'paragraph' };
    default: {
      const unreachable: never = ref;
      return unreachable;
    }
  }
}

function slashBlockNeedsTrailingParagraph(kind: SlashMenuBlockRef['kind']): boolean {
  switch (kind) {
    case 'divider':
    case 'page-break':
      return true;
    case 'paragraph':
    case 'heading':
    case 'bulleted-list':
    case 'numbered-list':
    case 'checklist':
    case 'quote':
    case 'code':
    case 'columns':
    case 'image':
    case 'diagram':
    case 'drawing':
    case 'signature':
    case 'canvas':
    case 'equation':
    case 'table':
      return false;
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

/** A new block for a slash, Turn into, or Insert block choice. */
export function nodeForSlashRef(
  schema: ProseNode['type']['schema'],
  ref: SlashMenuBlockRef,
  blockId: string,
  text = '',
): ProseNode {
  if (ref.kind === 'table') {
    const body = defaultTableBody();
    return createTableNode(schema, { type: 'table', id: blockId, ...body } as never, blockId);
  }
  if (ref.kind === 'equation') {
    return createEquationNode(
      schema,
      { type: 'formula', id: blockId, latex: defaultFormulaLatex(), editing: true },
      blockId,
    );
  }
  if (ref.kind === 'canvas') {
    return createCanvasNode(schema, canvasBodyForKind('scene'), blockId);
  }
  if (ref.kind === 'image') {
    return createImageNode(
      schema,
      {
        type: 'image',
        id: blockId,
        sha256: '',
        width: 1,
        rotation: 0,
        flipHorizontal: false,
        flipVertical: false,
        alt: '',
      },
      blockId,
    );
  }
  if (ref.kind === 'diagram') {
    return schema.nodes.structured_block.create({
      blockId,
      blockType: 'diagram',
      payload: stringifyPayload(diagramPayloadJson(newShapeDiagramPayload())),
    });
  }
  if (ref.kind === 'drawing') {
    const body = defaultDrawingBody();
    return schema.nodes.structured_block.create({
      blockId,
      blockType: 'drawing',
      payload: stringifyPayload(drawingPayloadFromBlock(body as unknown as JsonObject)),
    });
  }
  if (ref.kind === 'signature') {
    const block: SignatureBlock = {
      type: 'signature',
      id: blockId,
      sha256: '',
      line: true,
      width: DEFAULT_SIGNATURE_WIDTH,
      labels: [],
      align: 'left',
      blank: true,
    };
    return schema.nodes.structured_block.create({
      blockId,
      blockType: 'signature',
      payload: stringifyPayload(signaturePayloadFromBlock(block)),
    });
  }
  if (ref.kind === 'columns') {
    const count = ref.count ?? 2;
    const body = defaultColumnsBody(count);
    return createColumnsNode(schema, { type: 'columns', id: blockId, ...body } as never, blockId);
  }
  const { kind, level } = blockRefToKind(ref);
  return createTextBlockNode(kind, schema, () => blockId, { level, text });
}

function replaceTopLevelBlock(tr: Transaction, blockIndex: number, ref: SlashMenuBlockRef, mint: () => string): Transaction {
  const old = tr.doc.child(blockIndex);
  const priorBlockId = typeof old.attrs.blockId === 'string' ? old.attrs.blockId : mint();
  let pos = 0;
  for (let index = 0; index < blockIndex; index += 1) {
    pos += tr.doc.child(index).nodeSize;
  }
  const node = nodeForSlashRef(tr.doc.type.schema, ref, priorBlockId);
  const replaced = tr.replaceWith(pos, pos + old.nodeSize, node);
  if (slashBlockNeedsTrailingParagraph(ref.kind)) {
    if (ref.kind === 'page-break' && !pageBreakNeedsTrailingParagraph(replaced.doc, blockIndex)) {
      return replaced.scrollIntoView();
    }
    return withTrailingParagraphAfterStructured(replaced, blockIndex, newBlockId);
  }
  const inserted = replaced.doc.child(blockIndex);
  if (inserted.type.name === 'code_block') {
    return finishStructuredBlockInsert(replaced, blockPosAtIndex(replaced.doc, blockIndex), newBlockId);
  }
  if (
    inserted.type.name === 'structured_block'
    && String(inserted.attrs.blockType ?? '') === 'table'
  ) {
    return focusFirstTableCellAfterInsert(replaced, blockIndex);
  }
  if (isComplexBlockGapCaret(inserted)) {
    return selectInsertedComplexBlock(replaced, blockIndex).scrollIntoView();
  }
  const selection = caretInsideBlock(replaced.doc, blockIndex, 0);
  return replaced.setSelection(selection);
}

export function applySlashMenuItem(
  state: EditorState,
  slashPos: number,
  item: SlashMenuItem,
  _view?: import('prosemirror-view').EditorView,
): Transaction | null {
  if (item.block === null) {
    if (item.command === undefined) {
      return null;
    }
    const head = Math.max(slashPos, state.selection.head);
    const tr = state.tr.delete(slashPos, head);
    const caret = Math.min(slashPos, tr.doc.content.size);
    return tr.setSelection(TextSelection.create(tr.doc, caret));
  }
  const from = Math.min(slashPos, state.selection.head);
  const to = Math.max(slashPos, state.selection.head);
  const tr = state.tr.delete(from, to);
  const blockIndex = blockIndexAtPos(tr.doc, from);
  return replaceTopLevelBlock(tr, blockIndex, item.block, newBlockId);
}