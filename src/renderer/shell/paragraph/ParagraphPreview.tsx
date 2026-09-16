import type { CSSProperties } from 'react';
import { indentsFromSpecial, type ParagraphDialogValue } from './model.js';
import {
  isLineSpacingPreset,
  lineSpacingRuleNeedsAt,
  snapLineSpacingAt,
} from '../../../shared/schema/line-spacing.js';

interface ParagraphPreviewProps {
  value: ParagraphDialogValue;
}

function sampleStyle(value: ParagraphDialogValue): CSSProperties {
  const { indentFirst, indentHanging } = indentsFromSpecial(value.specialIndent, value.specialBy);
  const style: CSSProperties = {
    textAlign: value.align,
    marginBlockStart: value.spaceBefore ? `${value.spaceBefore}pt` : undefined,
    paddingInlineStart: value.indentLeft > 0 ? `${value.indentLeft}in` : undefined,
    paddingInlineEnd: value.indentRight > 0 ? `${value.indentRight}in` : undefined,
    textIndent: indentFirst > 0 ? `${indentFirst}in` : indentHanging > 0 ? `-${indentHanging}in` : undefined,
  };
  if (indentHanging > 0) {
    style.paddingInlineStart = `${value.indentLeft + indentHanging}in`;
  }
  if (isLineSpacingPreset(value.lineSpacing)) {
    const h = value.lineSpacing === 'single' ? 1 : value.lineSpacing === 'double' ? 2 : Number(value.lineSpacing);
    style.lineHeight = String(h);
  } else if (lineSpacingRuleNeedsAt(value.lineSpacing)) {
    const at = snapLineSpacingAt(value.lineSpacing, value.lineSpacingAt);
    style.lineHeight = value.lineSpacing === 'multiple' ? String(at) : `${at}pt`;
  }
  return style;
}

export function ParagraphPreview({ value }: ParagraphPreviewProps) {
  const sampleStyleProps = sampleStyle(value);
  const mutedStyle: CSSProperties = {
    color: 'var(--color-text-secondary)',
    fontSize: 'calc(var(--font-size-page) * 0.78)',
    lineHeight: 1.2,
  };
  return (
    <div className="paragraph-dialog-preview-frame">
      <div className="paragraph-dialog-preview-sheet" aria-hidden="true">
        <p
          className="paragraph-dialog-preview-muted"
          data-effective-space-after={String(value.spaceAfter)}
          style={mutedStyle}
        >
          Previous paragraph text sits above the sample block.
        </p>
        <p
          className="paragraph-dialog-preview-sample"
          data-effective-space-before={String(value.spaceBefore)}
          style={sampleStyleProps}
        >
          The quick brown fox jumps over the lazy dog. This sample wraps so first-line indent,
          hanging indent, and line spacing are visible before the preview fades at the bottom edge.
        </p>
      </div>
    </div>
  );
}