import type { EditorView } from 'prosemirror-view';
import type { Node as ProseNode } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import type { Transaction } from 'prosemirror-state';
import { ReplaceStep } from 'prosemirror-transform';
import {
  paragraphFormatFromBlock,
  paragraphStyleFingerprint,
  type ParagraphFormatValue,
  type SpacePt,
} from '../../shared/schema/paragraph-defaults.js';
import type { DocumentMessage } from '../../shared/ipc/types.js';
import {
  isLineSpacingPreset,
  lineSpacingBlockCss,
  lineSpacingRuleNeedsAt,
} from '../../shared/schema/line-spacing.js';

function formatFromNode(node: ProseNode, document: DocumentMessage): ParagraphFormatValue {
  return paragraphFormatFromBlock({
    align: node.attrs.align,
    lineSpacing: node.attrs.lineSpacing,
    lineSpacingAt: node.attrs.lineSpacingAt,
    spaceBefore: node.attrs.spaceBefore,
    spaceAfter: node.attrs.spaceAfter,
    indents: {
      left: node.attrs.indentLeft,
      right: node.attrs.indentRight,
      first: node.attrs.indentFirst,
      hanging: node.attrs.indentHanging,
    },
    dontAddSpaceBetweenSameStyle: node.attrs.dontAddSpaceBetweenSameStyle,
  }, document);
}

function betweenCollapsed(prev: ParagraphFormatValue, next: ParagraphFormatValue): boolean {
  return prev.dontAddSpaceBetweenSameStyle
    && next.dontAddSpaceBetweenSameStyle
    && paragraphStyleFingerprint(prev) === paragraphStyleFingerprint(next);
}

export function inlineParagraphTextReplace(transaction: Transaction): boolean {
  if (transaction.before.childCount !== transaction.doc.childCount) {
    return false;
  }
  if (!transaction.steps.every((step) => step instanceof ReplaceStep)) {
    return false;
  }
  for (const step of transaction.steps) {
    if (!(step instanceof ReplaceStep)) {
      continue;
    }
    const $from = transaction.before.resolve(step.from);
    const $to = transaction.before.resolve(step.to);
    if ($from.parent.type.name !== 'paragraph' || $to.parent.type.name !== 'paragraph') {
      return false;
    }
    if ($from.before() !== $to.before()) {
      return false;
    }
  }
  return true;
}

const paragraphSpacingKey = new PluginKey<boolean>('paragraph-spacing');

export function paragraphSpacingPluginKey(): PluginKey<boolean> {
  return paragraphSpacingKey;
}

export function paragraphSpacingPlugin(document: () => DocumentMessage): Plugin {
  return new Plugin({
    key: paragraphSpacingKey,
    state: {
      init() {
        return false;
      },
      apply(tr) {
        if (!tr.docChanged) {
          return false;
        }
        return !inlineParagraphTextReplace(tr);
      },
    },
    view(editorView) {
      let frame = 0;
      return {
        update(view) {
          if (!paragraphSpacingKey.getState(view.state)) {
            return;
          }
          if (view.dom.classList.contains('page-measuring')) {
            return;
          }
          const win = view.dom.ownerDocument.defaultView;
          if (win === null) {
            syncParagraphSpacingDom(view, document());
            return;
          }
          if (frame !== 0) {
            return;
          }
          frame = win.requestAnimationFrame(() => {
            frame = 0;
            if (!editorView.isDestroyed) {
              syncParagraphSpacingDom(view, document());
            }
          });
        },
      };
    },
  });
}

function emptyParagraphBetweenStructured(doc: ProseNode, blockIndex: number, node: ProseNode): boolean {
  if (node.type.name !== 'paragraph' || node.content.size > 0) {
    return false;
  }
  const prev = blockIndex > 0 ? doc.child(blockIndex - 1) : null;
  const next = blockIndex < doc.childCount - 1 ? doc.child(blockIndex + 1) : null;
  // Only the gap sandwiched between two structured blocks collapses.
  // The paragraph after the last one is the line the caret stays on.
  return prev?.type.name === 'structured_block' && next?.type.name === 'structured_block';
}

function pageBreakBetween(doc: ProseNode, fromBlock: number, toBlock: number): boolean {
  for (let block = fromBlock + 1; block < toBlock; block += 1) {
    if (doc.child(block).type.name === 'page_break') {
      return true;
    }
  }
  return false;
}

export function syncParagraphSpacingDom(view: EditorView, document: DocumentMessage): number {
  const paragraphs: Array<{ el: HTMLElement; format: ParagraphFormatValue; node: ProseNode; blockIndex: number }> = [];
  view.state.doc.forEach((node, offset, blockIndex) => {
    if (node.type.name !== 'paragraph') {
      return;
    }
    const dom = view.nodeDOM(offset);
    const el = dom instanceof HTMLElement ? dom : null;
    if (el === null) {
      return;
    }
    paragraphs.push({ el, format: formatFromNode(node, document), node, blockIndex });
  });

  for (let index = 0; index < paragraphs.length; index += 1) {
    const { el, format, node, blockIndex } = paragraphs[index];
    if (emptyParagraphBetweenStructured(view.state.doc, blockIndex, node)) {
      el.dataset.effectiveSpaceBefore = '0';
      el.dataset.effectiveSpaceAfter = '0';
      el.dataset.caretOnly = 'true';
      continue;
    }
    delete el.dataset.caretOnly;
    const prev = index > 0 ? paragraphs[index - 1] : null;
    const hardBreakBefore = prev !== null
      && pageBreakBetween(view.state.doc, prev.blockIndex, blockIndex);
    let spaceBefore: SpacePt = format.spaceBefore;
    let spaceAfter: SpacePt = format.spaceAfter;
    if (prev && !hardBreakBefore && betweenCollapsed(prev.format, format)) {
      spaceBefore = Math.max(prev.format.spaceAfter, format.spaceBefore) as SpacePt;
      prev.el.dataset.effectiveSpaceAfter = '0';
    } else if (prev) {
      prev.el.dataset.effectiveSpaceAfter = String(prev.format.spaceAfter);
    }
    el.dataset.effectiveSpaceBefore = String(spaceBefore);
    const next = index < paragraphs.length - 1 ? paragraphs[index + 1] : null;
    if (next && betweenCollapsed(format, next.format)) {
      spaceAfter = 0;
    }
    el.dataset.effectiveSpaceAfter = String(spaceAfter);
    if (isLineSpacingPreset(format.lineSpacing)) {
      el.style.removeProperty('line-height');
      el.style.removeProperty('min-height');
    } else if (lineSpacingRuleNeedsAt(format.lineSpacing) && format.lineSpacingAt !== null) {
      const css = lineSpacingBlockCss(format.lineSpacing, format.lineSpacingAt);
      if (css === undefined) {
        el.style.removeProperty('line-height');
        el.style.removeProperty('min-height');
      } else {
        for (const part of css.split(';').map((piece) => piece.trim()).filter(Boolean)) {
          const colon = part.indexOf(':');
          if (colon === -1) {
            continue;
          }
          el.style.setProperty(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
        }
      }
    }
  }
  return paragraphs.length;
}