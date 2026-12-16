import type { JsonObject } from '../../shared/ipc/types.js';
import { PageBands, type BandEdit } from './header/PageBands.js';
import { reservedMarginIn } from './header/page-field.js';
import './header/header.css';
import { redo, undo } from 'prosemirror-history';
import type { EditorState, Selection, Transaction } from 'prosemirror-state';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import 'prosemirror-view/style/prosemirror.css';
import './editor.css';
import { DOCUMENT_LABEL } from '../shell/focus/regions.js';
import { bindPageFocus, suppressPageFocusRing } from '../shell/page-focus.js';
import { editorSchema } from './schema.js';
import { runWithSynchronousEditorUpdate } from './flush.js';
import {
  caretInsideBlock,
  duplicateBlockAt,
  insertTextBlock,
  pasteBlockJson,
  setChecklistItemChecked,
} from './block-commands.js';
import type { TextBlockKind } from './schema.js';
import { PROBE_FLOWCHART_WITH_EDGE } from '../blocks/diagram/probe.js';
import { diagramExportPng } from '../shell/export/diagram-png.js';
import { sampleDiagramEdgeStroke } from '../../shared/diagram/mermaid-palette.js';
import type { DiagramRenderTarget } from '../../shared/diagram/render-target.js';
import { editorBlockSnapshot } from './schema/mapping.js';
import { newBlockId } from './block-id.js';
import type { PagelessWidth } from '../../shared/pageless-width.js';
import { pagelessColumnIn } from '../../shared/pageless-width.js';
import { cssInches, cssPixelsAt96Dpi, PAGE_HEADER_OFFSET_IN, PAGE_WIDTH_TOKEN, pageZoomVars } from './layout/page.js';
import type { PageBox, PageMargins } from './layout/paginate.js';
import { pageBoxForPageless, pageBoxFromMargins, scalePageBox } from './layout/paginate.js';
import type { PageLayoutReport, PaginationHost } from './layout/paginate-plugin.js';
import {
  layoutPagination,
  paginationPlugin,
  paginationPluginKey,
  paginationSnapshot,
  takeScrollAnchor,
} from './layout/paginate-plugin.js';
import { posAtCoordsForEditor } from './layout/page-pointer.js';
import { consumeEditorScrollSuppression, noteEditorScrollSuppression } from './selection-scroll.js';
import {
  clearTableBubbleOutsideSuppression,
  paintTableSelectionInDom,
  setTableSelection,
  setTableBubbleOutsideSuppressed,
  tableProgrammaticFocusKey,
} from '../blocks/table/selection.js';
import { syncPortaledBubbles } from '../blocks/bubble/bubble-portal.js';
import { scheduleFrame } from '../blocks/bubble/schedule-frame.js';
import { bindPageOriginScroll } from './layout/page-scroll.js';
import {
  createWordClickSession,
  textblockRangeAt,
  watchSelectionDrag,
} from './select-word.js';
import {
  blockGripSelectionActive,
  blockSelectionIsActive,
  blockHandlePluginKey,
  emptyBlockHandleState,
  selectBlockByIndex,
  selectAllBlocksCommand,
  selectedBlockCount,
  selectedBlockIndices,
  selectedBlockRange,
  holdBlockSelectionForParagraphDialog,
  releaseBlockSelectionForParagraphDialog,
} from './block-handle-plugin.js';
import {
  shouldDropEdgeSelection,
  paragraphCaret,
  paragraphPosition,
} from './state.js';
import {
  applyCharacterMarksCommand,
  formatMenuCommand,
} from './format-commands.js';
import {
  applyFontDialogCommand,
  fontDialogPreviewText,
  fontDialogValueFromState,
  type FontDialogSession,
  type FontDialogValue,
} from './font-dialog.js';
import type { DateChipFormat } from '../../shared/date-time/format.js';
import {
  applyDateTimeChipCommand,
  dateTimeDraftFromState,
  dateTimeFormatDraftFromState,
  type DateTimeDraft,
} from './date-time/commands.js';
import { applyLinkCommand, linkAround, linkDraftFromState, removeLinkCommand } from './link/commands.js';
import { eventTargetsLink, linkClickAction } from './link/open-on-click.js';
import { openLinkBubble } from './link/link-bubble-plugin.js';
import { requestShellCommand } from './editor-command-event.js';
import { editorMenuCommand } from './menu-commands.js';
import { replaceSpellingSuggestion } from './spell-replace.js';
import { applyParagraphDialogCommand, splitParagraphKeepingFormat } from './paragraph-format-commands.js';
import { applyBlockMenuAction } from './block-gutter.js';
import { paragraphSpacingPlugin, paragraphSpacingPluginKey, syncParagraphSpacingDom } from './paragraph-spacing-plugin.js';
import type { ParagraphDialogApply } from './paragraph-format-commands.js';
import {
  documentDefaultLineSpacingAt,
  documentDefaultLineSpacingRule,
  lineSpacingRuleNeedsAt,
} from '../../shared/schema/line-spacing.js';
import type { DocumentMessage } from '../../shared/ipc/types.js';
import { NodeSelection } from 'prosemirror-state';
import { contextMenuEditorPlugin } from '../shell/contextmenu/editor-plugin.js';
import { findCommands } from './find/find-plugin.js';
import { markCloseHistoryGroup } from './history/groups.js';
import { updateEquationLatexCommand } from '../blocks/equation/commands.js';
import '../blocks/image/image.css';
import '../blocks/signature/signature.css';
import { activeImageStore, assetFromRawBytes, setActiveImageTabId } from '../blocks/image/assets.js';
import { applyImageAltCommand, imageAltDraftFromState, insertPastedImageBytes } from '../blocks/image/commands.js';
import {
  insertSignatureAssetCommand,
  replaceSignatureImage,
  signatureBlockIndex,
  updateSignatureBlock,
} from '../blocks/signature/commands.js';
import {
  applyCanvasSignatureAssetCommand,
  canvasBlockIndexForInsert,
} from '../blocks/canvas/commands.js';
import { parseSignaturePayload } from '../blocks/signature/document.js';
import { structuredNodeViews } from '../blocks/image/view.js';
import { InlineFormulaView } from '../blocks/equation/inline-view.js';
import { codeBlockNodeView } from '../blocks/code/view.js';
import type { TabViewScroll } from '../shell/tabs/view-scroll.js';

interface EditorCoreProps {
  tabId: string;
  state: EditorState;
  viewMode: 'pages' | 'pageless';
  pagelessWidth?: PagelessWidth;
  orientation?: 'portrait' | 'landscape';
  margins: PageMargins;
  header?: JsonObject;
  footer?: JsonObject;
  bandEdit?: BandEdit | null;
  bandSelection?: BandEdit | null;
  zoom?: number;
  onChange: (tabId: string, state: EditorState) => void;
  onPageLabel: (label: string) => void;
  onBandSelect?: (selection: BandEdit | null) => void;
  onBandEdit?: (part: 'header' | 'footer', page: number) => void;
  onBandClose?: (reason?: 'escape') => void;
  onBandChange?: (part: 'header' | 'footer', paragraph: JsonObject) => void;
  onBandMove?: (direction: 1 | -1) => void;
  defaultLineSpacing?: string;
  defaultParagraph?: JsonObject;
  fileHandle?: string | null;
  initialViewScroll?: TabViewScroll;
  onViewScroll?: (tabId: string, scroll: TabViewScroll) => void;
}


