import { Plugin } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { setChecklistItemChecked } from './block-commands.js';

export const CHECKLIST_MARKER_WIDTH_PX = 28;

export function clickTargetsChecklistMarker(item: HTMLElement, clientX: number): boolean {
  if (!item.hasAttribute('data-checklist-item')) {
    return false;
  }
  const rect = item.getBoundingClientRect();
  return clientX - rect.left <= CHECKLIST_MARKER_WIDTH_PX;
}

function checklistToggleFromEvent(view: EditorView, event: MouseEvent): boolean {
  const target = event.target;
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const item = target.closest('li[data-checklist-item]');
  if (!(item instanceof HTMLElement)) {
    return false;
  }
  if (!clickTargetsChecklistMarker(item, event.clientX)) {
    return false;
  }
  let pos: number;
  try {
    const coords = view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (coords === null) {
      return false;
    }
    pos = coords.pos;
  } catch {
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
  event.stopPropagation();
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
      },
    },
  });
}