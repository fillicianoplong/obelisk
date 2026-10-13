import type { NodeSpec } from 'prosemirror-model';
import { headingAttrs } from './attrs.js';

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
        align: dom.dataset.align ?? 'left',
        indentLeft: Number(dom.dataset.indentLeft ?? 0),
        indentRight: Number(dom.dataset.indentRight ?? 0),
        indentFirst: Number(dom.dataset.indentFirst ?? 0),
        indentHanging: Number(dom.dataset.indentHanging ?? 0),
      };
    },
  })),
  toDOM(node) {
    const level = Math.max(1, Math.min(6, Number(node.attrs.level) || 1));
    const align = typeof node.attrs.align === 'string' ? node.attrs.align : 'left';
    return [`h${level}`, {
      'data-block-id': node.attrs.blockId,
      'data-level': level,
      'data-align': align,
      'data-indent-left': node.attrs.indentLeft,
      'data-indent-right': node.attrs.indentRight,
      'data-indent-first': node.attrs.indentFirst,
      'data-indent-hanging': node.attrs.indentHanging,
    }, 0];
  },
};
