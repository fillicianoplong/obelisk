import { Plugin } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { highlightCode } from './code-highlight.js';

export function codeHighlightPlugin(): Plugin {
  return new Plugin({
    props: {
      decorations(state) {
        const decorations: Decoration[] = [];
        state.doc.forEach((node, offset) => {
          if (node.type.name !== 'code_block') {
            return;
          }
          const language = typeof node.attrs.language === 'string' ? node.attrs.language : '';
          if (language.length === 0) {
            return;
          }
          const base = offset + 1;
          for (const token of highlightCode(language, node.textContent)) {
            if (token.to <= token.from) {
              continue;
            }
            decorations.push(Decoration.inline(base + token.from, base + token.to, {
              class: `code-token code-token-${token.kind}`,
            }));
          }
        });
        return DecorationSet.create(state.doc, decorations);
      },
    },
  });
}
