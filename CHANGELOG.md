# Changelog

Notable changes, newest first. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the date is the day that version landed on main, in Pacific time.


## [0.1.92.0]

### Added

- Integration and unit coverage for export, shell, gutter menus, format toolbar, tables, columns, and dates from the combined 0.1.92.0 lane merges.

### Changed

- The slash menu opens when `/` is typed on any text line, including mid-line commands such as `/link`.
- A left-click on the block grip selects the block for dragging; a right-click on the grip opens the block menu.

### Fixed

- Word clipboard HTML embeds checklist state and multiline code blocks; drawings and picture bytes copy with richer HTML.
- Export and app shell: PDF paint timing, save and recovery copies, About and typing scrollbars, invalid-save notice, and menubar hover opens the next top-level menu.
- Caret and block handle: slash `/link` opens the insert-link dialog; grip select no longer opens a menu on left-click; outside-press and keyboard paths for block menus.
- Toolbar and media: format toolbar per focus (text, code, image, drawing, diagram, signature, date); plain Enter inserts newlines in code blocks; equation edits stay in the modal; empty equation field keeps the modal open; Delete and Backspace remove a selected equation block; image toolbar and replace flows.
- Tables, columns, and dates: table Tab and cell selection, toolbar actions, multi-cell bold, grip on bottom row; column typing, resize, and save-reopen layout; slash and date chip toolbars; insert table focuses the first cell.

## [0.1.91.0]

### Fixed

- PDF export waits for fonts, images, and paint before capture so exported PDFs are not blank; equations, images, double spacing, and page breaks remain in the print HTML pipeline.
- Word export embeds real PNGs for drawings and signatures instead of placeholder icons; multiline code blocks keep monospace, shading, and line breaks; Markdown export keeps fenced code blocks.
- Dark mode signature blocks use the page background with a light stroke instead of an inverted white pad; highlighter strokes read clearly on dark paper.
- Typing in a block no longer briefly flashes a second scrollbar; grip submenu hover is steadier on Turn into and Insert.
- Top-level list markers sit inside the block; Enter in a nested list item keeps its indent; checklist boxes toggle on click.
- Double line spacing (2.0) shows in the toolbar, Paragraph dialog, print, and Word export.
- Table Tab moves cell to cell with consistent content selection without losing focus; arrow keys stop at each image, drawing, and diagram in a row.
- Right-click menus omit text-formatting items when they do not apply, such as an empty table cell with no selection.
- Turn into Signature opens the signature dialog; date chips edit from double-click and show a toolbar; column rows accept typing, resize, and save.
- `assets/sample-document/full-test.obk` uses the shape canvas diagram block from `scripts/generate-full-test-document.mjs`.

## [0.1.89.0]

### Added

- `assets/sample-document/full-test.obk` and `TEST-CHECKLIST.md` for full manual regression of every block type.
- Ctrl+click on a block handle adds that block to a disjoint selection, and the same move and clipboard commands apply to the selected blocks.

### Changed

- Dark mode uses neutral gray surfaces and off-white text (Word- and Obsidian-like) instead of blue-tinted Slate chrome.
- Block context menus group insert actions under Insert, with Above and Below opening the same block picker.

### Fixed

- Closing the last document tab shows the start page.
- Ctrl or Shift held after a grip click keeps block handles visible for multi-select.
- Block drag shows a single drop line without stacked selection chrome.
- Right-click context menus no longer nudge the page horizontally or flash grip tooltips first.
- Insert below opens the block picker like Insert above.
- Table cell menus list table row and column actions at the top.
- Table cell clicks place the caret at the pointer; Tab selects the cell contents (Word-style).
- Complex blocks (drawings, images, diagrams, and similar) show the gap caret outside the block’s bottom-right edge (OBL-325); Enter or typing adds a paragraph below. New tables open in the first cell instead of the last.
- Code block insertion from the slash menu, toolbar, and Turn into clamps syntax highlight spans to the block text.
- Dragging tabs commits the new order on release.
- Text colour and highlight toolbar buttons show the active swatch, including a bar under the glyph and a ring on the selected colour.
- Underlined text uses the current text colour.
- List toolbar buttons toggle off when the active list type is chosen again.
- The text toolbar includes line spacing and simple before/after spacing controls that persist in the document.
- Pen and highlighter drawing tools open their popups from the tool icon and show the selected colour in a tighter layout.
- `/image` and `/signature` open the image picker and signature dialog again.

## [0.1.88.0]

### Added

- Tables, images, drawings, and diagrams show a floating toolbar 8px above the block. It is centred, fits its tools with no empty ends, is never wider than the block, and moves tools that do not fit into a ⋯ menu.
- The table toolbar has font, size, bold, italic, underline, text colour, highlight, and alignment, plus Rows (Insert above, Insert below, Delete row) and Columns (Insert left, Insert right, Delete column) menus that stay visible, header row, sort, and delete table.
- The image toolbar has rotate, flip, draw on image, alt text, reset size, replace, and delete. The diagram toolbar has diagram type, font, size, bold, zoom, and delete.
- Toolbar and dialog icons use the Lucide icon set.

### Changed

- Dialogs have no backdrop and stay open on a click outside them. The Paragraph, Font, and Export dialogs use the shared dialog layout with an icon close button.
- The block right-click menu no longer lists Font…; Format > Font… and Ctrl+D still open it.
- In the Format menu, Paragraph uses the A access key and Picture uses P.

### Fixed

- Dialogs close with Escape and keep focus inside until closed.
- Table grid lines, cell selection, table menus, and row and column commands work on the selected cells.
- Documents that mix tables, drawings, and diagrams save and export: new diagrams start with valid source, drawing sizes are rounded, save errors name the problem, drawings appear in print and Word export, Word table borders are thin, and File > Export opens the export dialog.
- Arrow keys move the caret past table, drawing, and diagram blocks, the start page no longer takes focus on launch, and drawing pad ink draws at full opacity.

## [0.1.87.0] - 2026-11-29

### Added

- Draw on image uses the drawing pad toolbar (pen, highlighter, line, eraser) on a picture. Strokes stay with the image through resize and rotate, can be hidden or cleared, and are burned into PDF, Word, and Markdown exports.
- Help > Keyboard shortcuts opens a shortcuts reference on the shared dialog frame.
- Block handle controls can be reached from the keyboard.
- Word export writes equations as editable Office Math, with fixes for sums and matrices.

