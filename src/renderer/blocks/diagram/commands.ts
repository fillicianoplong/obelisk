import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { NodeSelection } from 'prosemirror-state';
import { diagramCanvasToJson } from '../../../shared/diagram/shape-model.js';
import type { JsonObject } from '../../../shared/ipc/types.js';
import { blockPosAtIndex, caretBlockIndex } from '../../editor/block-handle-plugin.js';
import { newBlockId } from '../../editor/block-id.js';
import { INDENT_LEFT_MAX_IN, INDENT_LEFT_MIN_IN, stepIndentInches } from '../../editor/format/reference.js';
import { markCloseHistoryGroup } from '../../editor/history/groups.js';
import { finishStructuredBlockInsert } from '../../editor/structured-block-trailing.js';
import { layoutFieldsToJson } from '../structured/block-layout-payload.js';
import { stringifyPayload } from '../structured/payload.js';
import { blockStartPos } from '../table/position.js';
import {
  resizeDiagramCanvasFrame,
  scaleDiagramCanvasBox,
  DIAGRAM_CANVAS_MAX,
  DIAGRAM_CANVAS_MIN,
} from '../../../shared/diagram/shape-model.js';
import { clampComplexBlockHeightPx } from '../structured/block-resize.js';
import {
  diagramPayloadEqual,
  diagramPayloadFromBlock,
  diagramPayloadJson,
  diagramFrameHeightPx,
  diagramFrameWidthPx,
  type DiagramBlockPayload,
  newShapeDiagramPayload,
  parseDiagramPayload,
} from './document.js';

function insertDiagramPos(tr: EditorState['tr'], after: number | undefined): number {
  if (after === undefined || after < 0 || after >= tr.doc.childCount) {
    return tr.doc.content.size;
  }
  let pos = 0;
  for (let index = 0; index <= after; index += 1) {
    pos += tr.doc.child(index).nodeSize;
  }
  return pos;
}

export function createDiagramNode(
  schema: EditorState['schema'],
  block: JsonObject,
  blockId: string,
): ReturnType<EditorState['schema']['nodes']['structured_block']['create']> {
  const payload = diagramPayloadFromBlock({ ...block, type: 'diagram', id: blockId });
  return schema.nodes.structured_block.create({
    blockId,
    blockType: 'diagram',
    payload: stringifyPayload(diagramPayloadJson(payload)),
  });
}

export function replaceDiagramPayload(
  tr: Transaction,
  pos: number,
  attrs: Record<string, unknown>,
  payload: DiagramBlockPayload,
): Transaction {
  return markCloseHistoryGroup(tr.setNodeMarkup(pos, undefined, {
    ...attrs,
    payload: stringifyPayload(diagramPayloadJson(payload)),
  }));
}

function selectedDiagramIndex(state: EditorState): number | null {
  const { selection } = state;
  if (selection instanceof NodeSelection
    && selection.node.type.name === 'structured_block'
    && selection.node.attrs.blockType === 'diagram') {
    return selection.$from.index(0);
  }
  const index = caretBlockIndex(state);
  if (index < 0 || index >= state.doc.childCount) {
    return null;
  }
  const node = state.doc.child(index);
  if (node.type.name === 'structured_block' && node.attrs.blockType === 'diagram') {
    return index;
  }
  return null;
}

function withDiagramAt(
  state: EditorState,
  blockIndex: number,
  fn: (payload: DiagramBlockPayload) => DiagramBlockPayload | null,
): Transaction | null {
  const node = state.doc.child(blockIndex);
  if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'diagram') {
    return null;
  }
  const payload = parseDiagramPayload(node.attrs);
  if (payload === null) {
    return null;
  }
  const next = fn(payload);
  if (next === null) {
    return null;
  }
  const pos = blockStartPos(state.doc, blockIndex);
  return replaceDiagramPayload(state.tr, pos, node.attrs as Record<string, unknown>, next);
}

