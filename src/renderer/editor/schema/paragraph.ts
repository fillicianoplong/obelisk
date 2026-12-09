import type { NodeSpec } from 'prosemirror-model';
import { paragraphLayoutAttrs } from './attrs.js';
import { parseSpacingLayoutFromDom, spacingLayoutDomAttrs } from './layout-dom.js';

export const paragraphSpec: NodeSpec = {
  content: 'inline*',
  group: 'block',
  marks: '_',
  attrs: paragraphLayoutAttrs,
  parseDOM: [{ tag: 'p', getAttrs(dom) {
    if (!(dom instanceof HTMLElement)) {
      return false;
    }
    const collapse = dom.dataset.collapseSameStyle;
    const spacing = parseSpacingLayoutFromDom(dom);
    return {
      blockId: dom.dataset.blockId ?? '',
      ...spacing,
      indentLeft: Number(dom.dataset.indentLeft ?? 0),
      indentRight: Number(dom.dataset.indentRight ?? 0),
      indentFirst: Number(dom.dataset.indentFirst ?? 0),
      indentHanging: Number(dom.dataset.indentHanging ?? 0),
      dontAddSpaceBetweenSameStyle: collapse === 'true' ? true : collapse === 'false' ? false : null,
    };
  } }],
  toDOM(node) {
    const {
      blockId, indentLeft, indentRight, indentFirst, indentHanging, dontAddSpaceBetweenSameStyle,
    } = node.attrs;
    const attrs: Record<string, string | number> = {
      'data-block-id': blockId,
      ...spacingLayoutDomAttrs(node.attrs),
      'data-indent-left': indentLeft,
      'data-indent-right': indentRight,
      'data-indent-first': indentFirst,
      'data-indent-hanging': indentHanging,
    };
    if (dontAddSpaceBetweenSameStyle === true) {
      attrs['data-collapse-same-style'] = 'true';
    } else if (dontAddSpaceBetweenSameStyle === false) {
      attrs['data-collapse-same-style'] = 'false';
    }
    return ['p', attrs, 0];
  },
};
