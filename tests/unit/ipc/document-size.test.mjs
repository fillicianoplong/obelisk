import assert from 'node:assert/strict';
import test from 'node:test';
import { minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import { DOCUMENT_JSON_MAX_BYTES, TEXT_MAX_CHARS } from '../../../dist/shared/schema/limits.js';
import {
  DOCUMENT_CAP_SAVE_MESSAGE,
  documentExceedsIpcCap,
  documentJsonUtf8Bytes,
  ipcDocumentOversize,
} from '../../../dist/main/ipc/document-size.js';
import { APP_PAGE_URL } from '../../../dist/shared/app-page.js';
import { createIpcRegistry } from '../../../dist/main/ipc/registry.js';

function hugeDocument() {
  const blocks = [];
  let index = 3;
  const run = textRun('x'.repeat(TEXT_MAX_CHARS));
  while (documentJsonUtf8Bytes(minimalDocument(blocks)) <= DOCUMENT_JSON_MAX_BYTES) {
    blocks.push(paragraph(index, [run]));
    index += 1;
  }
  return minimalDocument(blocks);
}

test('documentJsonUtf8Bytes counts canonical JSON', () => {
  const document = minimalDocument([]);
  const bytes = documentJsonUtf8Bytes(document);
  assert.ok(bytes !== null && bytes > 0);
  assert.equal(documentExceedsIpcCap(document), false);
});

test('oversize documents are refused at the IPC boundary before handlers run', async () => {
  let calls = 0;
  const registry = createIpcRegistry();
  registry.setHandler('file:save', () => {
    calls += 1;
    return { status: 'error', code: 'NOT_IMPLEMENTED', message: 'nope', retryable: false };
  });

  const huge = hugeDocument();
  assert.equal(documentExceedsIpcCap(huge), true);
  assert.equal(ipcDocumentOversize('file:save', {
    handle: 'tab-1',
    document: huge,
    images: [],
    revision: 1,
    expectedStat: null,
    replaceConfirmed: false,
  })?.code, 'ENCODE_FAILED');

  const result = await registry.dispatch({
    senderUrl: APP_PAGE_URL,
    channel: 'file:save',
    args: [{
      handle: 'tab-1',
      document: huge,
      images: [],
      revision: 1,
      expectedStat: null,
      replaceConfirmed: false,
    }],
  });
  assert.equal(result.code, 'ENCODE_FAILED');
  assert.equal(result.message, DOCUMENT_CAP_SAVE_MESSAGE);
  assert.equal(calls, 0);
});