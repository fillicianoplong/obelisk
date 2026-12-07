import { INDENT_STEP_IN, LIST_LEVEL_MAX } from '../schema/limits.js';
import { PRINT_COLORS, PRINT_CSS } from './colors.js';
import type { PageBox } from './pagination.js';
import { CSS_PX_PER_INCH } from './pagination.js';

function cssIn(pixels: number): string {
  const inches = pixels / CSS_PX_PER_INCH;
  const rounded = Math.round(inches * 1000) / 1000;
  return `${rounded}in`;
}

function printListIndentCss(): string {
  const rules = [
    `.print-list { margin: 0 0 6pt 0; padding-inline-start: 0; list-style-position: outside; }`,
    '.print-list.print-list-checklist { list-style: none; padding-inline-start: 0; }',
    '.print-list li { margin-block: 2pt; }',
  ];
  for (let level = 1; level <= LIST_LEVEL_MAX; level += 1) {
    rules.push(`.print-list li[data-level="${level}"] { margin-inline-start: ${INDENT_STEP_IN * level}in; }`);
  }
  return rules.join('\n');
}

export function printPageAtRule(pageBox: PageBox): string {
  const widthIn = pageBox.pageWidth / CSS_PX_PER_INCH;
  const heightIn = pageBox.pageHeight / CSS_PX_PER_INCH;
  const top = cssIn(pageBox.marginTop);
  const right = cssIn(pageBox.marginRight);
  const bottom = cssIn(pageBox.marginBottom);
  const left = cssIn(pageBox.marginLeft);
  return `@page { size: ${widthIn}in ${heightIn}in; margin: ${top} ${right} ${bottom} ${left}; }`;
}

/** Flowing print body; margins and headers/footers come from @page and Chromium templates. */
export function printStyles(pageBox: PageBox, extraCss = ''): string {
  return `${PRINT_CSS}
${printPageAtRule(pageBox)}
${extraCss}
:root { --page-zoom: 1; }
html, body, .print-sheet {
  background: ${PRINT_COLORS.paper} !important;
  margin: 0;
  padding: 0;
}
.print-sheet, .print-flow-body {
  color: var(--print-text);
  font-family: "Liberation Serif", "Times New Roman", serif;
  font-size: 12pt;
  line-height: 1.5;
}
.print-flow-body { margin: 0; padding: 0; }
.print-page-break {
  break-after: page;
  height: 0;
  margin: 0;
  page-break-after: always;
}
.print-band { margin: 0; }
.print-band[data-align="center"] { text-align: center; }
.print-band[data-align="right"] { text-align: right; }
.print-band[data-align="justify"] { text-align: justify; }
.print-block { margin: 0 0 6pt; }
.print-block[data-align="center"] { text-align: center; }
.print-block[data-align="right"] { text-align: right; }
.print-block[data-align="justify"] { text-align: justify; }
p.print-block, blockquote.print-block {
  orphans: 2;
  widows: 2;
}
.print-heading { font-weight: 700; }
.print-heading.print-block { margin: 0 0 8pt; }
.print-table {
  border-collapse: collapse;
  border-spacing: 0;
  margin: 0 0 8pt;
  table-layout: fixed;
  width: 100%;
  break-inside: auto;
  page-break-inside: auto;
}
.print-table th,
.print-table td {
  border: 1px solid ${PRINT_COLORS.border} !important;
  padding: 3px 8px !important;
  vertical-align: top;
  word-break: break-word;
  height: auto;
  overflow: visible;
  line-height: 1.15;
}
.print-table .print-cell-body {
  white-space: pre-wrap;
  line-height: 1.15;
}
.print-table tr {
  break-inside: auto;
  page-break-inside: auto;
  height: auto;
}
.print-table tbody {
  break-inside: auto;
  page-break-inside: auto;
}
.print-table th {
  background: #EEF1F5 !important;
  font-weight: 700;
}
.print-code {
  background: ${PRINT_COLORS.codeBackground};
  font-family: Consolas, "Courier New", monospace;
  font-size: 10pt;
  padding: 6pt 8pt;
  white-space: pre-wrap;
}
.print-inline-code {
  background: ${PRINT_COLORS.codeBackground};
  font-family: Consolas, "Courier New", monospace;
  font-size: 10pt;
}
.print-divider { border: 0; border-top: 1px solid ${PRINT_COLORS.border}; margin: 8pt 0; }
.print-figure,
.print-formula,
.print-diagram {
  break-inside: avoid;
  margin: 6pt 0;
  page-break-inside: avoid;
}
.print-figure { text-align: center; }
.print-figure img { display: block; height: auto; margin: 0 auto; max-width: 100%; }
.print-formula-katex {
  margin: 6pt 0;
  text-align: center;
  width: 100%;
}
.print-formula-katex .katex-display {
  display: block;
  margin: 0.5em auto;
  text-align: center;
}
.print-formula-katex .katex {
  color: ${PRINT_COLORS.text};
  font-size: 1.21em;
}
.print-formula img { display: block; margin: 0 auto; }
.print-diagram img,
.print-diagram svg { display: block; height: auto; margin: 0 auto; max-width: 100%; }
${printListIndentCss()}
.print-underline { text-decoration: underline; }
@media print {
  html, body, .print-sheet, .print-flow-body {
    background: ${PRINT_COLORS.paper} !important;
    color: ${PRINT_COLORS.text} !important;
  }
  .print-table {
    break-inside: auto !important;
    page-break-inside: auto !important;
  }
  .print-table tbody {
    break-inside: auto !important;
    page-break-inside: auto !important;
  }
  .page-flow-spacer,
  .column-page-spacer {
    display: none !important;
    height: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
  }
}
`;
}