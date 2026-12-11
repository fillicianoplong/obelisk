import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type { ParagraphDialogApply } from '../../editor/paragraph-format-commands.js';
import { DirModal } from '../dialog/DirModal.js';
import { DirCloseButton } from '../dialog/DirCloseButton.js';
import { ParagraphPreview } from './ParagraphPreview.js';
import {
  INDENT_FIRST_MAX_IN,
  INDENT_HANGING_MAX_IN,
  INDENT_LEFT_MAX_IN,
  INDENT_RIGHT_MAX_IN,
  INDENT_GRID_IN,
} from '../../../shared/schema/limits.js';
import {
  ALIGN_OPTIONS,
  LINE_SPACING_OPTIONS,
  SPECIAL_INDENT_OPTIONS,
  indentsFromSpecial,
  lineSpacingAtSuffix,
  paragraphDialogValueToFormat,
  snapIndentInches,
  snapSpacePt,
  type ParagraphDialogValue,
  type ParagraphApplyScope,
  type SpecialIndent,
} from './model.js';
import {
  lineSpacingRuleNeedsAt,
  snapLineSpacingAt,
  type LineSpacingRule,
} from '../../../shared/schema/line-spacing.js';
import type { ParagraphFormatValue } from '../../../shared/schema/paragraph-defaults.js';

interface ParagraphDialogProps {
  initial: ParagraphDialogValue;
  showScopeChoice: boolean;
  onCancel: () => void;
  onApply: (value: ParagraphDialogValue) => void;
  onSetDefault: (format: ParagraphFormatValue) => void;
}

export function paragraphDialogApplyOptions(value: ParagraphDialogValue): ParagraphDialogApply {
  const { indentFirst, indentHanging } = indentsFromSpecial(value.specialIndent, value.specialBy);
  const at = lineSpacingRuleNeedsAt(value.lineSpacing)
    ? snapLineSpacingAt(value.lineSpacing, value.lineSpacingAt)
    : null;
  return {
    scope: value.scope,
    lineSpacing: value.lineSpacing,
    lineSpacingAt: at,
    spaceBefore: value.spaceBefore,
    spaceAfter: value.spaceAfter,
    align: value.align,
    indentLeft: value.indentLeft,
    indentRight: value.indentRight,
    indentFirst,
    indentHanging,
    dontAddSpaceBetweenSameStyle: value.dontAddSpaceBetweenSameStyle,
  };
}

function spinNumber(form: HTMLFormElement, label: string): number | null {
  const row = [...form.querySelectorAll<HTMLElement>('.dir-paragraph-field-row')].find(
    (node) => node.querySelector('.dir-col-label')?.textContent === label,
  );
  const input = row?.querySelector('input.dir-input');
  if (!(input instanceof HTMLInputElement) || input.disabled) {
    return null;
  }
  const parsed = Number.parseFloat(input.value.trim());
  return Number.isFinite(parsed) ? parsed : null;
}

/** OK reads the spin fields from the DOM. A click can submit before React stores the draft. */
function valueWithCommittedSpins(
  form: HTMLFormElement | null,
  current: ParagraphDialogValue,
): ParagraphDialogValue {
  if (form === null) {
    return current;
  }
  const next: ParagraphDialogValue = { ...current };
  const before = spinNumber(form, 'Before');
  if (before !== null) {
    next.spaceBefore = snapSpacePt(before);
  }
  const after = spinNumber(form, 'After');
  if (after !== null) {
    next.spaceAfter = snapSpacePt(after);
  }
  const left = spinNumber(form, 'Left');
  if (left !== null) {
    next.indentLeft = snapIndentInches(left, INDENT_LEFT_MAX_IN);
  }
  const right = spinNumber(form, 'Right');
  if (right !== null) {
    next.indentRight = snapIndentInches(right, INDENT_RIGHT_MAX_IN);
  }
  const by = spinNumber(form, 'By');
  if (by !== null) {
    const max = current.specialIndent === 'hanging' ? INDENT_HANGING_MAX_IN : INDENT_FIRST_MAX_IN;
    next.specialBy = snapIndentInches(by, max, 0);
  }
  const at = spinNumber(form, 'At');
  if (at !== null) {
    next.lineSpacingAt = snapLineSpacingAt(current.lineSpacing, at);
  }
  const lineSelect = [...form.querySelectorAll('select.dir-select')].find(
    (select) => select.closest('.dir-paragraph-field-row')?.querySelector('.dir-col-label')?.textContent === 'Line spacing',
  );
  if (lineSelect instanceof HTMLSelectElement) {
    const match = LINE_SPACING_OPTIONS.find((option) => option.id === lineSelect.value);
    if (match !== undefined) {
      next.lineSpacing = match.id;
    }
  }
  return next;
}

