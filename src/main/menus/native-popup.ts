import { Menu, type BaseWindow } from 'electron';

export interface NativeMenuTemplateItem {
  type?: 'separator';
  label?: string;
  enabled?: boolean;
  command?: string;
  submenu?: NativeMenuTemplateItem[];
}

export function popupNativeMenu(
  owner: BaseWindow,
  items: readonly NativeMenuTemplateItem[],
  x: number,
  y: number,
): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (command: string | null) => {
      if (settled) {
        return;
      }
      settled = true;
      resolve(command);
    };
    const template = items.map((item) => {
      if (item.type === 'separator') {
        return { type: 'separator' as const };
      }
      const command = typeof item.command === 'string' ? item.command : undefined;
      const submenu = item.submenu?.map((child) => buildMenuItem(child, finish));
      return {
        label: typeof item.label === 'string' ? item.label : '',
        enabled: item.enabled !== false,
        submenu: submenu && submenu.length > 0 ? submenu : undefined,
        click: command
          ? () => finish(command)
          : undefined,
      };
    });
    const menu = Menu.buildFromTemplate(template);
    menu.popup({
      window: owner,
      x: Math.round(x),
      y: Math.round(y),
      callback: () => finish(null),
    });
  });
}

function buildMenuItem(
  item: NativeMenuTemplateItem,
  finish: (command: string | null) => void,
): Electron.MenuItemConstructorOptions {
  if (item.type === 'separator') {
    return { type: 'separator' };
  }
  const command = typeof item.command === 'string' ? item.command : undefined;
  const submenu = item.submenu?.map((child) => buildMenuItem(child, finish));
  return {
    label: typeof item.label === 'string' ? item.label : '',
    enabled: item.enabled !== false,
    submenu: submenu && submenu.length > 0 ? submenu : undefined,
    click: command ? () => finish(command) : undefined,
  };
}