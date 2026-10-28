import {
  blockId,
  headerParagraph,
  minimalDocument,
  paragraph,
  textRun,
} from '../../scripts/make-hostile-fixtures/documents.mjs';
import { DEFAULT_DIAGRAM_SOURCE } from '../../dist/shared/diagram/default-source.js';
import { demoExportAssets, demoImageSha256 } from './print-demo.mjs';

const MARKER = 'All-blocks PDF marker paragraph.';

export function buildAllBlocksPrintDocument() {
  const inner = [
    { type: 'heading', id: blockId(10), level: 1, content: [textRun('All block types')] },
    paragraph(11, [textRun(MARKER)]),
    paragraph(12, [textRun(
      'Second column line for pagination. '.repeat(12),
    )]),
    { type: 'pageBreak', id: blockId(13) },
    paragraph(14, [textRun('After manual page break on page two.')]),
    {
      type: 'list',
      id: blockId(15),
      style: 'bulleted',
      items: [{ level: 0, content: [textRun('List item')] }],
    },
    {
      type: 'image',
      id: blockId(16),
      sha256: demoImageSha256(),
      width: 2,
      rotation: 0,
      flipHorizontal: false,
      flipVertical: false,
      alt: 'Icon',
    },
    { type: 'formula', id: blockId(17), latex: String.raw`\frac{1}{2}` },
    { type: 'diagram', id: blockId(18), source: DEFAULT_DIAGRAM_SOURCE },
  ];
  const document = minimalDocument([
    {
      type: 'columns',
      id: blockId(9),
      columns: [
        { share: 1, blocks: inner.slice(0, 4) },
        { share: 1, blocks: inner.slice(4) },
      ],
    },
    paragraph(19, [textRun('Trailing block outside columns.')]),
  ]);
  document.view = 'pages';
  document.header = headerParagraph(1, [
    { type: 'text', text: 'Header — ' },
    { type: 'pageField', kind: 'page', format: 'page-of-n' },
  ]);
  document.footer = headerParagraph(2, [
    { type: 'pageField', kind: 'page', format: 'decimal' },
    { type: 'text', text: ' · Footer' },
  ]);
  return document;
}

export { MARKER };

export function allBlocksExportAssets() {
  const demo = demoExportAssets();
  return {
    ...demo,
    images: demo.images ?? [demo.firstFramePngs[0] ?? '', ''],
  };
}