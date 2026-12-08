import { NodeSelection, type Command, type EditorState } from 'prosemirror-state';
import type { JsonObject } from '../../../shared/ipc/types.js';
import { caretBlockIndex } from '../../editor/block-handle-plugin.js';
import { newBlockId } from '../../editor/block-id.js';
import { finishStructuredBlockInsert } from '../../editor/structured-block-trailing.js';
import { parsePayload, stringifyPayload } from '../structured/payload.js';
import { blockStartPos } from '../table/position.js';
import {
  defaultFormulaLatex,
  type FormulaBlockPayload,
} from './document.js';

function insertEquationPos(tr: EditorState['tr'], after: number | undefined): number {
  if (after === undefined || after < 0 || after >= tr.doc.childCount) {
    return tr.doc.content.size;
  }
  let pos = 0;
  for (let index = 0; index <= after; index += 1) {
    pos += tr.doc.child(index).nodeSize;
  }
  return pos;
}

export function createEquationNode(
  schema: EditorState['schema'],
  block: JsonObject,
  blockId: string,
): ReturnType<EditorState['schema']['nodes']['structured_block']['create']> {
  const latex = typeof block.latex === 'string' ? block.latex : defaultFormulaLatex();
  const payload: JsonObject = { latex };
  if (block.editing === true) {
    payload.editing = true;
  }
  return schema.nodes.structured_block.create({
    blockId,
    blockType: 'formula',
    payload: stringifyPayload(payload),
  });
}

export function insertEquationCommand(): Command {
  return (state, dispatch) => {
    const blockId = newBlockId();
    const node = createEquationNode(state.schema, {
      type: 'formula',
      id: blockId,
      latex: defaultFormulaLatex(),
      editing: true,
    }, blockId);
    const after = caretBlockIndex(state);
    const pos = insertEquationPos(state.tr, after);
    const tr = finishStructuredBlockInsert(state.tr.insert(pos, node), pos, newBlockId);
    if (dispatch) {
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

export function equationBlockJsonFromAttrs(
  blockId: string,
  attrs: Record<string, unknown>,
): JsonObject {
  const payload = parsePayload(attrs.payload);
  const latex = payload && typeof payload.latex === 'string' ? payload.latex : defaultFormulaLatex();
  return {
    type: 'formula',
    id: blockId,
    latex,
  };
}

export function updateEquationLatexCommand(blockIndex: number, latex: string): Command {
  return (state, dispatch) => {
    if (latex.trim().length === 0) {
      return false;
    }
    const node = state.doc.child(blockIndex);
    if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'formula') {
      return false;
    }
    const pos = blockStartPos(state.doc, blockIndex);
    const payload = stringifyPayload({ latex });
    const tr = state.tr.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      payload,
    });
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function formulaPayloadEqual(left: FormulaBlockPayload, right: FormulaBlockPayload): boolean {
  return left.latex === right.latex;
}

/** Open the equation dialog for the selected block equation. */
export function beginEquationEditCommand(): Command {
  return (state, dispatch) => {
    const { selection } = state;
    if (!(selection instanceof NodeSelection)
      || selection.node.type.name !== 'structured_block'
      || selection.node.attrs.blockType !== 'formula') {
      return false;
    }
    const payload = parsePayload(selection.node.attrs.payload) ?? {};
    const latex = typeof payload.latex === 'string' ? payload.latex : defaultFormulaLatex();
    const pos = selection.from;
    const tr = state.tr.setNodeMarkup(pos, undefined, {
      ...selection.node.attrs,
      payload: stringifyPayload({ latex, editing: true }),
    });
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}