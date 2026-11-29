import { BLOCK_HANDLE_FOCUS_BINDING, BLOCK_HANDLE_FOCUS_SHORTCUT } from './block-handle-keyboard.js';

/** Editor shortcuts listed in the keyboard reference. */
export const EDITOR_KEY_REFERENCE = [
  {
    binding: BLOCK_HANDLE_FOCUS_BINDING,
    keys: BLOCK_HANDLE_FOCUS_SHORTCUT,
    action: 'Focus block handle',
  },
] as const;