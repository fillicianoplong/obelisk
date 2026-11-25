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
  const listRoot = item.closest('ul[data-list-style="checklist"]');
  if (!(listRoot instanceof HTMLElement)) {
    return false;
  }
  const items = listRoot.querySelectorAll(':scope > li[data-checklist-item]');
  let itemIndex = -1;
  for (let index = 0; index < items.length; index += 1) {
    if (items.item(index) === item) {
      itemIndex = index;
      break;
    }
  }
  if (itemIndex < 0) {
    return false;
  }
  const blockHost = listRoot.closest('[data-block-id]');
  if (!(blockHost instanceof HTMLElement)) {
    return false;
  }
  const blockPos = view.posAtDOM(blockHost, 0);
  if (blockPos < 0) {
    return false;
  }
  const blockIndex = view.state.doc.resolve(blockPos).index(0);
  const block = view.state.doc.child(blockIndex);
  if (block.type.name !== 'checklist' || itemIndex >= block.childCount) {
    return false;
  }
  const checked = block.child(itemIndex).attrs.checked === true;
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