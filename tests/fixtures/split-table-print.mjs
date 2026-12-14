import { blockId, minimalDocument, paragraph, textRun } from '../../scripts/make-hostile-fixtures/documents.mjs';

function blankCell() {
  return { kind: 'text', content: [] };
}

export function tableRowWithLabel(index) {
  return {
    cells: [
      { kind: 'text', content: [{ type: 'text', text: `ROW${index}` }] },
      blankCell(),
      blankCell(),
    ],
  };
}

export function splitTablePrintDocument({
  paraCount = 12,
  rowCount = 30,
  trailing = true,
} = {}) {
  const blocks = [];
  for (let index = 0; index < paraCount; index += 1) {
    blocks.push(paragraph(blockId(10 + index), [
      textRun(`Lead paragraph ${index} for export check.`),
    ]));
  }
  blocks.push({
    type: 'table',
    id: blockId(90),
    headerRow: false,
    columnWidths: [2, 2, 2],
    rows: Array.from({ length: rowCount }, (_, index) => tableRowWithLabel(index)),
  });
  if (trailing) {
    blocks.push(paragraph(blockId(99), [textRun('after table')]));
  }
  return minimalDocument(blocks);
}