import { DOMSerializer, type Fragment, type Schema } from 'prosemirror-model';

const HEADING_SIZE_PT: Record<string, number> = { h1: 20, h2: 16, h3: 14, h4: 12, h5: 11, h6: 10 };
const TEXT_COLOR = '#1F2630';

function addStyle(element: HTMLElement, pairs: Record<string, string>): void {
  const existing = element.getAttribute('style');
  const parts = existing ? [existing.replace(/;\s*$/, '')] : [];
  for (const [key, value] of Object.entries(pairs)) {
    parts.push(`${key}: ${value}`);
  }
  element.setAttribute('style', parts.join('; '));
}

function blockStyles(element: HTMLElement): Record<string, string> {
  const styles: Record<string, string> = {};
  const align = element.getAttribute('data-align');
  if (align && align !== 'left') {
    styles['text-align'] = align;
  }
  const left = Number(element.getAttribute('data-indent-left') ?? 0);
  if (left > 0) {
    styles['margin-left'] = `${left}in`;
  }
  const right = Number(element.getAttribute('data-indent-right') ?? 0);
  if (right > 0) {
    styles['margin-right'] = `${right}in`;
  }
  const first = Number(element.getAttribute('data-indent-first') ?? 0);
  if (first > 0) {
    styles['text-indent'] = `${first}in`;
  }
  return styles;
}

/**
 * Rewrites the editor DOM, which keeps every format in data attributes, so
 * the clipboard HTML carries its own inline styles. Word and other editors
 * ignore data attributes and class names. Headings stay real h1 to h6.
 */
export function inlineClipboardStyles(root: ParentNode): void {
  for (const element of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
    const tag = element.tagName.toLowerCase();
    if (/^h[1-6]$/.test(tag)) {
      addStyle(element, {
        color: TEXT_COLOR,
        'font-weight': 'bold',
        'font-size': `${HEADING_SIZE_PT[tag]}pt`,
        ...blockStyles(element),
      });
      continue;
    }
    if (tag === 'p' || tag === 'blockquote') {
      addStyle(element, { color: TEXT_COLOR, margin: '0', ...blockStyles(element) });
      continue;
    }
    const styles: Record<string, string> = {};
    const color = element.getAttribute('data-text-color');
    if (color) {
      styles.color = color;
    }
    const highlight = element.getAttribute('data-highlight');
    if (highlight) {
      styles['background-color'] = highlight;
      styles['mso-highlight'] = highlight;
    }
    const family = element.getAttribute('data-font-family');
    if (family) {
      styles['font-family'] = family;
    }
    const size = element.getAttribute('data-font-size');
    if (size) {
      styles['font-size'] = `${size}pt`;
    }
    if (element.getAttribute('data-underline') === 'true') {
      styles['text-decoration'] = 'underline';
    }
    if (Object.keys(styles).length > 0) {
      addStyle(element, styles);
    }
    if (tag === 'a') {
      const href = element.getAttribute('data-href');
      if (href && !element.hasAttribute('href')) {
        element.setAttribute('href', href);
      }
    }
  }
}

/** Clipboard serializer that adds inline styles to the normal editor DOM. */
export class InlineStyleClipboardSerializer extends DOMSerializer {
  private readonly inner = new Map<Schema, DOMSerializer>();

  constructor() {
    super({}, {});
  }

  override serializeFragment(fragment: Fragment, options: { document?: Document } = {}, target?: HTMLElement | DocumentFragment): HTMLElement | DocumentFragment {
    const doc = options.document ?? document;
    const first = fragment.firstChild;
    if (!first) {
      return target ?? doc.createDocumentFragment();
    }
    const schema = first.type.schema;
    let serializer = this.inner.get(schema);
    if (!serializer) {
      serializer = DOMSerializer.fromSchema(schema);
      this.inner.set(schema, serializer);
    }
    const out = serializer.serializeFragment(fragment, options, target);
    inlineClipboardStyles(out);
    return out;
  }
}
