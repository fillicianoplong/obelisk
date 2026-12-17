import type { NodeSpec } from 'prosemirror-model';

export const inlineFormulaSpec: NodeSpec = {
  inline: true,
  atom: true,
  selectable: true,
  group: 'inline',
  attrs: {
    latex: { default: '' },
  },
  toDOM(node) {
    const latex = String(node.attrs.latex ?? '');
    return ['span', {
      class: 'inline-equation',
      'data-inline-equation': 'true',
      'data-latex': latex,
      contenteditable: 'false',
    }];
  },
  parseDOM: [{
    tag: 'span[data-inline-equation]',
    getAttrs(dom) {
      if (!(dom instanceof HTMLElement)) {
        return false;
      }
      return { latex: dom.dataset.latex ?? '' };
    },
  }],
};