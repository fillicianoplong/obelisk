import { ClipboardItem, clipboard } from 'electron';
import { OBELISK_BLOCKS_MIME } from '../../shared/clipboard.js';
import { htmlWithBlocksComment } from './read.js';

export interface ClipboardWritePayload {
  text: string;
  html: string;
  blocks?: string;
}

function textBlob(value: string, mime: string): Blob {
  return new Blob([value], { type: mime });
}

async function writeEntries(entries: Record<string, Blob>): Promise<void> {
  await clipboard.write([new ClipboardItem(entries)]);
}

/**
 * Electron 45 rejects a plain object (`clipboard.write` requires a ClipboardItem).
 * The rejected write leaves the clipboard empty, so a later read returns nothing.
 * Blocks are also stored in an HTML comment in case the custom type is dropped.
 */
export async function writeClipboardPayload(payload: ClipboardWritePayload): Promise<void> {
  const blocks = typeof payload.blocks === 'string' ? payload.blocks : '';
  const html = htmlWithBlocksComment(payload.html.length > 0 ? payload.html : payload.text, blocks);
  const entries: Record<string, Blob> = {
    'text/plain': textBlob(payload.text, 'text/plain'),
    'text/html': textBlob(html, 'text/html'),
  };
  if (blocks.length > 0) {
    entries[OBELISK_BLOCKS_MIME] = textBlob(blocks, OBELISK_BLOCKS_MIME);
    try {
      await writeEntries(entries);
      return;
    } catch {
      delete entries[OBELISK_BLOCKS_MIME];
    }
  }
  await writeEntries(entries);
}
