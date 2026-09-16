// Fixed print palette on white paper, independent of the app theme (FR-62).
export const PRINT_COLORS = {
  paper: '#ffffff',
  text: '#1a1a1a',
  muted: '#595959',
  border: '#c8c8c8',
  tableHeader: '#f0f0f0',
  codeBackground: '#f5f5f5',
} as const;

export const PRINT_CSS = `
:root {
  color-scheme: light;
  --print-paper: ${PRINT_COLORS.paper};
  --print-text: ${PRINT_COLORS.text};
  --print-muted: ${PRINT_COLORS.muted};
  --print-border: ${PRINT_COLORS.border};
  --print-table-header: ${PRINT_COLORS.tableHeader};
  --print-code-bg: ${PRINT_COLORS.codeBackground};
}
html, body {
  margin: 0;
  padding: 0;
  background: var(--print-paper) !important;
  color: var(--print-text) !important;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
`;