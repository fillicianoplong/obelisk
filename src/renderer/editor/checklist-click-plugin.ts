import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { setChecklistItemChecked } from './block-commands.js';

const MARKER_WIDTH_PX = 28;

function checklistToggleFromEvent(view: EditorView, event: MouseEvent): boolean {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const item = target.closest('li[data-checklist-item]');
  if (!(item instanceof HTMLElement)) {
    return false;
  }
  const rect = item.getBoundingClientRect();
  if (event.clientX - rect.left > MARKER_WIDTH_PX) {
    return false;
  }
  const pos = view.posAtDOM(item, 0);
  if (pos < 0) {
    return false;
  }
  const $pos = view.state.doc.resolve(pos);
  let itemDepth = -1;
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === 'checklist_item') {
      itemDepth = depth;
      break;
    }
  }
  if (itemDepth < 0) {
    return false;
  }
  const listDepth = itemDepth - 1;
  if ($pos.node(listDepth).type.name !== 'checklist') {
    return false;
  }
  const blockIndex = $pos.index(0);
  const itemIndex = $pos.index(itemDepth);
  const checked = $pos.node(itemDepth).attrs.checked === true;
  const tr = setChecklistItemChecked(view.state.tr, blockIndex, itemIndex, !checked);
  view.dispatch(tr);
  event.preventDefault();
  return true;
}

export function checklistClickPlugin(): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        mousedown(view, event) {
          if (!(event instanceof MouseEvent) || event.button !== 0) {
            return false;
          }
          return checklistToggleFromEvent(view, event);
        },
        click(view, event) {
          if (!(event instanceof MouseEvent) || event.button !== 0) {
            return false;
          }
          return checklistToggleFromEvent(view, event);
        },
      },
    },
  });
}