### Changed

- Table cells use a lighter grid border, and subtle borders have more contrast.
- Dialogs trap focus and close with Escape through one shared modal frame. Page setup shows Cancel before OK.
- Pagination remeasures from the first changed block instead of the whole document.
- Status bar word and character counts include table cell text.
- The slash hint shows only when the document is a single empty paragraph.
- Document messages over IPC have size caps, each window gets its own style nonce in the Content Security Policy, and the print window uses the hardened window options.

### Fixed

- Small accessibility audit items, including table header cells, find bar labels, and the page area.
- A selected image shows one thin outline in the text colour instead of orange rings.
- The grip tooltip stays in the margin, away from text.
- The installed app ships the Word export and formula libraries its main process loads, so it starts instead of showing a missing module error.

## [0.1.86.0] - 2026-11-28

### Added

- PDF export and File > Print use paginated Pages layout with headers, footers, tables, and prepared image assets through a Chromium print view.
- Format > Paragraph opens a compact Word-style dialog: alignment, left/right/special indents, spacing (including At least, Exactly, and Multiple with an At value), optional collapsed spacing between same-style paragraphs, and a live multi-line preview. Set as default stores the full paragraph default on the document. Apply to the whole document or to selected paragraph blocks.
- Documents store an optional `defaultLineSpacing` (like the Normal style). Paragraph blocks inherit it unless they set their own line spacing.
- Word export builds a .docx with the docx library, mapping document blocks through `src/main/export/word/` and honoring Letter page size, document margins, equation PNG fallbacks, image alt text, and XML-safe text (OBL-68).
- Format > Font… (Ctrl+D) opens one dialog for font family, style, size, colors, underline, and effects, with a live preview. It works on the selection or on the next characters you type when nothing is selected.
- The block right-click menu groups clipboard, Font… / Paragraph…, and a Block submenu. The grip menu keeps its full flat list.
- Signature block: draw, type, or pick an image, with saved signatures that stay with the file.

### Changed

- Dialogs use the Gutter Ledger style: one shared set of dialog classes, narrower widths, and Cancel before the primary button.

### Fixed

- New blocks inherit the document line spacing, so MLA papers stay double spaced and block hover bands match when spacing matches (OBL-228, OBL-225).

## [0.1.85.0] - 2026-11-28

### Added

- Insert > Drawing and /drawing add a drawing pad block with an icon toolbar (pen, highlighter, line, eraser, colour and width popovers, undo, redo, clear), height resize, and vector strokes in the `.obk` file.
- On screen in dark mode, palette inks map to lighter readable variants; export and print keep the stored document colours.

## [0.1.83.0] - 2026-11-28

### Added

- Date and time inline items: Insert > Date and time, the slash /Date entry, and a calendar-and-clock dialog to set or edit the stored value.
- Each item keeps a fixed `YYYY-MM-DDTHH:MM` value and displays one of the SRS date formats (Windows short date by default).
- Context menu commands edit the value, change format, convert to text, or remove the chip.

## [0.1.82.0] - 2026-11-28

### Added

- Reduced motion pass (NFR-20): `data-reduced-motion`, duration tokens at 0 ms, and scroll-behavior when Windows animation effects are off.

## [0.1.81.0] - 2026-11-28

### Added

- Column rows (Insert and /column): two to four side-by-side columns with nested blocks, resizable gutters, drag to form or fill a row, and page-aware layout in Pages view. Saves in `.obk` as structured `columns` blocks.

## [0.1.80.0] - 2026-11-28

### Added

- Double-clicking or choosing Open with on an `.obk` file in File Explorer opens it in Obelisk; a second file opens as a new tab in the same window when the app is already running.
- The MSIX package registers the `.obk` file type. Command-line launches ignore non-`.obk` arguments and open at most twenty files per launch.

## [0.1.77.0] - 2026-11-28

### Added

- Selected images show accent corner handles and an overlay toolbar to rotate, flip, reset size, and open alt text.
- Format > Picture and the image context menu store alt text on the image block and expose it on the `<img>` element.
- Image width, rotation, and flip settings round-trip through `.obk` save and open.

## [0.1.63.0] - 2026-11-28

### Added

- Restore tabs on launch keeps open `.obk` paths in `session.json` and reopens them through the usual file checks after a restart.
- The session updates on tab changes and on exit, with debounced atomic writes. A missing file is named in one message; a damaged `session.json` is left on disk and defaults are used.

## [0.1.62.0] - 2026-11-28

### Added

- Markdown export maps document blocks to GitHub Flavored Markdown per the SRS export reference, writes images beside the `.md` file under a matching `_images` folder with relative links, keeps animated GIFs as GIFs, and escapes hostile text in body, alt, and link text.
- Export assets accept original image bytes for Markdown and Word; the export service writes companion image files before the `.md` atomically and mentions an existing images folder in the replace prompt.

## [0.1.61.0] - 2026-11-28

### Fixed

- The menu bar closes on an outside press in the capture phase, so a click in the document or elsewhere dismisses an open menu even when the editor stops the event.
- Escape from a top-level open menu closes it and returns focus in one press, matching Word.

## [0.1.60.0] - 2026-11-28

### Fixed

- The About tab scrolls with the main page scrollbar at the window edge instead of an inset column scrollbar.
- The Export dialog presents formats as a selectable list with descriptions, with Export and Cancel actions in a footer row aligned to other dialogs and theme tokens.

## [0.1.59.0] - 2026-11-28

### Fixed

- Table blocks draw cell borders with `--color-border-strong` in light, dark, and high-contrast themes; the default header row uses plain cell styling so users format it themselves.
- Default inserted tables use percentage column widths so they fit the text column without a horizontal scrollbar.
- Table block hover shows the same inset hover band as text blocks, including in dark theme.
- Hovering a table block shows the gutter handle and the same hover band as other blocks by resolving the block root DOM for atom blocks.
- The “Press / to insert blocks” hint on empty blocks lines up with the caret using an inline widget at the text position.

## [0.1.58.0] - 2026-11-28

### Fixed

- In Pages view, clicking blank space below a block (for example under the MLA Title) no longer jumps the caret across a page break onto the next page.

## [0.1.56.0] - 2026-11-28

### Added

