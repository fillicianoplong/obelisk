import type { EditorView } from 'prosemirror-view';
import { bubbleButton } from './bubble-toolbar.js';
import type { CommonToolSink } from './shared-text-format-tools.js';
import { runFormat } from './run-format.js';

/** Alignment and indent controls reused on image, drawing, diagram, and signature toolbars. */
export function registerSharedBlockLayoutTools(
  toolbar: CommonToolSink,
  doc: Document,
  view: EditorView,
  options?: { dividerId?: string },
): void {
  const dividerId = options?.dividerId ?? 'div-block-layout';
  toolbar.divider(dividerId, true);
  const onTool = (node: HTMLElement) => {
    node.addEventListener('mousedown', (event) => event.preventDefault());
  };
  for (const align of [
    { id: 'align-left', menu: 'format-align-left', icon: 'AlignLeft', title: 'Align left' },
    { id: 'align-center', menu: 'format-align-center', icon: 'AlignCenter', title: 'Align center' },
    { id: 'align-right', menu: 'format-align-right', icon: 'AlignRight', title: 'Align right' },
  ] as const) {
    const btn = bubbleButton(doc, { label: align.title, icon: align.icon, title: align.title });
    onTool(btn);
    btn.addEventListener('click', () => runFormat(view, align.menu));
    toolbar.register({ id: align.id, node: btn });
  }
  const indent = doc.createElement('div');
  indent.className = 'bubble-group';
  indent.setAttribute('role', 'group');
  indent.setAttribute('aria-label', 'Indent');
  for (const row of [
    { menu: 'format-indent-decrease', icon: 'IndentDecrease', title: 'Decrease indent' },
    { menu: 'format-indent-increase', icon: 'IndentIncrease', title: 'Increase indent' },
  ] as const) {
    const btn = bubbleButton(doc, { label: row.title, icon: row.icon, title: row.title });
    onTool(btn);
    btn.addEventListener('click', () => runFormat(view, row.menu));
    indent.append(btn);
  }
  toolbar.register({ id: 'indent', node: indent });
}