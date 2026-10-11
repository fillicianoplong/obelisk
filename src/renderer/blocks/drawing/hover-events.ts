const DRAWING_HOVER_EVENTS = new Set([
  'mousemove',
  'mouseover',
  'mouseenter',
  'mouseleave',
  'pointermove',
]);

/** Hover has to reach the editor so the margin handle can show beside a drawing. */
export function drawingPassesHoverEvent(type: string): boolean {
  return DRAWING_HOVER_EVENTS.has(type);
}
