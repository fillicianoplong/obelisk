import type { SessionLaunchDraft } from '../../shared/ipc/types.js';
import { preferencesStore } from '../preferences/store.js';
import { sessionActivationOrder } from './order.js';
import type { SessionOrderEntry, SessionRecord } from './defaults.js';
import { sessionStore } from './store.js';

function draftEntries(order: readonly SessionOrderEntry[]): SessionLaunchDraft[] {
  const drafts: SessionLaunchDraft[] = [];
  for (const entry of order) {
    if (entry.kind === 'draft') {
      drafts.push({ recoveryId: entry.recoveryId, title: entry.title });
    }
  }
  return drafts;
}

function pathOrder(order: readonly SessionOrderEntry[]): string[] {
  const paths: string[] = [];
  for (const entry of order) {
    if (entry.kind === 'path') {
      paths.push(entry.path);
    }
  }
  return paths;
}

export function sessionLaunchPlan(userDataDir: string): {
  paths: string[];
  drafts: SessionLaunchDraft[];
  activePath: string | null;
  activeDraftId: string | null;
  viewScrollByHandle: Record<string, import('./defaults.js').SessionTabViewScroll>;
  viewScrollByRecoveryId: Record<string, import('./defaults.js').SessionTabViewScroll>;
} {
  const emptyScroll = {
    viewScrollByHandle: {} as Record<string, import('./defaults.js').SessionTabViewScroll>,
    viewScrollByRecoveryId: {} as Record<string, import('./defaults.js').SessionTabViewScroll>,
  };
  const restore = preferencesStore(userDataDir).getValue('restoreTabs') === true;
  if (!restore) {
    return { paths: [], drafts: [], activePath: null, activeDraftId: null, ...emptyScroll };
  }
  const record: SessionRecord = sessionStore(userDataDir).read();
  const order = record.order ?? record.paths.map((entry) => ({ kind: 'path' as const, path: entry }));
  if (order.length === 0) {
    return { paths: [], drafts: [], activePath: null, activeDraftId: null, ...emptyScroll };
  }
  const filePaths = pathOrder(order);
  const paths = sessionActivationOrder(filePaths, record.activePath);
  return {
    paths,
    drafts: draftEntries(order),
    activePath: record.activePath,
    activeDraftId: record.activeDraftId ?? null,
    viewScrollByHandle: record.viewScrollByHandle ?? {},
    viewScrollByRecoveryId: record.viewScrollByRecoveryId ?? {},
  };
}