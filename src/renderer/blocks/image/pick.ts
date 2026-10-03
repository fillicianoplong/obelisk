import type { EditorView } from 'prosemirror-view';
import { requestShellCommand } from '../../editor/editor-command-event.js';

export function runImagePick(view: EditorView): void {
  requestShellCommand('insert-image-dialog', view.dom.ownerDocument.defaultView);
}