import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';
import { paintFormulaPreview } from './preview.js';

/**
 * Renders inline LaTeX with KaTeX inside the paragraph flow.
 */
export class InlineFormulaView implements NodeView {
  dom: HTMLElement;

  private node: ProseNode;

  constructor(node: ProseNode, view: EditorView) {
    this.node = node;
    const owner = view.dom.ownerDocument;
    this.dom = owner.createElement('span');
    this.dom.className = 'inline-equation';
    this.dom.dataset.inlineEquation = 'true';
    this.dom.setAttribute('contenteditable', 'false');
    this.render(node);
  }

  private render(node: ProseNode): void {
    this.node = node;
    const latex = String(node.attrs.latex ?? '');
    this.dom.dataset.latex = latex;
    paintFormulaPreview(this.dom, latex, false);
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    this.render(node);
    return true;
  }

  ignoreMutation(): boolean {
    return true;
  }
}