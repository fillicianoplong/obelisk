import { clipboard } from 'electron';
import { OBELISK_BLOCKS_MIME } from '../../shared/clipboard.js';

export interface ClipboardWritePayload {
  text: string;
  html: string;
  blocks?: string;
}

/** Write menu Copy to the OS clipboard so a later menu Paste can read it in the main process. */
export async function writeClipboardPayload(payload: ClipboardWritePayload): Promise<void> {
  const types = ['text/plain', 'text/html'];
  if (typeof payload.blocks === 'string' && payload.blocks.length > 0) {
    types.push(OBELISK_BLOCKS_MIME);
  }
  const html = payload.html.length > 0 ? payload.html : payload.text;
  const blobFor = (value: string, mime: string): Blob => new Blob([value], { type: mime });
  const item = {
    types,
    getType: async (type: string): Promise<Blob> => {
      if (type === 'text/plain') {
        return blobFor(payload.text, 'text/plain');
      }
      if (type === 'text/html') {
        return blobFor(html, 'text/html');
      }
      if (type === OBELISK_BLOCKS_MIME && typeof payload.blocks === 'string') {
        return blobFor(payload.blocks, OBELISK_BLOCKS_MIME);
      }
      return blobFor('', 'text/plain');
    },
  } as Electron.ClipboardItem;
  await clipboard.write([item]);
}