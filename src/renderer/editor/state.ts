import { baseKeymap, chainCommands } from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import type { Node } from 'prosemirror-model';
import { EditorState, TextSelection } from 'prosemirror-state';
import type { Command, Selection, Transaction } from 'prosemirror-state';
import { spellingViewPlugin } from './spell/view.js';
import { editorSchema } from './schema.js';
import { blockHandleKeymap, blockHandlePlugin } from './block-handle-plugin.js';
import { editorColorStylesPlugin } from './color-styles-plugin.js';
import { exactSlashBoundaryCommand, slashMenuKeymap, slashMenuPlugin } from './slash/slash-menu-plugin.js';
import { editorFormatKeymap } from './format-commands.js';
import { paragraphFormatKeymap } from './paragraph-format-commands.js';
import { codeBlockKeymap } from './keymap/code-tab.js';
import { codeHighlightPlugin } from './code-highlight-plugin.js';
import { codeBlockToolbarPlugin } from './code-block-toolbar-plugin.js';
import { backspacePageBreak, editorKeysKeymap } from './keymap/editor-keys.js';
import { editorHistoryKeymap, editorHistoryPlugins } from './history/index.js';
import { typedShortcutInputRulesPlugin } from './keymap/input-rules.js';
import { listBackspaceAtStartCommand, listEnterCommand } from './keymap/list-editing.js';
import { softBreakKeymap } from './keymap/soft-break.js';
import { backspaceUnindentAtStartCommand, splitParagraphKeepingFormat } from './paragraph-format-commands.js';
import { closeFindOnEscape, findPlugin } from './find/find-plugin.js';
import { editorCopyPlugin } from '../clipboard/editor-copy.js';
import { editorPastePlugin } from '../clipboard/editor-paste.js';
import { linkBubbleKeymap, linkBubblePlugin } from './link/link-bubble-plugin.js';
import { imageSelectionCaretPlugin } from '../blocks/image/selection-caret-plugin.js';
import { parseTablePayload, tableCountableText } from '../blocks/table/document.js';
import { tableFormatKeymap } from '../blocks/table/format-commands.js';
import { enterBelowActiveTableCommand } from '../blocks/table/commands.js';
import { tableProgrammaticFocusPlugin, tableSelectionKeymap, tableSelectionPlugin } from '../blocks/table/selection.js';
import { columnsEdgeDropPlugin } from '../blocks/columns/edge-drop-plugin.js';
import { enterAfterDateChipCommand } from './date-time/commands.js';
import { enterFromBlockGapCaretCommand } from './block-gap-caret.js';
import { blockGapCaretPlugin } from './block-gap-caret-plugin.js';
import { checklistClickPlugin } from './checklist-click-plugin.js';
import { blockGripSelectionActive, selectAllBlocksCommand, selectedBlockIndices } from './block-handle-plugin.js';
import { deleteSelectedBlocksCommand } from './block-move-commands.js';
import { enterAfterSelectedBlockCommand, structuredBlockCaretKeymap } from './structured-block-caret.js';
import { structuredBlockCaretPlugin } from './structured-block-caret-plugin.js';
import { textFormatBubblePlugin } from './text-format-bubble-plugin.js';
import { dateTimeBubblePlugin } from './date-time-bubble-plugin.js';
import { editorChromePlugin } from './editor-chrome-plugin.js';
import { globalBlockToolbarPlugin } from './global-block-toolbar-plugin.js';
import { equationBubblePlugin } from './equation-bubble-plugin.js';
import { columnsBubblePlugin } from './columns-bubble-plugin.js';
import { atomBlockToolbarPlugin } from './atom-block-toolbar-plugin.js';
import { drawingPointerSelectionPlugin } from '../blocks/drawing/pointer-selection-plugin.js';
import { inlineShapeTextGuardPlugin } from '../blocks/diagram/inline-shape-text.js';
import { textPointerDragPlugin } from './text-pointer-drag-plugin.js';
import { columnsPlainTextFromNode } from '../blocks/columns/text.js';
import { formatDateTime } from '../../shared/date-time/format.js';
import type { DateChipFormat } from '../../shared/date-time/format.js';

