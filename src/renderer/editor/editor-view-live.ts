import type { EditorView } from 'prosemirror-view';

/** True when async toolbar / overlay work should still touch this view. */
export function editorViewLive(view: EditorView): boolean {
  if (view.isDestroyed) {
    return false;
  }
  try {
    if (!view.dom.isConnected) {
      return false;
    }
  } catch {
    return false;
  }
  const activeDoc = typeof globalThis.document !== 'undefined' ? globalThis.document : null;
  if (activeDoc !== null && view.dom.ownerDocument !== activeDoc) {
    return false;
  }
  return true;
}