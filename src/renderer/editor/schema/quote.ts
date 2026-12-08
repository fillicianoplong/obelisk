import type { NodeSpec } from 'prosemirror-model';
import { blockIdAttr, flowSpacingAttrs } from './attrs.js';
import { parseSpacingLayoutFromDom, spacingLayoutDomAttrs } from './layout-dom.js';

export const quoteSpec: NodeSpec = {
  content: 'inline*',
  group: 'block',
  marks: '_',
  attrs: { blockId: blockIdAttr, ...flowSpacingAttrs },
  parseDOM: [{ tag: 'blockquote', getAttrs(dom) {
    if (!(dom instanceof HTMLElement)) {
      return false;
    }
    return {
      blockId: dom.dataset.blockId ?? '',
      ...parseSpacingLayoutFromDom(dom),
    };
  } }],
  toDOM(node) {
    return ['blockquote', {
      'data-block-id': node.attrs.blockId,
      ...spacingLayoutDomAttrs(node.attrs),
    }, 0];
  },
};
