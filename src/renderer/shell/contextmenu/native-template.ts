import type { MenuEntry, MenuItem } from '../menus/model.js';
import { isSeparator, itemLabel } from '../menus/model.js';

export interface NativeMenuTemplateItem {
  type?: 'separator';
  label?: string;
  enabled?: boolean;
  command?: string;
  submenu?: NativeMenuTemplateItem[];
}

export function nativeMenuTemplate(entries: readonly MenuEntry[]): NativeMenuTemplateItem[] {
  const out: NativeMenuTemplateItem[] = [];
  for (const entry of entries) {
    if (isSeparator(entry)) {
      out.push({ type: 'separator' });
      continue;
    }
    const item = entry as MenuItem;
    const row: NativeMenuTemplateItem = {
      label: itemLabel(item),
      enabled: item.enabled,
    };
    if (item.command) {
      row.command = item.command;
    }
    if (item.submenu && item.submenu.length > 0) {
      row.submenu = nativeMenuTemplate(item.submenu);
    }
    out.push(row);
  }
  return out;
}