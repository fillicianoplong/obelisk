import { session, type Session } from 'electron';
import { contentSecurityPolicy } from './csp.js';
import { generateStyleNonce, styleNonceForWebContents } from './style-nonce.js';
import { isAllowedRequestUrl } from './request-policy.js';
import { SPELLCHECK_DICTIONARY_DOWNLOAD_URL } from './spellcheck.js';

const REPORTED_PERMISSIONS = new Set([
  'camera',
  'display-capture',
  'media',
  'microphone',
  'notifications',
]);

export interface SessionSecurityHandlers {
  onBlocked?: (url: string) => void;
  onPermission?: (kind: string) => void;
}

function notePermission(
  handlers: SessionSecurityHandlers,
  kind: 'request' | 'check',
  permission: string,
): void {
  if (REPORTED_PERMISSIONS.has(permission)) {
    handlers.onPermission?.(`${kind}:${permission}`);
  }
}

export function installRequestFilter(ses: Session, handlers: SessionSecurityHandlers): void {
  ses.webRequest.onBeforeRequest((details, callback) => {
    const allowed = isAllowedRequestUrl(details.url);
    if (!allowed) {
      handlers.onBlocked?.(details.url);
    }
    callback({ cancel: !allowed });
  });
}

const sessionDefaultStyleNonce = generateStyleNonce();

export function sessionDefaultNonce(): string {
  return sessionDefaultStyleNonce;
}

export function installContentSecurityPolicy(ses: Session): void {
  ses.webRequest.onHeadersReceived((details, callback) => {
    const responseHeaders: Record<string, string[]> = { ...details.responseHeaders };
    const nonce =
      typeof details.webContentsId === 'number'
        ? styleNonceForWebContents(details.webContentsId) ?? sessionDefaultStyleNonce
        : sessionDefaultStyleNonce;
    const policy = contentSecurityPolicy(nonce);
    responseHeaders['Content-Security-Policy'] = [policy];
    callback({ responseHeaders });
  });
}

export function installPermissionDenials(ses: Session, handlers: SessionSecurityHandlers): void {
  ses.setPermissionRequestHandler((_contents, permission, callback) => {
    notePermission(handlers, 'request', permission);
    callback(false);
  });
  ses.setPermissionCheckHandler((_contents, permission) => {
    notePermission(handlers, 'check', permission);
    return false;
  });
  ses.setDevicePermissionHandler(() => false);
  ses.setDisplayMediaRequestHandler((_request, callback) => {
    handlers.onPermission?.('request:display-capture');
    callback(null);
  });
}

export function installSpellChecker(ses: Session): void {
  ses.setSpellCheckerDictionaryDownloadURL(SPELLCHECK_DICTIONARY_DOWNLOAD_URL);
  ses.setSpellCheckerEnabled(false);
}

export function installSessionSecurity(handlers: SessionSecurityHandlers = {}): void {
  const ses = session.defaultSession;
  installRequestFilter(ses, handlers);
  installContentSecurityPolicy(ses);
  installPermissionDenials(ses, handlers);
  installSpellChecker(ses);
}