function deleteMultiGripBlocksCommand(): Command {
  return (state, dispatch) => {
    const indices = selectedBlockIndices(state);
    if (indices.length <= 1 && !blockGripSelectionActive(state)) {
      return false;
    }
    if (indices.length === 0) {
      return false;
    }
    return deleteSelectedBlocksCommand()(state, dispatch);
  };
}

function applyCommand(state: EditorState, command: Command): EditorState | null {
  let next: EditorState | null = null;
  const applied = command(state, (transaction: Transaction) => {
    next = state.apply(transaction);
  });
  if (!applied || next === null) {
    return null;
  }
  return next;
}

export function createTabEditorState(doc?: Node): EditorState {
  return EditorState.create({
    schema: editorSchema,
    ...(doc ? { doc } : {}),
    plugins: [
      // Esc closes the link bubble before anything else, and Alt+Enter opens it.
      keymap(linkBubbleKeymap()),
      keymap({ Escape: closeFindOnEscape }),
      ...editorHistoryPlugins(),
      keymap(editorHistoryKeymap()),
      keymap(slashMenuKeymap()),
      keymap(tableSelectionKeymap()),
      keymap(blockHandleKeymap()),
      keymap(codeBlockKeymap()),
      keymap({
        ...softBreakKeymap(),
        'Mod-a': selectAllBlocksCommand(),
        Enter: chainCommands(
          enterFromBlockGapCaretCommand(),
          enterAfterDateChipCommand(),
          enterAfterSelectedBlockCommand(),
          enterBelowActiveTableCommand(),
          exactSlashBoundaryCommand('Enter'),
          listEnterCommand(),
          splitParagraphKeepingFormat(),
        ),
        Backspace: chainCommands(
          deleteMultiGripBlocksCommand(),
          backspacePageBreak(),
          backspaceUnindentAtStartCommand(),
          listBackspaceAtStartCommand(),
        ),
        Delete: deleteMultiGripBlocksCommand(),
        ...tableFormatKeymap(),
        ...editorFormatKeymap(),
        ...paragraphFormatKeymap(),
        ...editorKeysKeymap(),
        ...structuredBlockCaretKeymap(),
      }),
      keymap(baseKeymap),
      blockHandlePlugin(),
      slashMenuPlugin(),
      findPlugin(),
      typedShortcutInputRulesPlugin(),
      editorColorStylesPlugin(),
      spellingViewPlugin(),
      editorCopyPlugin(),
      editorPastePlugin(),
      linkBubblePlugin(),
      imageSelectionCaretPlugin(),
      tableSelectionPlugin(),
      tableProgrammaticFocusPlugin(),
      columnsEdgeDropPlugin(),
      structuredBlockCaretPlugin(),
      blockGapCaretPlugin(),
      textPointerDragPlugin(),
      checklistClickPlugin(),
      editorChromePlugin(),
      textFormatBubblePlugin(),
      dateTimeBubblePlugin(),
      codeHighlightPlugin(),
      codeBlockToolbarPlugin(),
      equationBubblePlugin(),
      columnsBubblePlugin(),
      atomBlockToolbarPlugin(),
      globalBlockToolbarPlugin(),
      drawingPointerSelectionPlugin(),
      inlineShapeTextGuardPlugin(),
    ],
  });
}

function textblockPlainText(node: import('prosemirror-model').Node): string {
  let text = '';
  node.content.forEach((child) => {
    if (child.isText) {
      text += child.text ?? '';
    } else if (child.type.name === 'date_chip') {
      text += formatDateTime(
        String(child.attrs.dateTime),
        String(child.attrs.format) as DateChipFormat,
      );
    } else if (child.type.name === 'inline_formula') {
      text += String(child.attrs.latex ?? '');
    }
  });
  return text;
}

