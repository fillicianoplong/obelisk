import { chainCommands, toggleMark } from 'prosemirror-commands';
import type { MarkType } from 'prosemirror-model';
import type { Command, EditorState, Transaction } from 'prosemirror-state';
import {
  DEFAULT_FONT_FAMILY,
  DEFAULT_FONT_SIZE,
  DEFAULT_HIGHLIGHT_COLOR,
  DEFAULT_TEXT_COLOR,
  FONT_SIZE_PT,
  fontFamilyFromMenuId,
  fontSizeFromMenuId,
  pickedColor,
} from './format/reference.js';
import { paragraphMenuCommand } from './paragraph-format-commands.js';
import { diagramLayoutMenuCommand } from '../blocks/diagram/commands.js';
import { drawingLayoutMenuCommand } from '../blocks/drawing/commands.js';
import { imageLayoutMenuCommand } from '../blocks/image/commands.js';
import { signatureMenuCommand } from '../blocks/signature/commands.js';
import { tableFormatMenuCommand } from '../blocks/table/format-commands.js';
import { tableSelectionRange } from '../blocks/table/selection.js';
import { blockPosAtIndex, caretBlockIndex, selectedBlockIndices } from './block-handle-plugin.js';
import { AllSelection } from 'prosemirror-state';
import { isNodeSelection, isTextSelection } from './selection-kind.js';

const CHARACTER_MARK_TYPES = [
  'bold',
  'italic',
  'underline',
  'strike',
  'code',
  'superscript',
  'subscript',
  'fontFamily',
  'fontSize',
  'textColor',
  'highlight',
] as const;

type CharacterMarkName = typeof CHARACTER_MARK_TYPES[number];

function schemaMark(state: EditorState, name: CharacterMarkName): MarkType | null {
  return state.schema.marks[name] ?? null;
}

function markType(state: EditorState, name: CharacterMarkName): MarkType {
  const type = schemaMark(state, name);
  if (type === null) {
    throw new Error(`The document has no ${name} mark.`);
  }
  return type;
}

function applyCommand(state: EditorState, command: Command): EditorState | null {
  let next: EditorState | null = null;
  const applied = command(state, (tr) => {
    next = state.apply(tr);
  });
  if (!applied || next === null) {
    return null;
  }
  return next;
}

function toggleNamedMark(name: CharacterMarkName): Command {
  return (state, dispatch) => {
    const type = schemaMark(state, name);
    if (type === null) {
      return false;
    }
    const indices = selectedBlockIndices(state);
    const gripBlocks = indices.length > 0
      && (state.selection.empty || isNodeSelection(state.selection));
    if (!gripBlocks) {
      return toggleMark(type)(state, dispatch);
    }
    let tr = state.tr;
    let changed = false;
    for (const blockIndex of indices) {
      const node = tr.doc.child(blockIndex);
      if (!node.isTextblock || node.content.size === 0) {
        continue;
      }
      const from = blockPosAtIndex(tr.doc, blockIndex) + 1;
      const to = from + node.content.size;
      changed = true;
      if (tr.doc.rangeHasMark(from, to, type)) {
        tr = tr.removeMark(from, to, type);
      } else {
        tr = tr.addMark(from, to, type.create());
      }
    }
    if (!changed) {
      return false;
    }
    if (dispatch) {
      dispatch(tr.setMeta('blockHandleKeep', true));
    }
    return true;
  };
}

function setMark(name: CharacterMarkName, attrs: Record<string, unknown>): Command {
  return (state, dispatch) => {
    const type = schemaMark(state, name);
    const { empty, from, to } = state.selection;
    if (type === null || empty) {
      return false;
    }
    if (dispatch) {
      dispatch(state.tr.addMark(from, to, type.create(attrs)));
    }
    return true;
  };
}

