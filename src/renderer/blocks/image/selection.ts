import type { EditorState } from 'prosemirror-state';
import { NodeSelection } from 'prosemirror-state';
import type { ImageBlock } from '../../../shared/schema/types.js';
import { parseImagePayload } from './document.js';

export function selectedImageBlockIndex(state: EditorState): number | null {
  const { selection } = state;
  if (!(selection instanceof NodeSelection)) {
    return null;
  }
  const node = selection.node;
  if (node.type.name !== 'structured_block' || node.attrs.blockType !== 'image') {
    return null;
  }
  for (let index = 0; index < state.doc.childCount; index += 1) {
    if (state.doc.child(index) === node) {
      return index;
    }
  }
  return null;
}

export function selectedImageBlock(state: EditorState): ImageBlock | null {
  const index = selectedImageBlockIndex(state);
  if (index === null) {
    return null;
  }
  return parseImagePayload(state.doc.child(index).attrs);
}