- Insert > Image and /image open an image file through `image:pick`, check PNG, JPEG, GIF, and WebP headers, and insert a structured image block in the editor.
- Clipboard image paste keeps the image block and stores bytes in a per-tab asset map keyed by SHA-256. Save passes those bytes through `file:save` and `file:saveAs`; open returns them with the document.
- Animated GIF and WebP play in the editor and show the first frame when Windows animation effects are off.

## [0.1.55.0] - 2026-11-28

### Added

- Insert > Equation and `/equation` insert a display math block with LaTeX source and a live KaTeX preview (FR-53 to FR-55).
- KaTeX 0.19.1 ships with trust off, size limits, strict mode, and fresh macros on each render (NFR-06).

## [0.1.54.0] - 2026-11-28

### Added

- Cut, copy, and paste for selected blocks, including between tabs. Copied blocks get new IDs on paste. The clipboard carries rich HTML for Word, plain text for Notepad, and an Obelisk blocks payload for another tab.

## [0.1.53.0] - 2026-11-28

### Added

- View > Narrow, Medium, and Wide set the Pageless body column width. The choice is stored in the document file, stays when I switch to Pages and back, and does not follow page margin changes.

## [0.1.52.0] - 2026-11-27

### Added

- Help > About Obelisk opens an About tab with the app version, the open-source notices from the SRS license reference, and bundled font licenses.
- OFL LibreOffice Latin fonts plus Dancing Script ship under `assets/fonts/` with license files; `scripts/check-licenses` runs before tests.
- Third-party notices live under `resources/licenses/` and copy into the renderer build for the About page.

## [0.1.51.0] - 2026-11-27

### Added

- Export service with a format registry and placeholder PDF, Word, and Markdown writers, reached through `export:run` with validation and safe output path handling.
- File > Export and the Export dialog (Ctrl+Shift+E) pick a format; exporting does not change the open `.obk` file, and canceling a replace prompt leaves the existing export file unchanged.

## [0.1.50.0] - 2026-11-27

### Added

- Tools > Settings opens a real preferences tab: theme, spelling, default font and size, restore tabs on launch, and show page edges in Pages view.
- App data keeps `preferences.json` with validation, defaults, migration from the old `settings.json`, and atomic writes. Corrupt values fall back without deleting the file.

## [0.1.49.0] - 2026-11-27

### Added

- Insert > Table and /table insert a 3×4 table with a header row. Cells hold text or formulas, show computed values, and Tab moves across the grid.
- Table context menu and structure commands add or delete rows and columns, sort by the active column while the header row stays put, and toggle the bold header row.

## [0.1.48.0] - 2026-11-27

### Added

- File > New from template > MLA creates a letter-size document with 1 in margins, Liberation Serif 12 pt, double spacing with no extra space before or after, a right-aligned header with last name and page number, heading placeholders, a centered title, a body paragraph with a 0.5 in first-line indent, and a Works Cited page with a centered title and hanging indent.

## [0.1.47.5] - 2026-11-26

### Fixed

- Keyboard navigation in the slash menu keeps the highlighted row in view, including wrap-around and filter changes. Moving the pointer over options no longer jumps the list.

## [0.1.47.4] - 2026-11-26

### Changed

- Light theme: the canvas behind pages is slightly darker (`#D9DBE0`), page sheets keep a stronger shadow, and Pageless uses its own surface so the active tab still meets the edit area with no seam. Control borders and scrollbar thumbs are a touch darker on that canvas so they still read at 3:1.

## [0.1.47.3] - 2026-11-26

### Changed

- The menu bar and the status bar share one hairline, and it runs the full width of the window.
- In Pageless, the active tab uses the page color and still meets the page with no line under it.
- Scrollbars are a slim round thumb with no arrows. The track matches the surface behind it.

## [0.1.47.2] - 2026-11-25

### Fixed

- The active tab meets the page. No band, border, or rounded bottom shows under the tab strip.

## [0.1.47.1] - 2026-11-25

### Fixed

- Opening or closing a header or footer no longer moves the band, the dashed box, or the body.
- The active tab ends at the bottom of the tab strip in Pages and Pageless.

### Changed

- The menu bar order is File, Edit, Insert, Format, Tools, View, Help.

## [0.1.47.0] - 2026-11-25

### Changed

- Header and footer tools float in a bubble above the band. The page padding stays the same.
- Page setup puts Paper on one row, shows "0.25 to 3 in", uses a one-line preview caption, and places OK and Cancel at the bottom right.

## [0.1.46.1] - 2026-11-25

### Fixed

- In Pages, the body text shows on the sheet. A double-click selects only the word in the body, the header, and the footer, without the space after it. Escape from a header or footer puts the caret in that page's body and does not show the page focus ring.
- Pages or Pageless is remembered and already applied on the first paint after a restart.
- Format > Page setup is unavailable in Pageless and available again in Pages.

## [0.1.46.0] - 2026-11-25

### Added

- Format > Header and footer, or a click on the header or footer, edits one paragraph that shows on every page. Page number and Page count insert a field, and each page shows its own number. Pageless hides the header and footer.

## [0.1.45.0] - 2026-11-25

### Added

- Format > Page setup sets the page to Letter, portrait or landscape, and Normal, Narrow, Wide, or custom margins. Each margin stays between 0.25 and 3 inches. OK updates the pages and keeps the setup in the file. Cancel leaves the document as it was.

## [0.1.44.0] - 2026-11-25

### Added

- A table cell that starts with = is a formula. =B2+B3*2, =(B2-B3)/2, =B2^2, and =[B2+B3]**2 follow the table math reference. A formula that cannot be computed shows #DIV/0!, #REF!, or #CYCLE!. One that does not parse stays as text with an underline. Inserting or deleting a row or column rewrites the references.

## [0.1.43.0] - 2026-11-25

### Added

- The status bar zoom is a menu of 200%, 150%, 125%, 100%, 75%, and 50%. Ctrl+plus, Ctrl+minus, Ctrl+wheel, and View > Zoom in or Zoom out move one preset and stop at the ends. Ctrl+0 and View > Zoom to 100% return to 100%. The choice is kept for the whole app, and the window opens at that zoom.

## [0.1.42.1] - 2026-11-25

### Fixed

