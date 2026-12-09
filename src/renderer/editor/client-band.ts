/** Minimal band rect for pointer hit tests without relying on DOMRect (Node tests). */
export interface ClientBand {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export function clientBand(left: number, top: number, width: number, height: number): ClientBand {
  const safeHeight = Math.max(0, height);
  return {
    left,
    top,
    width,
    height: safeHeight,
    right: left + width,
    bottom: top + safeHeight,
  };
}