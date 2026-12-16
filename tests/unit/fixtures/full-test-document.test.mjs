import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { decodeObk } from '../../../dist/main/codec/decode.js';
import { checkDocument } from '../../../dist/shared/schema/check.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fullTestObk = path.join(root, 'tests', 'fixtures', 'layered-sample.obk');

function blockTypes(document) {
  return document.blocks.map((block) => block.type);
}

function hasInlineFormula(document) {
  for (const block of document.blocks) {
    if ((block.type === 'paragraph' || block.type === 'heading' || block.type === 'quote')
      && Array.isArray(block.content)) {
      if (block.content.some((item) => item.type === 'inlineFormula')) {
        return true;
      }
    }
  }
  return false;
}

function hasInlineDate(document) {
  for (const block of document.blocks) {
    if (block.type !== 'paragraph' || !Array.isArray(block.content)) {
      continue;
    }
    if (block.content.some((item) => item.type === 'dateChip')) {
      return true;
    }
  }
  return false;
}

function headingLevels(document) {
  return document.blocks
    .filter((block) => block.type === 'heading')
    .map((block) => block.level);
}

test('layered-sample.obk decodes and contains every manual-test block type', async () => {
  const bytes = await readFile(fullTestObk);
  assert.ok(bytes.byteLength > 10_000, 'layered-sample.obk should be a real package');
  const decoded = await decodeObk(fullTestObk);
  assert.equal(decoded.ok, true, JSON.stringify(decoded));
  const checked = checkDocument(decoded.document);
  assert.equal(checked.ok, true, JSON.stringify(checked));
  const types = blockTypes(decoded.document);
  for (const expected of [
    'heading',
    'paragraph',
    'quote',
    'list',
    'table',
    'image',
    'drawing',
    'diagram',
    'formula',
    'code',
    'signature',
    'columns',
    'divider',
    'pageBreak',
  ]) {
    assert.ok(types.includes(expected), `missing block type ${expected}`);
  }
  assert.ok(types.filter((type) => type === 'list').length >= 3, 'need bulleted, numbered, and checklist lists');
  assert.deepEqual(new Set(headingLevels(decoded.document)), new Set([1, 2, 3]));
  const doubleParagraph = decoded.document.blocks.find(
    (block) => block.type === 'paragraph' && block.lineSpacing === 'double',
  );
  assert.ok(doubleParagraph, 'missing double-spaced paragraph');
  const codeBlock = decoded.document.blocks.find((block) => block.type === 'code');
  assert.equal(codeBlock?.language, 'javascript');
  const drawing = decoded.document.blocks.find((block) => block.type === 'drawing');
  assert.ok(drawing?.strokes?.some((stroke) => stroke.highlighter === true), 'missing highlighter stroke');
  assert.ok(drawing?.strokes?.some((stroke) => stroke.highlighter !== true), 'missing pen stroke');
  assert.equal(hasInlineDate(decoded.document), true);
  assert.equal(hasInlineFormula(decoded.document), true);
  const diagram = decoded.document.blocks.find((block) => block.type === 'diagram');
  assert.ok(diagram?.canvas && typeof diagram.canvas === 'object', 'diagram should use shape canvas payload');
  const imageBlocks = decoded.document.blocks.filter((block) => block.type === 'image');
  const signatureBlock = decoded.document.blocks.find((block) => block.type === 'signature');
  assert.equal(imageBlocks.length, 2);
  assert.notEqual(signatureBlock?.sha256, imageBlocks[0]?.sha256);
  assert.notEqual(imageBlocks[0]?.sha256, imageBlocks[1]?.sha256);
  assert.equal(decoded.packedImages.length, 3);
  const byHash = new Map(decoded.packedImages.map((row) => [row.sha256, row.bytes]));
  const gifBlock = imageBlocks.find((block) => byHash.get(block.sha256)?.[0] === 0x47 && byHash.get(block.sha256)?.[1] === 0x49);
  assert.ok(gifBlock, 'missing animated GIF image block');
  assert.match(gifBlock.alt ?? '', /animated cat/i);
});