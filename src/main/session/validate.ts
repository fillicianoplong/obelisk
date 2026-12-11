import path from 'node:path';
import { LAUNCH_FILE_MAX } from '../file/launchPaths.js';
import { emptySession, type SessionRecord } from './defaults.js';

function isObkPath(value: string): boolean {
  if (!path.isAbsolute(value)) {
    return false;
  }
  return path.win32.extname(value).toLowerCase() === '.obk';
}

function normalizePathList(paths: unknown, seen: Set<string>): string[] {
  if (!Array.isArray(paths)) {
    return [];
  }
  const list: string[] = [];
  for (const item of paths) {
    if (typeof item !== 'string' || !isObkPath(item)) {
      continue;
    }
    const key = process.platform === 'win32' ? item.toLowerCase() : item;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    list.push(item);
    if (list.length >= LAUNCH_FILE_MAX) {
      break;
    }
  }
  return list;
}

export function normalizeSession(source: Record<string, unknown> | null): SessionRecord {
  const base = emptySession();
  if (source === null) {
    return base;
  }
  const version = typeof source.version === 'number' && Number.isInteger(source.version) && source.version >= 1
    ? source.version
    : base.version;
  const seen = new Set<string>();
  const paths = normalizePathList(source.paths, seen);
  let activePath: string | null = null;
  if (typeof source.activePath === 'string' && isObkPath(source.activePath)) {
    const key = process.platform === 'win32' ? source.activePath.toLowerCase() : source.activePath;
    const inList = paths.some(
      (entry) => (process.platform === 'win32' ? entry.toLowerCase() : entry) === key,
    );
    if (inList) {
      activePath = source.activePath;
    }
  }
  const order = normalizeOrder(source.order, paths);
  let activeDraftId: string | null = null;
  if (typeof source.activeDraftId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(source.activeDraftId)) {
    const found = order.some((entry) => entry.kind === 'draft' && entry.recoveryId === source.activeDraftId);
    if (found) {
      activeDraftId = source.activeDraftId;
    }
  }
  const viewScrollByHandle = normalizeScrollMap(source.viewScrollByHandle);
  const viewScrollByRecoveryId = normalizeScrollMap(source.viewScrollByRecoveryId);
  return {
    version,
    paths,
    activePath,
    order,
    activeDraftId,
    viewScrollByHandle,
    viewScrollByRecoveryId,
  };
}

function normalizeViewScroll(value: unknown): import('./defaults.js').SessionTabViewScroll | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const scrollTop = Number(record.scrollTop);
  const scrollLeft = Number(record.scrollLeft);
  if (!Number.isFinite(scrollTop) || !Number.isFinite(scrollLeft)) {
    return undefined;
  }
  return {
    scrollTop: Math.max(0, Math.round(scrollTop)),
    scrollLeft: Math.max(0, Math.round(scrollLeft)),
  };
}

function normalizeScrollMap(value: unknown): Record<string, import('./defaults.js').SessionTabViewScroll> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, import('./defaults.js').SessionTabViewScroll> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof key !== 'string' || key.length === 0) {
      continue;
    }
    const scroll = normalizeViewScroll(raw);
    if (scroll !== undefined) {
      out[key] = scroll;
    }
  }
  return out;
}

function normalizeOrder(order: unknown, fallbackPaths: readonly string[]): import('./defaults.js').SessionOrderEntry[] {
  if (!Array.isArray(order)) {
    return fallbackPaths.map((entry) => ({ kind: 'path', path: entry }));
  }
  const entries: import('./defaults.js').SessionOrderEntry[] = [];
  for (const item of order) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const viewScroll = normalizeViewScroll(record.viewScroll);
    if (record.kind === 'path' && typeof record.path === 'string' && isObkPath(record.path)) {
      entries.push({
        kind: 'path',
        path: record.path,
        ...(viewScroll !== undefined ? { viewScroll } : {}),
      });
      continue;
    }
    if (record.kind === 'draft'
      && typeof record.recoveryId === 'string'
      && /^[A-Za-z0-9_-]{1,128}$/.test(record.recoveryId)
      && typeof record.title === 'string'
      && record.title.length > 0) {
      entries.push({
        kind: 'draft',
        recoveryId: record.recoveryId,
        title: record.title.slice(0, 256),
        ...(viewScroll !== undefined ? { viewScroll } : {}),
      });
    }
  }
  if (entries.length === 0) {
    return fallbackPaths.map((entry) => ({ kind: 'path', path: entry }));
  }
  return entries;
}

export function parseSessionText(text: string): SessionRecord | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return normalizeSession(parsed as Record<string, unknown>);
  } catch {
    return null;
  }
}