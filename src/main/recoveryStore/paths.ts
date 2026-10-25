import path from 'node:path';
import { isInsideDirectory } from '../security/app-data.js';

const RECOVERY_DIR = 'recovery';
const RECOVERY_ID = /^[A-Za-z0-9_-]{1,128}$/;

export function recoveryDirectory(userData: string): string {
  return path.join(userData, RECOVERY_DIR);
}

export function isRecoveryId(value: string): boolean {
  return RECOVERY_ID.test(value);
}

export function recoveryRecordPaths(
  userData: string,
  recoveryId: string,
): { obk: string; meta: string } | null {
  if (!isRecoveryId(recoveryId)) {
    return null;
  }
  const dir = recoveryDirectory(userData);
  const obk = path.join(dir, `${recoveryId}.obk`);
  const meta = path.join(dir, `${recoveryId}.json`);
  if (!isInsideDirectory(dir, obk) || !isInsideDirectory(dir, meta)) {
    return null;
  }
  return { obk, meta };
}