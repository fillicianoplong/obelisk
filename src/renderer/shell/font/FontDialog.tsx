import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { BUNDLED_FONT_FAMILIES as FONT_PICKER_FAMILIES, isBundledFontFamily } from '../../../shared/fonts.js';
import {
  FONT_HIGHLIGHT_COLORS,
  FONT_STYLE_LABELS,
  FONT_TEXT_COLORS,
  type FontDialogValue,
  type FontStyleId,
} from '../../editor/font-dialog.js';
import { FONT_SIZE_PT } from '../../editor/format/reference.js';
import { scrollSizeListToSelected } from './font-dialog-scroll.js';

interface FontDialogProps {
  initial: FontDialogValue;
  preview: string;
  onCancel: () => void;
  onApply: (value: FontDialogValue) => void;
  onSetDefault?: (value: FontDialogValue) => void;
}

const UNDERLINE_OPTIONS = [
  { id: 'none', label: 'None' },
  { id: 'single', label: 'Single' },
] as const;

type UnderlineStyleId = (typeof UNDERLINE_OPTIONS)[number]['id'];

export function FontDialog({ initial, preview, onCancel, onApply, onSetDefault }: FontDialogProps) {
  const titleId = useId();
  const [draft, setDraft] = useState<FontDialogValue>(initial);
  const [familyQuery, setFamilyQuery] = useState(initial.family);
  const [sizeText, setSizeText] = useState(String(initial.sizePt));
  const familyListRef = useRef<HTMLUListElement>(null);
  const styleListRef = useRef<HTMLUListElement>(null);
  const sizeListRef = useRef<HTMLUListElement>(null);

  useLayoutEffect(() => {
    familyListRef.current?.querySelector<HTMLElement>('[data-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
    styleListRef.current?.querySelector<HTMLElement>('[data-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
    const centerSizeList = (): void => {
      scrollSizeListToSelected(sizeListRef.current);
    };
    centerSizeList();
    const list = sizeListRef.current;
    if (list === null) {
      return undefined;
    }
    const frame = window.requestAnimationFrame(centerSizeList);
    const observer = new ResizeObserver(() => {
      centerSizeList();
    });
    observer.observe(list);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [draft.family, draft.style, draft.sizePt]);

  const filteredFamilies = useMemo(() => {
    const needle = familyQuery.trim().toLowerCase();
    if (needle.length === 0 || needle === draft.family.trim().toLowerCase()) {
      return FONT_PICKER_FAMILIES;
    }
    return FONT_PICKER_FAMILIES.filter((family) => family.toLowerCase().includes(needle));
  }, [familyQuery, draft.family]);

  function patch(partial: Partial<FontDialogValue>): void {
    setDraft((current) => ({ ...current, ...partial }));
  }

  function chooseSize(value: string): void {
    setSizeText(value);
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      patch({ sizePt: parsed });
    }
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const parsed = Number(sizeText);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return;
    }
    onApply({ ...draft, sizePt: parsed, family: draft.family });
  }

  const underlineStyle: UnderlineStyleId = draft.underline ? 'single' : 'none';
  const previewStyle = previewStyleFromDraft(draft);
  const previewCaption = isBundledFontFamily(draft.family) ? 'TrueType font' : null;

  return (
    <div className="font-dialog-backdrop">
      <form
        className="font-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-font-dialog=""
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }
        }}
      >
        <div className="font-dialog-header">
          <h2 id={titleId} className="font-dialog-title">Font</h2>
          <button
            type="button"
            className="font-dialog-close"
            aria-label="Close"
            data-font-dialog-close=""
            onClick={onCancel}
          >
            ×
          </button>
        </div>
        <div className="font-dialog-body">
          <div className="font-dialog-triplet">
            <ListColumn
              label="Font"
              fieldValue={familyQuery}
              fieldDataAttr="font-search"
              listRef={familyListRef}
              onFieldChange={setFamilyQuery}
              listRole="listbox"
              listLabel="Font family"
            >
              {filteredFamilies.map((family) => (
                <ListOption
                  key={family}
                  label={family}
                  selected={draft.family === family}
                  sampleFamily={family}
                  onPick={() => {
                    patch({ family });
                    setFamilyQuery(family);
                  }}
                />
              ))}
            </ListColumn>
            <ListColumn
              label="Font style"
              fieldValue={styleLabel(draft.style)}
              fieldDataAttr="font-style"
              listRef={styleListRef}
              fieldReadOnly
              listRole="listbox"
              listLabel="Font style"
            >
              {FONT_STYLE_LABELS.map((row) => (
                <ListOption
                  key={row.id}
                  label={row.label}
                  selected={draft.style === row.id}
                  onPick={() => patch({ style: row.id })}
                />
              ))}
            </ListColumn>
            <ListColumn
              label="Size"
              fieldValue={sizeText}
              fieldDataAttr="font-size"
              listDataAttr="font-size-list"
              listRef={sizeListRef}
              onFieldChange={setSizeText}
              onFieldBlur={() => chooseSize(sizeText)}
              inputMode="decimal"
              listRole="listbox"
              listLabel="Font size"
            >
              {FONT_SIZE_PT.map((pt) => (
                <ListOption
                  key={pt}
                  label={String(pt)}
                  selected={draft.sizePt === pt}
                  onPick={() => chooseSize(String(pt))}
                />
              ))}
            </ListColumn>
          </div>
          <div className="font-dialog-ink-row">
            <ColorPicker
              label="Font color"
              value={draft.textColor}
              colors={FONT_TEXT_COLORS}
              automaticLabel="Automatic"
              dataAttr="font-text-color"
              onPick={(color) => patch({ textColor: color })}
            />
            <UnderlinePicker
              value={underlineStyle}
              onPick={(style) => patch({ underline: style === 'single' })}
            />
            <ColorPicker
              label="Highlight"
              value={draft.highlight}
              colors={FONT_HIGHLIGHT_COLORS}
              automaticLabel="None"
              dataAttr="font-highlight"
              onPick={(color) => patch({ highlight: color })}
            />
          </div>
          <fieldset className="font-dialog-effects">
            <legend className="font-dialog-effects-title">Effects</legend>
            <label className="font-dialog-check">
              <input
                type="checkbox"
                checked={draft.strike}
                onChange={(event) => patch({ strike: event.currentTarget.checked })}
              />
              Strikethrough
            </label>
            <label className="font-dialog-check">
              <input
                type="checkbox"
                checked={draft.superscript}
                onChange={(event) => patch({
                  superscript: event.currentTarget.checked,
                  subscript: event.currentTarget.checked ? false : draft.subscript,
                })}
              />
              Superscript
            </label>
            <label className="font-dialog-check">
              <input
                type="checkbox"
                checked={draft.subscript}
                onChange={(event) => patch({
                  subscript: event.currentTarget.checked,
                  superscript: event.currentTarget.checked ? false : draft.superscript,
                })}
              />
              Subscript
            </label>
            <label className="font-dialog-check">
              <input
                type="checkbox"
                checked={draft.code}
                onChange={(event) => patch({ code: event.currentTarget.checked })}
              />
              Code
            </label>
          </fieldset>
          <div className="font-dialog-preview-block">
            <div className="font-dialog-preview-wrap">
              <p className="font-dialog-preview" data-font-preview="" style={previewStyle}>
                {preview}
              </p>
            </div>
            {previewCaption !== null ? (
              <p className="font-dialog-preview-caption" data-font-preview-caption="">{previewCaption}</p>
            ) : null}
          </div>
        </div>
        <div className="font-dialog-actions">
          {onSetDefault !== undefined ? (
            <button
              type="button"
              className="font-dialog-button font-dialog-button-ghost"
              data-font-set-default=""
              onClick={() => {
                const parsed = Number(sizeText);
                if (!Number.isFinite(parsed) || parsed <= 0) {
                  return;
                }
                onSetDefault({ ...draft, sizePt: parsed, family: draft.family });
              }}
            >
              Set As Default
            </button>
          ) : (
            <span />
          )}
          <div className="font-dialog-actions-main">
            <button type="button" className="font-dialog-button" onClick={onCancel}>Cancel</button>
            <button type="submit" className="font-dialog-button font-dialog-button-primary" data-font-dialog-button-primary="">OK</button>
          </div>
        </div>
      </form>
    </div>
  );
}

