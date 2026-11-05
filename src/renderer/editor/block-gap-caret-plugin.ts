import { Plugin } from 'prosemirror-state';
import { NodeSelection } from 'prosemirror-state';
import { deleteSelectedBlocksCommand } from './block-move-commands.js';
import { blockContentElement } from './block-handle-plugin.js';
import {
  blockGapCaretPluginKey,
  blockGapCaretState,
  blockGapCaretTargetsBlock,
  insertParagraphAfterGapBlock,
  moveBlockGapCaretVerticallyCommand,
} from './block-gap-caret.js';
import type { BlockGapCaretState } from './block-gap-caret.js';

function selectionMatchesGapBlock(
  tr: import('prosemirror-state').Transaction,
  blockIndex: number,
): boolean {
  const { selection } = tr;
  if (!(selection instanceof NodeSelection) || selection.$anchor.depth !== 0) {
    return false;
  }
  return selection.$anchor.index(0) === blockIndex;
}

export function blockGapCaretPlugin(): Plugin {
  return new Plugin({
    key: blockGapCaretPluginKey,
    state: {
      init: (): BlockGapCaretState => null,
      apply(tr, value: BlockGapCaretState): BlockGapCaretState {
        const meta = tr.getMeta(blockGapCaretPluginKey) as BlockGapCaretState | undefined;
        if (meta !== undefined) {
          return meta;
        }
        if (tr.getMeta('pointer') === true && !tr.getMeta('gapCaretAfter')) {
          return null;
        }
        if (!tr.docChanged && !tr.selectionSet) {
          return value;
        }
        if (value === null) {
          return value;
        }
        if (value.blockIndex < 0 || value.blockIndex >= tr.doc.childCount) {
          return null;
        }
        return selectionMatchesGapBlock(tr, value.blockIndex) ? value : null;
      },
    },
    props: {
      handleKeyDown(view, event) {
        if (!blockGapCaretTargetsBlock(view.state)) {
          return false;
        }
        const gap = blockGapCaretState(view.state);
        if (gap === null) {
          return false;
        }
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          view.dispatch(insertParagraphAfterGapBlock(view.state, gap.blockIndex));
          return true;
        }
        if (event.key === 'Backspace') {
          event.preventDefault();
          return deleteSelectedBlocksCommand()(view.state, view.dispatch);
        }
        if (event.key === 'ArrowDown' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          return moveBlockGapCaretVerticallyCommand(1)(view.state, view.dispatch);
        }
        if (event.key === 'ArrowUp' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
          event.preventDefault();
          return moveBlockGapCaretVerticallyCommand(-1)(view.state, view.dispatch);
        }
        return false;
      },
    },
    view(view) {
      const syncDom = () => {
        const gap = blockGapCaretState(view.state);
        for (const child of view.dom.children) {
          if (!(child instanceof HTMLElement)) {
            continue;
          }
          child.removeAttribute('data-gap-caret-after');
          child.removeAttribute('data-gap-caret-before');
        }
        if (gap === null) {
          return;
        }
        const el = blockContentElement(view, gap.blockIndex);
        if (el === null) {
          return;
        }
        if (gap.side === 'after') {
          el.setAttribute('data-gap-caret-after', 'true');
        } else {
          el.setAttribute('data-gap-caret-before', 'true');
        }
        if (el.classList.contains('table-block')) {
          const doc = view.dom.ownerDocument;
          for (const input of el.querySelectorAll<HTMLElement>('.table-cell-input')) {
            if (doc.activeElement === input) {
              input.blur();
            }
          }
        }
      };
      syncDom();
      return {
        update() {
          syncDom();
        },
      };
    },
  });
}