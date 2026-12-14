import { AllSelection, Plugin, TextSelection } from 'prosemirror-state';
import type { Command } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
  blockHandlePluginKey,
  blockSelectionIsActive,
  emptyBlockHandleState,
} from '../editor/block-handle-plugin.js';
import { newBlockId } from '../editor/block-id.js';
import { activeBlockIndices, deleteBlocksAtIndices } from '../editor/block-move-commands.js';
import { blocksJsonFromIndices } from '../editor/schema/mapping.js';
import { OBELISK_BLOCKS_MIME, serializeObeliskClipboard } from './blocks-json.js';
import { imageStoreForTab } from '../blocks/image/assets.js';
import { blockPngDataUrl } from './block-png.js';
import { blocksPlainText, blocksRichHtml, type BlocksRichHtmlContext } from './copy-html.js';
import { InlineStyleClipboardSerializer } from './inline-style-serializer.js';
import { wordClipboardHtml } from './word-clipboard-html.js';

const CLIPBOARD_IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

function imageDataUrlForTab(tabId: string, sha256: string): string | null {
  const asset = imageStoreForTab(tabId).get(sha256);
  if (!asset) {
    return null;
  }
  const mime = CLIPBOARD_IMAGE_MIME[asset.type] ?? 'image/png';
  const chunk = 0x8000;
  let binary = '';
  for (let index = 0; index < asset.bytes.length; index += chunk) {
    const slice = asset.bytes.subarray(index, index + chunk);
    binary += String.fromCharCode(...slice);
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function clipboardHtmlContext(view: EditorView): BlocksRichHtmlContext {
  const doc = view.dom.ownerDocument;
  const tabId = doc.querySelector('[role="tab"][aria-selected="true"]')?.getAttribute('data-tab-id') ?? '';
  return {
    imageDataUrl(sha256) {
      return imageDataUrlForTab(tabId, sha256);
    },
    blockPngDataUrl(block) {
      return blockPngDataUrl(block, doc);
    },
  };
}

function applyClipboardPayload(
  data: DataTransfer,
  payload: { text: string; html: string; blocks?: string },
): void {
  data.clearData();
  data.setData('text/html', payload.html);
  data.setData('text/plain', payload.text);
  if (typeof payload.blocks === 'string' && payload.blocks.length > 0) {
    data.setData(OBELISK_BLOCKS_MIME, payload.blocks);
  }
}

function writeBlockClipboard(data: DataTransfer, view: EditorView, indices: readonly number[]): boolean {
  const blocks = blocksJsonFromIndices(view.state.doc, indices);
  if (blocks.length === 0) {
    return false;
  }
  applyClipboardPayload(data, {
    text: blocksPlainText(blocks),
    html: wordClipboardHtml(blocksRichHtml(blocks, clipboardHtmlContext(view))),
    blocks: serializeObeliskClipboard(blocks),
  });
  return true;
}

function writeSelectionClipboard(data: DataTransfer, view: EditorView): boolean {
  const payload = menuCopyPayload(view);
  if (payload === null) {
    return false;
  }
  applyClipboardPayload(data, payload);
  return true;
}

function emptyParagraph(view: EditorView) {
  return view.state.schema.nodes.paragraph.create({
    blockId: newBlockId(),
    align: 'left',
    lineSpacing: null,
    spaceBefore: 0,
    spaceAfter: 0,
    indentLeft: 0,
    indentFirst: 0,
    indentHanging: 0,
  });
}

function deleteBlockSelection(view: EditorView, indices: readonly number[]): void {
  const coversDocument = indices.length === view.state.doc.childCount
    && indices[0] === 0
    && indices[indices.length - 1] === view.state.doc.childCount - 1;
  let tr = coversDocument
    ? view.state.tr.replaceWith(0, view.state.doc.content.size, emptyParagraph(view))
    : deleteBlocksAtIndices(view.state.tr, indices);
  if (tr.doc.childCount === 0) {
    tr = tr.insert(0, emptyParagraph(view));
  }
  const paragraph = tr.doc.firstChild;
  if (coversDocument && paragraph?.isTextblock) {
    tr = tr.setSelection(TextSelection.create(tr.doc, 1));
  }
  tr = tr.setMeta(blockHandlePluginKey, emptyBlockHandleState());
  view.dispatch(tr.scrollIntoView().setMeta('uiEvent', 'cut'));
}

function handleBlockClipboard(view: EditorView, event: ClipboardEvent, cut: boolean): boolean {
  if (!blockSelectionIsActive(view.state)) {
    return false;
  }
  const indices = activeBlockIndices(view.state);
  if (indices.some((index) => index < 0 || index >= view.state.doc.childCount)) {
    return false;
  }
  const data = event.clipboardData;
  if (!data) {
    return false;
  }
  if (!writeBlockClipboard(data, view, indices)) {
    return false;
  }
  event.preventDefault();
  // Read the selection before a cut removes it.
  void syncMenuCopyToOs(view);
  if (cut) {
    deleteBlockSelection(view, indices);
  }
  return true;
}

function clipboardKeyFromEvent(event: Event): 'copy' | 'cut' | null {
  if (!('key' in event) || typeof event.key !== 'string') {
    return null;
  }
  const keyEvent = event as KeyboardEvent;
  if (keyEvent.altKey || keyEvent.shiftKey || keyEvent.isComposing || keyEvent.repeat) {
    return null;
  }
  if (!(keyEvent.ctrlKey || keyEvent.metaKey)) {
    return null;
  }
  const key = keyEvent.key.toLowerCase();
  if (key === 'c') {
    return 'copy';
  }
  if (key === 'x') {
    return 'cut';
  }
  return null;
}

/**
 * Ctrl+C / Ctrl+X on a block selection. A node selection often has no DOM
 * range, so the browser may not emit copy or cut. execCommand does when it
 * can; otherwise the OS clipboard is written directly.
 */
function copyBlocksFromKey(view: EditorView, cut: boolean): boolean {
  if (!blockSelectionIsActive(view.state)) {
    return false;
  }
  const payload = menuCopyPayload(view);
  if (payload === null || payload.blocks === undefined) {
    return false;
  }
  const indices = activeBlockIndices(view.state);
  const doc = view.dom.ownerDocument;
  let copied = false;
  const mark = (event: Event) => {
    if (event.defaultPrevented) {
      copied = true;
    }
  };
  doc.addEventListener('copy', mark);
  doc.addEventListener('cut', mark);
  try {
    doc.execCommand(cut ? 'cut' : 'copy');
  } catch {
    // The OS write below still places the blocks.
  }
  doc.removeEventListener('copy', mark);
  doc.removeEventListener('cut', mark);
  if (!copied) {
    void writeOsClipboard(view, payload);
    if (cut) {
      deleteBlockSelection(view, indices);
    }
  }
  return true;
}

/** Block Cut and Copy from the keyboard. Rich text and Obelisk blocks go on the clipboard. */
export function editorCopyPlugin(): Plugin {
  const clipboardSerializer = new InlineStyleClipboardSerializer();
  return new Plugin({
    props: {
      clipboardSerializer,
      handleDOMEvents: {
        keydown(view, event) {
          const key = clipboardKeyFromEvent(event);
          if (key === null || !blockSelectionIsActive(view.state)) {
            return false;
          }
          event.preventDefault();
          return copyBlocksFromKey(view, key === 'cut');
        },
        copy(view, event) {
          if (handleBlockClipboard(view, event, false)) {
            return true;
          }
          const data = event.clipboardData;
          if (data === null) {
            return false;
          }
          if (view.state.selection instanceof AllSelection) {
            const payload = allDocumentCopyPayload(view);
            if (payload === null) {
              return false;
            }
            applyClipboardPayload(data, payload);
            event.preventDefault();
            void writeOsClipboard(view, payload);
            return true;
          }
          if (view.state.selection.empty) {
            return false;
          }
          if (!writeSelectionClipboard(data, view)) {
            return false;
          }
          event.preventDefault();
          void writeOsClipboard(view, menuCopyPayload(view)!);
          return true;
        },
        cut(view, event) {
          if (handleBlockClipboard(view, event, true)) {
            return true;
          }
          const data = event.clipboardData;
          if (data === null || view.state.selection.empty) {
            return false;
          }
          if (!writeSelectionClipboard(data, view)) {
            return false;
          }
          event.preventDefault();
          const payload = menuCopyPayload(view)!;
          void writeOsClipboard(view, payload);
          view.dispatch(view.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'));
          return true;
        },
      },
    },
  });
}

function allDocumentCopyPayload(view: EditorView): { text: string; html: string; blocks?: string } | null {
  const { doc } = view.state;
  const indices = Array.from({ length: doc.childCount }, (_, index) => index);
  const blocks = blocksJsonFromIndices(doc, indices);
  if (blocks.length === 0) {
    return null;
  }
  return {
    text: blocksPlainText(blocks),
    html: wordClipboardHtml(blocksRichHtml(blocks, clipboardHtmlContext(view))),
    blocks: serializeObeliskClipboard(blocks),
  };
}

function menuCopyPayload(view: EditorView): { text: string; html: string; blocks?: string } | null {
  if (view.state.selection instanceof AllSelection) {
    return allDocumentCopyPayload(view);
  }
  if (blockSelectionIsActive(view.state)) {
    const indices = activeBlockIndices(view.state);
    if (indices.some((index) => index < 0 || index >= view.state.doc.childCount)) {
      return null;
    }
    const blocks = blocksJsonFromIndices(view.state.doc, indices);
    if (blocks.length === 0) {
      return null;
    }
    return {
      text: blocksPlainText(blocks),
      html: wordClipboardHtml(blocksRichHtml(blocks, clipboardHtmlContext(view))),
      blocks: serializeObeliskClipboard(blocks),
    };
  }
  if (view.state.selection.empty) {
    return null;
  }
  const slice = view.state.selection.content();
  const { dom, text } = view.serializeForClipboard(slice);
  return { text, html: wordClipboardHtml(dom.innerHTML) };
}

async function writeOsClipboard(
  view: EditorView,
  payload: { text: string; html: string; blocks?: string },
): Promise<void> {
  const root = view.dom.ownerDocument.documentElement;
  const write = view.dom.ownerDocument.defaultView?.obelisk?.['clipboard:write'];
  if (typeof write !== 'function') {
    root.dataset.clipboardWrite = 'failed';
    return;
  }
  root.dataset.clipboardWrite = 'pending';
  try {
    const result = await write(payload);
    const status = result !== null && typeof result === 'object' && 'status' in result
      ? result.status
      : 'ok';
    root.dataset.clipboardWrite = status === 'ok' ? 'ready' : 'failed';
  } catch {
    root.dataset.clipboardWrite = 'failed';
  }
}

async function syncMenuCopyToOs(view: EditorView): Promise<void> {
  const payload = menuCopyPayload(view);
  if (payload === null) {
    return;
  }
  await writeOsClipboard(view, payload);
}

/** Edit, context, and block menu Cut and Copy. The editor's own handlers write the clipboard. */
export function copyMenuCommand(cut: boolean): Command {
  return (state, dispatch, view) => {
    if (state.selection.empty && !blockSelectionIsActive(state)) {
      return false;
    }
    if (!dispatch || !view) {
      return true;
    }
    view.focus();
    try {
      view.dom.ownerDocument.execCommand(cut ? 'cut' : 'copy');
    } catch {
      // The editor's cut and copy handlers own the clipboard.
    }
    void syncMenuCopyToOs(view);
    return true;
  };
}