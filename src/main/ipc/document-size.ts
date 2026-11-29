import { canonicalDocumentJson } from '../codec/encode/json.js';
import { DOCUMENT_JSON_MAX_BYTES } from '../../shared/schema/limits.js';
import type { InvokeChannel } from '../../shared/ipc/channels.js';
import { ipcError, type IpcErrorResult } from '../../shared/ipc/errors.js';
import type { DocumentMessage } from '../../shared/ipc/types.js';

export const DOCUMENT_CAP_SAVE_MESSAGE = 'document.json is over 25 MB, so it was not saved.';

const DOCUMENT_CHANNELS: ReadonlySet<InvokeChannel> = new Set([
  'file:save',
  'file:saveAs',
  'export:run',
  'print:run',
  'recovery:put',
]);

export function documentJsonUtf8Bytes(document: unknown): number | null {
  try {
    return Buffer.byteLength(canonicalDocumentJson(document), 'utf8');
  } catch {
    return null;
  }
}

export function documentExceedsIpcCap(document: unknown): boolean {
  const bytes = documentJsonUtf8Bytes(document);
  return bytes !== null && bytes > DOCUMENT_JSON_MAX_BYTES;
}

function oversizeMessage(channel: InvokeChannel): string {
  switch (channel) {
    case 'export:run':
      return 'document.json is over 25 MB, so nothing was exported.';
    case 'print:run':
      return 'document.json is over 25 MB, so it was not printed.';
    case 'recovery:put':
      return 'document.json is over 25 MB, so it was not stored.';
    default:
      return DOCUMENT_CAP_SAVE_MESSAGE;
  }
}

function requestDocument(channel: InvokeChannel, request: unknown): DocumentMessage | null {
  if (!request || typeof request !== 'object') {
    return null;
  }
  if (!DOCUMENT_CHANNELS.has(channel)) {
    return null;
  }
  const record = request as { document?: unknown };
  if (!record.document || typeof record.document !== 'object') {
    return null;
  }
  return record.document as DocumentMessage;
}

export function ipcDocumentOversize(channel: InvokeChannel, request: unknown): IpcErrorResult | null {
  const document = requestDocument(channel, request);
  if (document === null) {
    return null;
  }
  if (!documentExceedsIpcCap(document)) {
    return null;
  }
  return ipcError('ENCODE_FAILED', oversizeMessage(channel));
}