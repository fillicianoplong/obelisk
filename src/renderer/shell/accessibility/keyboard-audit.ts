import { KEYBOARD_SHORTCUTS } from '../shortcuts/reference.js';
import type { AccessibilityDefect } from './defects.js';

export type KeyboardPathKind = 'shortcut' | 'region' | 'menu-access' | 'focusable';

export interface KeyboardPath {
  kind: KeyboardPathKind;
  description: string;
}

export interface ShellKeyboardControl {
  id: string;
  label: string;
  paths: readonly KeyboardPath[];
}

const SHORTCUT_PATHS = new Map(
  KEYBOARD_SHORTCUTS.map((row) => [row.action.toLowerCase(), row.keys] as const),
);

function shortcutPath(action: string): KeyboardPath {
  const keys = SHORTCUT_PATHS.get(action.toLowerCase());
  if (keys === undefined) {
    return { kind: 'shortcut', description: action };
  }
  return { kind: 'shortcut', description: keys };
}

/** Shell controls that must stay reachable without a mouse (NFR-15). */
export const SHELL_KEYBOARD_CONTROLS: readonly ShellKeyboardControl[] = [
  {
    id: 'menu-bar',
    label: 'Menu bar',
    paths: [
      { kind: 'region', description: 'F6' },
      { kind: 'menu-access', description: 'Alt plus menu access keys' },
    ],
  },
  {
    id: 'tab-strip',
    label: 'Tab strip',
    paths: [
      { kind: 'region', description: 'F6' },
      shortcutPath('Next tab'),
      shortcutPath('Previous tab'),
      { kind: 'focusable', description: 'Arrow keys, Home, and End when the tab list is focused' },
    ],
  },
  {
    id: 'new-tab',
    label: 'New tab',
    paths: [shortcutPath('New'), { kind: 'focusable', description: 'Focus the tab strip, then activate New tab' }],
  },
  {
    id: 'close-tab',
    label: 'Close tab',
    paths: [shortcutPath('Close tab'), { kind: 'focusable', description: 'Focus a tab, then activate Close tab' }],
  },
  {
    id: 'page-editor',
    label: 'Document',
    paths: [
      { kind: 'region', description: 'F6' },
      { kind: 'focusable', description: 'Type, Tab, and editor shortcuts once the page region is focused' },
    ],
  },
  {
    id: 'find-replace',
    label: 'Find and replace',
    paths: [shortcutPath('Find'), shortcutPath('Replace')],
  },
  {
    id: 'save',
    label: 'Save',
    paths: [shortcutPath('Save'), shortcutPath('Save as…')],
  },
  {
    id: 'export-print',
    label: 'Print and export',
    paths: [shortcutPath('Print…'), shortcutPath('Export…')],
  },
  {
    id: 'zoom',
    label: 'Zoom',
    paths: [
      { kind: 'region', description: 'F6 to the status bar' },
      { kind: 'focusable', description: 'Zoom control on the status bar' },
      { kind: 'shortcut', description: 'Ctrl+plus, Ctrl+minus, Ctrl+0, Ctrl+wheel' },
    ],
  },
  {
    id: 'settings',
    label: 'Settings',
    paths: [{ kind: 'shortcut', description: 'Ctrl+comma' }, { kind: 'menu-access', description: 'Tools menu' }],
  },
];

export function shellKeyboardDefects(
  controls: readonly ShellKeyboardControl[] = SHELL_KEYBOARD_CONTROLS,
): AccessibilityDefect[] {
  const defects: AccessibilityDefect[] = [];
  for (const control of controls) {
    if (control.paths.length === 0) {
      defects.push({
        controlId: control.id,
        message: `${control.label} has no keyboard path`,
      });
    }
  }
  return defects;
}