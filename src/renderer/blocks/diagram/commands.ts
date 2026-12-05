import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { diagramCanvasToJson } from '../../../shared/diagram/shape-model.js';
import type { JsonObject } from '../../../shared/ipc/types.js';
import { blockPosAtIndex, caretBlockIndex } from '../../editor/block-handle-plugin.js';
import { newBlockId } from '../../editor/block-id.js';
import { markCloseHistoryGroup } from '../../editor/history/groups.js';
import { finishStructuredBlockInsert } from '../../editor/structured-block-trailing.js';
import { stringifyPayload } from '../structured/payload.js';
import {
  diagramPayloadEqual,
  diagramPayloadFromBlock,
  diagramPayloadJson,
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
  return json;
}

export { diagramPayloadEqual };
