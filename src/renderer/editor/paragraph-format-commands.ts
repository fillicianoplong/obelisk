import { splitBlockAs } from 'prosemirror-commands';
import type { Node as ProseNode } from 'prosemirror-model';
import type { Command, EditorState, Transaction } from 'prosemirror-state';
import { NodeSelection } from 'prosemirror-state';
import { DEFAULT_SPACE_AFTER_PT, INDENT_FIRST_MAX_IN } from '../../shared/schema/limits.js';
import {
  effectiveLineSpacingAt,
  effectiveLineSpacingRule,
  isLineSpacingRule,
  lineSpacingRuleNeedsAt,
  type LineSpacingRule,
  type LineSpacingSource,
} from '../../shared/schema/line-spacing.js';
import {
  ALIGNMENTS,
  INDENT_LEFT_MAX_IN,
  INDENT_LEFT_MIN_IN,
  SPACE_BEFORE_AFTER_PT,
  alignmentFromMenuId,
  firstLineIndentFromMenuId,
  hangingIndentFromMenuId,
  leftIndentFromMenuId,
  lineSpacingFieldsFromMenuId,
  spaceAfterFromMenuId,
  spaceBeforeFromMenuId,
  stepIndentInches,
  toolbarLineSpacingMenuId,
  INDENT_STEP_IN,
} from './format/reference.js';
import { newBlockId } from './block-id.js';
import { markCloseHistoryGroup } from './history/groups.js';
import { parseImagePayload, imagePayloadFromBlock } from '../blocks/image/document.js';
import { imageLayoutMenuCommand } from '../blocks/image/commands.js';
import { drawingLayoutMenuCommand } from '../blocks/drawing/commands.js';
import { diagramLayoutMenuCommand } from '../blocks/diagram/commands.js';
import { signatureMenuCommand } from '../blocks/signature/commands.js';
import { stringifyPayload } from '../blocks/structured/payload.js';
import { blockPosAtIndex, selectedBlockIndices, selectedBlockRange } from './block-handle-plugin.js';
import { codeBlockKeymap } from './keymap/code-tab.js';

type Align = (typeof ALIGNMENTS)[number];
type DialogLineSpacing = LineSpacingRule;
type SpacePt = (typeof SPACE_BEFORE_AFTER_PT)[number];

function dispatchKeepingGripSelection(
  state: EditorState,
  dispatch: (tr: Transaction) => void,
  tr: Transaction,
): void {
  const keep = selectedBlockIndices(state).length > 0;
  dispatch(keep ? tr.setMeta('blockHandleKeep', true) : tr);
}

function applyCommand(state: EditorState, command: Command): EditorState | null {
  let next: EditorState | null = null;
  const applied = command(state, (tr) => {
    next = state.apply(tr);
  });
  if (!applied || next === null) {
    return null;
  }
  return next;
}

const FORMAT_FLOW_BLOCK_NAMES = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'list_item',
  'checklist_item',
]);

function isFormatFlowBlock(name: string): boolean {
  return FORMAT_FLOW_BLOCK_NAMES.has(name);
}

function textBlockDepth($pos: { depth: number; node: (depth: number) => ProseNode }): number | null {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const name = $pos.node(depth).type.name;
    if (isFormatFlowBlock(name)) {
      return depth;
    }
  }
  return null;
}

function updateParagraphAttrs(
  tr: Transaction,
  pos: number,
  node: ProseNode,
  attrs: Record<string, unknown>,
): void {
  tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
}

function flowFormatTargets(state: EditorState): Array<{ pos: number; node: ProseNode }> {
  return paragraphsInScope(
    state,
    'selection',
    selectedBlockRange(state),
    selectedBlockIndices(state),
  );
}

function setParagraphFieldsCommand(fields: Record<string, unknown>): Command {
  return (state, dispatch) => {
    const targets = flowFormatTargets(state);
    if (targets.length === 0) {
      return false;
    }
    const tr = state.tr;
    let changed = false;
    for (const { pos, node } of targets) {
      const nextAttrs: Record<string, unknown> = layoutFieldsForNode(node, fields);
      if (typeof nextAttrs.indentFirst === 'number' && nextAttrs.indentFirst > 0) {
        nextAttrs.indentHanging = 0;
      }
      if (typeof nextAttrs.indentHanging === 'number' && nextAttrs.indentHanging > 0) {
        nextAttrs.indentFirst = 0;
      }
      updateParagraphAttrs(tr, pos, node, nextAttrs);
      changed = true;
    }
    if (!changed) {
      return false;
    }
    if (dispatch) {
      dispatchKeepingGripSelection(state, dispatch, tr);
    }
    return true;
  };
}