export function ParagraphDialog({
  initial,
  showScopeChoice,
  onCancel,
  onApply,
  onSetDefault,
}: ParagraphDialogProps) {
  const titleId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState<ParagraphDialogValue>(initial);

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
  }

  function applyAndClose(): void {
    formRef.current?.querySelector<HTMLElement>(':focus')?.blur();
    onApply(valueWithCommittedSpins(formRef.current, value));
  }

  const atDisabled = !lineSpacingRuleNeedsAt(value.lineSpacing);
  const byDisabled = value.specialIndent === 'none';

  return (
    <DirModal onEscape={onCancel}>
      <form
        ref={formRef}
        className="dir-dialog dir-dialog--paragraph"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-paragraph-dialog=""
        onSubmit={submit}
      >
        <div className="dir-header">
          <div className="dir-header-main">
            <h2 id={titleId} className="dir-title">Paragraph</h2>
          </div>
          <DirCloseButton onClick={onCancel} />
        </div>
        <div className="dir-paragraph-body">
          <section className="dir-paragraph-section">
            <h3 className="dir-section-h">Alignment</h3>
            <DialogSelect
              label="Alignment"
              value={value.align}
              onChange={(align) => setValue((current) => ({ ...current, align: align as ParagraphDialogValue['align'] }))}
            >
              {ALIGN_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>{option.label}</option>
              ))}
            </DialogSelect>
          </section>
          <section className="dir-paragraph-section">
            <h3 className="dir-section-h">Indentation</h3>
            <div className="dir-paragraph-columns">
              <DialogSpin
                label="Left"
                suffix="in"
                value={value.indentLeft}
                step={INDENT_GRID_IN}
                onChange={(next) => setValue((current) => ({ ...current, indentLeft: next }))}
                snap={(n) => snapIndentInches(n, INDENT_LEFT_MAX_IN)}
              />
              <DialogSelect
                label="Special"
                value={value.specialIndent}
                onChange={(specialIndent) => {
                  const next = specialIndent as SpecialIndent;
                  setValue((current) => ({
                    ...current,
                    specialIndent: next,
                    specialBy: next === 'none' ? 0 : current.specialBy || 0.5,
                  }));
                }}
              >
                {SPECIAL_INDENT_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </DialogSelect>
            </div>
            <div className="dir-paragraph-columns">
              <DialogSpin
                label="Right"
                suffix="in"
                value={value.indentRight}
                step={INDENT_GRID_IN}
                onChange={(next) => setValue((current) => ({ ...current, indentRight: next }))}
                snap={(n) => snapIndentInches(n, INDENT_RIGHT_MAX_IN)}
              />
              <DialogSpin
                label="By"
                suffix="in"
                value={value.specialBy}
                step={INDENT_GRID_IN}
                disabled={byDisabled}
                onChange={(next) => setValue((current) => ({ ...current, specialBy: next }))}
                snap={(n) => snapIndentInches(
                  n,
                  value.specialIndent === 'hanging' ? INDENT_HANGING_MAX_IN : INDENT_FIRST_MAX_IN,
                  0,
                )}
              />
            </div>
          </section>
          <section className="dir-paragraph-section">
            <h3 className="dir-section-h">Spacing</h3>
            <div className="dir-paragraph-columns">
              <DialogSpin
                label="Before"
                suffix="pt"
                value={value.spaceBefore}
                step={6}
                onChange={(next) => setValue((current) => ({ ...current, spaceBefore: snapSpacePt(next) }))}
                snap={snapSpacePt}
              />
              <DialogSelect
                label="Line spacing"
                value={value.lineSpacing}
                onChange={(lineSpacing) => {
                  const next = lineSpacing as LineSpacingRule;
                  setValue((current) => ({
                    ...current,
                    lineSpacing: next,
                    lineSpacingAt: lineSpacingRuleNeedsAt(next)
                      ? snapLineSpacingAt(next, current.lineSpacingAt)
                      : current.lineSpacingAt,
                  }));
                }}
              >
                {LINE_SPACING_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>{option.label}</option>
                ))}
              </DialogSelect>
            </div>
            <div className="dir-paragraph-columns">
              <DialogSpin
                label="After"
                suffix="pt"
                value={value.spaceAfter}
                step={6}
                onChange={(next) => setValue((current) => ({ ...current, spaceAfter: snapSpacePt(next) }))}
                snap={snapSpacePt}
              />
              {atDisabled ? null : (
                <DialogSpin
                  label="At"
                  suffix={lineSpacingAtSuffix(value.lineSpacing)}
                  value={value.lineSpacingAt}
                  step={value.lineSpacing === 'multiple' ? 0.05 : 1}
                  onChange={(next) => setValue((current) => ({ ...current, lineSpacingAt: next }))}
                  snap={(n) => snapLineSpacingAt(value.lineSpacing, n)}
                />
              )}
            </div>
            <label className="dir-paragraph-checkbox">
              <input
                type="checkbox"
                checked={value.dontAddSpaceBetweenSameStyle}
                onChange={(event) => setValue((current) => ({
                  ...current,
                  dontAddSpaceBetweenSameStyle: event.target.checked,
                }))}
              />
              <span>Don&apos;t add space between paragraphs of the same style</span>
            </label>
          </section>
          <section className="dir-paragraph-section">
            <h3 className="dir-section-h">Preview</h3>
            <ParagraphPreview value={value} />
          </section>
          {showScopeChoice ? (
            <section className="dir-paragraph-section">
              <h3 className="dir-section-h">Apply to</h3>
              <div className="dir-paragraph-apply-row" role="radiogroup" aria-label="Apply to">
                <label className="dir-paragraph-radio">
                  <input
                    type="radio"
                    name="paragraph-apply-scope"
                    checked={value.scope !== 'selection'}
                    onChange={() => setValue((current) => ({ ...current, scope: 'document' as ParagraphApplyScope }))}
                  />
                  <span>Whole document</span>
                </label>
                <label className="dir-paragraph-radio">
                  <input
                    type="radio"
                    name="paragraph-apply-scope"
                    checked={value.scope === 'selection'}
                    onChange={() => setValue((current) => ({ ...current, scope: 'selection' as ParagraphApplyScope }))}
                  />
                  <span>Selected blocks</span>
                </label>
              </div>
            </section>
          ) : null}
        </div>
        <footer className="dir-footer">
          <button
            type="button"
            className="dir-btn dir-btn--secondary"
            onClick={() => onSetDefault(paragraphDialogValueToFormat(value))}
          >
            Set as default
          </button>
          <div className="dir-actions">
            <button type="button" className="dir-btn" onClick={onCancel}>Cancel</button>
            <button
              type="button"
              className="dir-btn dir-btn--primary"
              onClick={applyAndClose}
            >
              OK
            </button>
          </div>
        </footer>
      </form>
    </DirModal>
  );
}

function DialogSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="dir-paragraph-field-row">
      <span className="dir-col-label">{label}</span>
      <select
        className="dir-select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {children}
      </select>
    </label>
  );
}

function DialogSpin({
  label,
  suffix,
  value,
  step,
  disabled = false,
  snap,
  onChange,
}: {
  label: string;
  suffix: string;
  value: number;
  step: number;
  disabled?: boolean;
  snap: (n: number) => number;
  onChange: (next: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  function commitDraft(raw: string): void {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      onChange(snap(0));
      return;
    }
    const parsed = Number.parseFloat(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    onChange(snap(parsed));
  }

  return (
    <label className="dir-paragraph-field-row">
      <span className="dir-col-label">{label}</span>
      <span className="dir-paragraph-spin-wrap">
        <input
          className="dir-input dir-input--boxed"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          value={draft}
          aria-label={`${label} ${suffix}`}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={() => commitDraft(draft)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commitDraft(draft);
              return;
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              const next = snap(value + step);
              onChange(next);
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              const next = snap(value - step);
              onChange(next);
            }
          }}
        />
        <span className="dir-unit">{suffix}</span>
      </span>
    </label>
  );
}