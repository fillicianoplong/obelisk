function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]!);
  }
  return btoa(binary);
}

export async function formulaPngFromLatex(latex: string): Promise<string | null> {
  if (latex.length < 1) {
    return null;
  }
  try {
    const katex = await import('katex');
    const html = katex.default.renderToString(latex, {
      output: 'html',
      throwOnError: false,
      trust: false,
      maxSize: 50,
      maxExpand: 1000,
      displayMode: true,
      strict: (errorCode) => (errorCode === 'htmlExtension' ? 'error' : 'ignore'),
      macros: {},
    });
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-9999px;top:0;background:#fff;color:#1a1a1a;padding:8px';
    host.innerHTML = html;
    document.body.append(host);
    const rect = host.getBoundingClientRect();
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(rect.width) + 4;
    canvas.height = Math.ceil(rect.height) + 4;
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      host.remove();
      return null;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const svg = new XMLSerializer().serializeToString(
      new DOMParser().parseFromString(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}">
          <foreignObject width="100%" height="100%">${html}</foreignObject>
        </svg>`,
        'image/svg+xml',
      ),
    );
    const blob = await new Promise<Blob | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((value) => resolve(value), 'image/png');
      };
      img.onerror = () => resolve(null);
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    });
    host.remove();
    if (blob === null) {
      return null;
    }
    return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
  } catch {
    return null;
  }
}