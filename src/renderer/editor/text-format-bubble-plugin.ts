import { Plugin, TextSelection } from 'prosemirror-state';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { BubbleToolbar, bubbleButton } from '../blocks/bubble/bubble-toolbar.js';
import { formatMenuCommand } from './format-commands.js';
import { watchOutsidePress } from '../shell/outside-press.js';
import { globalToolbarEnabled } from '../blocks/bubble/global-toolbar-dock.js';

const BUBBLE_GAP = 6;
const SUPPRESS_MS = 200;

function caretInFormatBubbleBlock(state: EditorState): boolean {
  const { selection } = state;
  if (!(selection instanceof TextSelection)) {
    return false;
  }
  const parent = selection.$from.parent;
  return parent.isTextblock && (parent.type.name === 'paragraph' || parent.type.name === 'heading');
}

function blockDomForSelection(view: EditorView): HTMLElement | null {
  const index = view.state.selection.$from.index(0);
  const child = view.dom.children[index];
  return child instanceof HTMLElement ? child : null;
}

export function textFormatBubblePlugin(): Plugin {
  let suppressedUntil = 0;
  return new Plugin({
    view(view) {
      const doc = view.dom.ownerDocument;
      const region = view.dom.closest('.page-region, .pageless-region') ?? view.dom.parentElement;
      if (!(region instanceof HTMLElement)) {
        return {};
      }
      const toolbar = new BubbleToolbar({ ariaLabel: 'Text format', ownerDocument: doc });
      toolbar.root.classList.add('text-format-bubble');
      toolbar.root.hidden = true;
      region.append(toolbar.root);
      const items: { id: string; menu: string; icon: Parameters<typeof bubbleButton>[1]['icon'] }[] = [
        { id: 'bold', menu: 'format-bold', icon: 'Bold' },
        { id: 'italic', menu: 'format-italic', icon: 'Italic' },
        { id: 'underline', menu: 'format-underline', icon: 'Underline' },
      ];
      for (const item of items) {
        const button = bubbleButton(doc, { label: item.id, icon: item.icon });
        button.addEventListener('mousedown', (event) => {
          event.preventDefault();
        });
        button.addEventListener('click', () => {
          formatMenuCommand(item.menu)?.(view.state, view.dispatch.bind(view));
          view.focus();
        });
        toolbar.register({ id: item.id, node: button });
      }
      toolbar.divider('div-marks');
      const alignSeg = doc.createElement('div');
      alignSeg.className = 'bubble-seg';
      alignSeg.setAttribute('role', 'group');
      alignSeg.setAttribute('aria-label', 'Alignment');
      for (const [id, menu, icon] of [
        ['align-left', 'format-align-left', 'AlignLeft'],
        ['align-center', 'format-align-center', 'AlignCenter'],
        ['align-right', 'format-align-right', 'AlignRight'],
        ['align-justify', 'format-align-justify', 'AlignJustify'],
      ] as const) {
        const button = bubbleButton(doc, { label: id, icon });
        button.addEventListener('mousedown', (event) => event.preventDefault());
        button.addEventListener('click', () => {
          formatMenuCommand(menu)?.(view.state, view.dispatch.bind(view));
          view.focus();
        });
        alignSeg.append(button);
      }
      toolbar.register({ id: 'align', node: alignSeg, pinned: true });

      const place = () => {
        const host = blockDomForSelection(view);
        if (host === null || toolbar.root.hidden) {
          return;
        }
        const hostRect = host.getBoundingClientRect();
        const regionRect = region.getBoundingClientRect();
        toolbar.root.style.position = 'absolute';
        const width = toolbar.root.offsetWidth > 0 ? toolbar.root.offsetWidth : 240;
        const height = toolbar.root.offsetHeight > 0 ? toolbar.root.offsetHeight : 36;
        const left = hostRect.left - regionRect.left + hostRect.width / 2 - width / 2;
        const top = hostRect.top - regionRect.top - height - BUBBLE_GAP;
        toolbar.root.style.left = `${Math.max(4, Math.min(left, region.clientWidth - width - 4))}px`;
        toolbar.root.style.top = `${Math.max(4, top)}px`;
      };

      const sync = () => {
        const docFocused = typeof doc.hasFocus === 'function'
          ? doc.hasFocus()
          : true;
        const show = !globalToolbarEnabled(doc)
          && caretInFormatBubbleBlock(view.state)
          && Date.now() >= suppressedUntil
          && region.contains(view.dom)
          && docFocused;
        toolbar.root.hidden = !show;
        if (show) {
          toolbar.layout();
          place();
        }
      };

      const stopOutside = watchOutsidePress(doc.defaultView ?? doc, {
        isOpen: () => !toolbar.root.hidden,
        isInside(target) {
          return target !== null && toolbar.root.contains(target);
        },
        onOutside() {
          suppressedUntil = Date.now() + SUPPRESS_MS;
          toolbar.root.hidden = true;
        },
      });

      doc.defaultView?.addEventListener('resize', place, { passive: true });
      region.addEventListener('scroll', place, { passive: true, capture: true });

      return {
        update() {
          sync();
        },
        destroy() {
          stopOutside();
          doc.defaultView?.removeEventListener('resize', place);
          region.removeEventListener('scroll', place, true);
          toolbar.root.remove();
        },
      };
    },
  });
}