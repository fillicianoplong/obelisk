import type { Node as ProseNode } from 'prosemirror-model';
import { NodeSelection } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import { parsePayload, stringifyPayload } from '../structured/payload.js';
import { blockStartPos } from '../table/position.js';
import { parseFormulaPayload } from './document.js';
import { closeEquationDialog, openEquationDialog } from './equation-dialog.js';
import { paintFormulaPreview } from './preview.js';

function payloadWantsEditing(node: ProseNode): boolean {
  const payload = parsePayload(node.attrs.payload);
  return payload?.editing === true;
}

/**
 * The document shows the rendered equation only. Editing happens in a dialog
 * with the LaTeX source and a live preview.
 */
export class EquationBlockView implements NodeView {
  dom: HTMLElement;

  private readonly preview: HTMLElement;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private node: ProseNode;

  private dialogOpen = false;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    const doc = view.dom.ownerDocument;
    this.dom = doc.createElement('div');
    this.dom.className = 'equation-block';
    this.dom.dataset.blockType = 'formula';
    this.dom.dataset.equationBlock = 'true';
    this.preview = doc.createElement('div');
    this.preview.className = 'equation-preview';
    this.preview.setAttribute('aria-live', 'polite');
    this.dom.append(this.preview);
    this.render(node);
    this.dom.addEventListener('mousedown', (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.selectEquationBlock();
    });
    this.dom.addEventListener('dblclick', (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      this.selectEquationBlock();
      this.openDialog();
    });
    if (payloadWantsEditing(node)) {
      queueMicrotask(() => this.beginPendingInitialEdit());
    }
  }

  /** Open the editor once after insert (`editing` payload); do not reopen on later remounts. */
  private beginPendingInitialEdit(): void {
    if (!payloadWantsEditing(this.node)) {
      return;
    }
    this.clearEditingFlag();
    this.openDialog();
  }

  private clearEditingFlag(): void {
    if (!payloadWantsEditing(this.node)) {
      return;
    }
    this.writeLatex(this.currentLatex(), false);
  }

  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode');
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
  }

  private blockIndex(): number | null {
    const pos = this.getPos();
    if (pos === undefined) {
      return null;
    }
    return this.view.state.doc.resolve(pos).index(0);
  }

  private selectEquationBlock(): void {
    const index = this.blockIndex();
    if (index === null) {
      return;
    }
    let pos = 0;
    for (let i = 0; i < index; i += 1) {
      pos += this.view.state.doc.child(i).nodeSize;
    }
    const sel = this.view.state.selection;
    if (sel instanceof NodeSelection && sel.from === pos) {
      this.selectNode();
      return;
    }
    const tr = this.view.state.tr
      .setSelection(NodeSelection.create(this.view.state.doc, pos))
      .setMeta('pointer', true);
    this.view.dispatch(tr);
    this.selectNode();
  }

  private currentLatex(): string {
    return parseFormulaPayload(this.node.attrs)?.latex ?? '';
  }

  private writeLatex(latex: string, editing = false): void {
    const blockIndex = this.blockIndex();
    if (blockIndex === null) {
      return;
    }
    const current = this.currentLatex();
    const wasEditing = payloadWantsEditing(this.node);
    if (latex === current && wasEditing === editing) {
      paintFormulaPreview(this.preview, latex);
      this.dom.dataset.empty = latex.trim().length === 0 ? 'true' : 'false';
      return;
    }
    const pos = blockStartPos(this.view.state.doc, blockIndex);
    const payload: { latex: string; editing?: true } = { latex };
    if (editing) {
      payload.editing = true;
    }
    const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      payload: stringifyPayload(payload),
    });
    this.view.dispatch(tr);
  }

  private openDialog(): void {
    if (this.dialogOpen) {
      return;
    }
    this.dialogOpen = true;
    const latex = this.currentLatex();
    openEquationDialog({
      latex,
      ownerDocument: this.dom.ownerDocument,
      onApply: (next) => {
        this.dialogOpen = false;
        if (next.trim().length === 0) {
          this.clearEditingFlag();
          return;
        }
        this.writeLatex(next, false);
      },
      onCancel: () => {
        this.dialogOpen = false;
        this.writeLatex(this.currentLatex(), false);
      },
    });
  }

  private render(node: ProseNode): void {
    this.node = node;
    const latex = parseFormulaPayload(node.attrs)?.latex ?? '';
    this.dom.dataset.empty = latex.trim().length === 0 ? 'true' : 'false';
    paintFormulaPreview(this.preview, latex);
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type || node.attrs.blockType !== 'formula') {
      return false;
    }
    this.render(node);
    return true;
  }

  stopEvent(event: Event): boolean {
    const target = event.target;
    if (event.type === 'mousedown' && target instanceof Node && this.dom.contains(target)) {
      return true;
    }
    if (event.type === 'dblclick' && target instanceof Node && this.dom.contains(target)) {
      return true;
    }
    return false;
  }

  ignoreMutation(): boolean {
    return true;
  }

  destroy(): void {
    if (this.dialogOpen) {
      closeEquationDialog();
      this.dialogOpen = false;
    }
  }
}
