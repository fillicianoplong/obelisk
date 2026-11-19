import { Plugin, TextSelection } from 'prosemirror-state';
import { colorPickerOpen } from '../blocks/bubble/color-swatch-menu.js';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { BubbleToolbar } from '../blocks/bubble/bubble-toolbar.js';
import { registerSharedTextFormatTools, syncSharedTextFormatTools } from '../blocks/bubble/shared-text-format-tools.js';
import { dockBubbleRoot, globalToolbarEnabled, parkBubble } from '../blocks/bubble/global-toolbar-dock.js';
import { CODE_LANGUAGE_OPTIONS } from './code-highlight.js';
import { formatMenuCommand } from './format-commands.js';
import { codeArrowMove } from './keymap/code-tab.js';
import { isNodeSelection, isTextSelection } from './selection-kind.js';
import { preferredToolbarLabel } from './global-block-toolbar-plugin.js';

const CODE_BUBBLE_LABEL = 'Code';

interface CodeBlockHit {
  pos: number;
  language: string;
}

function foreignStructuredBlockSelected(state: EditorState): boolean {
  const { selection } = state;
  return isNodeSelection(selection)
    && selection.node.type.name === 'structured_block';
}

function codeBlockHit(state: EditorState): CodeBlockHit | null {
  if (foreignStructuredBlockSelected(state)) {
    return null;
  }
  const { selection } = state;
  if (isNodeSelection(selection) && selection.node.type.spec.code === true) {
    const language = typeof selection.node.attrs.language === 'string' ? selection.node.attrs.language : '';
    return { pos: selection.from, language };
  }
  if (!isTextSelection(selection) || selection.$from.parent.type.spec.code !== true) {
    return null;
  }
  const language = typeof selection.$from.parent.attrs.language === 'string'
    ? selection.$from.parent.attrs.language
    : '';
  return { pos: selection.$from.before(), language };
}

function selectValue(select: HTMLSelectElement): string {
  const chosen = [...select.querySelectorAll('option')].find((option) => option.selected);
  if (chosen !== undefined) {
    return chosen.value;
  }
  try {
    return select.value;
  } catch {
    return '';
  }
}

function setSelectValue(select: HTMLSelectElement, value: string): void {
  for (const option of select.querySelectorAll('option')) {
    option.selected = option.value === value;
  }
  try {
    select.value = value;
  } catch {
    // Some DOM stubs expose value as a getter until an option is selected.
  }
}

function documentFocused(doc: Document, view: EditorView, toolbar: HTMLElement): boolean {
  if (colorPickerOpen(doc)) {
    return true;
  }
  if (typeof doc.hasFocus === 'function' && doc.hasFocus()) {
    return true;
  }
  const active = doc.activeElement;
  if (active !== null && (view.dom.contains(active) || toolbar.contains(active))) {
    return true;
  }
  return view.hasFocus();
}

// Table cells and column fields are focusable elements inside the editor. The
// selection stays in the code block while one of them has focus, so the
// toolbar must go by where focus is, not only by the selection.
function focusLeftCodeBlock(doc: Document, view: EditorView, toolbar: HTMLElement): boolean {
  const active = doc.activeElement;
  if (active === null || active === doc.body || active === view.dom || toolbar.contains(active)) {
    return false;
  }
  const inside = view.dom.contains(active);
  return inside && active.closest('pre[data-code-block]') === null;
}

