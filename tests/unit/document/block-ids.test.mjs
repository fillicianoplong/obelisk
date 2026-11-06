import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeFailureUserMessage } from '../../../dist/shared/document/encode-failure-message.js';
import { repairRepeatedBlockIds, withNewBlockIds } from '../../../dist/shared/document/block-ids.js';

const para = (id) => ({ type: 'paragraph', id, content: [] });
const columns = (id, inner) => ({ type: 'columns', id, columns: [{ share: 0.5, blocks: inner }, { share: 0.5, blocks: [para('x-' + id)] }] });
const mintFrom = () => { let n = 0; return () => `fresh-${++n}`; };

test('repeated ids, including ones inside columns and the footer, are reassigned', () => {
  const document = {
    header: { id: 'h' },
    footer: { id: 'h' },
    blocks: [para('a'), para('a'), columns('c', [para('a'), para('c')])],
  };
  const { document: fixed, repaired } = repairRepeatedBlockIds(document, mintFrom());
  assert.equal(repaired, 4);
  const ids = [fixed.header.id, fixed.footer.id, fixed.blocks[0].id, fixed.blocks[1].id, fixed.blocks[2].id,
    ...fixed.blocks[2].columns.flatMap((column) => column.blocks.map((block) => block.id))];
  assert.equal(new Set(ids).size, ids.length, ids.join(','));
  assert.equal(fixed.blocks[0].id, 'a');
});

test('unique ids are left alone and the same document comes back', () => {
  const document = { header: { id: 'h' }, footer: { id: 'f' }, blocks: [para('a'), para('b')] };
  const { document: fixed, repaired } = repairRepeatedBlockIds(document, mintFrom());
  assert.equal(repaired, 0);
  assert.equal(fixed, document);
});

test('a copied columns block gets new ids all the way down', () => {
  const original = columns('c', [para('a')]);
  const copy = withNewBlockIds(original, mintFrom());
  const ids = [copy.id, ...copy.columns.flatMap((column) => column.blocks.map((block) => block.id))];
  assert.equal(new Set(ids).size, 3);
  assert.equal(original.id, 'c');
  assert.equal(original.columns[0].blocks[0].id, 'a');
});

test('OBL-239: the repeated id message names the block type and says what to do', () => {
  const document = { blocks: [para('a'), { type: 'formula', id: 'a' }] };
  const message = encodeFailureUserMessage({ path: '/blocks/1/id', message: 'Block id is repeated.' }, document);
  assert.match(message, /could not be saved/i);
  assert.match(message, /An equation block/);
  assert.match(message, /delete the original/i);
  assert.doesNotMatch(message, /A block: Block id is repeated/);
});
