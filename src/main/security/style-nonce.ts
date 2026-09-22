import { randomBytes } from 'node:crypto';
import type { WebContents } from 'electron';

const BY_WEB_CONTENTS = new Map<number, string>();

export function generateStyleNonce(): string {
  return randomBytes(16).toString('hex');
}

export function assignStyleNonce(webContents: WebContents, nonce: string = generateStyleNonce()): string {
  BY_WEB_CONTENTS.set(webContents.id, nonce);
  return nonce;
}

export function styleNonceForWebContents(webContentsId: number): string | null {
  return BY_WEB_CONTENTS.get(webContentsId) ?? null;
}

export function clearStyleNonce(webContentsId: number): void {
  BY_WEB_CONTENTS.delete(webContentsId);
}