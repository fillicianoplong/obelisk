import type { Transaction } from 'prosemirror-state';

let suppressNextScrollToSelection = false;

export function markPreventEditorScrollToSelection(tr: Transaction): Transaction {
  return tr.setMeta('obeliskPreventScroll', true);
}

export function noteEditorScrollSuppression(tr: Transaction): void {
  if (
    tr.getMeta('obeliskPreventScroll') === true
    || tr.getMeta('uiEvent') === 'contextmenu'
    || tr.getMeta('pointer') === true
  ) {
    suppressNextScrollToSelection = true;
  }
}

export function consumeEditorScrollSuppression(): boolean {
  if (!suppressNextScrollToSelection) {
    return false;
  }
  suppressNextScrollToSelection = false;
  return true;
}