function writeReportedCaret(view: EditorView): void {
  const caret = paragraphCaret(view.state);
  view.dom.setAttribute('data-editor-caret', `${caret.paragraph}:${caret.offset}`);
}

function domCaretHasPaintableRect(view: EditorView): boolean {
  const domSelection = view.dom.ownerDocument.getSelection();
  if (domSelection === null || domSelection.rangeCount === 0) {
    return false;
  }
  const range = domSelection.getRangeAt(0);
  if (!view.dom.contains(range.startContainer)) {
    return false;
  }
  for (const rect of range.getClientRects()) {
    if (rect.height >= 4) {
      return true;
    }
  }
  if (!domSelection.isCollapsed) {
    const box = range.getBoundingClientRect();
    return box.height >= 4;
  }
  return false;
}

function repairEmptyTextblockDomCaret(view: EditorView, domSelection: globalThis.Selection): void {
  if (!view.state.selection.empty) {
    return;
  }
  const $head = view.state.doc.resolve(view.state.selection.head);
  if (!$head.parent.isTextblock) {
    return;
  }
  const blockDom = view.nodeDOM($head.before($head.depth));
  if (!(blockDom instanceof HTMLElement)) {
    return;
  }
  try {
    domSelection.setBaseAndExtent(blockDom, 0, blockDom, 0);
  } catch {
    // Keep the range ProseMirror chose.
  }
}

function selectionFromEditorDom(view: EditorView): TextSelection | null {
  const domSelection = view.dom.ownerDocument.getSelection();
  if (domSelection === null || domSelection.rangeCount === 0) {
    return null;
  }
  const { anchorNode, focusNode } = domSelection;
  if (anchorNode === null || focusNode === null) {
    return null;
  }
  if (!view.dom.contains(anchorNode) || !view.dom.contains(focusNode)) {
    return null;
  }
  try {
    const anchor = view.posAtDOM(anchorNode, domSelection.anchorOffset);
    const head = view.posAtDOM(focusNode, domSelection.focusOffset);
    return TextSelection.create(view.state.doc, anchor, head);
  } catch {
    return null;
  }
}

