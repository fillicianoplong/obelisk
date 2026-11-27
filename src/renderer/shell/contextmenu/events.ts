import type { ContextMenuTarget } from './target.js';

export const CONTEXT_MENU_REQUEST = 'obelisk:context-menu-request';
export const CONTEXT_MENU_RESTORE_FOCUS = 'obelisk:context-menu-restore-focus';
export const CONTEXT_MENU_DISMISS = 'obelisk:context-menu-dismiss';
export const OPEN_GRIP_CONTEXT_MENU = 'obelisk:open-grip-context-menu';

export interface OpenGripContextMenuDetail {
  blockIndex: number;
  clientX: number;
  clientY: number;
  screenX?: number;
  screenY?: number;
  keyboard: boolean;
  selectionAnchor?: number;
  selectionHead?: number;
}

export interface ContextMenuRequestDetail extends ContextMenuTarget {
  tabId: string;
  spelling?: { word: string; suggestions: string[] } | null;
}

export interface ContextMenuRestoreDetail {
  tabId: string;
  selectionAnchor: number;
  selectionHead: number;
  keepSelection?: boolean;
  gripBlockIndices?: readonly number[];
}

export function dispatchContextMenuRequest(detail: ContextMenuRequestDetail): void {
  window.dispatchEvent(new CustomEvent(CONTEXT_MENU_REQUEST, { detail }));
}

export function dispatchContextMenuRestoreFocus(detail: ContextMenuRestoreDetail): void {
  window.dispatchEvent(new CustomEvent(CONTEXT_MENU_RESTORE_FOCUS, { detail }));
}

/** Close the open context menu and run the normal restore-focus path. */
export function requestContextMenuDismiss(): void {
  window.dispatchEvent(new CustomEvent(CONTEXT_MENU_DISMISS));
}