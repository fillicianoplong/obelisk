import { SESSION_VERSION } from './constants.js';

export interface SessionTabViewScroll {
  scrollTop: number;
  scrollLeft: number;
}

export type SessionOrderEntry =
  | { kind: 'path'; path: string; viewScroll?: SessionTabViewScroll }
  | { kind: 'draft'; recoveryId: string; title: string; viewScroll?: SessionTabViewScroll };

export interface SessionRecord {
  version: number;
  paths: string[];
  activePath: string | null;
  order?: SessionOrderEntry[];
  activeDraftId?: string | null;
  viewScrollByHandle?: Record<string, SessionTabViewScroll>;
  viewScrollByRecoveryId?: Record<string, SessionTabViewScroll>;
}

export function emptySession(): SessionRecord {
  return {
    version: SESSION_VERSION,
    paths: [],
    activePath: null,
    order: [],
    activeDraftId: null,
    viewScrollByHandle: {},
    viewScrollByRecoveryId: {},
  };
}