function installEditorCommands(
  view: EditorView,
  placeSelection: (editorView: EditorView) => void,
  layoutHost: PaginationHost,
  spacingDocument: () => DocumentMessage,
): void {
  // Same transactions as typing, Enter, and undo. They do not need an OS key event,
  // so a window that is not in the foreground can still edit the page.
  const dispatch = view.dispatch.bind(view);
  const commands = {
    insertText(text: string) {
      runWithSynchronousEditorUpdate(() => {
        view.dispatch(view.state.tr.insertText(text));
      });
    },
    splitParagraph() {
      let applied = false;
      runWithSynchronousEditorUpdate(() => {
        applied = splitParagraphKeepingFormat()(view.state, dispatch);
      });
      if (!applied) {
        throw new Error('The paragraph could not be split.');
      }
    },
    undo() {
      let applied = false;
      runWithSynchronousEditorUpdate(() => {
        applied = undo(view.state, dispatch);
      });
      if (!applied) {
        throw new Error('There is nothing to undo.');
      }
    },
    redo() {
      let applied = false;
      runWithSynchronousEditorUpdate(() => {
        applied = redo(view.state, dispatch);
      });
      if (!applied) {
        throw new Error('There is nothing to redo.');
      }
    },
    setParagraphCaret(paragraph: number, offset: number) {
      runWithSynchronousEditorUpdate(() => {
        const position = paragraphPosition(view.state, paragraph, offset);
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, position)));
      });
      placeSelection(view);
    },
    setSelection(anchor: number, head: number) {
      runWithSynchronousEditorUpdate(() => {
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)));
      });
      placeSelection(view);
    },
    selection() {
      const { anchor, head, empty } = view.state.selection;
      return {
        anchor,
        head,
        empty,
        text: view.state.doc.textBetween(view.state.selection.from, view.state.selection.to),
      };
    },
    focusEditedPage(pageNumber: number) {
      // Esc in a header sets keyboard focus. Return to this page's body
      // without the page ring, and keep the caret on that page.
      suppressPageFocusRing();
      const frame = view.dom.ownerDocument.querySelector(`.page-frame[data-page="${pageNumber}"]`);
      if (frame instanceof HTMLElement && !caretInsideFrame(view, frame)) {
        const pos = firstTextPosInFrame(view, frame);
        if (pos !== null) {
          const tr = view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos)));
          tr.setMeta('pointer', true);
          view.dispatch(tr);
        }
      }
      view.focus();
      placeSelection(view);
      view.dom.removeAttribute('data-focus-source');
    },
    replaceText(text: string, options?: { firstSpaceAfter?: number | null }) {
      runWithSynchronousEditorUpdate(() => {
        const lines = text.split('\n');
        const nodes = lines.map((line, index) => editorSchema.nodes.paragraph.create(
          {
            blockId: newBlockId(),
            align: 'left',
            lineSpacing: null,
            spaceBefore: 0,
            spaceAfter: index === 0 && options?.firstSpaceAfter !== undefined
              ? options.firstSpaceAfter
              : null,
            indentLeft: 0,
            indentFirst: 0,
            indentHanging: 0,
          },
          line.length > 0 ? editorSchema.text(line) : null,
        ));
        let tr = markCloseHistoryGroup(view.state.tr.replaceWith(0, view.state.doc.content.size, nodes));
        tr = tr.setMeta(blockHandlePluginKey, emptyBlockHandleState());
        view.dispatch(tr);
      });
    },
    insertBlock(kind: TextBlockKind, options: { level?: number; text?: string; after?: number } = {}) {
      runWithSynchronousEditorUpdate(() => {
        const tr = insertTextBlock(view.state.tr, kind, newBlockId, options);
        view.dispatch(tr);
      });
    },
    duplicateBlock(blockIndex: number) {
      runWithSynchronousEditorUpdate(() => {
        const tr = duplicateBlockAt(view.state.tr, blockIndex, newBlockId);
        view.dispatch(tr);
      });
    },
    pasteBlock(block: JsonObject, after?: number) {
      runWithSynchronousEditorUpdate(() => {
        const tr = pasteBlockJson(view.state.tr, block, newBlockId, after);
        view.dispatch(tr);
      });
    },
    clearTableSelection() {
      runWithSynchronousEditorUpdate(() => {
        view.dispatch(setTableSelection(view.state.tr, null));
        setTableBubbleOutsideSuppressed(view, true);
        paintTableSelectionInDom(view.dom, view.state);
        syncPortaledBubbles(view);
        const doc = view.dom.ownerDocument;
        for (const portaled of doc.querySelectorAll<HTMLElement>('.bubble-layer .bubble[aria-label="Table"]')) {
          portaled.classList.remove('bubble--shown');
        }
      });
    },
    selectBlockAtIndex(blockIndex: number) {
      runWithSynchronousEditorUpdate(() => {
        const tr = selectBlockByIndex(view.state, blockIndex, false);
        if (tr !== null) {
          view.dispatch(tr.setMeta('pointer', true));
        }
      });
    },
    selectTableCellRange(
      blockIndex: number,
      fromRow: number,
      fromCol: number,
      toRow: number,
      toCol: number,
    ) {
      runWithSynchronousEditorUpdate(() => {
        const anchor = { blockIndex, row: fromRow, col: fromCol };
        const head = { blockIndex, row: toRow, col: toCol };
        clearTableBubbleOutsideSuppression(view);
        view.dispatch(
          setTableSelection(view.state.tr, { active: head, anchor, head }).setMeta('tablePointer', true),
        );
        paintTableSelectionInDom(view.dom, view.state);
        syncPortaledBubbles(view);
        const syncAgain = () => {
          paintTableSelectionInDom(view.dom, view.state);
          syncPortaledBubbles(view);
        };
        queueMicrotask(syncAgain);
        scheduleFrame(view.dom.ownerDocument, syncAgain);
      });
    },
    setChecklistChecked(blockIndex: number, itemIndex: number, checked: boolean) {
      runWithSynchronousEditorUpdate(() => {
        const tr = setChecklistItemChecked(view.state.tr, blockIndex, itemIndex, checked);
        view.dispatch(tr);
      });
    },
    blockSnapshot() {
      return editorBlockSnapshot(view.state.doc);
    },
    diagramExportRaster(source: string) {
      return diagramExportPng(source);
    },
    diagramPreviews() {
      const blocks = view.dom.querySelectorAll('.diagram-block');
      return [...blocks].map((block) => {
        const root = block as HTMLElement;
        const svg = block.querySelector<SVGSVGElement>('.diagram-preview svg');
        const rect = svg?.getBoundingClientRect();
        const labels = svg
          ? [...svg.querySelectorAll('text, tspan')]
            .map((node) => (node.textContent ?? '').trim())
            .filter((text) => text.length > 0)
          : [];
        const mode = root.dataset.mode ?? 'display';
        return {
          source: block.querySelector<HTMLTextAreaElement>('.diagram-source')?.value ?? '',
          error: block.querySelector('.diagram-error:not([hidden])') !== null,
          message: block.querySelector('.diagram-error-text')?.textContent ?? null,
          errorRegions: block.querySelectorAll('.diagram-error:not([hidden])').length,
          errorHeadlines: block.querySelectorAll('.diagram-error-text').length,
          sourceVisible: (() => {
            const source = block.querySelector<HTMLTextAreaElement>('.diagram-source');
            if (!source) {
              return false;
            }
            return getComputedStyle(source).display !== 'none';
          })(),
          edgeStroke: svg ? sampleDiagramEdgeStroke(svg) : null,
          svg: svg !== null,
          width: rect?.width ?? 0,
          height: rect?.height ?? 0,
          labels,
          mode,
        };
      });
    },
    async diagramProbeEdgeStroke(target: DiagramRenderTarget) {
      const source = view.dom.querySelector<HTMLTextAreaElement>('.diagram-source')?.value
        ?? PROBE_FLOWCHART_WITH_EDGE;
      const { probeDiagramEdgeStroke } = await import('../blocks/diagram/probe.js');
      return probeDiagramEdgeStroke(source, target, `probe-${target}`);
    },
    async prepareDiagramExportPrintPreview() {
      const source = view.dom.querySelector<HTMLTextAreaElement>('.diagram-source')?.value
        ?? PROBE_FLOWCHART_WITH_EDGE;
      const prior = document.getElementById('obelisk-export-print-host');
      prior?.remove();
      const host = document.createElement('div');
      host.id = 'obelisk-export-print-host';
      host.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#ffffff;padding:1.5in 1in;box-sizing:border-box;';
      const mount = document.createElement('div');
      mount.style.cssText = 'display:flex;justify-content:center;width:100%;';
      host.append(mount);
      document.body.append(host);
      const { mountDiagramExportPreview } = await import('../blocks/diagram/probe.js');
      const stroke = await mountDiagramExportPreview(source, mount, 'export-print-page');
      return { stroke };
    },
    clearDiagramExportPrintPreview() {
      document.getElementById('obelisk-export-print-host')?.remove();
    },
    runFormatMenu(menuId: string) {
      runWithSynchronousEditorUpdate(() => {
        const command = formatMenuCommand(menuId);
        if (command !== null) {
          command(view.state, view.dispatch.bind(view));
        }
      });
    },
    replaceSpelling(word: string, suggestion: string) {
      runWithSynchronousEditorUpdate(() => {
        const tr = replaceSpellingSuggestion(view.state, word, suggestion);
        if (tr !== null) {
          view.dispatch(tr);
        }
      });
    },
    runMenuCommand(menuId: string) {
      runWithSynchronousEditorUpdate(() => {
        const command = editorMenuCommand(menuId);
        if (command !== null) {
          command(view.state, view.dispatch.bind(view), view);
        }
      });
    },
    clearFormatting() {
      runWithSynchronousEditorUpdate(() => {
        const command = formatMenuCommand('format-clear');
        if (command !== null) {
          command(view.state, view.dispatch.bind(view));
        }
      });
    },
    applyCharacterMarks(marks: Record<string, unknown>) {
      runWithSynchronousEditorUpdate(() => {
        applyCharacterMarksCommand(marks)(view.state, view.dispatch.bind(view));
      });
    },
    selectAllDocument() {
      runWithSynchronousEditorUpdate(() => {
        selectAllBlocksCommand()(view.state, view.dispatch.bind(view));
      });
    },
    focusBlock(blockIndex: number, offset = 0) {
      runWithSynchronousEditorUpdate(() => {
        view.dispatch(view.state.tr.setSelection(caretInsideBlock(view.state.doc, blockIndex, offset)));
      });
      placeSelection(view);
    },
    selectNodeBlock(blockIndex: number) {
      runWithSynchronousEditorUpdate(() => {
        if (blockIndex < 0 || blockIndex >= view.state.doc.childCount) {
          return;
        }
        let pos = 0;
        for (let index = 0; index < blockIndex; index += 1) {
          pos += view.state.doc.child(index).nodeSize;
        }
        view.dispatch(
          view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)).setMeta('pointer', true),
        );
      });
    },
    findOpen(options: { showReplace?: boolean; query?: string } = {}) {
      runWithSynchronousEditorUpdate(() => {
        findCommands.open(view, options);
      });
    },
    findClose() {
      runWithSynchronousEditorUpdate(() => {
        findCommands.close(view);
      });
    },
    findPatch(patch: Record<string, unknown>) {
      runWithSynchronousEditorUpdate(() => {
        findCommands.patch(view, patch);
      });
    },
    findNext() {
      runWithSynchronousEditorUpdate(() => {
        findCommands.next(view);
      });
    },
    findPrevious() {
      runWithSynchronousEditorUpdate(() => {
        findCommands.previous(view);
      });
    },
    findReplaceCurrent() {
      runWithSynchronousEditorUpdate(() => {
        findCommands.replaceCurrent(view);
      });
    },
    findReplaceAll() {
      runWithSynchronousEditorUpdate(() => {
        findCommands.replaceAll(view);
      });
    },
    findSnapshot() {
      return findCommands.snapshot(view.state);
    },
    linkDraft() {
      return linkDraftFromState(view.state);
    },
    linkAddress() {
      return linkAround(view.state)?.address ?? null;
    },
    layoutPages() {
      const report = layoutPagination(view, layoutHost);
      syncParagraphSpacingDom(view, spacingDocument());
      return report;
    },
    pageSnapshot() {
      return paginationSnapshot(view);
    },
    applyLink(text: string, address: string) {
      let applied = false;
      runWithSynchronousEditorUpdate(() => {
        applied = applyLinkCommand(text, address)(view.state, dispatch);
      });
      return applied;
    },
    imageAltDraft() {
      return imageAltDraftFromState(view.state);
    },
    applyImageAlt(alt: string) {
      let applied = false;
      runWithSynchronousEditorUpdate(() => {
        applied = applyImageAltCommand(alt)(view.state, dispatch);
      });
      return applied;
    },
    fontDialogDraft(): FontDialogSession {
      const { from, to, empty } = view.state.selection;
      return {
        initial: fontDialogValueFromState(view.state),
        preview: fontDialogPreviewText(view.state),
        selectionRange: empty ? null : { from, to },
      };
    },
    applyFontDialog(value: FontDialogValue, selectionRange: { from: number; to: number } | null) {
      let applied = false;
      runWithSynchronousEditorUpdate(() => {
        applied = applyFontDialogCommand(value, selectionRange)(view.state, dispatch);
      });
      return applied;
    },
    dateTimeDraft() {
      return dateTimeDraftFromState(view.state);
    },
    dateTimeFormatDraft() {
      return dateTimeFormatDraftFromState(view.state);
    },
    applyDateTime(dateTime: string, format: DateChipFormat, mode: DateTimeDraft['mode']) {
      let applied = false;
      runWithSynchronousEditorUpdate(() => {
        applied = applyDateTimeChipCommand(dateTime, format, mode)(view.state, dispatch);
      });
      return applied;
    },
    async insertImageFromBytes(bytes: Uint8Array) {
      return insertPastedImageBytes(view, bytes, null);
    },
    async insertSignaturePng(bytes: Uint8Array, replace = false) {
      const asset = await assetFromRawBytes(bytes);
      if (asset === null) {
        return false;
      }
      activeImageStore().put(asset);
      let applied = false;
      runWithSynchronousEditorUpdate(() => {
        if (!replace && canvasBlockIndexForInsert(view.state) !== null) {
          applied = applyCanvasSignatureAssetCommand(asset)(view.state, dispatch, view);
          return;
        }
        const blockIndex = signatureBlockIndex(view.state);
        if (replace || blockIndex !== null) {
          if (blockIndex === null) {
            return;
          }
          const tr = replaceSignatureImage(view.state, blockIndex, asset);
          if (tr !== null) {
            dispatch(tr);
            applied = true;
          }
          return;
        }
        applied = insertSignatureAssetCommand(asset)(view.state, dispatch, view);
      });
      return applied;
    },
    signatureLabelsDraft() {
      const blockIndex = signatureBlockIndex(view.state);
      if (blockIndex === null) {
        return null;
      }
      const node = view.state.doc.child(blockIndex);
      const block = parseSignaturePayload(node.attrs as Record<string, unknown>);
      if (block === null) {
        return null;
      }
      return { labels: block.labels, line: block.line };
    },
    applySignatureLabels(labels: string[], line: boolean) {
      let applied = false;
      runWithSynchronousEditorUpdate(() => {
        const blockIndex = signatureBlockIndex(view.state);
        if (blockIndex === null) {
          return;
        }
        const tr = updateSignatureBlock(view.state, blockIndex, { labels, line });
        if (tr !== null) {
          dispatch(tr);
          applied = true;
        }
      });
      return applied;
    },
    removeLink() {
      runWithSynchronousEditorUpdate(() => {
        removeLinkCommand()(view.state, dispatch);
      });
    },
    setEquationLatex(blockIndex: number, latex: string) {
      runWithSynchronousEditorUpdate(() => {
        updateEquationLatexCommand(blockIndex, latex)(view.state, view.dispatch.bind(view));
      });
    },
    equationPreviews() {
      const blocks = view.dom.querySelectorAll('.equation-block');
      return [...blocks].map((block) => {
        const preview = block.querySelector('.equation-preview');
        return {
          error: preview?.classList.contains('equation-error') === true,
          hasKatex: block.querySelector('.katex') !== null,
          hasLink: block.querySelector('a') !== null,
          hasImage: block.querySelector('img') !== null,
          message: block.querySelector('.equation-error-text')?.textContent ?? null,
        };
      });
    },
    applyParagraphDialog(options: ParagraphDialogApply) {
      let applied = false;
      runWithSynchronousEditorUpdate(() => {
        applied = applyParagraphDialogCommand(options)(view.state, dispatch);
      });
      return applied;
    },
    selectBlock(blockIndex: number, extend = false) {
      runWithSynchronousEditorUpdate(() => {
        const tr = selectBlockByIndex(view.state, blockIndex, extend);
        if (tr !== null) {
          view.dispatch(tr);
        }
      });
    },
    turnBlockMenu(blockIndex: number, actionId: string) {
      runWithSynchronousEditorUpdate(() => {
        applyBlockMenuAction(view.state, blockIndex, actionId, view.dispatch.bind(view), view);
      });
    },
    proseMirrorState() {
      return view.state;
    },
    selectedBlockCount() {
      return selectedBlockCount(view.state);
    },
    selectedBlockRange() {
      return selectedBlockRange(view.state);
    },
    selectedBlockIndices() {
      return selectedBlockIndices(view.state);
    },
    openParagraphDialog() {
      requestShellCommand('format-paragraph', view.dom.ownerDocument.defaultView);
    },
    holdBlockSelectionForParagraphDialog() {
      holdBlockSelectionForParagraphDialog(view);
    },
    releaseBlockSelectionForParagraphDialog() {
      releaseBlockSelectionForParagraphDialog(view);
    },
  };
  Object.defineProperty(view.dom, 'editorCommands', {
    configurable: true,
    value: commands,
  });
  Object.defineProperty(view.dom, 'editorView', {
    configurable: true,
    value: view,
  });
}