- Double-clicking a word selects only that word, without first showing the space after it.
- After a triple-click, dragging extends the selection by whole lines. A press and drag still selects by character.
- Ctrl+Enter and Insert > Page break split the block at the caret and put the break between the two halves, with the caret at the start of the second half on the next page. At the end of a block the break comes after it and the caret goes into a new empty block. A selection is replaced and then split, and undo puts the text back in one step.

## [0.1.42.0] - 2026-11-24

### Added

- Pages view shows my document as separate Letter pages, 8.5 by 11 inches, with 1 inch margins and a gap between the pages. Text flows from one page to the next, and a line is never cut off by the edge of a page. Ctrl+Enter or Insert > Page break starts the text after the break at the top of the next page.
- View > Pageless shows the same text in one column with no page edges. A page break there is a dashed row that reads Page break. Switching views keeps the caret and marks the tab unsaved, and the file opens again in the view I saved.
- The status bar reads Page X of Y for the page the caret is on, in Pages and in Pageless, and the view name reads Pages or Pageless.

## [0.1.41.7] - 2026-11-24

### Fixed

- Double-clicking a word selects only that word, not the space after it. The same holds at the end of a line and next to a comma or a period. Triple-click and dragging a selection are unchanged, and a double-click still selects the word while a menu is open.

## [0.1.41.6] - 2026-11-23

### Fixed

- Paste from the block menu inserts the copied blocks directly under that block and leaves the block I pasted onto as it was. The caret is in the pasted block.
- The text right-click menu has Paste as plain text under Paste, with the same shortcut as the Edit menu, Ctrl+Shift+V.
- A click outside an open menu still reaches the text, so a double-click selects the word on the first try.
- A menu opened near the bottom of the window stays where it opened. Hovering an item or opening a submenu does not slide it out from under the pointer.
- An open menu closes when I minimize the window, switch to another app, or resize or maximize the window.

## [0.1.41.5] - 2026-11-23

### Fixed

- Paste in the right-click menu, the Edit menu, and the block menu reads the clipboard and inserts it the same way Ctrl+V does. Paste as plain text keeps the words without formatting.
- Cut and Copy stay enabled when text is selected, including when I right-click right after a drag or a double-click, or open the Edit menu right after Shift+arrow.

## [0.1.41.4] - 2026-11-23

### Fixed

- Cut and Copy in the right-click menu and the Edit menu are enabled whenever text is selected, including after I right-click inside the selection. Copy puts the selected text on the clipboard, and Cut does the same and leaves the caret where the text was. With nothing selected, they stay disabled. Cut and Copy in the block menu do the same for that block.

## [0.1.41.3] - 2026-11-23

### Changed

- Open in the link bubble, a click on its address, Ctrl+click, and Open link in the right-click menu open the link right away in my browser or mail app, the way Word and Google Docs do. There is no Open link question anymore. Only http, https, and mailto links can be saved or opened, and anything else is still refused.

### Fixed

- Right-clicking selected text keeps the selection, so Link… fills in the Text field with what I selected, and OK turns exactly that text into the link, even part of a word. If I change the Text field, the new text replaces the selection as the link.
- Esc in the find bubble closes it and puts me back in the text with my selection, without a focus ring around the page.

## [0.1.41.2] - 2026-11-23

### Changed

- Clicking a link shows a small bubble under it with the address and Open, Edit and Remove, like Google Docs, instead of asking to open it right away. Clicking the address or Open asks before opening, with the full address and Cancel as the default. Edit opens the Link dialog for that link, and Remove keeps the text without the link. Ctrl+click still goes straight to the Open link question.
- Alt+Enter with the caret on a link opens the bubble with focus on Open. Tab, Shift+Tab and the arrow keys move between the address, Open, Edit and Remove, and Esc closes it and puts the caret back in the text. Pointing at the address or giving it focus shows the full address.

### Fixed

- A click outside the slash menu closes it, on the text, the page margin, the menu bar, or the status bar.
- The + button opens the slash menu without typing a / into the new block. Typing filters the menu, and Esc or Backspace with nothing typed closes it.
- The + button and grip stay on their block while the slash menu opened from + or a right-click menu on the block's text is open.

## [0.1.41.1] - 2026-11-23

### Added

- Clicking a link, or Ctrl+clicking it, shows the Open link question with the full address, and Cancel is still the default. Clicking with Shift or Alt, double-clicking, and dragging across a link select text as before, and the keyboard and Edit link work as before.
- The slash menu has a Link item after Date. It removes what I typed and opens the same Link dialog as Ctrl+K.

### Fixed

- A click anywhere outside the block menu closes it, on the text, the page margin, the menu bar, or the status bar, even when a right-click menu was open over it. Clicking the grip again also closes it.
- The + button and grip stay on their block, in the active look, while the block menu or the block's right-click menu is open. Esc closes the block menu and puts the caret back in the block's text.
- Pasting code from an editor into a paragraph keeps each line as its own paragraph and keeps tabs and indentation, the same as Ctrl+Shift+V. Pasting into a code block keeps the text exactly.
- Pasting a web page keeps its headings, including side headings marked only for screen readers, and its lists. Hidden parts of the page, empty list items, and empty blocks are dropped, and runs of empty paragraphs become one.
- The Text and Address fields in the Link dialog show the same accent border as the other text fields when they have focus, not a thick white ring, and the dialog buttons show the standard focus ring.

## [0.1.41.0] - 2026-11-23

### Added

- Hovering a block shows a + button and a grip in the left margin, and the text does not move. The + button adds a paragraph below with the slash menu open. Dragging the grip moves the block and shows a line where it will drop. Clicking the grip opens the block menu with a search box and the block type at the top.
- An empty paragraph shows the hint Press / to insert blocks.
- The gutter buttons show the hover accent for the mouse and the focus ring for the keyboard, never both, in Light and Dark.

## [0.1.40.0] - 2026-11-23

### Added

- Paste and Ctrl+V clean what I paste from a web page or another app. Headings, paragraphs, lists, quotes, code, and bold, italic, underline, and strikethrough are kept. A table pastes as one line per row with tabs between cells. Scripts, styles, frames, event handlers, fonts, and colors are dropped, and images are never downloaded from the web. An http, https, or mailto link stays a link, and any other link keeps its words without the address.
- Edit > Paste as plain text and Ctrl+Shift+V paste the words and lines without formatting. Pasting into a code block keeps the text as it is, tabs included.

