import type { NodeSpec } from 'prosemirror-model';
import { foreignBlockAttrs } from './attrs.js';

export const foreignBlockAttrsWithPayload = {
  ...foreignBlockAttrs,
  payload: { default: '' },
};

export const foreignBlockSpec: NodeSpec = {
  group: 'block',
  atom: true,
  selectable: true,
  attrs: foreignBlockAttrsWithPayload,
  toDOM(node) {
    return ['div', {
      class: 'foreign-block',
      'data-foreign-block': 'true',
      'data-block-id': node.attrs.blockId,
      'data-block-type': node.attrs.blockType,
      'data-payload': node.attrs.payload,
      contenteditable: 'false',
    }, node.attrs.blockType];
  },
  parseDOM: [{
    tag: 'div[data-foreign-block]',
    getAttrs(dom) {
      if (!(dom instanceof HTMLElement)) {
        return false;
      }
      return {
        blockId: dom.getAttribute('data-block-id') ?? '',
        blockType: dom.getAttribute('data-block-type') ?? 'unknown',
        payload: dom.getAttribute('data-payload') ?? '',
      };
    },
  }],
};