function styleLabel(style: FontStyleId): string {
  return FONT_STYLE_LABELS.find((row) => row.id === style)?.label ?? 'Regular';
}

function ListColumn({
  label,
  fieldValue,
  fieldDataAttr,
  listDataAttr,
  listRef,
  onFieldChange,
  onFieldBlur,
  fieldReadOnly = false,
  inputMode,
  listRole,
  listLabel,
  children,
}: {
  label: string;
  fieldValue: string;
  fieldDataAttr: string;
  listDataAttr?: string;
  listRef: RefObject<HTMLUListElement | null>;
  onFieldChange?: (value: string) => void;
  onFieldBlur?: () => void;
  fieldReadOnly?: boolean;
  inputMode?: 'decimal' | 'text';
  listRole: string;
  listLabel: string;
  children: ReactNode;
}) {
  const fieldId = useId();
  return (
    <div className="font-dialog-column">
      <label className="font-dialog-column-label" htmlFor={fieldId}>{label}</label>
      <input
        id={fieldId}
        className="font-dialog-field"
        type="text"
        inputMode={inputMode}
        value={fieldValue}
        readOnly={fieldReadOnly}
        data-font-field={fieldDataAttr}
        onChange={onFieldChange ? (event) => onFieldChange(event.currentTarget.value) : undefined}
        onBlur={onFieldBlur}
      />
      <ul
        className="font-dialog-list"
        ref={listRef}
        role={listRole}
        aria-label={listLabel}
        data-font-size-list={listDataAttr === 'font-size-list' ? '' : undefined}
      >
        {children}
      </ul>
    </div>
  );
}

