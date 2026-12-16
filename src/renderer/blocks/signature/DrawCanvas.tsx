import { useEffect, useRef, useState } from 'react';
import { pageThemeIsDark } from '../../../shared/drawing/colors.js';
import {
  paintSignatureStrokes,
  signatureStrokeForTool,
  type SignatureInkState,
} from './signature-paint.js';
import type { SignaturePadSize, SignatureStroke, SignatureStrokePoint } from './raster.js';

interface DrawCanvasProps {
  strokesRef: React.MutableRefObject<SignatureStroke[]>;
  padSizeRef: React.MutableRefObject<SignaturePadSize>;
  inkState: SignatureInkState;
}

export function DrawCanvas({ strokesRef, padSizeRef, inkState }: DrawCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeStroke = useRef<SignatureStroke | null>(null);
  const inkStateRef = useRef(inkState);
  inkStateRef.current = inkState;
  const [darkTheme, setDarkTheme] = useState(() => pageThemeIsDark(document));

  useEffect(() => {
    const root = document.documentElement;
    const syncTheme = (): void => {
      setDarkTheme(pageThemeIsDark(document));
    };
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    media.addEventListener('change', syncTheme);
    return () => {
      observer.disconnect();
      media.removeEventListener('change', syncTheme);
    };
  }, []);

  function syncPadSize(canvas: HTMLCanvasElement): void {
    const rect = canvas.getBoundingClientRect();
    padSizeRef.current = {
      width: rect.width > 0 ? rect.width : padSizeRef.current.width,
      height: rect.height > 0 ? rect.height : padSizeRef.current.height,
    };
  }

  function redraw(): void {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    syncPadSize(canvas);
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    if (canvas.width !== Math.round(width * devicePixelRatio) || canvas.height !== Math.round(height * devicePixelRatio)) {
      canvas.width = Math.round(width * devicePixelRatio);
      canvas.height = Math.round(height * devicePixelRatio);
      ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    }
    const preview = activeStroke.current;
    const list = preview ? [...strokesRef.current, preview] : strokesRef.current;
    paintSignatureStrokes(ctx, list, width, height, { darkTheme });
  }

  useEffect(() => {
    redraw();
  });

  function pointFromEvent(event: PointerEvent, canvas: HTMLCanvasElement): SignatureStrokePoint | null {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
      return null;
    }
    return { x, y };
  }

  function onPointerDown(event: React.PointerEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;
    if (canvas === null) {
      return;
    }
    canvas.setPointerCapture(event.pointerId);
    const point = pointFromEvent(event.nativeEvent, canvas);
    if (point === null) {
      return;
    }
    activeStroke.current = signatureStrokeForTool(inkStateRef.current, point);
    redraw();
  }

  function onPointerMove(event: React.PointerEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;
    const stroke = activeStroke.current;
    if (canvas === null || stroke === null) {
      return;
    }
    const point = pointFromEvent(event.nativeEvent, canvas);
    if (point === null) {
      return;
    }
    stroke.points.push(point);
    redraw();
  }

  function finishStroke(event: React.PointerEvent<HTMLCanvasElement>): void {
    const canvas = canvasRef.current;
    const stroke = activeStroke.current;
    if (canvas === null) {
      return;
    }
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    if (stroke !== null && stroke.points.length >= 2) {
      strokesRef.current.push(stroke);
    }
    activeStroke.current = null;
    redraw();
  }

  return (
    <canvas
      ref={canvasRef}
      className="signature-draw-canvas"
      aria-label="Draw your signature"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishStroke}
      onPointerCancel={finishStroke}
    />
  );
}