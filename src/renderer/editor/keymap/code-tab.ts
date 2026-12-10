import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import { caretInsideBlock, insertTextBlock } from '../block-commands.js';
import { newBlockId } from '../block-id.js';

const TAB = '\t';
const TAB_SPACES = 4;

interface CodeBlock {
  start: number;
  text: string;
}

interface LineSpan {
  start: number;
  end: number;
}

function codeBlock(state: EditorState): CodeBlock | null {
  const { $from, $to } = state.selection;
  if (!$from.sameParent($to) || $from.parent.type.spec.code !== true) {
    return null;
  }
  return { start: $from.start(), text: $from.parent.textContent };
}

function lineSpans(text: string): LineSpan[] {
  const spans: LineSpan[] = [];
  let start = 0;
  for (let index = 0; index <= text.length; index += 1) {
    if (index === text.length || text[index] === '\n') {
      spans.push({ start, end: index });
      start = index + 1;
    }
  }
  return spans;
}

function linesInRange(text: string, from: number, to: number): LineSpan[] {
  return lineSpans(text).filter((line) => {
    if (from === to) {
      return from >= line.start && from <= line.end;
    }
    return to > line.start && from < line.end;
  });
}

function withoutOneIndent(line: string): string {
  if (line.startsWith(TAB)) {
    return line.slice(1);
  }
  let spaces = 0;
  while (spaces < TAB_SPACES && spaces < line.length && line[spaces] === ' ') {
    spaces += 1;
  }
  return line.slice(spaces);
}

function codeTabCommand(outdent: boolean): Command {
  return (state, dispatch) => {
    const block = codeBlock(state);
    if (block === null) {
      return false;
    }
    const from = state.selection.from - block.start;
    const to = state.selection.to - block.start;
    const lines = linesInRange(block.text, from, to);
    if (!outdent && lines.length < 2) {
      if (dispatch) {
        const tr = state.tr.insertText(TAB, state.selection.from, state.selection.to);
        dispatch(tr.scrollIntoView());
      }
      return true;
    }
    let tr = state.tr;
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      const line = lines[index];
      const absFrom = block.start + line.start;
      const absTo = block.start + line.end;
      if (outdent) {
        const current = block.text.slice(line.start, line.end);
        const next = withoutOneIndent(current);
        if (next !== current) {
          tr = tr.insertText(next, absFrom, absTo);
        }
      } else {
        tr = tr.insertText(TAB, absFrom);
      }
    }
    if (dispatch) {
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

function enterCodeBlock(edge: 'start' | 'end'): Command {
  return (state, dispatch) => {
    if (!(state.selection instanceof NodeSelection)) {
      return false;
    }
    const { node, from } = state.selection;
    if (!node.type.spec.code) {
      return false;
    }
    const inner = edge === 'start' ? from + 1 : from + node.nodeSize - 1;
    if (dispatch) {
      dispatch(state.tr.setSelection(TextSelection.create(state.doc, inner)).scrollIntoView());
    }
    return true;
  };
}

/** Move inside the code text by character or line. Coordinate hits miss after typing. */
export function codeArrowMove(direction: 'left' | 'right' | 'up' | 'down'): Command {
  return (state, dispatch) => {
    const block = codeBlock(state);
    if (block === null || !(state.selection instanceof TextSelection) || !state.selection.empty) {
      return enterCodeBlock(direction === 'left' || direction === 'up' ? 'start' : 'end')(state, dispatch);
    }
    const offset = state.selection.from - block.start;
    const text = block.text;
    const lines = lineSpans(text);
    let next: number;
    if (direction === 'left') {
      if (offset <= 0) {
        return false;
      }
      next = offset - 1;
    } else if (direction === 'right') {
      if (offset >= text.length) {
        return false;
      }
      next = offset + 1;
    } else {
      const lineIndex = lines.findIndex((line) => offset >= line.start && offset <= line.end);
      if (lineIndex < 0) {
        return false;
      }
      const line = lines[lineIndex];
      if (line === undefined) {
        return false;
      }
      const column = offset - line.start;
      if (direction === 'up') {
        if (lineIndex === 0) {
          return false;
        }
        const prev = lines[lineIndex - 1];
        if (prev === undefined) {
          return false;
        }
        next = prev.start + Math.min(column, prev.end - prev.start);
      } else {
        if (lineIndex === lines.length - 1) {
          return false;
        }
        const following = lines[lineIndex + 1];
        if (following === undefined) {
          return false;
        }
        next = following.start + Math.min(column, following.end - following.start);
      }
    }
    if (next === offset) {
      return false;
    }
    if (dispatch) {
      dispatch(state.tr.setSelection(TextSelection.create(state.doc, block.start + next)).scrollIntoView());
    }
    return true;
  };
}

function exitCodeBlockBelowCommand(): Command {
  return (state, dispatch) => {
    if (codeBlock(state) === null) {
      return false;
    }
    const index = state.selection.$from.index(0);
    if (dispatch) {
      let tr = insertTextBlock(state.tr, 'paragraph', newBlockId, { after: index });
      const nextIndex = index + 1;
      tr = tr.setSelection(caretInsideBlock(tr.doc, nextIndex, 0)).scrollIntoView();
      dispatch(tr);
    }
    return true;
  };
}

export function codeBlockKeymap(): Record<string, Command> {
  return {
    ArrowLeft: codeArrowMove('left'),
    ArrowRight: codeArrowMove('right'),
    ArrowUp: codeArrowMove('up'),
    ArrowDown: codeArrowMove('down'),
    Tab: codeTabCommand(false),
    'Shift-Tab': codeTabCommand(true),
    Enter: exitCodeBlockBelowCommand(),
    'Mod-Enter': insertCodeNewline,
    'Shift-Enter': insertCodeNewline,
  };
}

function insertCodeNewline(state: EditorState, dispatch?: (tr: Transaction) => void): boolean {
  if (state.selection instanceof NodeSelection && state.selection.node.type.spec.code === true) {
    const pos = state.selection.from + state.selection.node.nodeSize - 1;
    if (dispatch) {
      dispatch(
        state.tr
          .setSelection(TextSelection.create(state.doc, pos))
          .insertText('\n', pos, pos)
          .scrollIntoView(),
      );
    }
    return true;
  }
  const block = codeBlock(state);
  if (block === null) {
    return false;
  }
  if (dispatch) {
    dispatch(state.tr.insertText('\n', state.selection.from, state.selection.to).scrollIntoView());
  }
  return true;
}
