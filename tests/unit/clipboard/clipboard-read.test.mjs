import assert from 'node:assert/strict';
import test from 'node:test';
const OBELISK_BLOCKS_MIME = 'application/x-obelisk-blocks+json';
import {
  clipboardHtmlFragment,
  clipboardImageFromNativePng,
  clipboardPayload,
  readClipboardItems,
} from '../../../dist/main/clipboard/read.js';
import { gifFrames, pngHeader } from '../../../scripts/make-hostile-fixtures/images.mjs';
import {
  clipboardImageSources,
  isAnimatedImageBytes,
  resolveClipboardImageBytes,
} from '../../../dist/main/clipboard/original-image.js';
import { IMAGE_INSERT_TOO_LARGE } from '../../../dist/shared/images/messages.js';
import { IMAGE_MAX_BYTES } from '../../../dist/shared/schema/index.js';
import { inspectFileImageBytes } from '../../../dist/main/images/inspect.js';

test('clipboard HTML keeps the fragment and drops the Windows header', () => {
  const wrapped = [
    'Version:0.9',
    'StartHTML:0000000100',
    'EndHTML:0000000200',
    'StartFragment:0000000120',
    'EndFragment:0000000180',
    '<html><body><!--StartFragment--><p>Notes</p><!--EndFragment--></body></html>',
  ].join('\r\n');
  assert.equal(clipboardHtmlFragment(wrapped), '<p>Notes</p>');
  assert.equal(clipboardHtmlFragment('<p>Plain</p>'), '<p>Plain</p>');
});

test('readClipboard returns text and HTML and caps a huge payload', async () => {
  const read = await readClipboardItems([
    {
      types: ['text/html', 'text/plain'],
      getType: async (type) => (type === 'text/html'
        ? `<!--StartFragment-->${'b'.repeat(20)}<!--EndFragment-->`
        : 'from-item'),
    },
  ], 'alpha');
  assert.equal(read.text, 'alpha');
  assert.equal(read.html, 'b'.repeat(20));
  const huge = clipboardPayload('x'.repeat(1_000_010), 'y'.repeat(2_000_010));
  assert.equal(huge.text.length, 1_000_000);
  assert.equal(huge.html.length, 2_000_000);
});

test('readClipboard keeps blocks stored in the HTML comment', async () => {
  const body = '{"blocks":[{"type":"paragraph"}]}';
  const html = `<p>Hi</p><!--obelisk-blocks:${Buffer.from(body, 'utf8').toString('base64')}-->`;
  const read = await readClipboardItems([], 'Hi', null, { htmlText: html });
  assert.equal(read.blocks, body);
  assert.equal(read.html.includes('obelisk-blocks'), false);
  assert.match(read.html, /<p>Hi<\/p>/);
});

test('readClipboard accepts the Electron OS format name for HTML and blocks', async () => {
  const html = '<p>Word</p>';
  const blocks = '{"blocks":[]}';
  const read = await readClipboardItems([
    {
      types: [
        'electron application/osclipboard;format="text/html"',
        `electron application/osclipboard;format="${OBELISK_BLOCKS_MIME}"`,
      ],
      getType: async (type) => (type.includes('text/html') ? html : blocks),
    },
  ], '');
  assert.equal(read.html, html);
  assert.equal(read.blocks, blocks);
});

test('readClipboard returns Obelisk blocks when the MIME type is present', async () => {
  const body = JSON.stringify({ format: 'obelisk', formatVersion: 1, blocks: [{ type: 'divider', id: '00000000-0000-4000-8000-000000000099' }] });
  const read = await readClipboardItems([
    {
      types: [OBELISK_BLOCKS_MIME, 'text/plain'],
      getType: async (type) => (type === OBELISK_BLOCKS_MIME ? body : 'plain'),
    },
  ], '');
  assert.equal(read.blocks, body);
  assert.equal(read.text, 'plain');
});

test('clipboardPayload caps huge block payloads', () => {
  const capped = clipboardPayload('t', '<p>x</p>', 'b'.repeat(8_000_010));
  assert.equal(capped.blocks?.length, 8_000_000);
});

test('clipboard read shares the insert image limits for bitmap payloads', () => {
  const bytes = pngHeader(8, 8);
  const encoded = clipboardImageFromNativePng(bytes);
  assert.ok(encoded && encoded.length > 0);
  const big = new Uint8Array(IMAGE_MAX_BYTES + 1);
  big.set(pngHeader(4, 4));
  assert.equal(inspectFileImageBytes(big).message, IMAGE_INSERT_TOO_LARGE);
  assert.equal(clipboardImageFromNativePng(big), null);
});


test('HTML and file-path sources keep the original GIF when the clipboard only has a still', async () => {
  const gif = gifFrames(1, 1, [
    { x: 0, y: 0, width: 1, height: 1 },
    { x: 0, y: 0, width: 1, height: 1 },
  ]);
  const still = pngHeader(8, 8);
  const loaded = [];
  const resolved = await resolveClipboardImageBytes({
    html: '<!--StartFragment--><img src="https://example.com/dancing-kitten.gif" alt="Kitten"><!--EndFragment-->',
    current: still,
    loadSource: async (source) => {
      loaded.push(source);
      return gif;
    },
  });
  assert.equal(loaded[0], 'https://example.com/dancing-kitten.gif');
  assert.equal(isAnimatedImageBytes(resolved), true);
  assert.deepEqual(resolved, gif);

  const fromFile = await readClipboardItems(
    [{
      types: ['text/html', 'image/png'],
      getType: async (type) => (type === 'text/html'
        ? '<img src="file:///C:/Cats/dance.gif">'
        : Buffer.from(still).toString('latin1')),
    }],
    '',
    still,
    {
      loadImageSource: async (source) => (source.includes('dance.gif') ? gif : null),
    },
  );
  const pasted = Buffer.from(fromFile.image, 'base64');
  assert.equal(pasted[0], 0x47);
  assert.equal(pasted[1], 0x49);
  assert.equal(pasted[2], 0x46);
  assert.deepEqual(clipboardImageSources('<img src="https://cdn.example/cat.webp?size=1">', 'C:\\Cats\\kitty.gif'), [
    'https://cdn.example/cat.webp?size=1',
    'C:\\Cats\\kitty.gif',
  ]);
});
