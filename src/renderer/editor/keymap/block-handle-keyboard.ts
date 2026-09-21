import type { EditorView } from 'prosemirror-view';

/** prosemirror-keymap binding for focusing the caret block's handle (grip). */
export const BLOCK_HANDLE_FOCUS_BINDING = 'Mod-Shift-.';
/** Visible shortcut label (SRS uses Ctrl on Windows). */
export const BLOCK_HANDLE_FOCUS_SHORTCUT = 'Ctrl+Shift+.';

export interface BlockHandleKeyboardApi {
  focusFromCommand(blockIndex: number, caretPos: number): void;
}

const apis = new WeakMap<EditorView, BlockHandleKeyboardApi>();

export function registerBlockHandleKeyboard(view: EditorView, api: BlockHandleKeyboardApi): void {
  apis.set(view, api);
}

export function unregisterBlockHandleKeyboard(view: EditorView): void {
  apis.delete(view);
}

export function blockHandleKeyboardApi(view: EditorView): BlockHandleKeyboardApi | undefined {
  return apis.get(view);
}