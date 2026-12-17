const SVG_NS = 'http://www.w3.org/2000/svg';

export function appendConnectorLabelPill(
  group: SVGGElement,
  labelX: number,
  labelY: number,
  label: string,
  textColor: string,
  surfaceColor: string,
): void {
  if (label.length === 0) {
    return;
  }
  const doc = group.ownerDocument;
  const paddingX = 6;
  const paddingY = 3;
  const text = doc.createElementNS(SVG_NS, 'text');
  text.setAttribute('x', String(labelX));
  text.setAttribute('y', String(labelY));
  text.setAttribute('fill', textColor);
  text.setAttribute('font-size', '13');
  text.setAttribute('text-anchor', 'middle');
  text.setAttribute('dominant-baseline', 'middle');
  text.textContent = label;
  group.append(text);
  let width = Math.max(16, label.length * 7 + paddingX * 2);
  let height = 18;
  try {
    const box = text.getBBox();
    if (Number.isFinite(box.width) && box.width > 0) {
      width = box.width + paddingX * 2;
      height = box.height + paddingY * 2;
    }
  } catch {
    // JSDOM and first layout may not measure yet.
  }
  const rect = doc.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('x', String(labelX - width / 2));
  rect.setAttribute('y', String(labelY - height / 2));
  rect.setAttribute('width', String(width));
  rect.setAttribute('height', String(height));
  rect.setAttribute('rx', '4');
  rect.setAttribute('ry', '4');
  rect.setAttribute('fill', surfaceColor);
  group.insertBefore(rect, text);
}