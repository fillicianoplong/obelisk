import { APP_MENUS, isSeparator, itemLabel, type MenuEntry } from '../menus/model.js';

export interface ShortcutRow {
  action: string;
  keys: string;
}

export interface ShortcutSection {
  title: string;
  rows: readonly ShortcutRow[];
}

const SECTION_ORDER = ['File', 'Edit', 'Insert', 'Format', 'View', 'Tools', 'Navigation'] as const;

function collectShortcuts(group: string, entries: readonly MenuEntry[], rows: ShortcutRow[]): void {
  for (const entry of entries) {
    if (isSeparator(entry)) {
      continue;
    }
    if (entry.shortcut !== undefined && entry.shortcut.length > 0) {
      rows.push({
        action: itemLabel(entry),
        keys: entry.shortcut,
      });
    }
    if (entry.submenu !== undefined && entry.submenu.length > 0) {
      collectShortcuts(group, entry.submenu, rows);
    }
  }
}

function navigationRows(): ShortcutRow[] {
  return [
    { action: 'Next region', keys: 'F6' },
    { action: 'Previous region', keys: 'Shift+F6' },
  ];
}

function buildByMenu(): Map<string, ShortcutRow[]> {
  const byMenu = new Map<string, ShortcutRow[]>();
  for (const menu of APP_MENUS) {
    const rows: ShortcutRow[] = [];
    collectShortcuts(menu.label, menu.entries, rows);
    if (rows.length > 0) {
      byMenu.set(menu.label, rows);
    }
  }
  byMenu.set('Navigation', navigationRows());
  return byMenu;
}

/** Menu accelerators grouped for the shortcuts dialog. */
export const KEYBOARD_SHORTCUT_SECTIONS: readonly ShortcutSection[] = (() => {
  const byMenu = buildByMenu();
  const sections: ShortcutSection[] = [];
  for (const title of SECTION_ORDER) {
    const rows = byMenu.get(title);
    if (rows !== undefined && rows.length > 0) {
      sections.push({ title, rows });
    }
  }
  return sections;
})();

/** Flat list kept for lightweight tests. */
export const KEYBOARD_SHORTCUTS: readonly (ShortcutRow & { group: string })[] = KEYBOARD_SHORTCUT_SECTIONS.flatMap(
  (section) => section.rows.map((row) => ({ ...row, group: section.title })),
);