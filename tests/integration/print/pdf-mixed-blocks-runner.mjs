import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app } from 'electron';
import { printToPdfBytes } from '../../../dist/main/print/render.js';
import { ensurePrintWindow, printPreloadPath } from '../../../dist/main/print/window.js';
import { DEFAULT_DIAGRAM_SOURCE } from '../../../dist/shared/diagram/default-source.js';
import { DEFAULT_DRAWING_HEIGHT, DEFAULT_DRAWING_WIDTH } from '../../../dist/shared/drawing/pad-size.js';
import { blockId, minimalDocument, paragraph, textRun } from '../../../scripts/make-hostile-fixtures/documents.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

async function main() {
  const drawing = { width: DEFAULT_DRAWING_WIDTH, height: DEFAULT_DRAWING_HEIGHT, strokes: [] };
  const document = minimalDocument([
    paragraph(3, [textRun('Mixed block PDF body text.')]),
    { type: 'heading', id: blockId(4), level: 2, content: [textRun('Heading')] },
    {
      type: 'drawing',
      id: blockId(5),
      ...drawing,
      strokes: [{ points: [{ x: 8, y: 8 }, { x: 80, y: 60 }], width: 4, color: '#000000' }],
    },
    { type: 'diagram', id: blockId(6), source: DEFAULT_DIAGRAM_SOURCE },
  ]);
  const directory = await mkdtemp(path.join(tmpdir(), 'obelisk-print-mixed-'));
  const pdf = path.join(directory, 'mixed.pdf');
  try {
    await app.whenReady();
    const window = ensurePrintWindow(printPreloadPath(path.join(root, 'dist', 'main')));
    const bytes = await printToPdfBytes(window.webContents, document, {
      mathml: [],
      formulaPngs: [],
      firstFramePngs: [],
      images: [],
    });
    await writeFile(pdf, bytes);
    if (!window.isDestroyed()) {
      window.destroy();
    }
    const text = spawnSync('pdftotext', [pdf, '-'], { encoding: 'utf8' }).stdout;
    assert.match(text, /Mixed block PDF body text/);
    assert.match(text, /Heading/);
  } finally {
    await rm(directory, { recursive: true, force: true });
    await app.quit();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});