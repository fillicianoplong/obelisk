import type { ObeliskApi } from '../shared/ipc/api.js';
import { IPC_EVENT_CHANNEL } from '../shared/ipc/channels.js';
import type {
  ExportRunResult,
  FileImageResult,
  FileOpenResult,
  FileSaveAsResult,
  FileSaveResult,
  LinkOpenResult,
  PrefsGetResult,
  PrefsSetResult,
  PrintRunResult,
  RecoveryDropResult,
  RecoveryListResult,
  RecoveryPutResult,
  RecoveryRestoreResult,
  SessionLaunchPlanResult,
  SessionSetResult,
  SpellAddResult,
  SpellCheckResult,
  SpellSuggestResult,
  ClipboardReadResult,
  ClipboardWriteResult,
  MenuPopupResult,
  LaunchWaitResult,
  RecentsListResult,
  RecentsOpenResult,
  SigDeleteResult,
  SigGetResult,
  SigListResult,
  SigSaveResult,
} from '../shared/ipc/types.js';
import type { SpellContextEvent } from '../shared/ipc/types.js';
import { parseFileOpenResult } from '../shared/ipc/validate.js';

export const OBELISK_BRIDGE_KEY = 'obelisk';

export interface PreloadIpc {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  sendSync(channel: string, ...args: unknown[]): unknown;
  on(channel: string, listener: (event: unknown, payload: unknown) => void): void;
  removeListener(channel: string, listener: (event: unknown, payload: unknown) => void): void;
}

export interface ContextBridgeLike {
  exposeInMainWorld(apiKey: string, api: unknown): void;
}

type ActivatedListener = (result: FileOpenResult) => void;

function createFileActivatedApi(ipc: PreloadIpc): ObeliskApi['file:activated'] {
  let nextId = 1;
  const listenersById = new Map<number, ActivatedListener>();
  const pending: FileOpenResult[] = [];
  let hubInstalled = false;

  function dispatchPayload(payload: unknown): void {
    const parsed = parseFileOpenResult(payload);
    if (parsed === null) {
      return;
    }
    if (listenersById.size === 0) {
      pending.push(parsed);
      return;
    }
    for (const listener of listenersById.values()) {
      listener(parsed);
    }
  }

  function ensureHub(): void {
    if (hubInstalled) {
      return;
    }
    hubInstalled = true;
    ipc.on(IPC_EVENT_CHANNEL, (_event, payload) => {
      dispatchPayload(payload);
    });
  }

  return {
    subscribe(listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('The file:activated listener must be a function.');
      }
      ensureHub();
      const id = nextId;
      nextId += 1;
      listenersById.set(id, listener);
      if (pending.length > 0) {
        const queued = pending.slice();
        pending.length = 0;
        for (const result of queued) {
          listener(result);
        }
      }
      return id;
    },
    unsubscribe(id) {
      if (typeof id !== 'number' || !Number.isSafeInteger(id)) {
        return;
      }
      listenersById.delete(id);
    },
  };
}

