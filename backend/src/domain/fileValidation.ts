export const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export type AllowedMime = (typeof ALLOWED_MIME)[number];

/** Detect the real file type from magic bytes — never trust the client's declared type. */
export function sniffMime(buf: Buffer): AllowedMime | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  )
    return 'image/png';
  return null;
}

export type UploadCheck = { ok: true; mime: AllowedMime } | { ok: false; code: string; message: string };

export function validateUpload(buf: Buffer, declaredMime: string, maxBytes: number): UploadCheck {
  if (buf.length === 0) return { ok: false, code: 'EMPTY_FILE', message: 'File is empty' };
  if (buf.length > maxBytes)
    return { ok: false, code: 'FILE_TOO_LARGE', message: `File exceeds ${Math.round(maxBytes / 1024 / 1024)} MB` };
  if (!(ALLOWED_MIME as readonly string[]).includes(declaredMime))
    return { ok: false, code: 'UNSUPPORTED_TYPE', message: 'Only PDF, JPEG and PNG files are allowed' };
  const sniffed = sniffMime(buf);
  if (!sniffed || sniffed !== declaredMime)
    return { ok: false, code: 'CONTENT_MISMATCH', message: 'File content does not match a PDF, JPEG or PNG' };
  return { ok: true, mime: sniffed };
}

/** Safe display name: strip paths and control characters. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  // eslint-disable-next-line no-control-regex
  return base.replace(/[\u0000-\u001f\u007f"<>]/g, '').slice(0, 150) || 'file';
}
