import type { NodeSpec } from 'prosemirror-model';
import { headingAttrs } from './attrs.js';
import { parseSpacingLayoutFromDom, spacingLayoutDomAttrs } from './layout-dom.js';

export const headingSpec: NodeSpec = {
  content: 'inline*',
  group: 'block',
  defining: true,
  marks: '_',
  attrs: headingAttrs,
  parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
    tag: `h${level}`,
    getAttrs(dom) {
      if (!(dom instanceof HTMLElement)) {
        return false;
      }
      return {
        blockId: dom.dataset.blockId ?? '',
        level,
        ...parseSpacingLayoutFromDom(dom),
        indentLeft: Number(dom.dataset.indentLeft ?? 0),
        indentRight: Number(dom.dataset.indentRight ?? 0),
        indentFirst: Number(dom.dataset.indentFirst ?? 0),
        indentHanging: Number(dom.dataset.indentHanging ?? 0),
      };
    },
  })),
  toDOM(node) {
    const level = Math.max(1, Math.min(6, Number(node.attrs.level) || 1));
    return [`h${level}`, {
      'data-block-id': node.attrs.blockId,
      'data-level': level,
      ...spacingLayoutDomAttrs(node.attrs),
      'data-indent-left': node.attrs.indentLeft,
      'data-indent-right': node.attrs.indentRight,
      'data-indent-first': node.attrs.indentFirst,
      'data-indent-hanging': node.attrs.indentHanging,
    }, 0];
  },
};
