import { describe, expect, it } from 'vitest';

import { scaffoldArgs } from './scaffold';
import type { ScaffoldRequest } from './scaffold';

const request = (fields: Partial<ScaffoldRequest> = {}): ScaffoldRequest => ({
  source: '/src',
  ref: 'abc123',
  target: '/out',
  apps: [],
  services: [],
  ...fields,
});

describe(scaffoldArgs, () => {
  it('passes only source, ref and target when nothing optional is set', () => {
    expect(scaffoldArgs(request()).slice(1)).toStrictEqual(['--', '/src', 'abc123', '/out']);
  });

  it('repeats --app and --service and adds every set option', () => {
    const args = scaffoldArgs(
      request({
        apps: ['shop', 'admin'],
        services: ['keycloak'],
        mpoVersion: '^1.2.3',
        into: true,
        sourceUrl: 'https://example.com/m.git',
        name: 'shop',
      }),
    );

    expect(args.slice(1)).toStrictEqual([
      '--app',
      'shop',
      '--app',
      'admin',
      '--service',
      'keycloak',
      '--mpo-version',
      '^1.2.3',
      '--into',
      '--source-url',
      'https://example.com/m.git',
      '--name',
      'shop',
      '--',
      '/src',
      'abc123',
      '/out',
    ]);
  });

  it('skips empty optional strings', () => {
    expect(scaffoldArgs(request({ mpoVersion: '', sourceUrl: '', name: '' })).slice(1)).toStrictEqual([
      '--',
      '/src',
      'abc123',
      '/out',
    ]);
  });
});
