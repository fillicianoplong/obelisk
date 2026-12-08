import type { EditorView } from 'prosemirror-view';
import { BubbleToolbar, bubbleButton } from '../bubble/bubble-toolbar.js';
import { requestShellCommand } from '../../editor/editor-command-event.js';

export class SignatureBubble {
  readonly toolbar: BubbleToolbar;

  constructor(view: EditorView) {
    const doc = view.dom.ownerDocument;
    this.toolbar = new BubbleToolbar({ ariaLabel: 'Signature', ownerDocument: doc });
    const onTool = (node: HTMLElement) => {
      node.addEventListener('mousedown', (event) => event.preventDefault());
    };
    const redraw = bubbleButton(doc, {
      label: 'Redraw signature',
      icon: 'PenLine',
      title: 'Redraw signature',
    });
    onTool(redraw);
    redraw.addEventListener('click', () => {
      requestShellCommand('signature-change', doc.defaultView);
    });
    this.toolbar.register({ id: 'redraw', node: redraw });

    const saved = bubbleButton(doc, {
      label: 'Saved signatures',
      icon: 'Bookmark',
      title: 'Saved signatures',
    });
    onTool(saved);
    saved.addEventListener('click', () => {
      requestShellCommand('signature-change', doc.defaultView);
    });
    this.toolbar.register({ id: 'saved', node: saved });
  }

  destroy(): void {
    this.toolbar.destroy();
  }
}