function layoutFieldsForNode(node: ProseNode, fields: Record<string, unknown>): Record<string, unknown> {
  if (node.type.name === 'paragraph' || node.type.name === 'heading') {
    return { ...fields };
  }
  const next: Record<string, unknown> = {};
  for (const key of ['align', 'lineSpacing', 'lineSpacingAt', 'spaceBefore', 'spaceAfter'] as const) {
    if (Object.hasOwn(fields, key)) {
      next[key] = fields[key];
    }
  }
  if (fields.lineSpacing === null) {
    next.lineSpacing = null;
    next.lineSpacingAt = null;
  }
  return next;
}

function setAlignCommand(align: Align): Command {
  return setParagraphFieldsCommand({ align });
}

function setSpaceBeforeCommand(spaceBefore: SpacePt): Command {
  return setParagraphFieldsCommand({ spaceBefore });
}

function setSpaceAfterCommand(spaceAfter: SpacePt): Command {
  return setParagraphFieldsCommand({ spaceAfter });
}

function setLeftIndentCommand(indentLeft: number): Command {
  return setParagraphFieldsCommand({ indentLeft });
}

function setFirstLineIndentCommand(indentFirst: number): Command {
  return setParagraphFieldsCommand({ indentFirst, indentHanging: 0 });
}

function setHangingIndentCommand(indentHanging: number): Command {
  return setParagraphFieldsCommand({ indentHanging, indentFirst: 0 });
}

function stepLeftIndentCommand(deltaSteps: number): Command {
  return (state, dispatch) => {
    const depth = textBlockDepth(state.selection.$from);
    if (depth === null) {
      return false;
    }
    const node = state.selection.$from.node(depth);
    const current = Number(node.attrs.indentLeft ?? 0);
    const next = stepIndentInches(current, deltaSteps, INDENT_LEFT_MIN_IN, INDENT_LEFT_MAX_IN);
    if (next === current) {
      return false;
    }
    return setLeftIndentCommand(next)(state, dispatch);
  };
}

function isAtParagraphFirstLineStart(state: EditorState): boolean {
  const depth = textBlockDepth(state.selection.$from);
  if (depth === null) {
    return false;
  }
  return state.selection.$from.parentOffset === 0;
}

const LIST_LEVEL_MAX = 5;

// A list item nests one level per step, up to the level Word keeps on export.
export function stepListLevelCommand(deltaSteps: number): Command {
  return (state, dispatch) => {
    const { $from, $to } = state.selection;
    const tr = state.tr;
    let changed = false;
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (node.type.name !== 'list_item' && node.type.name !== 'checklist_item') {
        return;
      }
      const current = Number(node.attrs.level ?? 0);
      const next = Math.min(LIST_LEVEL_MAX, Math.max(0, current + deltaSteps));
      if (next !== current) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, level: next });
        changed = true;
      }
    });
    if (!changed) {
      return false;
    }
    dispatch?.(markCloseHistoryGroup(tr.scrollIntoView()));
    return true;
  };
}

function inListItem(state: EditorState): boolean {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const name = $from.node(depth).type.name;
    if (name === 'list_item' || name === 'checklist_item') {
      return true;
    }
  }
  return false;
}

function tabIndentCommand(): Command {
  return (state, dispatch) => {
    if (state.selection.empty && isAtParagraphFirstLineStart(state) && !inListItem(state)) {
      const depth = textBlockDepth(state.selection.$from);
      if (depth === null) {
        return false;
      }
      const node = state.selection.$from.node(depth);
      const currentFirst = Number(node.attrs.indentFirst ?? 0);
      if (currentFirst === 0) {
        return setFirstLineIndentCommand(INDENT_STEP_IN)(state, dispatch);
      }
    }
    return indentSelectionCommand(1)(state, dispatch);
  };
}

