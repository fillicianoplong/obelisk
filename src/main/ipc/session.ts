import type {
  SessionLaunchPlanResult,
  SessionOrderSnapshot,
  SessionSetRequest,
  SessionSetResult,
} from '../../shared/ipc/types.js';
import { ipcError } from '../../shared/ipc/errors.js';
import type { FileService } from '../file/service.js';
import type { RecoveryService } from '../recoveryStore/service.js';
import { preferencesStore } from '../preferences/store.js';
import { sessionLaunchPlan } from '../session/launch-plan.js';
import type { SessionOrderEntry, SessionTabViewScroll } from '../session/defaults.js';
import { sessionStore } from '../session/store.js';

export interface SessionHandlerOptions {
  userData: () => string;
  files: FileService;
  recovery?: Pick<RecoveryService, 'put'>;
}

function pathsFromHandles(files: FileService, handles: readonly string[], activeHandle: string | null): {
  paths: string[];
  activePath: string | null;
} {
  const paths: string[] = [];
  for (const handle of handles) {
    const issued = files.handles.lookup(handle);
    if (issued !== null) {
      paths.push(issued.filePath);
    }
  }
  let activePath: string | null = null;
  if (activeHandle !== null) {
    const issued = files.handles.lookup(activeHandle);
    if (issued !== null) {
      activePath = issued.filePath;
    }
  }
  return { paths, activePath };
}

async function orderFromSnapshots(
  snapshots: readonly SessionOrderSnapshot[] | undefined,
  options: SessionHandlerOptions,
  activeTabId: string | undefined,
): Promise<{
  order: SessionOrderEntry[];
  paths: string[];
  activePath: string | null;
  activeDraftId: string | null;
  viewScrollByHandle: Record<string, SessionTabViewScroll>;
  viewScrollByRecoveryId: Record<string, SessionTabViewScroll>;
} | null> {
  if (snapshots === undefined || snapshots.length === 0) {
    return null;
  }
  const order: SessionOrderEntry[] = [];
  const paths: string[] = [];
  const viewScrollByHandle: Record<string, SessionTabViewScroll> = {};
  const viewScrollByRecoveryId: Record<string, SessionTabViewScroll> = {};
  let activePath: string | null = null;
  let activeDraftId: string | null = null;
  for (const snapshot of snapshots) {
    if (snapshot.kind === 'saved') {
      const issued = options.files.handles.lookup(snapshot.handle);
      if (issued === null) {
        continue;
      }
      const viewScroll = snapshot.viewScroll;
      order.push({
        kind: 'path',
        path: issued.filePath,
        ...(viewScroll !== undefined ? { viewScroll } : {}),
      });
      if (viewScroll !== undefined) {
        viewScrollByHandle[snapshot.handle] = viewScroll;
      }
      paths.push(issued.filePath);
      if (activeTabId === snapshot.handle || activeTabId === issued.filePath) {
        activePath = issued.filePath;
        activeDraftId = null;
      }
      continue;
    }
    let recoveryId = snapshot.recoveryId;
    if (
      options.recovery !== undefined
      && snapshot.document !== undefined
      && snapshot.images !== undefined
    ) {
      const put = await options.recovery.put({
        recoveryId,
        document: snapshot.document,
        firstLine: snapshot.firstLine ?? snapshot.title,
        images: snapshot.images,
      });
      if (put.status !== 'ok') {
        continue;
      }
      recoveryId = put.recoveryId;
    }
    if (recoveryId === null || recoveryId.length === 0) {
      continue;
    }
    const viewScroll = snapshot.viewScroll;
    order.push({
      kind: 'draft',
      recoveryId,
      title: snapshot.title,
      ...(viewScroll !== undefined ? { viewScroll } : {}),
    });
    if (viewScroll !== undefined) {
      viewScrollByRecoveryId[recoveryId] = viewScroll;
    }
    if (activeTabId === snapshot.tabId) {
      activePath = null;
      activeDraftId = recoveryId;
    }
  }
  return { order, paths, activePath, activeDraftId, viewScrollByHandle, viewScrollByRecoveryId };
}

