import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeFailureUserMessage } from '../../../dist/shared/document/encode-failure-message.js';

test('OBL-239: encode failure message names the diagram source problem in plain words', () => {
  const message = encodeFailureUserMessage({
    path: '/blocks/2/source',
    message: 'Text is shorter than the minimum.',
  });
  assert.match(message, /could not be saved/i);
  assert.match(message, /diagram/i);
  assert.match(message, /Mermaid/i);
});