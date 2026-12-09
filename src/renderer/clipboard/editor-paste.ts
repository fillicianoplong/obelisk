import { Fragment, Slice, type Node as ProseNode } from 'prosemirror-model';
import { NodeSelection, Plugin, TextSelection, type Command, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { ClipboardReadResult, JsonObject } from '../../shared/ipc/types.js';
import type { Block, BodyInline } from '../../shared/schema/types.js';
import { blockNodeFromJson } from '../editor/schema/mapping.js';
import { activeImageStore } from '../blocks/image/assets.js';
import { OBELISK_BLOCKS_MIME, parseObeliskClipboard, remintObeliskBlocks } from './blocks-json.js';
import { preferredClipboardImageIndex } from '../../shared/clipboard-image-types.js';
import { clipboardImagePasteSuppressed } from '../blocks/image/paste-guard.js';
import { sniffImage } from './image-walk.js';
import { parseDetachedHtml, sanitizePaste } from './sanitize.js';
import type { PasteInput } from './types.js';

function parserFrom(view: EditorView): (typeof DOMParser) | undefined {
  const fromWindow = view.dom.ownerDocument.defaultView?.DOMParser;
  if (typeof fromWindow === 'function') {
    return fromWindow;
  }
  if (typeof globalThis.DOMParser === 'function') {
    return globalThis.DOMParser;
  }
  return undefined;
}

function clipboardData(event: Event): DataTransfer | null {
  const data = (event as ClipboardEvent).clipboardData;
  return data ?? null;
}

function isAnimatedImage(bytes: Uint8Array | undefined): boolean {
  if (bytes === undefined) {
    return false;
  }
  const sniffed = sniffImage(bytes);
  return sniffed === 'gif' || sniffed === 'webp';
}

async function imageBytes(data: DataTransfer | null): Promise<Uint8Array | undefined> {
  const items = data?.items;
  if (!items) {
    return undefined;
  }
  const files: File[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    if (!item || item.kind !== 'file' || !item.type.startsWith('image/')) {
      continue;
    }
    const file = item.getAsFile();
    if (file) {
      files.push(file);
    }
  }
  const preferred = preferredClipboardImageIndex(files.map((file) => file.type));
  const file = preferred >= 0 ? files[preferred] : files[0];
  if (!file) {
    return undefined;
  }
  return new Uint8Array(await file.arrayBuffer());
}

function textOf(content: readonly BodyInline[] | undefined): string {
  if (!content) {
    return '';
  }
  let text = '';
  for (const part of content) {
    if (part.type === 'text' || part.type === 'link') {
      text += part.text;
    }
  }
  return text;
}

function nodesFromBlocks(blocks: readonly Block[], schema: EditorView['state']['schema']): ProseNode[] {
  const nodes: ProseNode[] = [];
  const push = (block: JsonObject) => {
    const node = blockNodeFromJson(block, schema);
    if (node) {
      nodes.push(node);
    }
  };
  for (const block of blocks) {
    if (block.type === 'image') {
      push(block as unknown as JsonObject);
      continue;
    }
    push(block as unknown as JsonObject);
  }
  return nodes;
}

function topLevelBlockIndex(state: EditorState): number | null {
  const { selection } = state;
  if (!(selection instanceof NodeSelection) || selection.$from.depth !== 0) {
    return null;
  }
  return selection.$from.index(0);
}

function positionAfterBlock(doc: EditorState['doc'], blockIndex: number): number | null {
  if (blockIndex < 0 || blockIndex >= doc.childCount) {
    return null;
  }
  let pos = 0;
  for (let index = 0; index <= blockIndex; index += 1) {
    pos += doc.child(index).nodeSize;
  }
  return pos;
}

function insertNodesBelow(view: EditorView, blockIndex: number, nodes: readonly ProseNode[]): void {
  const pos = positionAfterBlock(view.state.doc, blockIndex);
  if (pos === null) {
    insertNodes(view, nodes);
    return;
  }
  let tr = view.state.tr.insert(pos, Fragment.from(nodes));
  const pasted = tr.doc.nodeAt(pos);
  if (pasted?.isTextblock) {
    tr = tr.setSelection(TextSelection.create(tr.doc, pos + 1));
  } else if (pasted) {
    tr = tr.setSelection(NodeSelection.create(tr.doc, pos));
  }
  view.dispatch(tr.scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'));
}

function insertNodes(view: EditorView, nodes: readonly ProseNode[], asBlocks = false): void {
  const { state } = view;
  const single = nodes.length === 1 ? nodes[0] : undefined;
  const parent = state.selection.$from.parent;
  const inline = !asBlocks
    && single
    && single.isTextblock
    && parent.isTextblock
    && single.type === parent.type;
  const slice = inline
    ? new Slice(single.content, 0, 0)
    : new Slice(Fragment.from(nodes), 0, 0);
  view.dispatch(
    state.tr.replaceSelection(slice).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'),
  );
}

function obeliskBlocksFromInput(input: PasteInput, data: DataTransfer | null): ReturnType<typeof remintObeliskBlocks> | null {
  const raw = input.obeliskBlocks
    ?? (input.plain ? '' : data?.getData(OBELISK_BLOCKS_MIME) ?? '');
  const parsed = parseObeliskClipboard(raw);
  if (parsed === null) {
    return null;
  }
  return remintObeliskBlocks(parsed);
}

export async function applySanitizedPaste(
  view: EditorView,
  input: PasteInput,
  belowBlockIndex: number | null = null,
  clipboardData: DataTransfer | null = null,
): Promise<void> {
  if (view.isDestroyed) {
    return;
  }
  if (!input.plain) {
    const obelisk = obeliskBlocksFromInput(input, clipboardData);
    if (obelisk !== null) {
      const nodes = nodesFromBlocks(obelisk, view.state.schema);
      if (nodes.length === 0) {
        return;
      }
      if (belowBlockIndex !== null) {
        insertNodesBelow(view, belowBlockIndex, nodes);
        return;
      }
      insertNodes(view, nodes, true);
      return;
    }
  }
  const inCode = belowBlockIndex === null && view.state.selection.$from.parent.type.spec.code === true;
  const Parser = parserFrom(view);
  const result = await sanitizePaste(
    inCode ? { text: input.text ?? '', plain: true } : input,
    Parser ? { parseHtml: (html) => parseDetachedHtml(html, Parser) } : {},
  );
  if (view.isDestroyed) {
    return;
  }
  if (inCode) {
    const text = result.blocks.map((block) => (
      block.type === 'paragraph' ? textOf(block.content) : block.type === 'code' ? block.text : ''
    )).join('\n');
    if (text.length === 0) {
      return;
    }
    view.dispatch(
      view.state.tr.insertText(text).scrollIntoView().setMeta('paste', true).setMeta('uiEvent', 'paste'),
    );
    return;
  }
  if (result.images.length > 0) {
    activeImageStore().rememberAllPasted(result.images);
  }
  const nodes = nodesFromBlocks(result.blocks, view.state.schema);
  if (nodes.length === 0) {
    return;
  }
  if (belowBlockIndex !== null) {
    insertNodesBelow(view, belowBlockIndex, nodes);
    return;
  }
  insertNodes(view, nodes);
}

async function pasteFromEvent(view: EditorView, event: Event, plain: boolean): Promise<void> {
  const data = clipboardData(event);
  let html = data?.getData('text/html') ?? '';
  let image = plain || clipboardImagePasteSuppressed() ? undefined : await imageBytes(data);
  if (!plain && !clipboardImagePasteSuppressed()) {
    const fromMain = await readMenuClipboard();
    if (fromMain !== null && fromMain.status === 'ok') {
      if (html.trim().length === 0 && fromMain.html.trim().length > 0) {
        html = fromMain.html;
      }
      const mainImage = typeof fromMain.image === 'string' && fromMain.image.length > 0
        ? Uint8Array.from(atob(fromMain.image), (char) => char.charCodeAt(0))
        : undefined;
      if (isAnimatedImage(mainImage) && !isAnimatedImage(image)) {
        image = mainImage;
      } else if (image === undefined) {
        image = mainImage;
      }
    }
  }
  await applySanitizedPaste(view, {
    html,
    text: data?.getData('text/plain') || data?.getData('Text') || '',
    obeliskBlocks: plain ? '' : data?.getData(OBELISK_BLOCKS_MIME) ?? '',
    image,
    plain,
  }, null, data);
}

/** Ctrl+V and Ctrl+Shift+V. Stops ProseMirror from parsing the clipboard HTML itself. */
export function editorPastePlugin(): Plugin {
  return new Plugin({
    props: {
      handleDOMEvents: {
        paste(view, event) {
          const shiftKey = 'shiftKey' in event && event.shiftKey === true;
          event.preventDefault();
          void pasteFromEvent(view, event, shiftKey);
          return true;
        },
      },
    },
  });
}

function readMenuClipboard(): Promise<ClipboardReadResult> | null {
  const host = globalThis as typeof globalThis & { window?: Window };
  const read = host.window?.obelisk?.['clipboard:read'];
  if (typeof read !== 'function') {
    return null;
  }
  return read();
}

/** Edit, context, and block menu Paste. Main reads the clipboard; the sanitizer inserts it. */
export function pasteMenuCommand(plain: boolean): Command {
  return (state, dispatch, view) => {
    if (!dispatch || !view) {
      return true;
    }
    // A block menu selects the block before Paste. Remember it now, before the
    // menu closes and the selection moves, and insert below that block.
    const belowBlock = topLevelBlockIndex(state);
    const target = view;
    const read = readMenuClipboard();
    if (read === null) {
      return true;
    }
    void read.then((result) => {
      if (target.isDestroyed || result.status !== 'ok') {
        return;
      }
      target.focus();
      const image = typeof result.image === 'string' && result.image.length > 0
        ? Uint8Array.from(atob(result.image), (char) => char.charCodeAt(0))
        : undefined;
      void applySanitizedPaste(target, {
        html: plain ? '' : result.html,
        text: result.text,
        obeliskBlocks: plain ? '' : result.blocks,
        image: plain ? undefined : image,
        plain,
      }, belowBlock);
    }).catch(() => {
      // A clipboard the page cannot read leaves the document unchanged.
    });
    return true;
  };
}
