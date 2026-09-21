import { EDITOR_KEY_REFERENCE } from '../../editor/keymap/keyboard-reference.js';

/** Rows for Help > Keyboard shortcuts (source until the dialog is wired). */
export const HELP_KEYBOARD_SHORTCUTS = [
  ...EDITOR_KEY_REFERENCE.map((row) => ({
    where: 'Editor',
    keys: row.keys,
    action: row.action,
  })),
] as const;