export function applyDiagramAlignCommand(align: 'left' | 'center' | 'right'): Command {
  return (state, dispatch) => {
    const index = selectedDiagramIndex(state);
    if (index === null) {
      return false;
    }
    const tr = withDiagramAt(state, index, (payload) => ({
      ...payload,
      align: align === 'left' ? undefined : align,
    }));
    if (tr === null) {
      return false;
    }
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function stepDiagramIndentCommand(deltaSteps: number): Command {
  return (state, dispatch) => {
    const index = selectedDiagramIndex(state);
    if (index === null) {
      return false;
    }
    const tr = withDiagramAt(state, index, (payload) => {
      const current = Number(payload.indents?.left ?? 0);
      const next = stepIndentInches(current, deltaSteps, INDENT_LEFT_MIN_IN, INDENT_LEFT_MAX_IN);
      if (next === current) {
        return null;
      }
      const right = Number(payload.indents?.right ?? 0);
      const first = Number(payload.indents?.first ?? 0);
      const hanging = Number(payload.indents?.hanging ?? 0);
      const indents = next === 0 && right === 0 && first === 0 && hanging === 0
        ? undefined
        : {
            left: next,
            first,
            hanging,
            ...(right !== 0 ? { right } : {}),
          };
      return { ...payload, indents };
    });
    if (tr === null) {
      return false;
    }
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

function clampDiagramFramePx(value: number): number {
  return Math.min(DIAGRAM_CANVAS_MAX, Math.max(DIAGRAM_CANVAS_MIN, Math.round(value)));
}

export function updateDiagramFrameWidthCommand(widthPx: number): Command {
  return updateDiagramFrameSizeCommand(widthPx, undefined);
}

/** Full-column diagram block: set height only without scaling shape geometry. */
export function updateDiagramComplexHeightCommand(heightPx: number, columnWidthPx: number): Command {
  return (state, dispatch) => {
    const index = selectedDiagramIndex(state);
    if (index === null) {
      return false;
    }
    const clampedW = clampDiagramFramePx(columnWidthPx);
    const nextH = clampComplexBlockHeightPx(clampDiagramFramePx(heightPx));
    const tr = withDiagramAt(state, index, (payload) => {
      if (diagramFrameWidthPx(payload) === clampedW && diagramFrameHeightPx(payload) === nextH) {
        return null;
      }
      if (payload.canvas !== null) {
        const canvas = resizeDiagramCanvasFrame(payload.canvas, clampedW, nextH);
        return { ...payload, canvas, frameWidth: canvas.width, frameHeight: canvas.height };
      }
      return { ...payload, frameWidth: clampedW, frameHeight: nextH };
    });
    if (tr === null) {
      return false;
    }
    if (dispatch) {
      dispatch(markCloseHistoryGroup(tr));
    }
    return true;
  };
}

export function updateDiagramFrameSizeCommand(widthPx: number, heightPx: number | undefined): Command {
  return (state, dispatch) => {
    const index = selectedDiagramIndex(state);
    if (index === null) {
      return false;
    }
    const clampedW = clampDiagramFramePx(widthPx);
    const tr = withDiagramAt(state, index, (payload) => {
      const nextH = heightPx === undefined
        ? diagramFrameHeightPx(payload)
        : clampDiagramFramePx(heightPx);
      if (diagramFrameWidthPx(payload) === clampedW && diagramFrameHeightPx(payload) === nextH) {
        return null;
      }
      if (payload.canvas !== null) {
        const canvas = scaleDiagramCanvasBox(payload.canvas, clampedW, nextH);
        return { ...payload, canvas, frameWidth: canvas.width, frameHeight: canvas.height };
      }
      return { ...payload, frameWidth: clampedW, frameHeight: nextH };
    });
    if (tr === null) {
      return false;
    }
    if (dispatch) {
      dispatch(markCloseHistoryGroup(tr));
    }
    return true;
  };
}

export function diagramLayoutMenuCommand(menuId: string): Command | null {
  if (menuId === 'format-align-left') {
    return applyDiagramAlignCommand('left');
  }
  if (menuId === 'format-align-center') {
    return applyDiagramAlignCommand('center');
  }
  if (menuId === 'format-align-right') {
    return applyDiagramAlignCommand('right');
  }
  if (menuId === 'format-indent-increase') {
    return stepDiagramIndentCommand(1);
  }
  if (menuId === 'format-indent-decrease') {
    return stepDiagramIndentCommand(-1);
  }
  return null;
}

export function insertDiagramCommand(): Command {
  return (state, dispatch) => {
    const blockId = newBlockId();
    const node = state.schema.nodes.structured_block.create({
      blockId,
      blockType: 'diagram',
      payload: stringifyPayload(diagramPayloadJson(newShapeDiagramPayload())),
    });
    const index = caretBlockIndex(state);
    const current = state.doc.child(index);
    let tr = state.tr;
    let structuredIndex = index;
    if (current.type.name === 'paragraph' && current.content.size === 0) {
      const from = blockPosAtIndex(state.doc, index);
      tr = tr.replaceWith(from, from + current.nodeSize, node);
    } else {
      const pos = insertDiagramPos(tr, index);
      tr = tr.insert(pos, node);
      structuredIndex = tr.doc.resolve(pos).index(0);
    }
    tr = finishStructuredBlockInsert(tr, blockPosAtIndex(tr.doc, structuredIndex), newBlockId).scrollIntoView();
    if (dispatch) {
      dispatch(tr);
    }
    return true;
  };
}

export function diagramBlockJsonFromAttrs(
  blockId: string,
  attrs: Record<string, unknown>,
): JsonObject {
  const payload = parseDiagramPayload(attrs) ?? diagramPayloadFromBlock({});
  const json: JsonObject = {
    type: 'diagram',
    id: blockId,
    source: payload.source,
  };
  if (payload.canvas !== null) {
    json.canvas = diagramCanvasToJson(payload.canvas);
  }
  if (payload.frameWidth !== undefined && payload.frameWidth > 0) {
    json.frameWidth = payload.frameWidth;
  }
  Object.assign(json, layoutFieldsToJson(payload.align, payload.indents));
  return json;
}

export { diagramPayloadEqual };
