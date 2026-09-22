// Architecture section 6.4. base-uri, form-action, and frame-ancestors do not
// fall back to default-src, so they are set to 'none' as well.
export function contentSecurityPolicy(styleNonce: string): string {
  return [
    "default-src 'none'",
    "script-src app:",
    "style-src app:",
    `style-src-elem app: 'nonce-${styleNonce}'`,
    "style-src-attr 'unsafe-inline'",
    "font-src app:",
    "img-src app: data: blob:",
    "connect-src 'none'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}
