import type { AttributeSpec } from 'prosemirror-model';

export const BLOCK_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const blockIdAttr: AttributeSpec = {
  default: '',
  validate: (value: unknown) => typeof value === 'string' && BLOCK_ID_PATTERN.test(value),
};

export const paragraphLayoutAttrs: Record<string, AttributeSpec> = {
  blockId: blockIdAttr,
  align: { default: 'left' },
  lineSpacing: { default: null },
  lineSpacingAt: { default: null },
  spaceBefore: { default: 0 },
  spaceAfter: { default: null },
  indentLeft: { default: 0 },
  indentRight: { default: 0 },
  indentFirst: { default: 0 },
  indentHanging: { default: 0 },
  dontAddSpaceBetweenSameStyle: { default: null },
};

export const flowSpacingAttrs: Record<string, AttributeSpec> = {
  align: { default: 'left' },
  lineSpacing: { default: null },
  lineSpacingAt: { default: null },
  spaceBefore: { default: 0 },
  spaceAfter: { default: null },
};

export const headingAttrs: Record<string, AttributeSpec> = {
  blockId: blockIdAttr,
  level: { default: 1 },
  indentLeft: { default: 0 },
  indentRight: { default: 0 },
  indentFirst: { default: 0 },
  indentHanging: { default: 0 },
  ...flowSpacingAttrs,
};

export const listAttrs: Record<string, AttributeSpec> = {
  blockId: blockIdAttr,
};

export const listItemAttrs: Record<string, AttributeSpec> = {
  level: { default: 0 },
  ...flowSpacingAttrs,
};

export const checklistItemAttrs: Record<string, AttributeSpec> = {
  level: { default: 0 },
  checked: { default: false },
  ...flowSpacingAttrs,
};

export const foreignBlockAttrs: Record<string, AttributeSpec> = {
  blockId: blockIdAttr,
  blockType: { default: 'unknown' },
};
