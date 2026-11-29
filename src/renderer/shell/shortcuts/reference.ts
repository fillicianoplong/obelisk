import { APP_MENUS, isSeparator, itemLabel, type MenuEntry } from '../menus/model.js';

export interface ShortcutRow {
  group: string;
  action: string;
  keys: string;
}

function collectShortcuts(group: string, entries: readonly MenuEntry[], rows: ShortcutRow[]): void {
  for (const entry of entries) {
    if (isSeparator(entry)) {
      continue;
    }
    if (entry.shortcut !== undefined && entry.shortcut.length > 0) {
      rows.push({
        group,
        action: itemLabel(entry),
        keys: entry.shortcut,
      });
    }
    if (entry.submenu !== undefined && entry.submenu.length > 0) {
      collectShortcuts(group, entry.submenu, rows);
    }
  }
}

/** Menu accelerators from APP_MENUS plus shell region cycling. */
export const KEYBOARD_SHORTCUTS: readonly ShortcutRow[] = (() => {
  const rows: ShortcutRow[] = [];
  for (const menu of APP_MENUS) {
    collectShortcuts(menu.label, menu.entries, rows);
  }
  rows.push(
    { group: 'Navigation', action: 'Next region', keys: 'F6' },
    { group: 'Navigation', action: 'Previous region', keys: 'Shift+F6' },
  );
  return rows;
})();