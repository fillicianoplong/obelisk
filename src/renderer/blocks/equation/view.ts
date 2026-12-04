import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';
import { renderFormulaLatex } from '../../../shared/formula/render.js';
import { landCaretBesideExitBlockCommand } from '../../editor/structured-block-caret.js';
import { parsePayload, stringifyPayload } from '../structured/payload.js';
import { blockStartPos } from '../table/position.js';
import { parseFormulaPayload } from './document.js';

function paintPreview(preview: HTMLElement, latex: string): void {
  const result = renderFormulaLatex(latex, true);
  preview.replaceChildren();
  if (result.ok) {
    preview.classList.remove('equation-error');
    preview.insertAdjacentHTML('afterbegin', result.html);
    return;
  }
  preview.classList.add('equation-error');
  const message = document.createElement('span');
  message.className = 'equation-error-text';
  message.textContent = result.error ?? 'The equation could not be rendered.';
  preview.append(message);
}

function payloadWantsEditing(node: ProseNode): boolean {
  const payload = parsePayload(node.attrs.payload);
  return payload?.editing === true;
}

/**
 * Inline equation field. The LaTeX line stays in the block while it is being
 * edited, with the rendered math directly under it. It closes only when the
 * user leaves the field, not when a document update blurs it for a moment.
 */
export class EquationBlockView implements NodeView {
  dom: HTMLElement;

  private readonly source: HTMLInputElement;

  private readonly preview: HTMLElement;

  private readonly view: EditorView;

  private readonly getPos: () => number | undefined;

  private node: ProseNode;

  /** A new equation starts open so the field is on the page. */
  private pinned = false;

  /** The field has been focused, so leaving it may close the editor. */
  private engaged = false;

  private suppressLeave = false;

  private closing = false;

  constructor(node: ProseNode, view: EditorView, getPos: () => number | undefined) {
    this.node = node;
    this.view = view;
    this.getPos = getPos;
    this.pinned = payloadWantsEditing(node);
    this.dom = document.createElement('div');
    this.dom.className = 'equation-block';
    this.dom.dataset.blockType = 'formula';
    this.dom.dataset.equationBlock = 'true';
    this.dom.dataset.mode = this.pinned ? 'edit' : 'display';

    this.source = document.createElement('input');
    this.source.type = 'text';
    this.source.className = 'equation-source';
    this.source.setAttribute('aria-label', 'LaTeX source');
    this.source.spellcheck = false;
    this.source.autocomplete = 'off';

    this.preview = document.createElement('div');
    this.preview.className = 'equation-preview';
    this.preview.setAttribute('aria-live', 'polite');

    this.dom.append(this.source, this.preview);
    this.render(node);
    this.source.addEventListener('input', () => this.commitSource());
    this.source.addEventListener('focus', () => {
      this.engaged = true;
      this.dom.dataset.mode = 'edit';
    });
    this.source.addEventListener('blur', () => {
      this.commitSource();
      queueMicrotask(() => this.leaveIfOutside());
    });
    this.source.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key !== 'Enter' && event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      this.commitSource();
      this.closeEditor();
      this.moveCaretAfterBlock();
    });
    this.dom.addEventListener('mousedown', (event) => {
      if (event.button !== 0) {
        return;
      }
      const target = event.target;
      if (target === this.source || (target instanceof Node && this.source.contains(target))) {
        this.engaged = true;
        this.dom.dataset.mode = 'edit';
        return;
      }
      event.preventDefault();
      this.openEditor();
    });
  }

  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode');
    this.openEditor();
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
    const active = this.dom.ownerDocument.activeElement;
    if (active !== this.source && !this.pinned) {
      this.closeEditor();
    }
  }

  private blockIndex(): number | null {
    const pos = this.getPos();
    if (pos === undefined) {
      return null;
    }
    return this.view.state.doc.resolve(pos).index(0);
  }

  private openEditor(): void {
    this.engaged = true;
    this.closing = false;
    this.dom.dataset.mode = 'edit';
    this.source.focus();
  }

  private closeEditor(): void {
    this.pinned = false;
    this.engaged = false;
    this.closing = true;
    this.dom.dataset.mode = 'display';
    this.clearEditingFlag();
    this.closing = false;
  }

  private leaveIfOutside(): void {
    if (this.suppressLeave || this.closing || !this.engaged) {
      return;
    }
    const active = this.dom.ownerDocument.activeElement;
    if (active === this.source || (active instanceof Node && this.dom.contains(active))) {
      return;
    }
    this.closeEditor();
  }

  private moveCaretAfterBlock(): void {
    const index = this.blockIndex();
    if (index === null) {
      return;
    }
    const command = landCaretBesideExitBlockCommand(index, 'after');
    command(this.view.state, (tr) => {
      this.view.dispatch(tr);
      this.view.focus();
    });
  }

  private clearEditingFlag(): void {
    if (!payloadWantsEditing(this.node)) {
      return;
    }
    const blockIndex = this.blockIndex();
    if (blockIndex === null) {
      return;
    }
    const pos = blockStartPos(this.view.state.doc, blockIndex);
    const latex = this.source.value;
    const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      payload: stringifyPayload({ latex }),
    });
    this.suppressLeave = true;
    this.view.dispatch(tr);
    this.suppressLeave = false;
  }

  private commitSource(): void {
    const blockIndex = this.blockIndex();
    if (blockIndex === null) {
      return;
    }
    const latex = this.source.value;
    const current = parseFormulaPayload(this.node.attrs)?.latex ?? '';
    if (latex === current) {
      paintPreview(this.preview, latex);
      return;
    }
    const pos = blockStartPos(this.view.state.doc, blockIndex);
    const payload: { latex: string; editing?: true } = { latex };
    if (this.pinned || payloadWantsEditing(this.node)) {
      payload.editing = true;
    }
    const start = this.source.selectionStart;
    const end = this.source.selectionEnd;
    const tr = this.view.state.tr.setNodeMarkup(pos, undefined, {
      ...this.node.attrs,
      payload: stringifyPayload(payload),
    });
    this.suppressLeave = true;
    this.view.dispatch(tr);
    this.suppressLeave = false;
    if (this.dom.dataset.mode === 'edit' && this.dom.ownerDocument.activeElement !== this.source) {
      this.source.focus();
      if (start !== null && end !== null && typeof this.source.setSelectionRange === 'function') {
        this.source.setSelectionRange(start, end);
      }
    }
    paintPreview(this.preview, latex);
  }

  private render(node: ProseNode): void {
    this.node = node;
    const formula = parseFormulaPayload(node.attrs);
    const latex = formula?.latex ?? '';
    if (this.source.value !== latex && this.dom.ownerDocument.activeElement !== this.source) {
      this.source.value = latex;
    }
    paintPreview(this.preview, latex);
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type || node.attrs.blockType !== 'formula') {
      return false;
    }
    this.render(node);
    if ((this.pinned || this.engaged) && !this.closing) {
      this.dom.dataset.mode = 'edit';
    }
    return true;
  }

  stopEvent(event: Event): boolean {
    const target = event.target;
    if (target === this.source || (target instanceof Node && this.source.contains(target))) {
      return true;
    }
    if (event.type === 'mousedown' && target instanceof Node && this.dom.contains(target)) {
      return true;
    }
    return false;
  }

  ignoreMutation(): boolean {
    return true;
  }
}
