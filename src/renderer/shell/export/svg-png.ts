function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index] ?? 0);
  }
  return btoa(binary);
}

function svgPixelSize(svg: SVGSVGElement): { width: number; height: number } {
  const viewBox = svg.viewBox?.baseVal;
  const attrWidth = Number(String(svg.getAttribute('width') ?? '').replace(/px$/, ''));
  const attrHeight = Number(String(svg.getAttribute('height') ?? '').replace(/px$/, ''));
  let width = Number.isFinite(attrWidth) && attrWidth > 1 ? attrWidth : 0;
  let height = Number.isFinite(attrHeight) && attrHeight > 1 ? attrHeight : 0;
  if ((width < 2 || height < 2) && viewBox !== undefined && viewBox.width > 1 && viewBox.height > 1) {
    width = viewBox.width;
    height = viewBox.height;
  }
  const box = svg.getBoundingClientRect();
  if (width < 2 && box.width > 1) {
    width = box.width;
  }
  if (height < 2 && box.height > 1) {
    height = box.height;
  }
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

export async function pngFromSvg(svg: SVGSVGElement): Promise<string | null> {
  const measured = svgPixelSize(svg);
  if (measured.width < 2 || measured.height < 2) {
    return null;
  }
  let scale = 2;
  if (measured.width * scale > 1600) {
    scale = 1600 / measured.width;
  }
  const width = Math.max(1, Math.round(measured.width * scale));
  const height = Math.max(1, Math.round(measured.height * scale));
  const clone = svg.cloneNode(true);
  if (!(clone instanceof SVGSVGElement)) {
    return null;
  }
  if (clone.getAttribute('xmlns') === null) {
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  }
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  const xml = new XMLSerializer().serializeToString(clone);
  const image = new Image();
  const loaded = await new Promise<boolean>((resolve) => {
    image.onload = () => resolve(image.naturalWidth > 0);
    image.onerror = () => resolve(false);
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
  });
  if (!loaded) {
    return null;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return null;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(image, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), 'image/png');
  });
  if (blob === null) {
    return null;
  }
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}