function applyCharacterMarkToBlockText(
  tr: Transaction,
  type: MarkType,
  blockIndex: number,
  attrs: Record<string, unknown>,
  name: 'fontFamily' | 'fontSize',
): Transaction {
  const node = tr.doc.child(blockIndex);
  const from = blockPosAtIndex(tr.doc, blockIndex) + 1;
  const to = from + node.content.size;
  if (to <= from) {
    return tr;
  }
  tr.removeMark(from, to, type);
  if (name === 'fontFamily') {
    const family = attrs.family;
    if (typeof family === 'string' && family !== DEFAULT_FONT_FAMILY) {
      tr.addMark(from, to, type.create({ family }));
    }
    return tr;
  }
  const pt = Number(attrs.pt);
  if (Number.isFinite(pt) && pt > 0 && pt !== DEFAULT_FONT_SIZE) {
    tr.addMark(from, to, type.create({ pt }));
  }
  return tr;
}

function innerTextblockMarkRange(state: EditorState): { from: number; to: number } | null {
  const { $from, empty } = state.selection;
  if (!empty) {
    return { from: state.selection.from, to: state.selection.to };
  }
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.isTextblock && node.content.size > 0) {
      const start = $from.start(depth);
      return { from: start, to: start + node.content.size };
    }
  }
  return null;
}

