import { describe, expect, it } from 'vitest';
import { safeFileName, sniffMime, validateUpload } from '../src/domain/fileValidation.js';

export const PDF = Buffer.from('%PDF-1.4\n%demo\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);

describe('T05 upload validation', () => {
  it('detects real types from content', () => {
    expect(sniffMime(PDF)).toBe('application/pdf');
    expect(sniffMime(PNG)).toBe('image/png');
    expect(sniffMime(JPG)).toBe('image/jpeg');
    expect(sniffMime(Buffer.from('MZ executable'))).toBeNull();
  });

  it('rejects disallowed types, spoofed content, empty and oversize files', () => {
    expect(validateUpload(PDF, 'application/pdf', 1024)).toEqual({ ok: true, mime: 'application/pdf' });
    expect(validateUpload(Buffer.from('hello'), 'text/plain', 1024)).toMatchObject({ ok: false, code: 'UNSUPPORTED_TYPE' });
    expect(validateUpload(Buffer.from('<script>'), 'application/pdf', 1024)).toMatchObject({ ok: false, code: 'CONTENT_MISMATCH' });
    expect(validateUpload(PNG, 'application/pdf', 1024)).toMatchObject({ ok: false, code: 'CONTENT_MISMATCH' });
    expect(validateUpload(Buffer.alloc(0), 'application/pdf', 1024)).toMatchObject({ ok: false, code: 'EMPTY_FILE' });
    expect(validateUpload(Buffer.concat([PDF, Buffer.alloc(2048)]), 'application/pdf', 1024)).toMatchObject({ ok: false, code: 'FILE_TOO_LARGE' });
  });

  it('strips paths and control characters from names', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('C:\\x\\cv"<b>.pdf')).toBe('cvb.pdf');
  });
});