function backspaceRemovesIndent(state: EditorState): boolean {
  const { empty, $from } = state.selection;
  if (!empty || $from.parentOffset !== 0) {
    return false;
  }
  const depth = textBlockDepth($from);
  if (depth === null) {
    return false;
  }
  const node = $from.node(depth);
  return Number(node.attrs.indentFirst ?? 0) > 0 || Number(node.attrs.indentLeft ?? 0) > 0;
}

function dispatchAsOwnUndo(dispatch: ((tr: Transaction) => void) | undefined) {
  if (dispatch === undefined) {
    return undefined;
  }
  return (tr: Transaction) => {
    dispatch(markCloseHistoryGroup(tr));
  };
}

// At the start of an indented paragraph, Backspace removes one indent step
// and stays put. First-line indent goes first, then each left-indent step.
// Joining with the previous block waits until no indent is left.
export function backspaceUnindentAtStartCommand(): Command {
  return (state, dispatch) => {
    if (!backspaceRemovesIndent(state)) {
      return false;
    }
    const node = state.selection.$from.node(textBlockDepth(state.selection.$from) as number);
    const currentFirst = Number(node.attrs.indentFirst ?? 0);
    const apply = dispatchAsOwnUndo(dispatch);
    if (currentFirst > 0) {
      const next = stepIndentInches(currentFirst, -1, INDENT_LEFT_MIN_IN, INDENT_FIRST_MAX_IN);
      if (next !== currentFirst) {
        return setFirstLineIndentCommand(next)(state, apply);
      }
    }
    return stepLeftIndentCommand(-1)(state, apply);
  };
}

function shiftTabIndentCommand(): Command {
  return (state, dispatch) => {
    if (indentSelectionCommand(-1)(state, dispatch)) {
      return true;
    }
    if (!state.selection.empty || inListItem(state)) {
      return false;
    }
    const depth = textBlockDepth(state.selection.$from);
    if (depth === null) {
      return false;
    }
    const node = state.selection.$from.node(depth);
    const currentFirst = Number(node.attrs.indentFirst ?? 0);
    if (currentFirst > 0) {
      const next = stepIndentInches(currentFirst, -1, INDENT_LEFT_MIN_IN, INDENT_FIRST_MAX_IN);
      if (next !== currentFirst) {
        return setFirstLineIndentCommand(next)(state, dispatch);
      }
    }
    return false;
  };
}

function paragraphAttrsAfterEnter(node: ProseNode): Record<string, unknown> {
  // A Tab first-line indent stays a first-line indent. It is not copied
  // into the left indent. A paragraph with neither indent stays that way.
  // A left indent that was set on purpose is kept.
  return {
    ...node.attrs,
    blockId: newBlockId(),
    indentLeft: 0,
    indentFirst: 0,
    indentHanging: 0,
  };
}

export function splitParagraphKeepingFormat(): Command {
  const split = splitBlockAs((node) => {
    if (node.type.name !== 'paragraph') {
      return null;
    }
    return {
      type: node.type,
      attrs: paragraphAttrsAfterEnter(node),
    };
  });
  return (state, dispatch) => {
    return split(state, (tr) => {
      tr.setStoredMarks([]);
      tr.setMeta('splitBlock', true);
      dispatch?.(markCloseHistoryGroup(tr));
    });
  };
}

export function paragraphFormatKeymap(): Record<string, Command> {
  return {
    Tab: tabIndentCommand(),
    'Shift-Tab': shiftTabIndentCommand(),
    'Mod-l': setAlignCommand('left'),
    'Mod-e': setAlignCommand('center'),
    'Mod-r': setAlignCommand('right'),
    'Mod-j': setAlignCommand('justify'),
  };
}

// The toolbar and menu indent every block in the selection: code lines,
// list items, and paragraphs. Tab and Shift+Tab take the same route.
function indentCommand(deltaSteps: number): Command {
  return indentSelectionCommand(deltaSteps);
}

function structuredBlockIndentCommand(menuId: string, blockType: string): Command | null {
  if (blockType === 'image') {
    return imageLayoutMenuCommand(menuId);
  }
  if (blockType === 'drawing') {
    return drawingLayoutMenuCommand(menuId);
  }
  if (blockType === 'diagram') {
    return diagramLayoutMenuCommand(menuId);
  }
  if (blockType === 'signature') {
    return signatureMenuCommand(menuId);
  }
  return null;
}