export function createObeliskApi(ipc: PreloadIpc): ObeliskApi {
  return {
    'file:open': () => ipc.invoke('file:open') as Promise<FileOpenResult>,
    'file:save': (request) => ipc.invoke('file:save', request) as Promise<FileSaveResult>,
    'file:saveAs': (request) => ipc.invoke('file:saveAs', request) as Promise<FileSaveAsResult>,
    'file:image': (request) => ipc.invoke('file:image', request) as Promise<FileImageResult>,
    'session:set': (request) => ipc.invoke('session:set', request) as Promise<SessionSetResult>,
    'session:setSync': (request) => ipc.sendSync('session:set-sync', request) as SessionSetResult,
    'session:launchPlan': () => ipc.invoke('session:launchPlan') as Promise<SessionLaunchPlanResult>,
    'export:run': (request) => ipc.invoke('export:run', request) as Promise<ExportRunResult>,
    'print:run': (request) => ipc.invoke('print:run', request) as Promise<PrintRunResult>,
    'prefs:get': (request) => ipc.invoke('prefs:get', request) as Promise<PrefsGetResult>,
    'prefs:set': (request) => ipc.invoke('prefs:set', request) as Promise<PrefsSetResult>,
    'sig:list': () => ipc.invoke('sig:list') as Promise<SigListResult>,
    'sig:get': (request) => ipc.invoke('sig:get', request) as Promise<SigGetResult>,
    'sig:save': (request) => ipc.invoke('sig:save', request) as Promise<SigSaveResult>,
    'sig:delete': (request) => ipc.invoke('sig:delete', request) as Promise<SigDeleteResult>,
    'recovery:put': (request) => ipc.invoke('recovery:put', request) as Promise<RecoveryPutResult>,
    'recovery:list': () => ipc.invoke('recovery:list') as Promise<RecoveryListResult>,
    'recovery:restore': (request) => ipc.invoke('recovery:restore', request) as Promise<RecoveryRestoreResult>,
    'recovery:drop': (request) => ipc.invoke('recovery:drop', request) as Promise<RecoveryDropResult>,
    'link:open': (request) => ipc.invoke('link:open', request) as Promise<LinkOpenResult>,
    'spell:add': (request) => ipc.invoke('spell:add', request) as Promise<SpellAddResult>,
    'spell:check': (request) => ipc.invoke('spell:check', request) as Promise<SpellCheckResult>,
    'spell:suggest': (request) => ipc.invoke('spell:suggest', request) as Promise<SpellSuggestResult>,
    'clipboard:read': () => ipc.invoke('clipboard:read') as Promise<ClipboardReadResult>,
    'clipboard:write': (request) => ipc.invoke('clipboard:write', request) as Promise<ClipboardWriteResult>,
    'menu:popup': (request) => ipc.invoke('menu:popup', request) as Promise<MenuPopupResult>,
    'file:launchWait': () => ipc.invoke('file:launchWait') as Promise<LaunchWaitResult>,
    'image:pick': () => ipc.invoke('image:pick') as Promise<import('../shared/ipc/types.js').ImagePickResult>,
    'recents:list': () => ipc.invoke('recents:list') as Promise<RecentsListResult>,
    'recents:open': (request) => ipc.invoke('recents:open', request) as Promise<RecentsOpenResult>,
    'file:activated': createFileActivatedApi(ipc),
    'spell:context': createSpellContextApi(ipc),
  };
}

function parseSpellContext(payload: unknown): SpellContextEvent | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.misspelledWord !== 'string' || !Array.isArray(record.suggestions)) {
    return null;
  }
  const suggestions = record.suggestions.filter((item): item is string => typeof item === 'string');
  return { misspelledWord: record.misspelledWord, suggestions };
}

function createSpellContextApi(ipc: PreloadIpc): ObeliskApi['spell:context'] {
  let nextId = 1;
  const listenersById = new Map<number, (payload: SpellContextEvent) => void>();
  let hubInstalled = false;

  function ensureHub(): void {
    if (hubInstalled) {
      return;
    }
    hubInstalled = true;
    ipc.on('spell:context', (_event, payload) => {
      const parsed = parseSpellContext(payload);
      if (parsed === null) {
        return;
      }
      for (const listener of listenersById.values()) {
        listener(parsed);
      }
    });
  }

  return {
    subscribe(listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('The spell:context listener must be a function.');
      }
      ensureHub();
      const id = nextId;
      nextId += 1;
      listenersById.set(id, listener);
      return id;
    },
    unsubscribe(id) {
      if (typeof id !== 'number' || !Number.isSafeInteger(id)) {
        return;
      }
      listenersById.delete(id);
    },
  };
}

export function exposeObeliskApi(bridge: ContextBridgeLike, ipc: PreloadIpc): void {
  bridge.exposeInMainWorld(OBELISK_BRIDGE_KEY, createObeliskApi(ipc));
}
