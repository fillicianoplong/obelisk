import type { Node as ProseNode } from 'prosemirror-model';
import type { NodeView, ViewMutationRecord } from 'prosemirror-view';

function applyPreAttrs(pre: HTMLElement, node: ProseNode): void {
  const blockId = String(node.attrs.blockId ?? '');
  pre.dataset.blockId = blockId;
  pre.dataset.codeBlock = 'true';
  const language = typeof node.attrs.language === 'string' ? node.attrs.language : '';
  if (language.length > 0) {
    pre.dataset.language = language;
  } else {
    delete pre.dataset.language;
  }
}

export class CodeBlockView implements NodeView {
  dom: HTMLElement;

  contentDOM: HTMLElement;

  private pre: HTMLElement;

  private node: ProseNode;

  constructor(node: ProseNode) {
    this.node = node;
    this.dom = document.createElement('div');
    this.dom.className = 'code-block-host';
    this.pre = document.createElement('pre');
    this.pre.setAttribute('spellcheck', 'false');
    applyPreAttrs(this.pre, node);
    this.contentDOM = document.createElement('code');
    this.contentDOM.setAttribute('spellcheck', 'false');
    this.pre.append(this.contentDOM);
    this.dom.append(this.pre);
  }

  update(node: ProseNode): boolean {
    if (node.type !== this.node.type) {
      return false;
    }
    this.node = node;
    applyPreAttrs(this.pre, node);
    return true;
  }

  ignoreMutation(record: ViewMutationRecord): boolean {
    if (record.type === 'selection') {
      return false;
    }
    const target = record.target;
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    if (target.classList.contains('page-flow-spacer')) {
      return true;
    }
    return target.closest('.page-flow-spacer') !== null;
  }

  destroy(): void {
    // Host nodes are removed with the editor.
  }
}

export function codeBlockNodeView(node: ProseNode): CodeBlockView {
  return new CodeBlockView(node);
}