function indentSelectionCommand(deltaSteps: number): Command {
  const code = codeBlockKeymap()[deltaSteps > 0 ? 'Tab' : 'Shift-Tab'];
  return (state, dispatch) => {
    if (code?.(state, undefined) === true) {
      return (code ?? (() => false))(state, dispatch);
    }
    const { selection } = state;
    if (selection instanceof NodeSelection && selection.$from.depth === 0) {
      const node = selection.node;
      if (node.type.name === 'structured_block') {
        const menuId = deltaSteps > 0 ? 'format-indent-increase' : 'format-indent-decrease';
        const blockType = String(node.attrs.blockType ?? '');
        const layout = structuredBlockIndentCommand(menuId, blockType);
        if (layout !== null) {
          layout(state, dispatch);
          return true;
        }
      }
    }
    const { $from, $to } = state.selection;
    const tr = state.tr;
    let changed = false;
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (node.type.name === 'list_item' || node.type.name === 'checklist_item') {
        const current = Number(node.attrs.level ?? 0);
        const next = Math.min(LIST_LEVEL_MAX, Math.max(0, current + deltaSteps));
        if (next !== current) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, level: next });
          changed = true;
        }
        return false;
      }
      if (node.type.name === 'structured_block' && node.attrs.blockType === 'image') {
        const image = parseImagePayload({ blockId: node.attrs.blockId, payload: node.attrs.payload });
        if (image === null) {
          return false;
        }
        const current = Number(image.indents?.left ?? 0);
        const nextLeft = stepIndentInches(current, deltaSteps, INDENT_LEFT_MIN_IN, INDENT_LEFT_MAX_IN);
        if (nextLeft !== current) {
          const right = Number(image.indents?.right ?? 0);
          const first = Number(image.indents?.first ?? 0);
          const hanging = Number(image.indents?.hanging ?? 0);
          const indents = nextLeft === 0 && right === 0 && first === 0 && hanging === 0
            ? undefined
            : {
                left: nextLeft,
                first,
                hanging,
                ...(right !== 0 ? { right } : {}),
              };
          const payload = stringifyPayload(imagePayloadFromBlock({ ...image, indents } as never));
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, payload });
          changed = true;
        }
        return false;
      }
      if (node.type.name !== 'paragraph' && node.type.name !== 'heading') {
        return;
      }
      const current = Number(node.attrs.indentLeft ?? 0);
      const next = stepIndentInches(current, deltaSteps, INDENT_LEFT_MIN_IN, INDENT_LEFT_MAX_IN);
      if (next !== current) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, indentLeft: next });
        changed = true;
      }
    });
    if (!changed) {
      return false;
    }
    const grouped = markCloseHistoryGroup(tr.scrollIntoView());
    if (dispatch !== undefined) {
      dispatchKeepingGripSelection(state, dispatch, grouped);
    }
    return true;
  };
}

function toggleSpaceFieldCommand(field: 'spaceBefore' | 'spaceAfter'): Command {
  return (state, dispatch) => {
    const targets = flowFormatTargets(state);
    if (targets.length === 0) {
      return false;
    }
    const addPt = DEFAULT_SPACE_AFTER_PT satisfies SpacePt;
    const tr = state.tr;
    let changed = false;
    for (const { pos, node } of targets) {
      const current = Number(node.attrs[field] ?? 0);
      const next = current > 0 ? 0 : addPt;
      updateParagraphAttrs(tr, pos, node, layoutFieldsForNode(node, { [field]: next }));
      changed = true;
    }
    if (!changed) {
      return false;
    }
    if (dispatch) {
      dispatchKeepingGripSelection(state, dispatch, tr);
    }
    return true;
  };
}

export interface SpacingToolbarSnapshot {
  lineSpacingMenuId: string | null;
  allSameLineSpacing: boolean;
  showAddSpaceBefore: boolean;
  showAddSpaceAfter: boolean;
}

