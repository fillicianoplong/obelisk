import 'katex/dist/katex.min.css';
import type { Node as ProseNode } from 'prosemirror-model';
import type { EditorView, NodeView } from 'prosemirror-view';
import { drawDemoFlowchart } from '../../../shared/print/diagram-draw.js';
import { parsePayload } from '../structured/payload.js';

async function imagePngBase64(handle: string | null, sha256: string): Promise<string | null> {
  if (handle === null || sha256.length !== 64) {
    return null;
  }
  try {
    const result = await window.obelisk['file:image']({ handle, sha256 });
    if (result.status === 'ok' && result.base64.length > 0) {
      return result.base64;
    }
  } catch {
    return null;
  }
  return null;
}

function bytesToDataUrl(base64: string, mime: string): string {
  return `data:${mime};base64,${base64}`;
}

export interface ForeignViewOptions {
  tabHandle: string | null;
}

function diagramCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 120;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    drawDemoFlowchart(ctx, canvas.width, canvas.height);
  }
  return canvas;
}

class ImageForeignView implements NodeView {
  dom: HTMLElement;
  img: HTMLImageElement;

  constructor(node: ProseNode, options: ForeignViewOptions) {
    this.dom = document.createElement('figure');
    this.dom.className = 'foreign-block foreign-block-image';
    this.dom.setAttribute('data-block-id', node.attrs.blockId);
    this.dom.setAttribute('data-foreign-block', 'true');
    this.dom.setAttribute('data-block-type', 'image');
    this.dom.contentEditable = 'false';
    this.img = document.createElement('img');
    this.img.alt = '';
    this.img.decoding = 'async';
    this.dom.append(this.img);
    const payload = parsePayload(node.attrs.payload);
    const sha256 = typeof payload?.sha256 === 'string' ? payload.sha256 : '';
    const alt = typeof payload?.alt === 'string' ? payload.alt : '';
    const widthIn = typeof payload?.width === 'number' ? payload.width : 2.25;
    this.img.alt = alt;
    this.img.style.width = `${widthIn}in`;
    this.img.style.maxWidth = '100%';
    this.img.style.height = 'auto';
    void imagePngBase64(options.tabHandle, sha256).then((base64) => {
      if (base64 !== null) {
        this.img.src = bytesToDataUrl(base64, 'image/png');
      }
    });
  }

  update(): boolean {
    return false;
  }

  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode');
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
  }
}

class FormulaForeignView implements NodeView {
  dom: HTMLElement;

  constructor(node: ProseNode) {
    this.dom = document.createElement('figure');
    this.dom.className = 'foreign-block foreign-block-formula';
    this.dom.setAttribute('data-block-id', node.attrs.blockId);
    this.dom.setAttribute('data-foreign-block', 'true');
    this.dom.setAttribute('data-block-type', 'formula');
    this.dom.contentEditable = 'false';
    const payload = parsePayload(node.attrs.payload);
    const latex = typeof payload?.latex === 'string' ? payload.latex : '';
    if (latex.length > 0) {
      void import('katex').then((katex) => {
        try {
          katex.default.render(latex, this.dom, {
            output: 'html',
            throwOnError: false,
            displayMode: true,
            strict: (code: string) => (code === 'htmlExtension' ? 'error' : 'ignore'),
          });
        } catch {
          this.dom.textContent = latex;
        }
      });
    }
  }

  update(): boolean {
    return false;
  }

  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode');
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
  }
}

class DiagramForeignView implements NodeView {
  dom: HTMLElement;

  constructor(node: ProseNode) {
    this.dom = document.createElement('figure');
    this.dom.className = 'foreign-block foreign-block-diagram';
    this.dom.setAttribute('data-block-id', node.attrs.blockId);
    this.dom.setAttribute('data-foreign-block', 'true');
    this.dom.setAttribute('data-block-type', 'diagram');
    this.dom.contentEditable = 'false';
    this.dom.append(diagramCanvas());
  }

  update(): boolean {
    return false;
  }

  selectNode(): void {
    this.dom.classList.add('ProseMirror-selectednode');
  }

  deselectNode(): void {
    this.dom.classList.remove('ProseMirror-selectednode');
  }
}

export function foreignNodeViews(options: ForeignViewOptions): Record<
  string,
  (node: ProseNode, view: EditorView) => NodeView
> {
  return {
    foreign_block(node) {
      const type = node.attrs.blockType;
      if (type === 'image') {
        return new ImageForeignView(node, options);
      }
      if (type === 'formula' || type === 'equation') {
        return new FormulaForeignView(node);
      }
      if (type === 'diagram' || type === 'drawing') {
        return new DiagramForeignView(node);
      }
      return new (class implements NodeView {
        dom: HTMLElement;
        constructor() {
          this.dom = document.createElement('div');
          this.dom.className = 'foreign-block';
          this.dom.setAttribute('data-foreign-block', 'true');
          this.dom.setAttribute('data-block-id', node.attrs.blockId);
          this.dom.textContent = String(type);
        }
        update() {
          return false;
        }
      })();
    },
  };
}