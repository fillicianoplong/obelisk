import assert from 'node:assert/strict';
import test from 'node:test';
import { loadRenderer } from '../editor/load-renderer.mjs';

const textUrl = new URL('../../../src/renderer/blocks/columns/text.ts', import.meta.url);

test('columns plain text is available for status and search', async () => {
  const text = await loadRenderer(textUrl);
  const payload = {
    columns: [
      {
        share: 0.5,
        blocks: [{ type: 'paragraph', id: 'a', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [{ type: 'text', text: 'Alpha' }] }],
      },
      {
        share: 0.5,
        blocks: [{ type: 'paragraph', id: 'b', align: 'left', lineSpacing: 'single', spaceBefore: 0, spaceAfter: 0, indents: { left: 0, first: 0, hanging: 0 }, content: [{ type: 'text', text: 'Beta column' }] }],
      },
    ],
  };
  assert.match(text.columnsPlainTextFromPayload(payload), /Alpha/);
  assert.match(text.columnsPlainTextFromPayload(payload), /Beta column/);
});