export function spacingToolbarSnapshot(
  state: EditorState,
  document: LineSpacingSource,
): SpacingToolbarSnapshot {
  const targets = flowFormatTargets(state);
  if (targets.length === 0) {
    return {
      lineSpacingMenuId: null,
      allSameLineSpacing: false,
      showAddSpaceBefore: true,
      showAddSpaceAfter: true,
    };
  }
  const menuIds: string[] = [];
  let anyBefore = false;
  let anyAfter = false;
  for (const { node } of targets) {
    const rule = effectiveLineSpacingRule(node.attrs.lineSpacing, document);
    const at = effectiveLineSpacingAt(node.attrs.lineSpacing, node.attrs.lineSpacingAt, document);
    const menuId = toolbarLineSpacingMenuId(rule, at);
    if (menuId !== null) {
      menuIds.push(menuId);
    }
    if (Number(node.attrs.spaceBefore ?? 0) > 0) {
      anyBefore = true;
    }
    if (Number(node.attrs.spaceAfter ?? 0) > 0) {
      anyAfter = true;
    }
  }
  const first = menuIds[0] ?? null;
  const allSame = menuIds.length === targets.length && menuIds.every((id) => id === first);
  return {
    lineSpacingMenuId: allSame ? first : null,
    allSameLineSpacing: allSame,
    showAddSpaceBefore: !anyBefore,
    showAddSpaceAfter: !anyAfter,
  };
}

export function paragraphMenuCommand(menuId: string): Command | null {
  const align = alignmentFromMenuId(menuId);
  if (align !== null) {
    return setAlignCommand(align);
  }
  const lineFields = lineSpacingFieldsFromMenuId(menuId);
  if (lineFields !== null) {
    return setParagraphFieldsCommand(lineFields);
  }
  if (menuId === 'format-toggle-space-before') {
    return toggleSpaceFieldCommand('spaceBefore');
  }
  if (menuId === 'format-toggle-space-after') {
    return toggleSpaceFieldCommand('spaceAfter');
  }
  const spaceBefore = spaceBeforeFromMenuId(menuId);
  if (spaceBefore !== null) {
    return setSpaceBeforeCommand(spaceBefore);
  }
  const spaceAfter = spaceAfterFromMenuId(menuId);
  if (spaceAfter !== null) {
    return setSpaceAfterCommand(spaceAfter);
  }
  const left = leftIndentFromMenuId(menuId);
  if (left !== null) {
    return setLeftIndentCommand(left);
  }
  const first = firstLineIndentFromMenuId(menuId);
  if (first !== null) {
    return setFirstLineIndentCommand(first);
  }
  const hanging = hangingIndentFromMenuId(menuId);
  if (hanging !== null) {
    return setHangingIndentCommand(hanging);
  }
  if (menuId === 'format-indent-increase') {
    return indentCommand(1);
  }
  if (menuId === 'format-indent-decrease') {
    return indentCommand(-1);
  }
  return null;
}

export function runParagraphMenuCommand(state: EditorState, menuId: string): EditorState | null {
  const command = paragraphMenuCommand(menuId);
  if (command === null) {
    return null;
  }
  return applyCommand(state, command);
}

export function applyParagraphFormatCommand(format: Record<string, unknown>): Command {
  const fields: Record<string, unknown> = {};
  if (typeof format.align === 'string' && (ALIGNMENTS as readonly string[]).includes(format.align)) {
    fields.align = format.align;
  }
  if (typeof format.lineSpacing === 'string' && isLineSpacingRule(format.lineSpacing)) {
    fields.lineSpacing = format.lineSpacing;
    if (lineSpacingRuleNeedsAt(format.lineSpacing) && typeof format.lineSpacingAt === 'number') {
      fields.lineSpacingAt = format.lineSpacingAt;
    }
  }
  if (typeof format.indentRight === 'number') {
    fields.indentRight = format.indentRight;
  }
  if (format.dontAddSpaceBetweenSameStyle === true) {
    fields.dontAddSpaceBetweenSameStyle = true;
  }
  if (typeof format.spaceBefore === 'number' && (SPACE_BEFORE_AFTER_PT as readonly number[]).includes(format.spaceBefore)) {
    fields.spaceBefore = format.spaceBefore;
  }
  if (typeof format.spaceAfter === 'number' && (SPACE_BEFORE_AFTER_PT as readonly number[]).includes(format.spaceAfter)) {
    fields.spaceAfter = format.spaceAfter;
  }
  if (typeof format.indentLeft === 'number') {
    fields.indentLeft = format.indentLeft;
  }
  if (typeof format.indentFirst === 'number') {
    fields.indentFirst = format.indentFirst;
  }
  if (typeof format.indentHanging === 'number') {
    fields.indentHanging = format.indentHanging;
  }
  if (Object.keys(fields).length === 0) {
    return () => false;
  }
  return setParagraphFieldsCommand(fields);
}

