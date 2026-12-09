import type { EditorView } from 'prosemirror-view';
import type { ImagePickResult } from '../../../shared/ipc/types.js';
import { requestShellCommand } from '../../editor/editor-command-event.js';
import { applyPickedImage, replaceImageAssetAt } from './commands.js';
import { assetFromPicked } from './assets.js';
import { suppressClipboardImagePaste } from './paste-guard.js';

function reportImageNotice(view: EditorView, message: string): void {
  requestShellCommand('image-notice', view.dom.ownerDocument.defaultView, message);
}

/** Insert > Image uses the main-process picker; tests force a path with OBELISK_IMAGE_PICK_PATH. */
export function runImagePick(view: EditorView): void {
  void window.obelisk['image:pick']().then((result: ImagePickResult) => {
    if (view.isDestroyed) {
      return;
    }
    if (result.status === 'cancelled') {
      return;
    }
    if (result.status === 'refused' || result.status === 'error') {
      reportImageNotice(view, result.message);
      return;
    }
    if (result.status === 'ok') {
      suppressClipboardImagePaste();
      applyPickedImage(result.image)(view.state, view.dispatch.bind(view), view);
    }
  }).catch(() => {
    if (!view.isDestroyed) {
      reportImageNotice(view, 'The image could not be opened.');
    }
  });
}
/** Replace > Image opens the same picker as Insert > Image and swaps the picture in place. */
export function runImageReplace(view: EditorView, blockId: string): void {
  void window.obelisk['image:pick']().then((result: ImagePickResult) => {
    if (view.isDestroyed || result.status === 'cancelled') {
      return;
    }
    if (result.status === 'refused' || result.status === 'error') {
      reportImageNotice(view, result.message);
      return;
    }
    if (result.status === 'ok' && !replaceImageAssetAt(view, blockId, assetFromPicked(result.image))) {
      reportImageNotice(view, 'The image could not be replaced.');
    }
  }).catch(() => {
    if (!view.isDestroyed) {
      reportImageNotice(view, 'The image could not be opened.');
    }
  });
}
