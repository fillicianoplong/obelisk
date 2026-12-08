import type { Node as ProseNode } from 'prosemirror-model';
import { TextSelection } from 'prosemirror-state';
import type { EditorState, Transaction } from 'prosemirror-state';
import { blockPosAtIndex } from './block-handle-plugin.js';
import { newBlockId } from './block-id.js';
import { emptyBlockHandleState, blockHandlePluginKey } from './block-handle-plugin.js';
import type { TextBlockKind } from './schema/index.js';

function listItemTypeName(listNode: ProseNode): string {
  return listNode.type.name === 'checklist' ? 'checklist_item' : 'list_item';
}

function selectedListItemIndices(state: EditorState, blockIndex: number, itemName: string): Set<number> | null {
  const { $from, $to } = state.selection;
  const indices = new Set<number>();
  state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
    if (node.type.name !== itemName) {
      return;
    }
    const $pos = state.doc.resolve(pos);
    if ($pos.index(0) !== blockIndex) {
      return;
    }
    indices.add($pos.index($pos.depth));
  });
  if (indices.size === 0) {
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      if ($from.node(depth).type.name !== itemName) {
        continue;
      }
      if ($from.index(0) !== blockIndex) {
        continue;
      }
      indices.add($from.index(depth));
      break;
    }
  }
  return indices.size > 0 ? indices : null;
}

function paragraphAttrsFromListItem(item: ProseNode, blockId: string): Record<string, unknown> {
  return {
    blockId,
    align: item.attrs.align ?? 'left',
    lineSpacing: item.attrs.lineSpacing ?? null,
    lineSpacingAt: item.attrs.lineSpacingAt ?? null,
    spaceBefore: item.attrs.spaceBefore ?? 0,
    spaceAfter: item.attrs.spaceAfter ?? null,
    indentLeft: 0,
    indentRight: 0,
    indentFirst: 0,
    indentHanging: 0,
    dontAddSpaceBetweenSameStyle: null,
  };
}

/**
 * When toggling off the active list type, convert only selected items into
 * paragraphs and split the surrounding items into separate list blocks.
 */
export function turnListItemsIntoParagraphs(
  state: EditorState,
  blockIndex: number,
): Transaction | null {
  if (blockIndex < 0 || blockIndex >= state.doc.childCount) {
    return null;
  }
  const listNode = state.doc.child(blockIndex);
  const itemName = listItemTypeName(listNode);
  const selected = selectedListItemIndices(state, blockIndex, itemName);
  if (selected === null) {
    return null;
  }

  const schema = state.schema;
  const output: ProseNode[] = [];
  let pending: ProseNode[] = [];
  const listBlockId = typeof listNode.attrs.blockId === 'string' ? listNode.attrs.blockId : '';
  let listSegments = 0;

  const flushList = () => {
    if (pending.length === 0) {
      return;
    }
    const blockId = listSegments === 0 && listBlockId.length > 0
      ? listBlockId
      : newBlockId();
    listSegments += 1;
    output.push(listNode.type.create({ blockId }, pending));
    pending = [];
  };

  listNode.forEach((item, _offset, index) => {
    if (selected.has(index)) {
      flushList();
      output.push(schema.nodes.paragraph.create(
        paragraphAttrsFromListItem(item, newBlockId()),
        item.content,
      ));
      return;
    }
    pending.push(item);
  });
  flushList();

  const pos = blockPosAtIndex(state.doc, blockIndex);
  let tr = state.tr.replaceWith(pos, pos + listNode.nodeSize, output);
  const focusPos = pos + 1;
  tr = tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(focusPos, tr.doc.content.size)), 1));
  tr = tr.setMeta(blockHandlePluginKey, emptyBlockHandleState());
  return tr;
}

export function listKindForBlock(node: ProseNode): TextBlockKind | null {
  switch (node.type.name) {
    case 'bullet_list':
      return 'bulleted-list';
    case 'ordered_list':
      return 'numbered-list';
    case 'checklist':
      return 'checklist';
    default:
      return null;
  }
}