export function codeBlockToolbarPlugin(): Plugin {
  return new Plugin({
    view(view) {
      const doc = view.dom.ownerDocument;
      const toolbar = new BubbleToolbar({ ariaLabel: CODE_BUBBLE_LABEL, ownerDocument: doc });
      const run = (menuId: string) => {
        formatMenuCommand(menuId)?.(view.state, view.dispatch.bind(view));
        view.focus();
      };
      registerSharedTextFormatTools(toolbar, doc, run);
      toolbar.divider('code-tools', true);
      toolbar.section('code-section', 'Code');

      const wrap = doc.createElement('span');
      wrap.className = 'select-wrap';
      const select = doc.createElement('select');
      select.className = 'bubble-select';
      select.setAttribute('aria-label', 'Language');
      for (const option of CODE_LANGUAGE_OPTIONS) {
        const item = doc.createElement('option');
        item.value = option.id;
        item.textContent = option.label;
        select.append(item);
      }
      let pinnedPos: number | null = null;
      let pinnedCaret: number | null = null;
      const rememberCodeCaret = (state: EditorState) => {
        const hit = codeBlockHit(state);
        if (hit !== null) {
          pinnedPos = hit.pos;
        }
        if (state.selection instanceof TextSelection && state.selection.$from.parent.type.spec.code === true) {
          pinnedCaret = state.selection.from;
        }
      };
      select.addEventListener('pointerdown', () => {
        rememberCodeCaret(view.state);
      });
      select.addEventListener('focus', () => {
        rememberCodeCaret(view.state);
      });
      const forwardArrowToCode = (event: KeyboardEvent) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
          return;
        }
        if (doc.activeElement !== select && event.target !== select) {
          return;
        }
        let state = view.state;
        if (!(state.selection instanceof TextSelection) || state.selection.$from.parent.type.spec.code !== true) {
          if (pinnedCaret === null) {
            return;
          }
          state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, pinnedCaret)));
        }
        if (codeBlockHit(state) === null && pinnedPos !== null) {
          const node = state.doc.nodeAt(pinnedPos);
          if (node !== null && node.type.spec.code === true) {
            const fallback = pinnedCaret ?? pinnedPos + 1;
            state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, fallback)));
          }
        }
        event.preventDefault();
        event.stopPropagation();
        const dir = event.key === 'ArrowLeft' ? 'left'
          : event.key === 'ArrowRight' ? 'right'
            : event.key === 'ArrowUp' ? 'up' : 'down';
        codeArrowMove(dir)(state, (tr) => {
          view.dispatch(tr);
          if (view.state.selection instanceof TextSelection) {
            pinnedCaret = view.state.selection.from;
          }
        });
        view.focus();
      };
      select.addEventListener('keydown', forwardArrowToCode);
      doc.addEventListener('keydown', forwardArrowToCode, true);
      const win = doc.defaultView;
      win?.addEventListener('keydown', forwardArrowToCode, true);
      select.addEventListener('change', () => {
        const hit = codeBlockHit(view.state);
        const pos = hit?.pos ?? pinnedPos;
        if (pos === null) {
          return;
        }
        const node = view.state.doc.nodeAt(pos);
        if (node === null || node.type.spec.code !== true) {
          return;
        }
        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, {
          ...node.attrs,
          language: selectValue(select),
        }));
        view.focus();
      });
      wrap.append(select);
      toolbar.register({ id: 'code-language', node: wrap, pinned: true });
      doc.body.append(toolbar.root);

      let syncGeneration = 0;
      const sync = () => {
        if (!view.dom.isConnected) {
          return;
        }
        const hit = codeBlockHit(view.state);
        const owner = preferredToolbarLabel(view);
        const show = hit !== null
          && owner === 'Code'
          && documentFocused(doc, view, toolbar.root)
          && !focusLeftCodeBlock(doc, view, toolbar.root);
        toolbar.setPortaledVisible(show);
        if (!show) {
          if (toolbar.root.classList.contains('bubble--docked')) {
            parkBubble(toolbar.root);
          }
          return;
        }
        if (doc.activeElement !== select && selectValue(select) !== hit.language) {
          setSelectValue(select, hit.language);
        }
        const row = doc.querySelector('[data-global-toolbar-row]');
        const layoutHost = row instanceof HTMLElement ? row : view.dom;
        toolbar.bindHost(layoutHost);
        if (globalToolbarEnabled(doc)) {
          if (!toolbar.root.isConnected) {
            doc.body.append(toolbar.root);
          }
          dockBubbleRoot(toolbar.root);
          if (row instanceof HTMLElement) {
            toolbar.root.style.maxWidth = `${row.clientWidth}px`;
          }
        }
        toolbar.layout();
        syncSharedTextFormatTools(toolbar.root, view.state);
      };

      const onFocusIn = () => {
        const generation = ++syncGeneration;
        queueMicrotask(() => {
          if (generation !== syncGeneration || !view.dom.isConnected) {
            return;
          }
          sync();
        });
      };
      doc.addEventListener('focusin', onFocusIn);
      sync();
      return {
        update() {
          sync();
        },
        destroy() {
          syncGeneration += 1;
          doc.removeEventListener('focusin', onFocusIn);
          select.removeEventListener('keydown', forwardArrowToCode);
          doc.removeEventListener('keydown', forwardArrowToCode, true);
          win?.removeEventListener('keydown', forwardArrowToCode, true);
          toolbar.destroy();
          toolbar.root.remove();
        },
      };
    },
  });
}
