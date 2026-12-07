import { useLayoutEffect, useRef } from 'react';
import { createLucideIcon } from '../../icons/lucide-icon.js';

interface TabGlyphProps {
  kind: 'close' | 'new';
}

// Close is 8 px in the 24 px button; new tab is 10 px in the 32 px button.
// Both come from the Lucide set. devicePixelOffset still moves the icon onto
// a device pixel so the stroke stays crisp at 100% and 200%.
const CLOSE = 8;
const ADDED = 10;

export function devicePixelOffset(position: number, dpr: number): number {
  const scale = dpr > 0 ? dpr : 1;
  return (Math.round(position * scale) - position * scale) / scale;
}

function resolutionQuery(): string {
  return `(resolution: ${Number(window.devicePixelRatio.toFixed(6))}dppx)`;
}

function snapGlyph(node: SVGSVGElement): void {
  node.style.transform = '';
  const rect = node.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    return;
  }
  const dx = devicePixelOffset(rect.x, window.devicePixelRatio);
  const dy = devicePixelOffset(rect.y, window.devicePixelRatio);
  if (dx !== 0 || dy !== 0) {
    node.style.transform = `translate(${dx}px, ${dy}px)`;
  }
}

export function TabGlyph({ kind }: TabGlyphProps) {
  const ref = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }
    snapGlyph(node);
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => snapGlyph(node));
    };
    const strip = node.closest('.tab-strip');
    const list = strip?.querySelector('.tab-list');
    const observer = new ResizeObserver(schedule);
    observer.observe(node);
    if (list) {
      observer.observe(list);
      list.addEventListener('scroll', schedule, { passive: true });
    }
    window.addEventListener('resize', schedule);
    let alive = true;
    let follow = 0;
    let snapDpr = window.devicePixelRatio;
    let resolution = window.matchMedia(resolutionQuery());
    const onResolution = () => {
      resolution.removeEventListener('change', onResolution);
      // devicePixelRatio often updates a few frames after the media query.
      let frames = 0;
      const watch = () => {
        if (!alive) {
          return;
        }
        frames += 1;
        const query = window.matchMedia(resolutionQuery());
        const moved = window.devicePixelRatio !== snapDpr;
        if ((moved && query.matches && frames >= 2) || frames >= 20) {
          snapGlyph(node);
          snapDpr = window.devicePixelRatio;
          resolution = window.matchMedia(resolutionQuery());
          resolution.addEventListener('change', onResolution);
          return;
        }
        follow = requestAnimationFrame(watch);
      };
      cancelAnimationFrame(follow);
      follow = requestAnimationFrame(watch);
    };
    resolution.addEventListener('change', onResolution);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(follow);
      observer.disconnect();
      list?.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      resolution.removeEventListener('change', onResolution);
    };
  }, []);

  const size = kind === 'close' ? CLOSE : ADDED;
  return createLucideIcon(kind === 'close' ? 'X' : 'Plus', {
    ref,
    className: 'tab-glyph',
    'data-tab-glyph': kind,
    width: size,
    height: size,
    overflow: 'visible',
    'aria-hidden': true,
    focusable: 'false',
  });
}
