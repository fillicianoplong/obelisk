import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  MARGIN_STEP_IN,
  PAGE_SETUP_HINT,
  PAPER_LABEL,
  checkPageSetup,
  marginFields,
  marginsForPreset,
  pageSetupSummary,
  paperInches,
  presetForMargins,
  previewMargins,
  stepMargin,
  type MarginDraft,
  type MarginPreset,
  type MarginSide,
  type Orientation,
  type PageSetupValue,
} from './model.js';

interface PageSetupDialogProps {
  initial: PageSetupValue;
  onCancel: () => void;
  onApply: (page: PageSetupValue) => void;
}

const FIELD_ORDER: readonly MarginSide[] = ['top', 'right', 'bottom', 'left'];

const PRESETS: readonly { id: MarginPreset; label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'narrow', label: 'Narrow' },
  { id: 'wide', label: 'Wide' },
  { id: 'custom', label: 'Custom' },
];

const FIELD_LABEL: Record<MarginSide, string> = {
  top: 'Top',
  right: 'Right',
  bottom: 'Bottom',
  left: 'Left',
};

export function PageSetupDialog({ initial, onCancel, onApply }: PageSetupDialogProps) {
  const titleId = useId();
  const hintId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const [orientation, setOrientation] = useState<Orientation>(initial.orientation);
  const [preset, setPreset] = useState<MarginPreset>(presetForMargins(initial.margins));
  const [fields, setFields] = useState<MarginDraft>(marginFields(initial.margins));
  const check = checkPageSetup(orientation, fields);

  useEffect(() => {
    const selected = formRef.current?.querySelector<HTMLInputElement>('input[name="page-orientation"]:checked');
    selected?.focus();
  }, []);

  function choosePreset(next: MarginPreset): void {
    setPreset(next);
    if (next === 'custom') {
      return;
    }
    setFields(marginFields(marginsForPreset(next)));
  }

  function editField(side: MarginSide, text: string): void {
    const next = { ...fields, [side]: text };
    setFields(next);
    const parsed = checkPageSetup(orientation, next);
    if (parsed.margins === null) {
      setPreset('custom');
      return;
    }
    setPreset(presetForMargins(parsed.margins));
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!check.ok || check.margins === null) {
      return;
    }
    onApply({
      paper: 'letter',
      orientation,
      margins: check.margins,
    });
  }

  return (
    <div className="dir-backdrop">
      <form
        ref={formRef}
        className="dir-dialog dir-dialog--page page-setup-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={check.message !== null ? hintId : undefined}
        data-page-setup=""
        data-page-setup-valid={check.ok ? 'true' : 'false'}
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
      >
        <div className="dir-header">
          <div className="dir-header-main">
            <h2 id={titleId} className="dir-title">Page setup</h2>
          </div>
          <button
            type="button"
            className="dir-close"
            aria-label="Close"
            onClick={onCancel}
          >
            ×
          </button>
        </div>
        <div className="dir-body-grid">
          <div className="dir-fields-stack">
            <p className="dir-paper page-setup-paper-row">
              <span className="dir-paper-label page-setup-section">Paper</span>
              <span data-page-paper="">{PAPER_LABEL}</span>
            </p>
            <section>
              <h3 className="dir-section-h" id="page-setup-orientation">Orientation</h3>
              <div className="dir-orient" role="radiogroup" aria-labelledby="page-setup-orientation">
                <OrientationCard
                  value="portrait"
                  label="Portrait"
                  checked={orientation === 'portrait'}
                  onSelect={() => setOrientation('portrait')}
                />
                <OrientationCard
                  value="landscape"
                  label="Landscape"
                  checked={orientation === 'landscape'}
                  onSelect={() => setOrientation('landscape')}
                />
              </div>
            </section>
            <section>
              <h3 className="dir-section-h" id="page-setup-margins">Margins</h3>
              <div className="dir-presets-row" role="radiogroup" aria-labelledby="page-setup-margins">
                {PRESETS.map((item) => (
                  <label key={item.id} className="dir-preset">
                    <input
                      type="radio"
                      name="page-margins"
                      value={item.id}
                      checked={preset === item.id}
                      data-preset={item.id}
                      onChange={() => choosePreset(item.id)}
                    />
                    {item.label}
                  </label>
                ))}
              </div>
              <div className="dir-margins">
                {FIELD_ORDER.map((side) => (
                  <MarginField
                    key={side}
                    side={side}
                    value={fields[side]}
                    invalid={check.invalid.includes(side)}
                    describedBy={hintId}
                    onChange={(text) => editField(side, text)}
                    onStep={(delta) => editField(side, stepMargin(fields[side], delta))}
                  />
                ))}
              </div>
              <p
                id={hintId}
                className={check.message !== null ? 'dir-error' : 'dir-hint'}
                role={check.message !== null ? 'alert' : undefined}
                data-page-setup-message=""
              >
                {check.message ?? PAGE_SETUP_HINT}
              </p>
            </section>
          </div>
          <Preview orientation={orientation} preset={preset} fields={fields} />
        </div>
        <div className="dir-footer dir-footer--end">
          <div className="dir-actions">
            <button
              type="button"
              className="dir-btn"
              data-page-cancel=""
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="dir-btn dir-btn--primary"
              data-page-ok=""
              disabled={!check.ok}
            >
              OK
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function OrientationCard({
  value,
  label,
  checked,
  onSelect,
}: {
  value: Orientation;
  label: string;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <label className="dir-orient-card">
      <input
        type="radio"
        name="page-orientation"
        value={value}
        checked={checked}
        data-orientation-choice={value}
        onChange={onSelect}
      />
      <span className="dir-thumb" data-orientation={value} aria-hidden="true" />
      <span className="dir-orient-label">{label}</span>
    </label>
  );
}

function MarginField({
  side,
  value,
  invalid,
  describedBy,
  onChange,
  onStep,
}: {
  side: MarginSide;
  value: string;
  invalid: boolean;
  describedBy: string;
  onChange: (text: string) => void;
  onStep: (delta: number) => void;
}) {
  return (
    <label className="dir-margin">
      <span className="dir-col-label">{FIELD_LABEL[side]}</span>
      <span className="dir-margin-line">
        <input
          className="dir-input"
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={value}
          aria-invalid={invalid}
          aria-describedby={describedBy}
          data-margin={side}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
              return;
            }
            event.preventDefault();
            onStep(event.key === 'ArrowUp' ? MARGIN_STEP_IN : -MARGIN_STEP_IN);
          }}
        />
        <span className="dir-unit" aria-hidden="true">in</span>
      </span>
    </label>
  );
}

function Preview({
  orientation,
  preset,
  fields,
}: {
  orientation: Orientation;
  preset: MarginPreset;
  fields: MarginDraft;
}) {
  const paper = paperInches(orientation);
  const margins = previewMargins(fields);
  const box = {
    top: (margins.top / paper.height) * 100,
    right: (margins.right / paper.width) * 100,
    bottom: (margins.bottom / paper.height) * 100,
    left: (margins.left / paper.width) * 100,
  };
  return (
    <aside className="dir-preview-side" aria-hidden="true">
      <div className="dir-sheet" data-orientation={orientation} data-page-preview="">
        <div
          className="dir-sheet-inner"
          style={{
            top: `${box.top}%`,
            right: `${box.right}%`,
            bottom: `${box.bottom}%`,
            left: `${box.left}%`,
          }}
        />
        <div
          className="dir-sheet-lines"
          style={{
            top: `${box.top}%`,
            right: `${box.right}%`,
            bottom: `${box.bottom}%`,
            left: `${box.left}%`,
          }}
        >
          {Array.from({ length: 7 }, (_, index) => <span key={index} />)}
        </div>
      </div>
      <p className="dir-sheet-cap page-setup-caption">{pageSetupSummary(orientation, preset)}</p>
    </aside>
  );
}