function orderFromSnapshotsSync(
  snapshots: readonly SessionOrderSnapshot[] | undefined,
  options: SessionHandlerOptions,
  activeTabId: string | undefined,
): ReturnType<typeof orderFromSnapshots> extends Promise<infer T> ? T : never | null {
  if (snapshots === undefined || snapshots.length === 0) {
    return null;
  }
  const order: SessionOrderEntry[] = [];
  const paths: string[] = [];
  const viewScrollByHandle: Record<string, SessionTabViewScroll> = {};
  const viewScrollByRecoveryId: Record<string, SessionTabViewScroll> = {};
  let activePath: string | null = null;
  let activeDraftId: string | null = null;
  for (const snapshot of snapshots) {
    if (snapshot.kind === 'saved') {
      const issued = options.files.handles.lookup(snapshot.handle);
      if (issued === null) {
        continue;
      }
      const viewScroll = snapshot.viewScroll;
      order.push({
        kind: 'path',
        path: issued.filePath,
        ...(viewScroll !== undefined ? { viewScroll } : {}),
      });
      if (viewScroll !== undefined) {
        viewScrollByHandle[snapshot.handle] = viewScroll;
      }
      paths.push(issued.filePath);
      if (activeTabId === snapshot.handle || activeTabId === issued.filePath) {
        activePath = issued.filePath;
        activeDraftId = null;
      }
      continue;
    }
    const recoveryId = snapshot.recoveryId;
    if (recoveryId === null || recoveryId.length === 0) {
      continue;
    }
    const viewScroll = snapshot.viewScroll;
    order.push({
      kind: 'draft',
      recoveryId,
      title: snapshot.title,
      ...(viewScroll !== undefined ? { viewScroll } : {}),
    });
    if (viewScroll !== undefined) {
      viewScrollByRecoveryId[recoveryId] = viewScroll;
    }
    if (activeTabId === snapshot.tabId) {
      activePath = null;
      activeDraftId = recoveryId;
    }
  }
  return { order, paths, activePath, activeDraftId, viewScrollByHandle, viewScrollByRecoveryId };
}

export function handleSessionSetBlocking(
  request: SessionSetRequest,
  options: SessionHandlerOptions,
): SessionSetResult {
  const kept = options.files.retainOpenHandles(request.handles);
  if (kept.status !== 'ok') {
    return kept;
  }
  const userData = options.userData();
  const restore = preferencesStore(userData).getValue('restoreTabs') === true;
  const sessions = sessionStore(userData);
  if (!restore) {
    return { status: 'ok' };
  }
  const resolved = orderFromSnapshotsSync(request.order, options, request.activeTabId);
  const fallback = pathsFromHandles(options.files, request.handles, request.activeHandle);
  const paths = resolved?.paths ?? fallback.paths;
  const activePath = resolved?.activePath ?? fallback.activePath;
  const activeDraftId = resolved?.activeDraftId ?? null;
  const order = resolved?.order ?? fallback.paths.map((entry) => ({ kind: 'path' as const, path: entry }));
  sessions.scheduleUpdate({
    paths,
    activePath,
    order,
    activeDraftId,
    viewScrollByHandle: resolved?.viewScrollByHandle ?? {},
    viewScrollByRecoveryId: resolved?.viewScrollByRecoveryId ?? {},
  });
  sessions.queuePersistBlocking();
  return { status: 'ok' };
}

export async function handleSessionSet(
  request: SessionSetRequest,
  options: SessionHandlerOptions,
  immediate = false,
): Promise<SessionSetResult> {
  const kept = options.files.retainOpenHandles(request.handles);
  if (kept.status !== 'ok') {
    return kept;
  }
  const userData = options.userData();
  const restore = preferencesStore(userData).getValue('restoreTabs') === true;
  const sessions = sessionStore(userData);
  if (!restore) {
    try {
      await sessions.clear();
    } catch {
      return ipcError('EBUSY_EXHAUSTED', 'The session could not be cleared.');
    }
    return { status: 'ok' };
  }
  const resolved = await orderFromSnapshots(request.order, options, request.activeTabId);
  const fallback = pathsFromHandles(options.files, request.handles, request.activeHandle);
  const paths = resolved?.paths ?? fallback.paths;
  const activePath = resolved?.activePath ?? fallback.activePath;
  const activeDraftId = resolved?.activeDraftId ?? null;
  const order = resolved?.order ?? fallback.paths.map((entry) => ({ kind: 'path' as const, path: entry }));
  sessions.scheduleUpdate({
    paths,
    activePath,
    order,
    activeDraftId,
    viewScrollByHandle: resolved?.viewScrollByHandle ?? {},
    viewScrollByRecoveryId: resolved?.viewScrollByRecoveryId ?? {},
  });
  try {
    await sessions.queuePersist(immediate);
  } catch {
    return ipcError('EBUSY_EXHAUSTED', 'The session could not be saved.');
  }
  return { status: 'ok' };
}

export function sessionPathsForLaunch(userDataDir: string): readonly string[] {
  return sessionLaunchPlan(userDataDir).paths;
}

export function handleSessionLaunchPlan(options: SessionHandlerOptions): SessionLaunchPlanResult {
  const plan = sessionLaunchPlan(options.userData());
  return {
    status: 'ok',
    paths: plan.paths,
    drafts: plan.drafts,
    activePath: plan.activePath,
    activeDraftId: plan.activeDraftId,
    viewScrollByHandle: plan.viewScrollByHandle,
    viewScrollByRecoveryId: plan.viewScrollByRecoveryId,
  };
}