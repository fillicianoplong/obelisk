import { SESSION_VERSION } from './constants.js';

export type SessionOrderEntry =
  | { kind: 'path'; path: string }
  | { kind: 'draft'; recoveryId: string; title: string };

export interface SessionRecord {
  version: number;
  paths: string[];
  activePath: string | null;
  order?: SessionOrderEntry[];
  activeDraftId?: string | null;
}

export function emptySession(): SessionRecord {
  return {
    version: SESSION_VERSION,
    paths: [],
    activePath: null,
    order: [],
    activeDraftId: null,
  };
}