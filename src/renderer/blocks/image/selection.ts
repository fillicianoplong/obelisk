import type { EditorState } from 'prosemirror-state';
import { NodeSelection } from 'prosemirror-state';
import type { ImageBlock } from '../../../shared/schema/types.js';
import { parseImagePayload } from './document.js';

export function selectedImageBlockIndex(state: EditorState): number | null {
  const { selection } = state;
  if (!(selection instanceof NodeSelection) || selection.$anchor.depth !== 0) {
    return null;
  }
  const index = selection.$anchor.index(0);
  const node = state.doc.child(index);
  if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'image') {
    return null;
  }
  return index;
}

export function selectedImageBlock(state: EditorState): ImageBlock | null {
  const index = selectedImageBlockIndex(state);
  if (index === null) {
    return null;
  }
  return parseImagePayload(state.doc.child(index).attrs);
}