## [0.1.39.0] - 2026-11-23

### Added

- I can add a link with Ctrl+K or Insert > Link. The dialog takes the text and an http, https, or mailto address up to 2,048 characters, and it refuses javascript:, file:, and network paths such as `\\server` with a message. Right-clicking a link offers Open link, Edit link, and Remove link. Open link shows the full address and asks before it opens the default browser or mail app, and Cancel is the default. Clicking a link does not open it. A file whose link address is not allowed does not open.

## [0.1.38.4] - 2026-11-21

### Fixed

- Undo and redo underline a restored misspelling while the caret is still on that word. A spelling suggestion and a paste do the same.
- The English dictionary is included once in the package.
- The words ok and okay are not marked as misspelled.

## [0.1.38.3] - 2026-11-21

### Fixed

- Spelling underlines are now drawn by the app from a bundled English dictionary. Misspelled words stay underlined after a suggestion, undo, redo, paste, Enter, or Shift+Enter, including words already in an opened document. The word being typed is checked when the word ends. Code, inline code, URLs, and words with digits are not checked. Add to dictionary saves the word for this app.
- Choosing a spelling suggestion leaves the caret at the end of the new word.

## [0.1.38.2] - 2026-11-20

### Fixed

- A right-click on a misspelled word waits for the spell checker, then lists up to five suggestions and Add to dictionary. The menu no longer covers the word before the suggestions arrive.
- Tools > Spell check hides or shows the underlines. The checker stays on, so turning it back on shows the underlines that are already there.

## [0.1.38.1] - 2026-11-20

### Fixed

- Right-clicking a misspelled word lists up to five suggestions and Add to dictionary at the top of the text menu. If the spell checker has no suggestion, the menu shows No suggestions and Add to dictionary.
- Turning Tools > Spell check back on underlines the words already on the page.

## [0.1.38.0] - 2026-11-20

### Added

- Spell check underlines misspelled words using a bundled en-US dictionary. A right-click on a misspelled word lists suggestions at the top of the text menu, and Add to dictionary stores the word. Choosing a suggestion replaces that word, and Ctrl+Z restores it. Tools > Spell check turns it on or off and remembers the choice. Code blocks and inline code are not checked. Nothing is downloaded.

## [0.1.37.10] - 2026-11-20

### Fixed

- Backspace at the start of an indented paragraph removes one indent step and leaves the caret there. A first-line indent goes first, then each left indent step. The paragraph joins with the one above only after the indent is gone. Backspace in the middle of a paragraph, or with a selection, is unchanged. Undo puts the indent back in one step.

## [0.1.37.9] - 2026-11-20

### Fixed

- Enter keeps a first-line indent from Tab as a first-line indent on the next paragraph. It does not turn that indent into a left indent, and a paragraph with no indent does not gain one. A left indent set on purpose is kept.
- The first Tab at the start of a paragraph indents only the first line, by half an inch, and wrapped lines stay at the left margin. Another Tab at the start, and Increase indent or Decrease indent, move the whole paragraph by half an inch. Shift+Tab removes a left indent step before it removes the first-line indent.

## [0.1.37.8] - 2026-11-20

### Fixed

- The smallest-window check reads the document region, which is the part that scrolls. The page area around it stays still. At 640 by 400 the page still scrolls sideways, and scrolling reaches its edges.

## [0.1.37.7] - 2026-11-20

### Fixed

- Highlighted text stays readable in the dark theme. The highlight color is the same in either theme. Text that uses the theme color is drawn dark on a light highlight such as yellow, and an explicit text color stays as it is. The light theme looks the same.
- The page focus ring no longer appears after Open or Save, from the keyboard or the menu, whether or not a dialog was shown. It still appears for F6, Shift+F6, Tab, and Escape when those keys move focus back to the page. Save leaves the caret and selection where they were.
- Tab and Shift+Tab, and Increase indent and Decrease indent, move a paragraph by half an inch each step. A file that already uses a quarter-inch indent still opens the same way. In a code block, Tab inserts a tab at the caret, or at the start of each selected line, and Shift+Tab removes one leading tab or up to four leading spaces. Tabs display four spaces wide, and copy and paste keep the tab characters.

## [0.1.37.6] - 2026-11-20

### Fixed

- The find bubble sits the same distance from the visible scrollbar as it does from the top of the page.

## [0.1.37.5] - 2026-11-20

### Fixed

- A find highlight fills its own line's text. Single spacing touches the next line, wider spacing leaves the extra leading blank, and tighter spacing does not overlap. Underlines and descenders stay covered.
- The find bubble sits the same distance from the scrollbar as it does from the top of the page.

## [0.1.37.4] - 2026-11-20

### Fixed

- Find highlights sit inside the line, so the same word on the next line no longer touches the highlight above it.
- In the light theme, other matches are a light yellow and the current match is a slightly stronger yellow. Both keep dark text. The dark theme is unchanged.
- The space to the left of the find bubble matches the space to the right of it.

## [0.1.37.3] - 2026-11-20

### Fixed

- Find highlights stay inside their own line, so matches on the lines above and below no longer overlap.
- The space around the find bubble is the same on every side, including beside the chevron and the Close button.

## [0.1.37.2] - 2026-11-20

### Fixed

- The find bubble stays at the top right of the page while I scroll the document, and it stays clear of the scrollbar.
- Ctrl+F and Ctrl+H move into the Find field and select its text when the bubble is already open. Ctrl+H also shows Replace.
- Escape in the document closes find and clears the highlights without moving the cursor. An open menu, slash menu, context menu, or dialog takes that Escape instead.
- Matches are easier to see, and the current match is dark text on a stronger yellow.
- The bubble padding is 6px on every side.

## [0.1.37.1] - 2026-11-20

### Changed

- Find and replace floats in a bubble at the top right of the page, just under the tabs. Opening it leaves the page where it is.

### Fixed

- Enter in the Replace field replaces the current match and moves to the next one.
- A focused Find or Replace field shows a thin accent border. Buttons I reach from the keyboard still show the focus ring.
- The buttons sit next to the fields, and the bubble no longer covers the tab strip.

## [0.1.37.0] - 2026-11-20

### Added

