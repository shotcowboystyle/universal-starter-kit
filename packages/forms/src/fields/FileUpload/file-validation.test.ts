import { describe, expect, it } from 'vitest';

import { formatFileSize, partitionFiles, validateFile } from './file-validation';

const file = (name: string, type: string, size = 10) => new File([new Uint8Array(size)], name, { type });

describe(formatFileSize, () => {
  it('renders zero, bytes, kilobytes and megabytes', () => {
    expect(formatFileSize(0)).toBe('0 Bytes');
    expect(formatFileSize(512)).toBe('512 Bytes');
    expect(formatFileSize(1536)).toBe('1.5 KB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5 MB');
  });
});

describe(validateFile, () => {
  it('accepts anything when no limits are set', () => {
    expect(validateFile(file('a.bin', ''), {})).toBeNull();
  });

  it('rejects a file over maxSize and ignores a zero maxSize', () => {
    expect(validateFile(file('a.txt', 'text/plain', 2048), { maxSize: 1024 })).toContain('1 KB');
    expect(validateFile(file('a.txt', 'text/plain', 2048), { maxSize: 0 })).toBeNull();
  });

  it('matches accept by extension (case-insensitive) and by MIME wildcard', () => {
    expect(validateFile(file('Scan.PDF', 'application/pdf'), { accept: '.pdf' })).toBeNull();
    expect(validateFile(file('p.png', 'image/png'), { accept: 'application/pdf, image/*' })).toBeNull();
  });

  it('names the accepted types when nothing matches', () => {
    expect(validateFile(file('a.txt', 'text/plain'), { accept: '.pdf,image/*' })).toContain('.pdf,image/*');
  });
});

describe(partitionFiles, () => {
  it('keeps valid files and reports each rejected file by name', () => {
    const { valid, errors } = partitionFiles([file('ok.png', 'image/png'), file('bad.txt', 'text/plain')], {
      accept: 'image/*',
    });
    expect(valid.map((f) => f.name)).toStrictEqual(['ok.png']);
    expect(errors).toHaveLength(1);
    expect(errors[0].startsWith('bad.txt: ')).toBe(true);
  });
});
