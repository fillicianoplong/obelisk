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

function multilineCellLines(index, lineCount = 5) {
  const lines = [];
  for (let line = 0; line < lineCount; line += 1) {
    lines.push(`R${index}L${line}`);
  }
  return { kind: 'text', content: [{ type: 'text', text: lines.join('\n') }] };
}

export function multilineTableRowWithLabel(index, { multiline = false, lineCount = 5 } = {}) {
  const firstCell = multiline
    ? multilineCellLines(index, lineCount)
    : { kind: 'text', content: [{ type: 'text', text: `ROW${index}` }] };
  return {
    cells: [firstCell, blankCell(), blankCell()],
  };
}

/** 40 rows; odd rows have five in-cell line breaks (editor shows three pages). */
export function multilineSplitTablePrintDocument({ rowCount = 40, trailing = true } = {}) {
  const blocks = [
    {
      type: 'table',
      id: blockId(90),
      headerRow: false,
      columnWidths: [2, 2, 2],
      rows: Array.from({ length: rowCount }, (_, index) =>
        multilineTableRowWithLabel(index, { multiline: index % 2 === 1, lineCount: 5 }),
      ),
    },
  ];
  if (trailing) {
    blocks.push(paragraph(blockId(99), [textRun('after multiline table')]));
  }
  return minimalDocument(blocks);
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