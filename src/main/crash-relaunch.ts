import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const GUARD_FILE = 'crash-relaunch.json';
const WINDOW_MS = 60_000;
const MAX_RELAUNCHES = 2;

interface GuardRecord {
  timestamps: number[];
}

function guardPath(userDataDir: string): string {
  return path.join(userDataDir, GUARD_FILE);
}

function readGuard(userDataDir: string): GuardRecord {
  try {
    const raw = fs.readFileSync(guardPath(userDataDir), 'utf8');
    const parsed = JSON.parse(raw) as { timestamps?: unknown };
    if (!Array.isArray(parsed.timestamps)) {
      return { timestamps: [] };
    }
    return {
      timestamps: parsed.timestamps.filter((value): value is number => typeof value === 'number'),
    };
  } catch {
    return { timestamps: [] };
  }
}

function writeGuard(userDataDir: string, timestamps: number[]): void {
  try {
    fs.writeFileSync(guardPath(userDataDir), `${JSON.stringify({ version: 1, timestamps })}\n`);
  } catch {
    // Relaunch still attempts when the guard file cannot be written.
  }
}

/** Relaunch the app after a crash, at most {@link MAX_RELAUNCHES} times per minute. */
export function relaunchAfterCrash(userDataDir: string): void {
  const now = Date.now();
  const recent = readGuard(userDataDir).timestamps.filter((stamp) => now - stamp < WINDOW_MS);
  if (recent.length >= MAX_RELAUNCHES) {
    console.error('Crash relaunch limit reached; exiting without another restart.');
    app.exit(1);
    return;
  }
  writeGuard(userDataDir, [...recent, now]);
  console.error('Relaunching Obelisk after crash.');
  app.relaunch({ args: process.argv.slice(1) });
  app.exit(1);
}

export const crashRelaunchLimits = { WINDOW_MS, MAX_RELAUNCHES } as const;

export function pruneRecentTimestamps(timestamps: readonly number[], now: number): number[] {
  return timestamps.filter((stamp) => now - stamp < WINDOW_MS);
}

export function relaunchAllowed(timestamps: readonly number[], now: number): boolean {
  return pruneRecentTimestamps(timestamps, now).length < MAX_RELAUNCHES;
}