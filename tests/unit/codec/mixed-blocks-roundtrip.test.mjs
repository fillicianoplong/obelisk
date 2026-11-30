import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { decodeObk } from '../../../dist/main/codec/decode.js';
import { encodeObk } from '../../../dist/main/codec/encode/index.js';
import { DEFAULT_DIAGRAM_SOURCE } from '../../../dist/shared/diagram/default-source.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../dist/shared/drawing/pad-size.js';
import { emptyManifest, minimalDocument, paragraph, textRun, blockId } from '../../../scripts/make-hostile-fixtures/documents.mjs';
import { loadRenderer } from '../editor/load-renderer.mjs';

const WRITER = '0.1.87.0';

function mixedDocument() {
  const drawing = { width: DEFAULT_DRAWING_WIDTH, height: DEFAULT_DRAWING_HEIGHT, strokes: [] };
  return minimalDocument([
    paragraph(3, [textRun('Body line for save check.')]),
    { type: 'heading', id: blockId(4), level: 2, content: [textRun('Section heading')] },
    {
      type: 'table',
      id: blockId(5),
      headerRow: true,
      columnWidths: [0.5, 0.5],
      rows: [
        { cells: [{ kind: 'text', content: [textRun('A')] }, { kind: 'text', content: [textRun('B')] }] },
        { cells: [{ kind: 'text', content: [textRun('1')] }, { kind: 'text', content: [textRun('2')] }] },
      ],
    },
    {
      type: 'drawing',
      id: blockId(6),
      ...drawing,
      strokes: [{ points: [{ x: 20, y: 20 }, { x: 120, y: 80 }], width: 4, color: '#000000' }],
    },
    { type: 'diagram', id: blockId(7), source: DEFAULT_DIAGRAM_SOURCE },
  ]);
}

test('mixed block kinds encode, decode, and map through the editor', async () => {
  const document = mixedDocument();
  const encoded = await encodeObk(document, emptyManifest(WRITER));
  assert.equal(encoded.ok, true, encoded.ok ? '' : `${encoded.path}: ${encoded.message}`);

  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-mixed-blocks-'));
  const file = path.join(directory, 'mixed.obk');
  try {
    await writeFile(file, encoded.bytes);
    const decoded = await decodeObk(file);
    assert.equal(decoded.ok, true, decoded.ok ? '' : decoded.message);
    assert.equal(decoded.document.blocks.length, 5);
    assert.equal(decoded.document.blocks[4].type, 'diagram');
    assert.equal(decoded.document.blocks[4].source, DEFAULT_DIAGRAM_SOURCE);

    const mappingUrl = new URL('../../../src/renderer/editor/schema/mapping.ts', import.meta.url);
    const { editorDocFromDocument, documentFromEditorDoc } = await loadRenderer(mappingUrl);
    const editor = editorDocFromDocument(decoded.document);
  const rebuilt = documentFromEditorDoc(decoded.document, editor, () => blockId(99));
    assert.equal(rebuilt.document.blocks.length, 5);
    const roundTrip = await encodeObk(rebuilt.document, emptyManifest(WRITER));
    assert.equal(roundTrip.ok, true, roundTrip.ok ? '' : roundTrip.message);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('diagram blocks use a non-empty default source', async () => {
  const commandsUrl = new URL('../../../src/renderer/blocks/diagram/commands.ts', import.meta.url);
  const { diagramBlockJsonFromAttrs } = await loadRenderer(commandsUrl);
  const json = diagramBlockJsonFromAttrs(blockId(50), {
    payload: JSON.stringify({ source: '' }),
  });
  assert.ok(json.source.length > 0);
  assert.match(json.source, /flowchart/);
});