- I can find and replace text in one bar with Match case and Whole word. Every match is highlighted with a count like “2 of 5”, and Replace all is one undo step. ([#208](https://github.com/fillicianoplong/obelisk/pull/208))

## [0.1.36.4] - 2026-11-18

### Fixed

- Right-clicking empty sheet space no longer whites out the renderer: gutter opens the block menu only after the context-menu selection is marked as pointer input (so EditorCore does not drop it), menu enabled checks no longer build delete/move transactions during a dry run, and the shell shows a logged error boundary if React still throws while composing the menu.
- Block hover and the handle appear only over a block’s content box (not the sheet margin, gap above a block, or trailing empty space), while the handle stays reachable from the block.

## [0.1.36.3] - 2026-11-18

### Fixed

- Right-click on sheet gutters, padding, and empty page space no longer crashes the renderer when ProseMirror returns a non-text caret position.
- The block context menu closes on an outside pointer or mouse press anywhere in the window.
- After any context menu closes, including outside click then Escape, the caret returns to the block without a keyboard focus ring on the page.

## [0.1.36.2] - 2026-11-17

### Fixed

- Right-clicking empty space below the last block no longer crashes the renderer; the menu targets the nearest block and trailing sheet space highlights that block on hover.
- The slash menu panel shrinks when filtering instead of leaving empty rows.
- The block context menu closes on an outside click, like the slash menu.
- Escape on the block context menu returns the caret to the block without a keyboard focus ring on the page.

## [0.1.36.1] - 2026-11-17

### Fixed

- Context-menu flyouts sit beside the parent menu with a gap and flip left when there is not enough room.
- Block-target vs text-target context menus follow the Context menus reference on every block type, including the block handle, the gutter, and Esc-then-Shift+F10 for block selection.
- The slash menu filters as I type, accepts Enter, Tab, and click, closes on Escape or an outside click, and turns the current line into the chosen block in place (including exact `/command` plus Space or Enter).

## [0.1.36.0] - 2026-11-15

### Added

- Right-click, Shift+F10, and the Menu key open the same context menu on the block or text I point at. Each menu follows the Context menus reference and reuses the menu bar’s command wiring; items without handlers stay visible but disabled.

## [0.1.35.0] - 2026-11-14

### Added

- The menu bar lists every item from the Menus reference. Items wire to existing commands where those exist; the rest stay visible but disabled until their handlers land. Enabled state follows selection, undo history, and the active tab. ([#160](https://github.com/fillicianoplong/obelisk/pull/160))

## [0.1.34.0] - 2026-11-14

### Added

- Each document tab keeps up to 100 undo and redo steps through Save until I close the tab; a reopened tab starts with an empty history stack. ([#159](https://github.com/fillicianoplong/obelisk/pull/159))

## [0.1.33.0] - 2026-11-12

### Added

- Typed shortcuts from the Keyboard reference turn into the listed blocks and inline marks as I type, and Ctrl+Z right after a shortcut brings the typed characters back. Editor keys from the reference run from the keymap, including Ctrl+Enter for a page break. List Enter and Backspace exit empty items, Shift+Enter adds a soft line break inside text blocks, the hover block handle is a gutter bar with layout-neutral highlights, and neighboring list blocks sit closer together. ([#158](https://github.com/fillicianoplong/obelisk/pull/158))

## [0.1.32.0] - 2026-11-12

### Added

- I can open the slash menu by typing `/` on an empty line. It lists the Slash menu reference items in order, and I can move through them with the arrow keys or close it with Esc, Backspace, or a click outside while the editor keeps focus. ([#157](https://github.com/fillicianoplong/obelisk/pull/157))

## [0.1.31.0] - 2026-11-02

### Added

- I can move selected blocks with Alt+Shift+Up and Alt+Shift+Down or by dragging a block handle, and duplicate them with Ctrl+D. Copies get new block IDs and stay selected; each action is one undo step. ([#156](https://github.com/fillicianoplong/obelisk/pull/156))

## [0.1.30.0] - 2026-10-31

### Added

- A block handle appears beside the block under the pointer or the caret. I can select a block from its handle or with Esc, and Shift+click another handle to select the range between them. ([#152](https://github.com/fillicianoplong/obelisk/pull/152))

## [0.1.29.0] - 2026-10-30

### Added

- Alignment, line spacing, space before and after, and left, first-line, and hanging indents apply to paragraphs, move in quarter-inch steps, and round-trip through save and reopen. Tab at the start of a paragraph's first line sets a half-inch first-line indent; Tab elsewhere and Format > Increase indent step the left indent. Enter keeps paragraph format and active character marks on the new line. ([#149](https://github.com/fillicianoplong/obelisk/pull/149))

### Fixed

- Text color and highlight display again under the app's content security policy: dynamic color rules match lowercase `data-*` values on marked spans.
- Enter no longer drops formatting: the paragraph keymap runs before the default split block handler.
- Double-clicking an `.obk` file or choosing Open with Obelisk opens that file in a tab, including when Obelisk is already running.
- Font sizes and other non-color character formatting from 0.1.28.0 continue to use data attributes and generated CSS under the same policy.

## [0.1.28.0] - 2026-10-30

### Added

- Bold, italic, underline, strikethrough, superscript, subscript, inline code, text color, highlight, font, and font size apply to selected text, clear with Clear formatting, and round-trip through save and reopen. Word and character counts include every text block.

## [0.1.27.0] - 2026-10-30

### Added

- Every text block in the Block types reference can be inserted in a tab, edited, saved, and reopened with block order and IDs preserved. Paragraph, heading, bulleted list, numbered list, checklist, quote, code block, horizontal line, and page break are included. ([#147](https://github.com/fillicianoplong/obelisk/pull/147))

## [0.1.26.0] - 2026-10-30

### Added

- A saved document autosaves within 30 seconds of the last edit. A never-saved tab writes nothing until you save it. When another program changes the file, autosave skips the write and shows the same Overwrite, Save as…, or Cancel choice as Save. After Cancel, the status bar shows Autosave paused until the next successful save. ([#144](https://github.com/fillicianoplong/obelisk/pull/144))

## [0.1.25.0] - 2026-10-30

### Added

- A changed tab shows an unsaved dot and an accessible name that ends with Unsaved changes. Ctrl+W, the close button, and File > Close tab ask to save, discard, or cancel before a changed tab closes. File > Exit and closing the window ask the same way. Cancel leaves every tab as it was. Save on a never-saved tab opens Save as; canceling that dialog leaves the tab open. ([#143](https://github.com/fillicianoplong/obelisk/pull/143))

## [0.1.24.1] - 2026-10-28

### Fixed

- Saving in the installed app failed because the package did not include the zip libraries. The package now includes yauzl, yazl, and their dependencies. The installed app opens a valid file, saves, and reopens the same text. ([#142](https://github.com/fillicianoplong/obelisk/pull/142))

## [0.1.24.0] - 2026-10-28

### Added

- File > Save writes the open document. The first Save, and File > Save as, ask for a folder and a name. Save as leaves the previous file unchanged. If the file changed on disk, Save asks before it writes. A save that does not finish within 5 seconds shows an error and the tab stays changed. ([#142](https://github.com/fillicianoplong/obelisk/pull/142))

## [0.1.23.0] - 2026-10-28

### Added

- File > Open lists only .obk files. A valid file opens in a new tab. A file that fails a check opens nothing, shows why, and stays unchanged. A handle main did not issue returns PATH_NOT_ALLOWED and touches nothing. ([#141](https://github.com/fillicianoplong/obelisk/pull/141))

## [0.1.22.0] - 2026-10-28

### Added

- An .obk file is written with yazl and a fixed modified time, so the same document encodes to the same bytes. A newer formatVersion is refused and the message says to update from the Microsoft Store. Format 1 has no older version to convert. ([#140](https://github.com/fillicianoplong/obelisk/pull/140))

## [0.1.21.0] - 2026-10-28

### Added

- Images are checked after the schema, before any pixel is decoded. A type that does not match the first bytes, a header over 8000 by 8000, an SVG, a GIF over 1,000 frames, a WebP over 250 million pixels, a frame outside the image, and an entry missing from the manifest or with the wrong hash are refused. The file is left unchanged. ([#139](https://github.com/fillicianoplong/obelisk/pull/139))

## [0.1.20.0] - 2026-10-28

### Added

- document.json is checked after the archive checks. Duplicate keys, NaN, Infinity, and unpaired surrogates are refused, and so are an unknown field, a wrong type, a value out of range, a repeated block id, more than 20,000 blocks, a table over 200 by 26, and columns inside columns. The file is left unchanged. ([#138](https://github.com/fillicianoplong/obelisk/pull/138))

## [0.1.19.0] - 2026-10-27

### Added

- A bad .obk is refused before it is read. The check stops a file over 200 MB or 2,000 entries before reading entries, stops an entry at its inflate cap, and refuses unsafe names, encryption, unknown compression, multi-disk archives, names that differ only by case, repeated names, disagreeing headers, folders, links, nested archives, and a missing document.json. The file is left unchanged. ([#137](https://github.com/fillicianoplong/obelisk/pull/137))

## [0.1.18.0] - 2026-10-27

### Added

- A save writes a temp file beside the target and renames it into place, so a crash leaves the old file or the complete new one. A locked rename is tried 3 times, a save that stalls for 5 seconds does not change the file, and leftover temp files older than 10 minutes are removed. ([#134](https://github.com/fillicianoplong/obelisk/pull/134))

## [0.1.17.0] - 2026-10-27

### Added

- Format 1 documents share one schema. A valid document passes. An unknown field, a wrong type, or an out-of-range value fails, and the view, Pages or Pageless, is required. ([#135](https://github.com/fillicianoplong/obelisk/pull/135))

## [0.1.16.3] - 2026-10-26

### Fixed

- Escape back to the page draws the focus ring when the page already had focus, including in a contrast theme. ([#114](https://github.com/fillicianoplong/obelisk/pull/114))
- Escape from the menu bar, the tabs, or the status bar returns to the page, restores the caret and selection, and draws the focus ring. An open menu still closes one level first. ([#114](https://github.com/fillicianoplong/obelisk/pull/114))

## [0.1.16.1] - 2026-10-26

### Added

- The window stops at 640 by 400. At that size the tabs shrink and scroll, the page scrolls sideways from its left edge, and the status bar keeps the counts, the save state, and the zoom. ([#111](https://github.com/fillicianoplong/obelisk/pull/111))
- A scale check captures a 1280 by 800 window at 100%, 125%, 150%, 175%, and 200%, and the minimum size, in Light and Dark. It fails if text or a control is clipped or overlapping, and CI keeps the screenshots. ([#111](https://github.com/fillicianoplong/obelisk/pull/111))
- The token contrast check runs with the tests. Every text and control color pair passes in Light and Dark. ([#111](https://github.com/fillicianoplong/obelisk/pull/111))

### Fixed

- Shrinking the window keeps the active tab on screen. ([#111](https://github.com/fillicianoplong/obelisk/pull/111))
- The mouse wheel scrolls the tab row sideways when the tabs overflow. A sideways swipe does too. ([#111](https://github.com/fillicianoplong/obelisk/pull/111))

## [0.1.15.0] - 2026-10-26

### Added

- A new document opens as a Letter page, 8.5 by 11 inches, with 1 inch margins, centered on the canvas. ([#110](https://github.com/fillicianoplong/obelisk/pull/110))
- An empty header area sits half an inch from the top of the page. ([#110](https://github.com/fillicianoplong/obelisk/pull/110))
- Page text uses Liberation Serif at 12 pt, bundled with the app. ([#110](https://github.com/fillicianoplong/obelisk/pull/110))

### Changed

- A window narrower than the page scrolls the canvas sideways, starting at the page's left edge. The page keeps its width. ([#110](https://github.com/fillicianoplong/obelisk/pull/110))

## [0.1.14.0] - 2026-10-26

### Added

- F6 and Shift+F6 move between the menu bar, the tabs, the page, and the status bar, and then wrap. ([#109](https://github.com/fillicianoplong/obelisk/pull/109))
- Each region keeps the last focused control. Coming back to the page restores the caret and the selection. ([#109](https://github.com/fillicianoplong/obelisk/pull/109))
- Arriving in a region reads its name: Menu bar, Tabs, Document, or Status bar. ([#109](https://github.com/fillicianoplong/obelisk/pull/109))

### Changed

- The focus ring is a 2 px outer line and a 1 px inner line, in Light, Dark, and a contrast theme. It stays even on every side, and inset where a neighbour would clip it. ([#109](https://github.com/fillicianoplong/obelisk/pull/109))

## [0.1.13.2] - 2026-10-26

### Added

- Alt or F10 focuses the menu bar and shows the access keys: File (F), Edit (E), View (V), Insert (I), Format (O), Tools (T), and Help (H). ([#108](https://github.com/fillicianoplong/obelisk/pull/108))
- Alt plus a letter opens that menu. Arrow keys, Home, and End move through it, Right opens a submenu, Enter runs the item, and Esc closes one level. ([#108](https://github.com/fillicianoplong/obelisk/pull/108))
- Shortcuts sit on the right of each item and are part of its name. A disabled item stays in the list and is read as unavailable. ([#108](https://github.com/fillicianoplong/obelisk/pull/108))
- Tools > Settings opens a Settings tab. ([#108](https://github.com/fillicianoplong/obelisk/pull/108))

### Fixed

- Pointer hover shows the hover fill and the accent bar on the item under the pointer. It does not show the focus ring, and the previous item returns to rest (0.1.13.0 added the menus; 0.1.13.1 keeps the ring for the keyboard). ([#108](https://github.com/fillicianoplong/obelisk/pull/108))
- The menu focus ring is an even 2 px on every side. While it shows, the accent bar is hidden so the left edge matches the other sides (0.1.13.0 drew the ring; 0.1.13.1 evened it; 0.1.13.2 hides the accent bar). ([#108](https://github.com/fillicianoplong/obelisk/pull/108))

## [0.1.12.3] - 2026-10-26

### Added

- The status bar shows the page, word and character counts, the view, and the zoom. ([#107](https://github.com/fillicianoplong/obelisk/pull/107))
- Each save state has its own icon and text: Saved, Saving…, Unsaved changes, Not saved, and Autosave paused. ([#107](https://github.com/fillicianoplong/obelisk/pull/107))

### Fixed

- Counts and save state follow the active tab. An unchanged tab says Saved. ([#107](https://github.com/fillicianoplong/obelisk/pull/107))
- The new-tab button is a tab shape, 32 px square, and sits 2 px after the last tab. It stays in view when the tabs scroll (0.1.12.0 added the status bar; 0.1.12.1 placed the button; 0.1.12.2 spaced it; 0.1.12.3 gave it the tab shape). ([#107](https://github.com/fillicianoplong/obelisk/pull/107))
- The close button sits 4 px in from the right edge of the tab. ([#107](https://github.com/fillicianoplong/obelisk/pull/107))
- The tab close button and the new-tab button use matching icons: an 8 px close mark and a 10 px new-tab mark, both with a 2 px stroke (0.1.12.1 matched the icons; 0.1.12.3 sized the new-tab mark). ([#107](https://github.com/fillicianoplong/obelisk/pull/107))
- A pull request runs CI once. A push to main still runs it after the merge. ([#107](https://github.com/fillicianoplong/obelisk/pull/107))

## [0.1.11.1] - 2026-10-25

### Added

- A changed tab shows an unsaved mark and a close button. ([#105](https://github.com/fillicianoplong/obelisk/pull/105))
- The keyboard moves between tabs. ([#105](https://github.com/fillicianoplong/obelisk/pull/105))
- Ctrl+W, the close button, and File > Close tab close an unchanged tab. ([#105](https://github.com/fillicianoplong/obelisk/pull/105))
- A changed tab stays open until the save prompt exists. ([#105](https://github.com/fillicianoplong/obelisk/pull/105))

### Fixed

- The close button uses the same hover and pressed fill on an active tab and an inactive tab, including under a contrast theme (0.1.11.0 added the strip; 0.1.11.1 fixed that fill). ([#105](https://github.com/fillicianoplong/obelisk/pull/105))

## [0.1.10.1] - 2026-10-25

### Added

- Light, Dark, and Match Windows, including contrast themes. ([#103](https://github.com/fillicianoplong/obelisk/pull/103))
- The choice is `theme` in `settings.json`, read at startup. ([#103](https://github.com/fillicianoplong/obelisk/pull/103))

### Fixed

- A click in the page leaves the caret as the indicator, and the focus ring is for the keyboard (0.1.10.0 added theme switching; 0.1.10.1 fixed the focus ring). ([#103](https://github.com/fillicianoplong/obelisk/pull/103))

## [0.1.9.2] - 2026-10-25

### Added

- The window shell uses the Slate tokens for color, type, spacing, and motion. ([#102](https://github.com/fillicianoplong/obelisk/pull/102))
- The window has a custom title bar in the same chrome color. ([#102](https://github.com/fillicianoplong/obelisk/pull/102))

### Changed

- The active tab uses the canvas color. ([#102](https://github.com/fillicianoplong/obelisk/pull/102))

### Fixed

- Launch does not flash white. ([#102](https://github.com/fillicianoplong/obelisk/pull/102))
- The caption buttons follow a Windows theme change (0.1.9.0 applied the tokens, 0.1.9.1 added the title bar, and 0.1.9.2 follows a Windows theme change). ([#102](https://github.com/fillicianoplong/obelisk/pull/102))

## [0.1.8.0] - 2026-10-25

### Added

- The app icon is a bold forward slash on a rounded square. ([#101](https://github.com/fillicianoplong/obelisk/pull/101))
- The same icon is used on a light taskbar and a dark taskbar (0.1.1 through 0.1.7 were earlier passes of this icon). ([#101](https://github.com/fillicianoplong/obelisk/pull/101))

## [0.1.0] - 2026-10-23

### Added

- One window opens. ([#82](https://github.com/fillicianoplong/obelisk/pull/82))
- The window is locked to the app protocol and blocks remote content. ([#83](https://github.com/fillicianoplong/obelisk/pull/83))
- Main and the renderer share a typed IPC bridge. ([#84](https://github.com/fillicianoplong/obelisk/pull/84))
- CI runs typecheck, lint, tests, and coverage, and installs the Electron binary once before launch tests. ([#86](https://github.com/fillicianoplong/obelisk/pull/86), [#87](https://github.com/fillicianoplong/obelisk/pull/87))
- The window shell has menus, tabs, a page, and a status bar. ([#88](https://github.com/fillicianoplong/obelisk/pull/88))
- Each tab has a paragraph editor. ([#89](https://github.com/fillicianoplong/obelisk/pull/89))
- A dev MSIX can be sideloaded. ([#90](https://github.com/fillicianoplong/obelisk/pull/90))
