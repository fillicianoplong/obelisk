# Full manual test checklist

Open `full-test.obk` from this folder with **File > Open**. Work through the blocks in order unless a step says otherwise. For each block, note pass or fail in your own log.

## Document shell

- [ ] The file opens without errors and every block below is visible in Pages view.
- [ ] **Save** (Ctrl+S) and reopen the file; content and formatting match what you saved.
- [ ] **Export** to PDF, Word (.docx), and Markdown; open each output and confirm the blocks below appear with reasonable layout.

## Headings (levels 1–3)

- [ ] H1 title, H2 section headings, and H3 subheadings render with distinct sizes.
- [ ] Caret moves into heading text; typing and backspace behave like normal text blocks.
- [ ] Right-click the block grip: **Turn into** can change a heading to a paragraph and back.
- [ ] Selection toolbar or **Format** menu alignment affects the heading when the caret is inside it.

## Formatted paragraph

- [ ] Bold, italic, underline, blue text, yellow highlight, and the link each look correct.
- [ ] Click the link; edit and remove link via bubble or **Insert > Link**.
- [ ] Toolbar bold/italic/underline/colour/highlight toggles apply to a new selection.
- [ ] Caret before, inside, and after each styled span moves predictably with arrow keys.

## Quote

- [ ] The quote block shows a left border or quote styling distinct from a normal paragraph.
- [ ] Caret moves into the quote text; typing and backspace behave like a text block.
- [ ] Exported PDF and Word render the quote with recognizable quote formatting.

## Inline equation

- [ ] The sentence contains rendered inline math for \(E = mc^2\) between the words, not a separate equation block.
- [ ] Double-click or the inline equation menu edits LaTeX in the equation pop-up.
- [ ] Export to PDF and Word includes the inline formula in the paragraph.

## Lists

- [ ] Bulleted list: two items with bullets; Tab indents, Shift+Tab outdents if supported.
- [ ] Numbered list: numbers increment; toggling numbered list off returns plain paragraph when active.
- [ ] Checklist: checked and unchecked items; clicking the box toggles state.
- [ ] Right-click each list block for move, duplicate, delete, and turn-into actions.

## Double-spaced paragraph

- [ ] The “line spacing” paragraph uses visibly wider line height (2.0 / double).
- [ ] **Format > Paragraph** or the toolbar line spacing control shows **2.0** or **Double** for this block.
- [ ] Exported PDF and Word keep double spacing on this paragraph.

## Table

- [ ] Header row and two columns of text display; grid lines are visible.
- [ ] Click a cell and type; tab moves between cells.
- [ ] Table bubble or context menu: insert/delete row or column if exposed.
- [ ] Save, reload, and export; cell text survives.

## Image

- [ ] Cat photo displays at configured width; alt text is available in image tools.
- [ ] Caret passes above/below the block; block selection shows image toolbar (replace, alt, rotate, etc.).
- [ ] Export includes the image in PDF and Word.

## Animated GIF

- [ ] The second image block plays animation in the editor (cat tail silhouette).
- [ ] Block selection shows image tools; alt text is available.
- [ ] PDF and Word export show the first frame only; animation does not play in those exports.

## Drawing

- [ ] Pen stroke and highlighter stroke are both visible.
- [ ] Select the block; pen and highlighter tools draw new strokes; undo clears last change.
- [ ] Save and reopen; strokes persist.

## Diagram

- [ ] Mermaid diagram renders; zoom or type controls work from the diagram toolbar.
- [ ] Caret can move past the block; export includes the diagram in PDF/Word if supported.

## Equation

- [ ] Display math renders for \(E = mc^2\); edit opens equation UI.
- [ ] Export to PDF and Word includes the formula.

## Code block

- [ ] JavaScript language is set; syntax highlighting appears if enabled for the language.
- [ ] Tab inserts spaces or indents inside the block; block does not split like a paragraph on Enter.
- [ ] Right-click and block handle actions apply without crashing.

## Signature

- [ ] Signature image and label line show; distinct from the cat photo.
- [ ] **Insert > Signature** flow matches expectations when replacing from the block menu.

## Date chip

- [ ] Inline date reads as a formatted chip, not raw ISO text.
- [ ] Double-click or context menu edits format or value if available.

## Columns

- [ ] Two columns side by side with different text; resize or add content in each column.
- [ ] Caret moves between columns; save preserves column layout.

## Horizontal rule

- [ ] Divider displays as a horizontal line across the content width.
- [ ] Caret moves across the rule to blocks above and below.

## Page break

- [ ] A new page starts after the break in Pages view; following paragraph is on the next page.
- [ ] Pageless view shows a page-break marker row if you switch view.
- [ ] PDF export respects the break across pages.

## Trailing paragraph

- [ ] Text after the page break is editable; this is the block to use for “type at end of document” checks.