/** Replace a single character mark on the selection or stored marks (font dialog style). */
function setCharacterMark(name: 'fontFamily' | 'fontSize', attrs: Record<string, unknown>): Command {
  return (state, dispatch) => {
    const type = schemaMark(state, name);
    if (type === null) {
      return false;
    }
    const blockIndices = selectedBlockIndices(state);
    const { empty, from, to } = state.selection;
    const gripBlocks = blockIndices.length > 0
      && (empty || isNodeSelection(state.selection));
    if (state.selection instanceof AllSelection || gripBlocks || (empty && blockIndices.length > 0)) {
      const indices = blockIndices.length > 0
        ? blockIndices
        : Array.from({ length: state.doc.childCount }, (_, index) => index);
      let tr = state.tr;
      for (const blockIndex of indices) {
        const node = tr.doc.child(blockIndex);
        if (!node.isTextblock) {
          continue;
        }
        tr = applyCharacterMarkToBlockText(tr, type, blockIndex, attrs, name);
      }
      if (dispatch) {
        dispatch(tr);
      }
      return true;
    }
    if (empty) {
      const nested = innerTextblockMarkRange(state);
      if (nested !== null) {
        let tr = state.tr;
        tr.removeMark(nested.from, nested.to, type);
        if (name === 'fontFamily') {
          const family = attrs.family;
          if (typeof family === 'string' && family !== DEFAULT_FONT_FAMILY) {
            tr = tr.addMark(nested.from, nested.to, type.create({ family }));
          }
        } else {
          const pt = Number(attrs.pt);
          if (Number.isFinite(pt) && pt > 0 && pt !== DEFAULT_FONT_SIZE) {
            tr = tr.addMark(nested.from, nested.to, type.create({ pt }));
          }
        }
        if (dispatch) {
          dispatch(tr);
        }
        return true;
      }
      const index = caretBlockIndex(state);
      const node = state.doc.child(index);
      if (node.isTextblock && node.content.size > 0) {
        let tr = applyCharacterMarkToBlockText(state.tr, type, index, attrs, name);
        if (dispatch) {
          dispatch(tr);
        }
        return true;
      }
    }
    const tr = state.tr;
    const add = (): void => {
      if (name === 'fontFamily') {
        const family = attrs.family;
        if (typeof family === 'string' && family !== DEFAULT_FONT_FAMILY) {
          tr.addMark(from, to, type.create({ family }));
        }
        return;
      }
      const pt = Number(attrs.pt);
      if (Number.isFinite(pt) && pt > 0 && pt !== DEFAULT_FONT_SIZE) {
        tr.addMark(from, to, type.create({ pt }));
      }
    };
    const addStored = (): void => {
      if (name === 'fontFamily') {
        const family = attrs.family;
        if (typeof family === 'string' && family !== DEFAULT_FONT_FAMILY) {
          tr.addStoredMark(type.create({ family }));
        }
        return;
      }
      const pt = Number(attrs.pt);
      if (Number.isFinite(pt) && pt > 0 && pt !== DEFAULT_FONT_SIZE) {
        tr.addStoredMark(type.create({ pt }));
      }
    };
    if (!empty && from < to) {
      tr.removeMark(from, to, type);
      add();
    } else {
      tr.removeStoredMark(type);
      addStored();
    }
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

function removeCharacterMarks(tr: Transaction, from: number, to: number): void {
  const marks = tr.doc.type.schema.marks;
  for (const name of CHARACTER_MARK_TYPES) {
    const type = marks[name];
    if (type !== undefined) {
      tr.removeMark(from, to, type);
    }
  }
}

function clearFormattingCommand(): Command {
  return (state, dispatch) => {
    const { empty, from, to } = state.selection;
    if (empty) {
      return false;
    }
    if (dispatch) {
      const tr = state.tr;
      removeCharacterMarks(tr, from, to);
      dispatch(tr);
    }
    return true;
  };
}

export function clearCharacterFormatting(state: EditorState): EditorState | null {
  const { from, to, empty } = state.selection;
  if (empty) {
    return null;
  }
  const tr = state.tr;
  removeCharacterMarks(tr, from, to);
  return state.apply(tr);
}

function stepFontSizeCommand(larger: boolean): Command {
  return (state, dispatch) => {
    const { empty, from, to } = state.selection;
    const type = schemaMark(state, 'fontSize');
    if (type === null || empty) {
      return false;
    }
    const current = type.isInSet(state.doc.resolve(from).marks());
    const currentPt = current ? Number(current.attrs.pt) : DEFAULT_FONT_SIZE;
    let index = FONT_SIZE_PT.indexOf(currentPt as (typeof FONT_SIZE_PT)[number]);
    if (index < 0) {
      index = FONT_SIZE_PT.indexOf(DEFAULT_FONT_SIZE);
    }
    const nextIndex = larger ? Math.min(index + 1, FONT_SIZE_PT.length - 1) : Math.max(index - 1, 0);
    if (nextIndex === index) {
      return false;
    }
    const next = FONT_SIZE_PT[nextIndex];
    const tr = state.tr;
    tr.removeMark(from, to, type);
    if (next !== DEFAULT_FONT_SIZE) {
      tr.addMark(from, to, type.create({ pt: next }));
    }
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function stepFontSize(state: EditorState, larger: boolean): EditorState | null {
  return applyCommand(state, stepFontSizeCommand(larger));
}

function signatureLayoutMenuCommand(menuId: string): Command | null {
  if (
    menuId !== 'format-align-left'
    && menuId !== 'format-align-center'
    && menuId !== 'format-align-right'
    && menuId !== 'format-indent-increase'
    && menuId !== 'format-indent-decrease'
  ) {
    return null;
  }
  return signatureMenuCommand(menuId);
}

function structuredLayoutMenuCommand(menuId: string): Command | null {
  const candidates = [
    drawingLayoutMenuCommand(menuId),
    diagramLayoutMenuCommand(menuId),
    imageLayoutMenuCommand(menuId),
    signatureLayoutMenuCommand(menuId),
  ].filter((command): command is Command => command !== null);
  if (candidates.length === 0) {
    return null;
  }
  if (candidates.length === 1) {
    return candidates[0];
  }
  return chainCommands(...candidates);
}

export function formatMenuCommand(menuId: string): Command | null {
  const blockLayout = structuredLayoutMenuCommand(menuId);
  const paragraph = paragraphMenuCommand(menuId);
  if (blockLayout !== null && paragraph !== null) {
    return (state, dispatch, view) => {
      if (isTextSelection(state.selection)) {
        return paragraph(state, dispatch, view);
      }
      return blockLayout(state, dispatch, view);
    };
  }
  if (blockLayout !== null) {
    return blockLayout;
  }
  if (paragraph !== null) {
    return paragraph;
  }
  const tableFormat = tableFormatMenuCommand(menuId);
  if (menuId === 'format-clear') {
    if (tableFormat !== null) {
      return chainCommands(tableFormat, clearFormattingCommand());
    }
    return clearFormattingCommand();
  }
  const font = fontFamilyFromMenuId(menuId);
  if (font !== null) {
    return setCharacterMark('fontFamily', { family: font });
  }
  const size = fontSizeFromMenuId(menuId);
  if (size !== null) {
    return setCharacterMark('fontSize', { pt: size });
  }
  const toggles: Record<string, CharacterMarkName> = {
    'format-bold': 'bold',
    'format-italic': 'italic',
    'format-underline': 'underline',
    'format-strikethrough': 'strike',
    'format-superscript': 'superscript',
    'format-subscript': 'subscript',
    'format-code': 'code',
  };
  const markName = toggles[menuId];
  if (markName !== undefined) {
    if (tableFormat !== null) {
      return chainCommands(tableFormat, toggleNamedMark(markName));
    }
    return toggleNamedMark(markName);
  }
  const textColor = pickedColor(menuId, 'format-text-color', DEFAULT_TEXT_COLOR);
  if (textColor !== null) {
    const mark = setMark('textColor', { color: textColor });
    if (tableFormat !== null) {
      return chainCommands(tableFormat, mark);
    }
    return mark;
  }
  const highlight = pickedColor(menuId, 'format-highlight', DEFAULT_HIGHLIGHT_COLOR);
  if (highlight !== null) {
    const mark = setMark('highlight', { color: highlight });
    if (tableFormat !== null) {
      return chainCommands(tableFormat, mark);
    }
    return mark;
  }
  return null;
}

export function runFormatMenuCommand(state: EditorState, menuId: string): EditorState | null {
  const command = formatMenuCommand(menuId);
  if (command === null) {
    return null;
  }
  return applyCommand(state, command);
}

export function applyCharacterMarksCommand(marks: Record<string, unknown>): Command {
  return (state, dispatch) => {
    const { empty, from, to } = state.selection;
    if (empty) {
      return false;
    }
    const tr = state.tr;
    if (marks.bold) {
      tr.addMark(from, to, markType(state, 'bold').create());
    }
    if (marks.italic) {
      tr.addMark(from, to, markType(state, 'italic').create());
    }
    if (marks.underline) {
      tr.addMark(from, to, markType(state, 'underline').create());
    }
    if (marks.strike) {
      tr.addMark(from, to, markType(state, 'strike').create());
    }
    if (marks.code) {
      tr.addMark(from, to, markType(state, 'code').create());
    }
    if (marks.superscript) {
      tr.addMark(from, to, markType(state, 'superscript').create());
    }
    if (marks.subscript) {
      tr.addMark(from, to, markType(state, 'subscript').create());
    }
    if (typeof marks.font === 'string') {
      tr.addMark(from, to, markType(state, 'fontFamily').create({ family: marks.font }));
    }
    if (typeof marks.size === 'number') {
      tr.addMark(from, to, markType(state, 'fontSize').create({ pt: marks.size }));
    }
    if (typeof marks.color === 'string') {
      tr.addMark(from, to, markType(state, 'textColor').create({ color: marks.color }));
    }
    if (typeof marks.highlight === 'string') {
      tr.addMark(from, to, markType(state, 'highlight').create({ color: marks.highlight }));
    }
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function applyCharacterMarksForTest(
  state: EditorState,
  marks: Record<string, unknown>,
): EditorState | null {
  return applyCommand(state, applyCharacterMarksCommand(marks));
}

function tableRangeThenTextFormat(menuId: string, textCommand: Command): Command {
  const tableCommand = tableFormatMenuCommand(menuId);
  if (tableCommand === null) {
    return textCommand;
  }
  return chainCommands(
    (state, dispatch) => {
      if (tableSelectionRange(state) === null) {
        return false;
      }
      return tableCommand(state, dispatch);
    },
    textCommand,
  );
}

export function editorFormatKeymap(): Record<string, Command> {
  return {
    'Mod-b': tableRangeThenTextFormat('format-bold', toggleNamedMark('bold')),
    'Mod-i': tableRangeThenTextFormat('format-italic', toggleNamedMark('italic')),
    'Mod-u': tableRangeThenTextFormat('format-underline', toggleNamedMark('underline')),
    'Mod-Shift-x': toggleNamedMark('strike'),
    'Mod-Space': clearFormattingCommand(),
    'Mod-\\': clearFormattingCommand(),
    'Mod-Shift->': stepFontSizeCommand(true),
    'Mod-Shift-<': stepFontSizeCommand(false),
  };
}