export function editorText(state: EditorState): string {
  const parts: string[] = [];
  state.doc.forEach((node) => {
    switch (node.type.name) {
      case 'structured_block':
        if (node.attrs.blockType === 'columns') {
          parts.push(columnsPlainTextFromNode(node));
        } else if (node.attrs.blockType === 'table') {
          const table = parseTablePayload(node.attrs as { payload?: unknown; blockId?: string });
          if (table !== null) {
            parts.push(tableCountableText(table));
          }
        }
        break;
      case 'paragraph':
      case 'heading':
      case 'blockquote':
        parts.push(textblockPlainText(node));
        break;
      case 'bullet_list':
      case 'ordered_list':
      case 'checklist': {
        const itemTexts: string[] = [];
        node.forEach((item) => {
          itemTexts.push(textblockPlainText(item));
        });
        parts.push(itemTexts.join('\n'));
        break;
      }
      case 'code_block':
        parts.push(node.textContent);
        break;
      default:
        break;
    }
  });
  return parts.join('\n');
}

export interface EditorCaret {
  anchor: number;
  head: number;
}

export function editorCaret(state: EditorState): EditorCaret {
  return {
    anchor: state.selection.anchor,
    head: state.selection.head,
  };
}

export interface ParagraphCaret {
  paragraph: number;
  offset: number;
}

export function paragraphCaret(state: EditorState): ParagraphCaret {
  const head = state.selection.$head;
  return {
    paragraph: head.depth === 0 ? 0 : head.index(0),
    offset: head.parentOffset,
  };
}

export function paragraphPosition(state: EditorState, paragraph: number, offset: number): number {
  if (paragraph < 0 || paragraph >= state.doc.childCount) {
    throw new RangeError(`paragraph ${paragraph} is outside the document`);
  }
  let start = 0;
  for (let index = 0; index < paragraph; index += 1) {
    start += state.doc.child(index).nodeSize;
  }
  const block = state.doc.child(paragraph);
  const clamped = Math.max(0, Math.min(offset, block.content.size));
  return start + 1 + clamped;
}

// A focus event can park the caret at the start or end of the document
// without a click, key, or composition. That selection is not user input.
export { isSpuriousBlockEdgeDomSelection } from './structured-block-caret.js';

export function isUnpromptedEdgeSelection(transaction: Transaction, selection: Selection): boolean {
  if (transaction.docChanged || !transaction.selectionSet) {
    return false;
  }
  if (transaction.getMeta('pointer') || transaction.scrolledIntoView) {
    return false;
  }
  if (transaction.getMeta('composition') != null || transaction.getMeta('uiEvent') != null) {
    return false;
  }
  if (transaction.selection.eq(selection)) {
    return false;
  }
  const { doc } = transaction;
  return transaction.selection.eq(TextSelection.atStart(doc))
    || transaction.selection.eq(TextSelection.atEnd(doc));
}

/**
 * Chromium parks the caret on a document edge when the page is focused.
 * A move that stays in the same text block is a real arrow or click, so it stays.
 * A jump into another block is the focus glitch, and so is any edge jump while
 * focus is still settling.
 */
export function shouldDropEdgeSelection(
  transaction: Transaction,
  selection: Selection,
  focusGuard: boolean,
): boolean {
  if (!isUnpromptedEdgeSelection(transaction, selection)) {
    return false;
  }
  if (focusGuard) {
    return true;
  }
  const next = transaction.selection;
  if (
    selection instanceof TextSelection
    && next instanceof TextSelection
    && selection.$head.sameParent(next.$head)
  ) {
    return false;
  }
  return true;
}

export function insertText(state: EditorState, text: string): EditorState {
  return state.apply(state.tr.insertText(text));
}

export function setCaret(state: EditorState, position: number): EditorState {
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, position)));
}

export function undoLastChange(state: EditorState): EditorState | null {
  return applyCommand(state, undo);
}

export function redoLastChange(state: EditorState): EditorState | null {
  return applyCommand(state, redo);
}