function caretInsideFrame(view: EditorView, frame: HTMLElement): boolean {
  try {
    const coords = view.coordsAtPos(view.state.selection.head);
    const rect = frame.getBoundingClientRect();
    return coords.top >= rect.top && coords.bottom <= rect.bottom + 1
      && coords.left >= rect.left && coords.left <= rect.right;
  } catch {
    return false;
  }
}

function firstTextPosInFrame(view: EditorView, frame: HTMLElement): number | null {
  const rect = frame.getBoundingClientRect();
  let found: number | null = null;
  view.state.doc.descendants((node, pos) => {
    if (found !== null || !node.isText) {
      return found === null;
    }
    try {
      const coords = view.coordsAtPos(pos);
      if (
        coords.top >= rect.top && coords.top <= rect.bottom
        && coords.left >= rect.left && coords.left <= rect.right
      ) {
        found = pos;
      }
    } catch {
      // A position that is not laid out yet is not on this page.
    }
    return false;
  });
  return found;
}

function selectionIsEdge(view: EditorView, selection: Selection): boolean {
  const { doc } = view.state;
  return selection.eq(TextSelection.atStart(doc)) || selection.eq(TextSelection.atEnd(doc));
}

export function EditorCore({
  tabId,
  state,
  viewMode,
  pagelessWidth = 'medium',
  orientation = 'portrait',
  margins,
  header,
  footer,
  bandEdit = null,
  bandSelection = null,
  zoom = 100,
  onChange,
  onPageLabel,
  onBandSelect,
  onBandEdit,
  onBandClose,
  onBandChange,
  onBandMove,
  defaultLineSpacing,
  defaultParagraph,
  fileHandle = null,
  initialViewScroll,
  onViewScroll,
}: EditorCoreProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const paragraphDocumentRef = useRef<Pick<DocumentMessage, 'defaultLineSpacing' | 'defaultParagraph'>>({
    defaultLineSpacing,
    defaultParagraph,
  });
  paragraphDocumentRef.current = { defaultLineSpacing, defaultParagraph };
  const onChangeRef = useRef(onChange);
  const onPageLabelRef = useRef(onPageLabel);
  const viewModeRef = useRef(viewMode);
  const pagelessWidthRef = useRef(pagelessWidth);
  const orientationRef = useRef(orientation);
  const marginsRef = useRef(margins);
  const zoomRef = useRef(zoom);
  const onBandCloseRef = useRef(onBandClose);
  const onBandSelectRef = useRef(onBandSelect);
  const bandEditRef = useRef(bandEdit);
  const fileHandleRef = useRef(fileHandle);
  const viewRef = useRef<EditorView | null>(null);
  const onViewScrollRef = useRef(onViewScroll);
  onViewScrollRef.current = onViewScroll;
  const initialViewScrollRef = useRef(initialViewScroll);
  initialViewScrollRef.current = initialViewScroll;
  const paragraphSpacingDocument = useCallback((): DocumentMessage => ({
    ...paragraphDocumentRef.current,
    view: 'pages',
    page: {},
    header: {},
    footer: {},
    blocks: [],
  } as DocumentMessage), []);
  fileHandleRef.current = fileHandle;
  onChangeRef.current = onChange;
  onPageLabelRef.current = onPageLabel;
  viewModeRef.current = viewMode;
  pagelessWidthRef.current = pagelessWidth;
  orientationRef.current = orientation;
  marginsRef.current = margins;
  zoomRef.current = zoom;
  onBandCloseRef.current = onBandClose;
  onBandSelectRef.current = onBandSelect;
  bandEditRef.current = bandEdit;
  const [bandPx, setBandPx] = useState({ header: 0, footer: 0 });
  const bandPxRef = useRef(bandPx);
  bandPxRef.current = bandPx;
  const [pageCount, setPageCount] = useState(1);
  const [caretPage, setCaretPage] = useState(0);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const layoutHostRef = useRef<PaginationHost | null>(null);
  if (layoutHostRef.current === null) {
    layoutHostRef.current = {
      getMode: () => viewModeRef.current,
      getBox: () => {
        const current = marginsRef.current;
        if (viewModeRef.current === 'pageless') {
          return scalePageBox(pageBoxForPageless(pagelessWidthRef.current, {
            top: current.top,
            bottom: current.bottom,
          }, orientationRef.current), zoomRef.current);
        }
        return scalePageBox(pageBoxFromMargins({
          top: reservedMarginIn(current.top, bandPxRef.current.header, zoomRef.current),
          right: current.right,
          bottom: reservedMarginIn(current.bottom, bandPxRef.current.footer, zoomRef.current),
          left: current.left,
        }, orientationRef.current), zoomRef.current);
      },
      onLayout: (report: PageLayoutReport) => {
        setPageCount((current) => (current === report.pageCount ? current : report.pageCount));
        setCaretPage((current) => (current === report.page ? current : report.page));
        onPageLabelRef.current(report.label);
      },
    };
  }

  useLayoutEffect(() => {
    setActiveImageTabId(tabId);
    const host = hostRef.current;
    if (host === null) {
      return undefined;
    }

    // This view owns the tab's EditorState, including selection and undo.
    // Rebuilding it on each keystroke would drop both.
    const ownedTabId = tabId;
    let placing = false;
    let placeQueued = false;
    let places = 0;

    const publish = (editorView: EditorView, next: EditorState) => {
      writeReportedCaret(editorView);
      onChangeRef.current(ownedTabId, next);
    };

    const headerEditorOwnsFocus = (doc: Document): boolean => {
      const header = doc.querySelector('[data-header-editor="true"]');
      const active = doc.activeElement;
      return header instanceof HTMLElement
        && active instanceof HTMLElement
        && (active === header || header.contains(active));
    };

    const placeSelectionInDom = (editorView: EditorView) => {
      // Only skip when the header band actually owns focus, not when it is mounted.
      if (headerEditorOwnsFocus(editorView.dom.ownerDocument)) {
        return;
      }
      const active = editorView.dom.ownerDocument.activeElement;
      if (active instanceof HTMLElement && active.closest('.table-cell-input, .page-band-editor') !== null) {
        return;
      }
      if (tableProgrammaticFocusKey.getState(editorView.state) !== null) {
        return;
      }
      const live = selectionFromEditorDom(editorView);
      if (live?.eq(editorView.state.selection) && domCaretHasPaintableRect(editorView)) {
        return;
      }
      const domSelection = editorView.dom.ownerDocument.getSelection();
      if (domSelection === null) {
        return;
      }
      const anchor = editorView.domAtPos(editorView.state.selection.anchor);
      const head = editorView.domAtPos(editorView.state.selection.head);
      placing = true;
      domSelection.setBaseAndExtent(anchor.node, anchor.offset, head.node, head.offset);
      if (!domCaretHasPaintableRect(editorView)) {
        repairEmptyTextblockDomCaret(editorView, domSelection);
      }
      placing = false;
    };

    const adoptDomSelection = (editorView: EditorView) => {
      if (editorView.composing || placing) {
        return;
      }
      const anchor = editorView.dom.ownerDocument.activeElement;
      if (anchor instanceof HTMLElement && anchor.closest('.table-cell-input, [data-nested-editable]') !== null) {
        return;
      }
      const live = selectionFromEditorDom(editorView);
      if (live === null || live.eq(editorView.state.selection)) {
        return;
      }
      // Blur can park the DOM caret at either edge after the tab's caret is
      // already stored. Keep that stored caret.
      if (selectionIsEdge(editorView, live) && !selectionIsEdge(editorView, editorView.state.selection)) {
        return;
      }
      const next = editorView.state.apply(editorView.state.tr.setSelection(live));
      editorView.updateState(next);
      publish(editorView, next);
    };

    const layoutHost = layoutHostRef.current;
    if (layoutHost === null) {
      return undefined;
    }
    const plugins = state.plugins.filter((plugin) => (
      plugin.spec.key !== paginationPluginKey() && plugin.spec.key !== paragraphSpacingPluginKey()
    ));
    const viewState = state.reconfigure({
      plugins: [
        ...plugins,
        paragraphSpacingPlugin(paragraphSpacingDocument),
        contextMenuEditorPlugin(ownedTabId),
        paginationPlugin(layoutHost),
      ],
    });
    const wordClicks = createWordClickSession();
    let focusEdgeGuard = false;
    let focusGuardToken = 0;
    const view = new EditorView(host, {
      state: viewState,
      nodeViews: {
        ...structuredNodeViews(),
        code_block: (node) => codeBlockNodeView(node),
        inline_formula: (node, view) => new InlineFormulaView(node, view),
      },
      attributes: {
        'aria-label': DOCUMENT_LABEL,
        class: 'page-sheet',
        'data-region': 'page-editor',
        spellcheck: 'false',
      },
      dispatchTransaction(transaction: Transaction) {
        // Chromium moves a contenteditable caret to the end when the page is
        // focused. That selection has no key, click, or composition behind it.
        // Applying it drops the caret this tab was showing.
        // A block selection has no DOM range. Chromium then parks a caret and
        // that selection would drop the blocks before Ctrl+C or Ctrl+X.
        if (
          !placing
          && blockGripSelectionActive(view.state)
          && transaction.selectionSet
          && !transaction.docChanged
          && !transaction.getMeta('pointer')
          && transaction.getMeta('uiEvent') == null
          && transaction.getMeta('composition') == null
          && !transaction.getMeta('blockHandleKeep')
          && transaction.getMeta(blockHandlePluginKey) === undefined
        ) {
          return;
        }
        if (!placing && shouldDropEdgeSelection(transaction, view.state.selection, focusEdgeGuard)) {
          if (places < 5 && !placeQueued) {
            places += 1;
            placeQueued = true;
            queueMicrotask(() => {
              placeQueued = false;
              if (!view.isDestroyed) {
                placeSelectionInDom(view);
              }
            });
          }
          return;
        }
        places = 0;
        noteEditorScrollSuppression(transaction);
        const next = view.state.apply(transaction);
        view.updateState(next);
        publish(view, next);
      },
      handleScrollToSelection() {
        return consumeEditorScrollSuppression();
      },
      // The word is selected in the double-click handler, before the browser
      // paints the space after it. Returning true makes ProseMirror cancel that
      // default. The event still bubbles, so an open menu can close.
      handleDoubleClick(clickView, pos, event) {
        if (event.button === 0 && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
          const $pos = clickView.state.doc.resolve(pos);
          const chip = $pos.nodeAfter?.type.name === 'date_chip'
            ? $pos.nodeAfter
            : ($pos.nodeBefore?.type.name === 'date_chip' ? $pos.nodeBefore : null);
          if (chip !== null && chip !== undefined) {
            requestShellCommand('date-time-edit', clickView.dom.ownerDocument.defaultView);
            return true;
          }
        }
        return wordClicks.onDoubleClick(clickView, pos, event);
      },
      handleTripleClick(clickView, pos, event) {
        if (event.button !== 0 || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
          return false;
        }
        const range = textblockRangeAt(clickView.state.doc, pos);
        if (range === null) {
          return false;
        }
        const tr = clickView.state.tr.setSelection(TextSelection.create(clickView.state.doc, range.from, range.to));
        tr.setMeta('pointer', true);
        clickView.dispatch(tr);
        watchSelectionDrag(clickView, event, 'line', range);
        return true;
      },
      handleDOMEvents: {
        mousedown(_view, event) {
          if (event.target instanceof HTMLElement) {
            const inBand = event.target.closest('.page-band-layer, .band-toolbar, .band-toolbar-menu') !== null;
            if (!inBand) {
              onBandSelectRef.current?.(null);
              if (bandEditRef.current !== null && event.button === 0) {
                onBandCloseRef.current?.();
              }
            }
          }
          // Before the line selection, so a double-click's deferred word restore
          // does not put the word back over the triple-click.
          wordClicks.onPointerDown(event);
          if (
            event.button === 0
            && event.detail >= 3
            && !event.shiftKey
            && !event.altKey
            && !event.ctrlKey
            && !event.metaKey
          ) {
            const found = _view.posAtCoords({ left: event.clientX, top: event.clientY });
            const range = found === null ? null : textblockRangeAt(_view.state.doc, found.pos);
            if (range !== null) {
              const tr = _view.state.tr.setSelection(TextSelection.create(_view.state.doc, range.from, range.to));
              tr.setMeta('pointer', true);
              _view.dispatch(tr);
              watchSelectionDrag(_view, event, 'line', range);
              event.preventDefault();
              return true;
            }
          }
          // A real double-click reports detail 2. A later single click on the same
          // word must stay a caret, so this does not guess from the clock.
          if (
            event.button === 0
            && event.detail === 2
            && !event.shiftKey
            && !event.altKey
            && !event.ctrlKey
            && !event.metaKey
          ) {
            const found = _view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (found !== null && wordClicks.onDoubleClick(_view, found.pos, event)) {
              event.preventDefault();
              return true;
            }
          }
          return false;
        },
        mouseup(upView, event) {
          wordClicks.onPointerUp(upView, event);
          if (event.button === 0) {
            queueMicrotask(() => {
              if (upView.isDestroyed || upView.dom.ownerDocument.activeElement !== upView.dom) {
                return;
              }
              if (headerEditorOwnsFocus(upView.dom.ownerDocument)) {
                return;
              }
              upView.dom.classList.remove('ProseMirror-hideselection');
              if (!blockSelectionIsActive(upView.state)) {
                placeSelectionInDom(upView);
              }
            });
          }
          return false;
        },
        click(clickView, event) {
          if (!eventTargetsLink(event)) {
            return false;
          }
          event.preventDefault();
          // A plain click on a link shows the link bubble, like Google Docs.
          // Ctrl+click goes straight to Open link, which still asks first.
          // The page's own selection is current here; the editor state may not have caught up yet.
          const domSelection = clickView.dom.ownerDocument.getSelection();
          const collapsed = domSelection === null ? clickView.state.selection.empty : domSelection.isCollapsed;
          const action = linkClickAction(event, collapsed);
          if (action?.kind === 'open') {
            requestShellCommand('link-open', clickView.dom.ownerDocument.defaultView, action.address);
          } else if (action?.kind === 'bubble') {
            const at = posAtCoordsForEditor(clickView, event.clientX, event.clientY)?.pos;
            const tr = openLinkBubble(clickView.state, null, at);
            if (tr !== null) {
              clickView.dispatch(tr);
            }
          }
          return false;
        },
        auxclick(_view, event) {
          if (eventTargetsLink(event)) {
            event.preventDefault();
          }
          return false;
        },
        blur() {
          adoptDomSelection(view);
          return false;
        },
        focus() {
          if (headerEditorOwnsFocus(view.dom.ownerDocument) || blockSelectionIsActive(view.state)) {
            return false;
          }
          const restore = () => {
            if (view.isDestroyed || view.dom.ownerDocument.activeElement !== view.dom) {
              return;
            }
            if (headerEditorOwnsFocus(view.dom.ownerDocument)) {
              return;
            }
            view.dom.classList.remove('ProseMirror-hideselection');
            // Pointer clicks update the PM selection before focus, but Chromium
            // often leaves no painted caret until the DOM range is placed.
            if (!blockSelectionIsActive(view.state)) {
              placeSelectionInDom(view);
            }
          };
          restore();
          queueMicrotask(restore);
          view.dom.ownerDocument.defaultView?.requestAnimationFrame(restore);
          return false;
        },
      },
    });
    writeReportedCaret(view);
    installEditorCommands(view, placeSelectionInDom, layoutHost, paragraphSpacingDocument);
    const source = paragraphDocumentRef.current;
    const rule = documentDefaultLineSpacingRule(source);
    view.dom.setAttribute('data-default-line-spacing', rule);
    const at = documentDefaultLineSpacingAt(source);
    if (lineSpacingRuleNeedsAt(rule) && at !== null) {
      view.dom.setAttribute('data-default-line-spacing-at', String(at));
    }
    const canvas = host.closest('.page-canvas');
    if (canvas instanceof HTMLElement) {
      canvas.setAttribute('data-default-line-spacing', rule);
      if (lineSpacingRuleNeedsAt(rule) && at !== null) {
        canvas.setAttribute('data-default-line-spacing-at', String(at));
      }
    }
    viewRef.current = view;
    // Put the stored caret into the DOM even when the window is not focused.
    // selectionToDOM does nothing until the editor owns document focus.
    placeSelectionInDom(view);

    const onSelectionChange = () => {
      if (!placing) {
        wordClicks.onSelectionChange(view);
      }
      // Arrow keys move the DOM caret before ProseMirror records them. After
      // the page blurs, ProseMirror drops that event, so copy it into the tab.
      if (!view.hasFocus() && !placing) {
        adoptDomSelection(view);
      }
    };
    const armFocusEdgeGuard = () => {
      const token = ++focusGuardToken;
      const win = view.dom.ownerDocument.defaultView;
      if (win === null) {
        focusEdgeGuard = false;
        return;
      }
      // Commands in the focus turn, such as moving into a new block, run first.
      // The browser's edge caret arrives on a later frame.
      win.queueMicrotask(() => {
        if (token !== focusGuardToken) {
          return;
        }
        focusEdgeGuard = true;
        win.requestAnimationFrame(() => {
          win.requestAnimationFrame(() => {
            if (token === focusGuardToken) {
              focusEdgeGuard = false;
            }
          });
        });
      });
    };
    view.dom.addEventListener('focus', armFocusEdgeGuard);
    view.dom.ownerDocument.addEventListener('selectionchange', onSelectionChange);
    const unbindPageFocus = bindPageFocus(view.dom);
    view.focus();
    const pageRegion = host.closest('.page-region');
    const unbindPageScroll = pageRegion instanceof HTMLElement
      ? bindPageOriginScroll(pageRegion, () => {
          if (view.isDestroyed) {
            return null;
          }
          try {
            const head = view.coordsAtPos(view.state.selection.head);
            return { left: head.left, right: head.right };
          } catch {
            return null;
          }
        })
      : () => {};

    let scrollbarInline = -1;
    let scrollbarBlock = -1;
    let regionKeyboard: boolean | null = null;
    let syncKeyboardFrame: number | null = null;
    const applyKeyboardFocus = () => {
      const keyboard = view.dom.getAttribute('data-focus-source') === 'keyboard';
      setKeyboardFocus((prior) => (prior === keyboard ? prior : keyboard));
      const region = view.dom.closest('.page-region');
      if (!(region instanceof HTMLElement)) {
        return;
      }
      const bar = Math.max(0, region.offsetWidth - region.clientWidth);
      const track = Math.max(0, region.offsetHeight - region.clientHeight);
      if (bar !== scrollbarInline) {
        scrollbarInline = bar;
        region.style.setProperty('--page-scrollbar-inline', `${bar}px`);
      }
      if (track !== scrollbarBlock) {
        scrollbarBlock = track;
        region.style.setProperty('--page-scrollbar-block', `${track}px`);
      }
      const pagelessKeyboard = viewModeRef.current === 'pageless' && keyboard;
      if (pagelessKeyboard !== regionKeyboard) {
        regionKeyboard = pagelessKeyboard;
        if (pagelessKeyboard) {
          region.setAttribute('data-focus-source', 'keyboard');
        } else {
          region.removeAttribute('data-focus-source');
        }
      }
    };
    const syncKeyboardFocus = () => {
      if (syncKeyboardFrame !== null) {
        return;
      }
      const win = view.dom.ownerDocument.defaultView;
      if (win === null) {
        applyKeyboardFocus();
        return;
      }
      syncKeyboardFrame = win.requestAnimationFrame(() => {
        syncKeyboardFrame = null;
        applyKeyboardFocus();
      });
    };
    const focusObserver = new MutationObserver(syncKeyboardFocus);
    focusObserver.observe(view.dom, { attributes: true, attributeFilter: ['data-focus-source'] });
    view.dom.addEventListener('focus', syncKeyboardFocus);
    view.dom.addEventListener('blur', syncKeyboardFocus);
    applyKeyboardFocus();
    syncParagraphSpacingDom(view, paragraphSpacingDocument());
    const initialLayout = layoutPagination(view, layoutHost);
    layoutHost.onLayout(initialLayout);
    const region = view.dom.closest('.page-region');
    const savedScroll = initialViewScrollRef.current;
    const applySavedScroll = () => {
      if (!(region instanceof HTMLElement) || savedScroll === undefined) {
        return;
      }
      region.scrollTop = savedScroll.scrollTop;
      region.scrollLeft = savedScroll.scrollLeft;
    };
    applySavedScroll();
    queueMicrotask(applySavedScroll);
    view.dom.ownerDocument.defaultView?.requestAnimationFrame(applySavedScroll);
    const onRegionScroll = () => {
      if (!(region instanceof HTMLElement)) {
        return;
      }
      onViewScrollRef.current?.(ownedTabId, {
        scrollTop: region.scrollTop,
        scrollLeft: region.scrollLeft,
      });
    };
    region?.addEventListener('scroll', onRegionScroll, { passive: true });

    return () => {
      region?.removeEventListener('scroll', onRegionScroll);
      if (syncKeyboardFrame !== null) {
        view.dom.ownerDocument.defaultView?.cancelAnimationFrame(syncKeyboardFrame);
      }
      focusObserver.disconnect();
      view.dom.removeEventListener('focus', syncKeyboardFocus);
      view.dom.removeEventListener('blur', syncKeyboardFocus);
      const scrollRegion = view.dom.closest('.page-region');
      if (scrollRegion instanceof HTMLElement) {
        onViewScrollRef.current?.(ownedTabId, {
          scrollTop: scrollRegion.scrollTop,
          scrollLeft: scrollRegion.scrollLeft,
        });
      }
      viewRef.current = null;
      unbindPageScroll();
      unbindPageFocus();
      view.dom.removeEventListener('focus', armFocusEdgeGuard);
      view.dom.ownerDocument.removeEventListener('selectionchange', onSelectionChange);
      adoptDomSelection(view);
      onChangeRef.current(ownedTabId, view.state);
      delete (view.dom as HTMLElement & { editorCommands?: unknown }).editorCommands;
      delete (view.dom as HTMLElement & { editorView?: unknown }).editorView;
      view.destroy();
    };
    // `state` is the tab snapshot at mount. Later edits stay in the view.
  }, [tabId]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    if (view === null || view.isDestroyed) {
      return;
    }
    const source = paragraphDocumentRef.current;
    const rule = documentDefaultLineSpacingRule(source);
    view.dom.setAttribute('data-default-line-spacing', rule);
    const at = documentDefaultLineSpacingAt(source);
    if (lineSpacingRuleNeedsAt(rule) && at !== null) {
      view.dom.setAttribute('data-default-line-spacing-at', String(at));
    } else {
      view.dom.removeAttribute('data-default-line-spacing-at');
    }
    const canvas = view.dom.closest('.page-canvas');
    if (canvas instanceof HTMLElement) {
      canvas.setAttribute('data-default-line-spacing', rule);
      if (lineSpacingRuleNeedsAt(rule) && at !== null) {
        canvas.setAttribute('data-default-line-spacing-at', String(at));
      } else {
        canvas.removeAttribute('data-default-line-spacing-at');
      }
    }
    syncParagraphSpacingDom(view, paragraphSpacingDocument());
  }, [defaultLineSpacing, defaultParagraph, paragraphSpacingDocument]);

  useLayoutEffect(() => {
    const view = viewRef.current;
    const layoutHost = layoutHostRef.current;
    if (view === null || view.isDestroyed || layoutHost === null) {
      return;
    }
    const anchor = takeScrollAnchor();
    const region = view.dom.closest('.page-region');
    syncParagraphSpacingDom(view, paragraphSpacingDocument());
    layoutPagination(view, layoutHost);
    if (anchor !== null && region instanceof HTMLElement) {
      if (anchor.kind === 'caret') {
        try {
          const after = view.coordsAtPos(view.state.selection.head).top;
          if (Math.abs(after - anchor.top) > 0.5) {
            region.scrollTop += after - anchor.top;
          }
        } catch {
          // The caret is not on screen yet.
        }
      } else if (anchor.scrollHeight > 0) {
        region.scrollTop = anchor.scrollTop * (region.scrollHeight / anchor.scrollHeight);
      }
    }
    if (region instanceof HTMLElement) {
      const keyboard = view.dom.getAttribute('data-focus-source') === 'keyboard';
      if (viewMode === 'pageless' && keyboard) {
        region.setAttribute('data-focus-source', 'keyboard');
      } else {
        region.removeAttribute('data-focus-source');
      }
    }
  }, [viewMode, pagelessWidth, zoom, orientation, margins.top, margins.right, margins.bottom, margins.left, bandPx.header, bandPx.footer]);

  useLayoutEffect(() => {
    const canvas = hostRef.current?.closest('.page-canvas');
    if (!(canvas instanceof HTMLElement)) {
      return;
    }
    const measure = (part: string) => {
      let max = 0;
      canvas.querySelectorAll(`.page-band[data-page-part="${part}"] .page-band-text`).forEach((node) => {
        if (!(node instanceof HTMLElement)) {
          return;
        }
        if ((node.textContent ?? '').trim().length === 0) {
          return;
        }
        max = Math.max(max, node.getBoundingClientRect().height);
      });
      return max;
    };
    const next = { header: measure('header'), footer: measure('footer') };
    setBandPx((current) => (
      Math.abs(current.header - next.header) < 1 && Math.abs(current.footer - next.footer) < 1
        ? current
        : next
    ));
  }, [header, footer, bandEdit, pageCount, zoom, orientation]);

  const bodyMargins: PageMargins = {
    top: reservedMarginIn(margins.top, bandPx.header, zoom),
    right: margins.right,
    bottom: reservedMarginIn(margins.bottom, bandPx.footer, zoom),
    left: margins.left,
  };
  const box: PageBox = viewMode === 'pageless'
    ? scalePageBox(pageBoxForPageless(pagelessWidth, {
        top: margins.top,
        bottom: margins.bottom,
      }, orientation), zoom)
    : scalePageBox(pageBoxFromMargins(bodyMargins, orientation), zoom);
  const pagelessColumnStyle = viewMode === 'pageless'
    ? { [PAGE_WIDTH_TOKEN]: cssInches(pagelessColumnIn(pagelessWidth)) }
    : undefined;
  const zoomStyle = {
    ...pageZoomVars(zoom, orientation),
    ...pagelessColumnStyle,
  } as CSSProperties | undefined;
  const sheetDefaultLineSpacing = documentDefaultLineSpacingRule({ defaultLineSpacing, defaultParagraph });
  const sheetDefaultLineSpacingAt = documentDefaultLineSpacingAt({ defaultLineSpacing, defaultParagraph });
  const headerOffset = cssPixelsAt96Dpi(PAGE_HEADER_OFFSET_IN) * (zoom / 100);
  const frames = viewMode === 'pages'
    ? Array.from({ length: pageCount }, (_, index) => index)
    : [];

  return (
    <div
      className="page-canvas"
      data-page-view={viewMode}
      data-pageless-width={viewMode === 'pageless' ? pagelessWidth : undefined}
      data-page-orientation={orientation}
      data-default-line-spacing={sheetDefaultLineSpacing}
      data-default-line-spacing-at={
        lineSpacingRuleNeedsAt(sheetDefaultLineSpacing) && sheetDefaultLineSpacingAt !== null
          ? sheetDefaultLineSpacingAt
          : undefined
      }
      data-band-editing={bandEdit !== null ? 'true' : undefined}
      style={zoomStyle}
    >
      {viewMode === 'pages' ? (
        <div className="page-frames">
          {frames.map((index) => (
            <div
              key={index}
              className="page-frame"
              data-page={index + 1}
              data-caret-focus={keyboardFocus && index === caretPage - 1 ? 'true' : undefined}
              style={{ top: `${index * (box.pageHeight + box.gap)}px` }}
            />
          ))}
        </div>
      ) : null}
      <div ref={hostRef} className="editor-host" />
      {viewMode === 'pages' && header !== undefined && footer !== undefined ? (
        <div className="page-band-layer">
          {frames.map((index) => (
            <div
              key={index}
              className="page-band-slot"
              style={{ top: `${index * (box.pageHeight + box.gap)}px` }}
            >
              <PageBands
                page={index + 1}
                pageCount={pageCount}
                header={header}
                footer={footer}
                editing={bandEdit}
                selected={bandSelection}
                headerOffsetPx={headerOffset}
                headerGapPx={Math.max(0, box.marginTop - headerOffset)}
                footerGapPx={Math.max(0, box.marginBottom - headerOffset)}
                marginLeftPx={box.marginLeft}
                marginRightPx={box.marginRight}
                onSelect={(part, page) => onBandSelect?.({ part, page })}
                onEdit={(part, page) => onBandEdit?.(part, page)}
                onClose={(reason) => onBandClose?.(reason)}
                onChange={(part, paragraph) => onBandChange?.(part, paragraph)}
                onMove={(direction) => onBandMove?.(direction)}
              />
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
