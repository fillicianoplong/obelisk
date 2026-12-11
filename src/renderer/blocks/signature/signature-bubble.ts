import type { EditorView } from 'prosemirror-view';
import {
  DEFAULT_INK,
  DEFAULT_PEN_SIZE,
  type PenWidthKey,
} from '../../../shared/drawing/strokes.js';
import { BubbleToolbar, bubbleButton } from '../bubble/bubble-toolbar.js';
import { registerSharedBlockLayoutTools } from '../bubble/shared-block-layout-tools.js';
import { registerSharedTextFormatTools } from '../bubble/shared-text-format-tools.js';
import { DrawingToolbar, type DrawingToolbarToolState } from '../drawing/toolbar.js';
import { writeSignatureInkPreset } from './signature-ink-preset.js';
import { editorMenuCommand } from '../../editor/menu-commands.js';
import { requestShellCommand } from '../../editor/editor-command-event.js';

export class SignatureBubble {
  readonly toolbar: BubbleToolbar;

  readonly drawingToolbar: DrawingToolbar;

  private readonly toolState: DrawingToolbarToolState = {
    tool: 'pen',
    color: DEFAULT_INK,
    widthKey: 'medium' satisfies PenWidthKey,
    width: DEFAULT_PEN_SIZE,
  };

  constructor(view: EditorView) {
    writeSignatureInkPreset(this.toolState);
    const doc = view.dom.ownerDocument;
    this.toolbar = new BubbleToolbar({ ariaLabel: 'Signature', ownerDocument: doc });
    const runFormat = (menuId: string) => {
      view.focus();
      editorMenuCommand(menuId)?.(view.state, view.dispatch.bind(view), view);
      view.focus();
    };
    registerSharedTextFormatTools(this.toolbar, doc, runFormat, view);
    this.toolbar.divider('div-signature-format', true);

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
      requestShellCommand('signature-change', doc.defaultView, undefined, 'draw');
    });
    this.toolbar.register({ id: 'redraw', node: redraw });

    const saved = bubbleButton(doc, {
      label: 'Saved signatures',
      icon: 'Bookmark',
      title: 'Saved signatures',
    });
    onTool(saved);
    saved.addEventListener('click', () => {
      requestShellCommand('signature-saved', doc.defaultView);
    });
    this.toolbar.register({ id: 'saved', node: saved });

    this.toolbar.divider('div-signature-ink', true);
    this.drawingToolbar = new DrawingToolbar({
      hostToolbar: this.toolbar,
      ownerDocument: doc,
      getState: () => this.toolState,
      setState: (patch) => {
        Object.assign(this.toolState, patch);
        writeSignatureInkPreset(this.toolState);
        this.drawingToolbar.sync();
      },
      onUndo: () => {},
      onRedo: () => {},
      onClear: () => {},
      onToolActivate: () => {
        this.drawingToolbar.sync();
      },
    });

    registerSharedBlockLayoutTools(this.toolbar, doc, view, { dividerId: 'div-signature-layout' });
  }

  destroy(): void {
    this.drawingToolbar.destroy();
    this.toolbar.destroy();
  }
}