function ListOption({
  label,
  selected,
  sampleFamily,
  onPick,
}: {
  label: string;
  selected: boolean;
  sampleFamily?: string;
  onPick: () => void;
}) {
  const faceStyle: CSSProperties = sampleFamily !== undefined
    ? { fontFamily: `"${sampleFamily}", var(--font-ui)` }
    : { fontFamily: 'var(--font-ui)' };
  return (
    <li>
      <button
        type="button"
        role="option"
        className="font-dialog-list-item"
        data-selected={selected ? 'true' : 'false'}
        data-font-face={sampleFamily !== undefined ? 'true' : undefined}
        aria-selected={selected}
        style={faceStyle}
        onClick={onPick}
      >
        {label}
      </button>
    </li>
  );
}

function ColorPicker({
  label,
  value,
  colors,
  automaticLabel,
  dataAttr,
  onPick,
}: {
  label: string;
  value: string | null;
  colors: readonly string[];
  automaticLabel: string;
  dataAttr: string;
  onPick: (color: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const summary = value ?? automaticLabel;

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointerDown(event: PointerEvent): void {
      if (rootRef.current?.contains(event.target as Node) !== true) {
        setOpen(false);
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  return (
    <div className="font-dialog-picker" ref={rootRef} data-font-picker={dataAttr}>
      <span className="font-dialog-picker-label">{label}</span>
      <button
        type="button"
        className="font-dialog-picker-trigger"
        aria-expanded={open}
        data-font-picker-open={open ? 'true' : 'false'}
        onClick={() => setOpen((current) => !current)}
      >
        <span
          className="font-dialog-picker-chip"
          data-empty={value === null ? 'true' : 'false'}
          style={value !== null ? { '--font-swatch-color': value } as CSSProperties : undefined}
        />
        <span className="font-dialog-picker-text">{summary}</span>
      </button>
      {open ? (
        <div className="font-dialog-swatch-popover" role="listbox">
          <button
            type="button"
            className="font-dialog-swatch-choice font-dialog-swatch-choice-auto"
            data-checked={value === null ? 'true' : 'false'}
            onClick={() => {
              onPick(null);
              setOpen(false);
            }}
          >
            {automaticLabel}
          </button>
          <div className="font-dialog-swatch-grid">
            {colors.map((color) => (
              <button
                key={color}
                type="button"
                className="font-dialog-swatch-choice"
                data-checked={value === color ? 'true' : 'false'}
                style={{ '--font-swatch-color': color } as CSSProperties}
                title={color}
                onClick={() => {
                  onPick(color);
                  setOpen(false);
                }}
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function UnderlinePicker({
  value,
  onPick,
}: {
  value: UnderlineStyleId;
  onPick: (style: UnderlineStyleId) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointerDown(event: PointerEvent): void {
      if (rootRef.current?.contains(event.target as Node) !== true) {
        setOpen(false);
      }
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  return (
    <div className="font-dialog-picker" ref={rootRef} data-font-picker="underline">
      <span className="font-dialog-picker-label">Underline style</span>
      <button
        type="button"
        className="font-dialog-picker-trigger"
        aria-expanded={open}
        data-font-underline-style=""
        onClick={() => setOpen((current) => !current)}
      >
        <span className="font-dialog-picker-text">
          {UNDERLINE_OPTIONS.find((row) => row.id === value)?.label ?? 'None'}
        </span>
      </button>
      {open ? (
        <ul className="font-dialog-mini-list" role="listbox">
          {UNDERLINE_OPTIONS.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                role="option"
                className="font-dialog-list-item"
                data-selected={value === row.id ? 'true' : 'false'}
                onClick={() => {
                  onPick(row.id);
                  setOpen(false);
                }}
              >
                {row.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function previewStyleFromDraft(draft: FontDialogValue): CSSProperties {
  const { bold, italic } = styleParts(draft.style);
  return {
    fontFamily: `"${draft.family}", serif`,
    fontSize: `${draft.sizePt}pt`,
    fontWeight: bold ? 700 : 400,
    fontStyle: italic ? 'italic' : 'normal',
    textDecoration: [
      draft.underline ? 'underline' : '',
      draft.strike ? 'line-through' : '',
    ].filter(Boolean).join(' ') || 'none',
    verticalAlign: draft.superscript ? 'super' : draft.subscript ? 'sub' : 'baseline',
    color: draft.textColor ?? undefined,
    backgroundColor: draft.highlight ?? undefined,
  };
}

function styleParts(style: FontStyleId): { bold: boolean; italic: boolean } {
  switch (style) {
    case 'italic':
      return { bold: false, italic: true };
    case 'bold':
      return { bold: true, italic: false };
    case 'bold-italic':
      return { bold: true, italic: true };
    default:
      return { bold: false, italic: false };
  }
}