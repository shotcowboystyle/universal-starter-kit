import { describe, expect, it } from 'vitest';

import { requireAddAppSource } from './add-app';
import type { MpoProvenance } from './provenance';

const provenance = (fields: Partial<MpoProvenance> = {}): MpoProvenance => ({
  cliVersion: '1.0.0',
  source: { sha: 'a'.repeat(40), url: 'https://example.com/monorepo.git' },
  apps: ['shop'],
  services: [],
  pieces: [],
  ...fields,
});

describe(requireAddAppSource, () => {
  it('resolves the recorded source, preferring an explicit one', () => {
    const recorded = provenance();

    expect(requireAddAppSource(recorded, 'admin')).toStrictEqual({
      provenance: recorded,
      source: 'https://example.com/monorepo.git',
      sha: 'a'.repeat(40),
    });
    expect(requireAddAppSource(recorded, 'admin', '/local/clone').source).toBe('/local/clone');
  });

  it('needs a project with provenance', () => {
    expect(() => requireAddAppSource(null, 'admin')).toThrow('needs a project from mpo init');
  });

  it('needs a clone-derived project', () => {
    const adopted: MpoProvenance = { cliVersion: '1.0.0', apps: ['shop'], services: [], pieces: [] };

    expect(() => requireAddAppSource(adopted, 'admin')).toThrow(
      'adopted and template-era projects run mpo update first',
    );
  });

  it('refuses an app the project already has', () => {
    expect(() => requireAddAppSource(provenance(), 'shop')).toThrow('apps/shop is already a product app');
  });

  it.each([{ sha: 'b'.repeat(40) }, { sha: 'b'.repeat(40), url: '' }])(
    'needs a source url (%j recorded) unless one is passed',
    (source) => {
      const recorded = provenance({ source });

      expect(() => requireAddAppSource(recorded, 'admin')).toThrow('pass --source');
      expect(requireAddAppSource(recorded, 'admin', '/local/clone').source).toBe('/local/clone');
    },
  );
});
