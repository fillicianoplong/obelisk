import { APP_NAME } from '../../../shared/app-info.js';

export interface TabCloseTarget {
  id: string;
  unsaved: boolean;
}

export interface ClosePrompt {
  tabId: string;
}

export type ClosePromptChoice = 'save' | 'discard' | 'cancel';

export type CloseTabResult =
  | { action: 'missing' }
  | { action: 'prompt'; prompt: ClosePrompt; activeId: string | null }
  | { action: 'close'; activeId: string | null };

export const CLOSE_TITLE = APP_NAME;

export function closePromptMessage(tabTitle: string): string {
  return `Save changes to ${tabTitle} before closing?`;
}

export const CLOSE_CHOICES = [
  { choice: 'save', label: 'Save' },
  { choice: 'discard', label: 'Discard' },
  { choice: 'cancel', label: 'Cancel' },
] as const;

function nextActiveId(
  tabs: readonly TabCloseTarget[],
  index: number,
  tabId: string,
  activeId: string,
): string | null {
  if (activeId !== tabId) {
    return tabs.some((tab) => tab.id === activeId) ? activeId : null;
  }
  return tabs[index + 1]?.id ?? tabs[index - 1]?.id ?? null;
}

/**
 * The only close path for Ctrl+W, the close button, and File > Close tab.
 * An unchanged tab closes. The tab on its right becomes active, or the tab
 * on its left when the closed tab was the last one.
 * A changed tab does not close unless force is set. The shell shows Save,
 * Discard, or Cancel for that tab (FR-16).
 */
export function closeTab(
  tabs: readonly TabCloseTarget[],
  tabId: string,
  activeId: string,
  options?: { force?: boolean },
): CloseTabResult {
  const index = tabs.findIndex((tab) => tab.id === tabId);
  if (index === -1) {
    return { action: 'missing' };
  }
  const nextActive = nextActiveId(tabs, index, tabId, activeId);
  if (tabs[index].unsaved && options?.force !== true) {
    return { action: 'prompt', prompt: { tabId }, activeId: nextActive };
  }
  return { action: 'close', activeId: nextActive };
}

export interface AppliedTabClose {
  remaining: readonly TabCloseTarget[];
  /** Empty when no tabs remain and the shell should show the start page. */
  activeId: string;
}

function isCloseAction(
  result: CloseTabResult,
): result is Extract<CloseTabResult, { action: 'close' }> {
  return result.action === 'close';
}

/** Resolves closeTab into the next tab list and active id for the shell. */
export function appliedTabClose(
  tabs: readonly TabCloseTarget[],
  tabId: string,
  activeId: string,
  options?: { force?: boolean },
): CloseTabResult | AppliedTabClose {
  const result = closeTab(tabs, tabId, activeId, options);
  if (!isCloseAction(result)) {
    return result;
  }
  const remaining = tabs.filter((tab) => tab.id !== tabId);
  if (remaining.length === 0) {
    return { remaining: [], activeId: '' };
  }
  return {
    remaining,
    activeId: result.activeId ?? remaining[0].id,
  };
}

export function firstUnsavedTabId(
  tabs: readonly TabCloseTarget[],
  activeId: string,
): string | null {
  const active = tabs.find((tab) => tab.id === activeId);
  if (active?.unsaved) {
    return active.id;
  }
  const found = tabs.find((tab) => tab.unsaved);
  return found?.id ?? null;
}
