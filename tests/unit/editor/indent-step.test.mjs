import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import JSZip from 'jszip';
import { INDENT_STEP_TWIPS } from '../../../dist/main/export/word/constants.js';
import { exportWordDocument } from '../../../dist/main/export/word/index.js';
import { buildPrintHtmlDocument } from '../../../dist/shared/print/html-document.js';
import { INDENT_STEP_IN, LIST_LEVEL_MAX } from '../../../dist/shared/schema/limits.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const emptyAssets = { mathml: [], formulaPngs: [], firstFramePngs: [], images: [] };

function region(id) {
  return {
    id,
    align: 'left',
    lineSpacing: 'single',
    spaceBefore: 0,
    spaceAfter: 0,
    indents: { left: 0, first: 0, hanging: 0 },
    content: [],
  };
}

function documentWith(blocks) {
  return {
    view: 'pages',
    page: { paper: 'letter', orientation: 'portrait', margins: { top: 1, right: 1, bottom: 1, left: 1 } },
    header: region('h'),
    footer: region('f'),
    blocks,
  };
}

test('the editor uses one indent-step token for list nesting', async () => {
  const tokens = (await readFile(path.join(root, 'src/renderer/styles/tokens.css'), 'utf8')).replaceAll('\r\n', '\n');
  const editor = (await readFile(path.join(root, 'src/renderer/editor/editor.css'), 'utf8')).replaceAll('\r\n', '\n');
  const format = (await readFile(path.join(root, 'src/renderer/editor/format/csp-format.css'), 'utf8')).replaceAll('\r\n', '\n');
  assert.match(tokens, new RegExp(`--indent-step:\\s*${INDENT_STEP_IN}in;`));
  assert.match(editor, /list-style-position: outside;[^}]*padding-inline-start:\s*1\.5em;/);
  const bodyPadding = '--space-xs';
  for (let level = 1; level <= LIST_LEVEL_MAX; level += 1) {
    assert.match(
      editor,
      new RegExp(
        String.raw`li\[data-level='${level}'\]\s*\{\s*margin-inline-start:\s*calc\(var\(--indent-step\)\s*\*\s*${level}\s*-\s*var\(${bodyPadding}\)\s*\*\s*var\(--page-zoom,\s*1\)\)`,
      ),
    );
  }
  assert.match(
    editor,
    /\.ProseMirror\.page-sheet\s*>\s*:is\(p,[\s\S]*padding:\s*calc\(var\(--space-xs\)\s*\*\s*var\(--page-zoom,\s*1\)\)/,
  );
  assert.match(
    format,
    new RegExp(String.raw`\[data-indent-left="${INDENT_STEP_IN}"\]\[data-indent-first="0"\]\[data-indent-hanging="0"\] \{ padding-inline-start: ${INDENT_STEP_IN}in; \}`),
  );
});

test('Word numbering and print CSS step every list level by INDENT_STEP_IN', async () => {
  assert.equal(INDENT_STEP_TWIPS, Math.round(INDENT_STEP_IN * 1440));
  const twoSteps = 2 * INDENT_STEP_IN;
  const doc = documentWith([
    {
      type: 'paragraph',
      id: 'p1',
      indents: { left: twoSteps, first: 0, hanging: 0 },
      content: [{ type: 'text', text: 'bulleted list' }],
    },
    {
      type: 'heading',
      id: 'hd',
      level: 1,
      indents: { left: twoSteps, first: 0, hanging: 0 },
      content: [{ type: 'text', text: 'Heading' }],
    },
    {
      type: 'list',
      id: 'l1',
      style: 'bulleted',
      items: [
        { level: 0, content: [{ type: 'text', text: 'one' }] },
        { level: 1, content: [{ type: 'text', text: 'two' }] },
        { level: 2, content: [{ type: 'text', text: 'three' }] },
      ],
    },
    {
      type: 'list',
      id: 'l2',
      style: 'checklist',
      items: [
        { level: 2, checked: false, content: [{ type: 'text', text: 'check' }] },
      ],
    },
  ]);

  const { bytes } = await exportWordDocument(doc, emptyAssets);
  const zip = await JSZip.loadAsync(bytes);
  const numbering = await zip.file('word/numbering.xml').async('string');
  const documentXml = await zip.file('word/document.xml').async('string');
  const hanging = Math.round(INDENT_STEP_TWIPS / 2);
  for (let level = 0; level <= LIST_LEVEL_MAX; level += 1) {
    const left = level * INDENT_STEP_TWIPS;
    assert.match(
      numbering,
      new RegExp(`w:lvl[^>]*w:ilvl="${level}"[\\s\\S]{0,1200}?w:(?:left|start)="${left}"`),
      `numbering level ${level} left ${left}`,
    );
    assert.match(
      numbering,
      new RegExp(`w:lvl[^>]*w:ilvl="${level}"[\\s\\S]{0,1200}?w:hanging="${hanging}"`),
      `numbering level ${level} hanging ${hanging}`,
    );
  }
  const paragraphTwips = Math.round(twoSteps * 1440);
  assert.equal(paragraphTwips, 2 * INDENT_STEP_TWIPS);
  assert.match(documentXml, new RegExp(`w:(?:left|start)="${paragraphTwips}"`));
  assert.match(documentXml, new RegExp(`w:(?:left|start)="${2 * INDENT_STEP_TWIPS}"`));

  const printed = buildPrintHtmlDocument(doc, emptyAssets);
    assert.match(printed.html, new RegExp(`margin-inline-start:\\s*${2 * INDENT_STEP_IN}in`));
  assert.match(printed.html, /data-level="2"/);
  assert.match(printed.html, new RegExp(`padding-inline-start:${twoSteps}in`));
  assert.match(printed.html, /print-list-checklist/);
});
