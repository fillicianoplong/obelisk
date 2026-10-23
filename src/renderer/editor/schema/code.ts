import type { NodeSpec } from 'prosemirror-model';
import { blockIdAttr } from './attrs.js';

export const codeBlockSpec: NodeSpec = {
  content: 'text*',
  marks: '',
  group: 'block',
  code: true,
  defining: true,
  attrs: {
    blockId: blockIdAttr,
    language: { default: '' },
  },
  parseDOM: [{
    tag: 'pre[data-code-block]',
    getAttrs(dom) {
      if (!(dom instanceof HTMLElement)) {
        return false;
      }
      const pre = dom.matches('pre[data-code-block]')
        ? dom
        : dom.querySelector('pre[data-code-block]');
      if (!(pre instanceof HTMLElement)) {
        return false;
      }
      return {
        blockId: pre.dataset.blockId ?? '',
        language: pre.dataset.language ?? '',
      };
    },
  }, {
    tag: 'div.code-block-host',
    getAttrs(dom) {
      if (!(dom instanceof HTMLElement)) {
        return false;
      }
      const pre = dom.querySelector('pre[data-code-block]');
      if (!(pre instanceof HTMLElement)) {
        return false;
      }
      return {
        blockId: pre.dataset.blockId ?? '',
        language: pre.dataset.language ?? '',
      };
    },
  }],
  toDOM(node) {
    const language = typeof node.attrs.language === 'string' ? node.attrs.language : '';
    const attrs: Record<string, string> = {
      'data-code-block': 'true',
      'data-block-id': String(node.attrs.blockId ?? ''),
      spellcheck: 'false',
    };
    if (language.length > 0) {
      attrs['data-language'] = language;
    }
    return ['div', { class: 'code-block-host' }, ['pre', attrs, ['code', { spellcheck: 'false' }, 0]]];
  },
};