export function applyParagraphFormatForTest(
  state: EditorState,
  format: Record<string, unknown>,
): EditorState | null {
  return applyCommand(state, applyParagraphFormatCommand(format));
}

export function paragraphFieldsFromNode(node: ProseNode): Record<string, unknown> {
  const right = Number(node.attrs.indentRight ?? 0);
  const fields: Record<string, unknown> = {
    align: node.attrs.align ?? 'left',
    spaceBefore: node.attrs.spaceBefore ?? 0,
    ...(node.attrs.spaceAfter !== null && node.attrs.spaceAfter !== undefined
      ? { spaceAfter: node.attrs.spaceAfter }
      : {}),
    indents: {
      left: node.attrs.indentLeft ?? 0,
      right: right > 0 ? right : undefined,
      first: node.attrs.indentFirst ?? 0,
      hanging: node.attrs.indentHanging ?? 0,
    },
  };
  const indents = fields.indents as Record<string, unknown>;
  if (!indents.right) {
    delete indents.right;
  }
  if (typeof node.attrs.lineSpacing === 'string' && isLineSpacingRule(node.attrs.lineSpacing)) {
    fields.lineSpacing = node.attrs.lineSpacing;
    if (lineSpacingRuleNeedsAt(node.attrs.lineSpacing) && typeof node.attrs.lineSpacingAt === 'number') {
      fields.lineSpacingAt = node.attrs.lineSpacingAt;
    }
  }
  if (node.attrs.dontAddSpaceBetweenSameStyle === true) {
    fields.dontAddSpaceBetweenSameStyle = true;
  }
  return fields;
}

export type ParagraphDialogScope = 'document' | 'selection';

export interface ParagraphDialogApply {
  scope: ParagraphDialogScope;
  /** Blocks captured when the dialog opened (multi-block gutter selection). */
  selectedBlockRange?: { from: number; to: number } | null;
  selectedBlockIndices?: readonly number[] | null;
  lineSpacing?: DialogLineSpacing;
  lineSpacingAt?: number | null;
  spaceBefore?: SpacePt;
  spaceAfter?: SpacePt;
  clearLineSpacingOverride?: boolean;
  align?: Align;
  indentLeft?: number;
  indentRight?: number;
  indentFirst?: number;
  indentHanging?: number;
  dontAddSpaceBetweenSameStyle?: boolean | null;
}

function paragraphsInScope(
  state: EditorState,
  scope: ParagraphDialogScope,
  selectedBlockRange?: { from: number; to: number } | null,
  selectedBlockIndices?: readonly number[] | null,
): Array<{ pos: number; node: ProseNode }> {
  const matches: Array<{ pos: number; node: ProseNode }> = [];
  const { $from, $to } = state.selection;
  const seen = new Set<number>();
  if (scope === 'selection') {
    const blockIndices = selectedBlockIndices !== null && selectedBlockIndices !== undefined && selectedBlockIndices.length > 0
      ? [...selectedBlockIndices].sort((left, right) => left - right)
      : null;
    if (blockIndices !== null) {
      for (const index of blockIndices) {
        if (index < 0 || index >= state.doc.childCount) {
          continue;
        }
        const node = state.doc.child(index);
        const blockPos = blockPosAtIndex(state.doc, index);
        collectFormatTargetsInBlock(node, blockPos, matches, seen);
      }
      if (matches.length > 0) {
        return matches;
      }
    }
    const blockRange = selectedBlockRange;
    if (blockRange !== null && blockRange !== undefined) {
      const start = Math.min(blockRange.from, blockRange.to);
      const end = Math.max(blockRange.from, blockRange.to);
      for (let index = start; index <= end; index += 1) {
        const node = state.doc.child(index);
        const pos = blockPosAtIndex(state.doc, index);
        collectFormatTargetsInBlock(node, pos, matches, seen);
      }
      if (matches.length > 0) {
        return matches;
      }
    }
    state.doc.nodesBetween($from.pos, $to.pos, (node, pos) => {
      if (!isFormatFlowBlock(node.type.name) || seen.has(pos)) {
        return;
      }
      seen.add(pos);
      matches.push({ pos, node });
    });
    if (matches.length === 0) {
      const depth = textBlockDepth($from);
      if (depth !== null) {
        matches.push({ pos: $from.before(depth), node: $from.node(depth) });
      }
    }
    return matches;
  }
  state.doc.descendants((node, pos) => {
    if (!isFormatFlowBlock(node.type.name)) {
      return;
    }
    matches.push({ pos, node });
  });
  return matches;
}

