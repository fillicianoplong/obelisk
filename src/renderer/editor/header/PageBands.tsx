import { useLayoutEffect, useRef } from 'react';
import type { JsonObject } from '../../../shared/ipc/types.js';
import { HeaderEditor, type HeaderEditorApi } from './HeaderEditor.js';
import { HeaderText } from './HeaderText.js';
import { headerHasContent } from './mapping.js';

export interface BandEdit {
  part: 'header' | 'footer';
  page: number;
}

interface PageBandsProps {
  page: number;
  pageCount: number;
  header: JsonObject;
  footer: JsonObject;
  editing: BandEdit | null;
  selected: BandEdit | null;
  headerOffsetPx: number;
  headerGapPx: number;
  footerGapPx: number;
  marginLeftPx: number;
  marginRightPx: number;
  onSelect: (part: 'header' | 'footer', page: number) => void;
  onEdit: (part: 'header' | 'footer', page: number) => void;
  onClose: (reason?: 'escape') => void;
  onChange: (part: 'header' | 'footer', paragraph: JsonObject) => void;
  onMove: (direction: 1 | -1) => void;
}

export function PageBands({
  page,
  pageCount,
  header,
  footer,
  editing,
  selected,
  headerOffsetPx,
  headerGapPx,
  footerGapPx,
  marginLeftPx,
  marginRightPx,
  onSelect,
  onEdit,
  onClose,
  onChange,
  onMove,
}: PageBandsProps) {
  return (
    <>
      <Band
        part="header"
        page={page}
        pageCount={pageCount}
        paragraph={header}
        editing={editing}
        selected={selected}
        style={{
          top: `${headerOffsetPx}px`,
          left: `${marginLeftPx}px`,
          right: `${marginRightPx}px`,
          minHeight: `${headerGapPx}px`,
        }}
        onSelect={onSelect}
        onEdit={onEdit}
        onClose={onClose}
        onChange={onChange}
        onMove={onMove}
      />
      <Band
        part="footer"
        page={page}
        pageCount={pageCount}
        paragraph={footer}
        editing={editing}
        selected={selected}
        style={{
          bottom: `${headerOffsetPx}px`,
          left: `${marginLeftPx}px`,
          right: `${marginRightPx}px`,
          minHeight: `${footerGapPx}px`,
        }}
        onSelect={onSelect}
        onEdit={onEdit}
        onClose={onClose}
        onChange={onChange}
        onMove={onMove}
      />
    </>
  );
}

function Band({
  part,
  page,
  pageCount,
  paragraph,
  editing,
  selected,
  style,
  onSelect,
  onEdit,
  onClose,
  onChange,
  onMove,
}: {
  part: 'header' | 'footer';
  page: number;
  pageCount: number;
  paragraph: JsonObject;
  editing: BandEdit | null;
  selected: BandEdit | null;
  style: { top?: string; bottom?: string; left: string; right: string; minHeight?: string };
  onSelect: (part: 'header' | 'footer', page: number) => void;
  onEdit: (part: 'header' | 'footer', page: number) => void;
  onClose: (reason?: 'escape') => void;
  onChange: (part: 'header' | 'footer', paragraph: JsonObject) => void;
  onMove: (direction: 1 | -1) => void;
}) {
  const apiRef = useRef<HeaderEditorApi | null>(null);
  const active = editing?.part === part && editing.page === page;

  useLayoutEffect(() => {
    if (!active) {
      return undefined;
    }
    const focusBand = () => {
      apiRef.current?.focus();
    };
    focusBand();
    queueMicrotask(focusBand);
    const timer = window.setTimeout(focusBand, 0);
    const frame = window.requestAnimationFrame(() => {
      focusBand();
      window.requestAnimationFrame(focusBand);
    });
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(frame);
    };
  }, [active]);
  const isSelected = selected?.part === part && selected.page === page;
  const mirror = editing?.part === part && editing.page !== page;
  const label = part === 'header' ? 'Header' : 'Footer';
  const empty = !headerHasContent(paragraph);

  return (
    <div
      className={`page-band page-band-${part}`}
      style={style}
      data-page-part={part}
      data-page-band-page={page}
      data-editing={active ? 'true' : undefined}
      data-selected={isSelected && !active ? 'true' : undefined}
      data-mirror={mirror ? 'true' : undefined}
      data-empty={empty ? 'true' : undefined}
    >
      <div className="page-band-chrome">
        <span className="page-band-label" data-band-label={label} />
      </div>
      <div
        className="page-band-hit"
        onMouseDown={(event) => {
          if (active || event.button !== 0) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          if (event.detail > 1) {
            return;
          }
          onSelect(part, page);
        }}
        onDoubleClick={(event) => {
          if (event.button !== 0) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          onEdit(part, page);
        }}
      >
        <div
          className="page-band-text"
          data-align={typeof paragraph.align === 'string' ? paragraph.align : 'left'}
        >
          {active ? (
            <HeaderEditor
              paragraph={paragraph}
              page={page}
              pageCount={pageCount}
              onChange={(next) => onChange(part, next)}
              onClose={onClose}
              onMove={onMove}
              onFieldMenu={() => {
                // Page-number field menu is opened from the header toolbar.
              }}
              apiRef={apiRef}
            />
          ) : (
            <HeaderText paragraph={paragraph} page={page} total={pageCount} />
          )}
        </div>
      </div>
    </div>
  );
}