function collectFormatTargetsInBlock(
  node: ProseNode,
  blockPos: number,
  matches: Array<{ pos: number; node: ProseNode }>,
  seen: Set<number>,
): void {
  if (isFormatFlowBlock(node.type.name)) {
    if (!seen.has(blockPos)) {
      seen.add(blockPos);
      matches.push({ pos: blockPos, node });
    }
    return;
  }
  const listItem = node.type.name === 'bullet_list' || node.type.name === 'ordered_list'
    ? 'list_item'
    : node.type.name === 'checklist'
      ? 'checklist_item'
      : null;
  if (listItem === null) {
    return;
  }
  node.forEach((child, offset) => {
    if (child.type.name !== listItem) {
      return;
    }
    const pos = blockPos + 1 + offset;
    if (!seen.has(pos)) {
      seen.add(pos);
      matches.push({ pos, node: child });
    }
  });
}

export function applyParagraphDialogCommand(options: ParagraphDialogApply): Command {
  return (state, dispatch) => {
    const targets = paragraphsInScope(
      state,
      options.scope,
      options.selectedBlockRange,
      options.selectedBlockIndices,
    );
    if (targets.length === 0) {
      return false;
    }
    const tr = state.tr;
    let changed = false;
    for (const { pos, node } of targets) {
      const nextAttrs: Record<string, unknown> = { ...node.attrs };
      let next = false;
      if (options.clearLineSpacingOverride) {
        nextAttrs.lineSpacing = null;
        nextAttrs.lineSpacingAt = null;
        next = true;
      } else if (typeof options.lineSpacing === 'string') {
        nextAttrs.lineSpacing = options.lineSpacing;
        if (lineSpacingRuleNeedsAt(options.lineSpacing)) {
          nextAttrs.lineSpacingAt = options.lineSpacingAt ?? null;
        } else {
          nextAttrs.lineSpacingAt = null;
        }
        next = true;
      }
      if (typeof options.spaceBefore === 'number') {
        nextAttrs.spaceBefore = options.spaceBefore;
        next = true;
      }
      if (typeof options.spaceAfter === 'number') {
        nextAttrs.spaceAfter = options.spaceAfter;
        next = true;
      }
      if (typeof options.align === 'string') {
        nextAttrs.align = options.align;
        next = true;
      }
      if (typeof options.indentLeft === 'number') {
        nextAttrs.indentLeft = options.indentLeft;
        next = true;
      }
      if (typeof options.indentFirst === 'number') {
        nextAttrs.indentFirst = options.indentFirst;
        next = true;
      }
      if (typeof options.indentHanging === 'number') {
        nextAttrs.indentHanging = options.indentHanging;
        next = true;
      }
      if (typeof options.indentRight === 'number') {
        nextAttrs.indentRight = options.indentRight;
        next = true;
      }
      if (options.dontAddSpaceBetweenSameStyle !== undefined) {
        nextAttrs.dontAddSpaceBetweenSameStyle = options.dontAddSpaceBetweenSameStyle;
        next = true;
      }
      if (!next) {
        continue;
      }
      updateParagraphAttrs(tr, pos, node, nextAttrs);
      changed = true;
    }
    if (!changed) {
      return false;
    }
    if (dispatch) {
      dispatchKeepingGripSelection(state, dispatch, tr);
    }
    return true;
  };
}
