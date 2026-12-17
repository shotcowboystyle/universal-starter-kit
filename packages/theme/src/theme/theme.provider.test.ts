import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const here = import.meta.dirname;

// `KnobBridge` in both theme.tsx and theme.native.tsx hands its context value to
// `KnobContextBoundary`, which owns the injector mounts and the provider.
const read = (file: string) => readFileSync(path.join(here, file), 'utf-8');

describe('ThemeProvider knob injectors', () => {
  it('mounts FontKnobStyles inside KnobBridge so shipped apps inherit heading/body fonts', () => {
    const shared = read('theme-provider-shared.tsx');
    expect(shared).toMatch(/import \{ FontKnobStyles \} from ['"]\.\/FontKnobStyles['"]/u);
    expect(shared).toContain('<FontKnobStyles');
    for (const file of ['theme.tsx', 'theme.native.tsx']) {
      const src = read(file);
      expect(src).toContain('const KnobBridge =');
      expect(src.slice(src.indexOf('const KnobBridge ='))).toContain('<KnobContextBoundary');
    }
  });

  it('mounts CornerSmoothingStyles inside KnobBridge so the squircle sheet is not tree-shaken', () => {
    const shared = read('theme-provider-shared.tsx');
    expect(shared).toMatch(/import \{ CornerSmoothingStyles \} from ['"]\.\/corner-smoothing['"]/u);
    expect(shared).toContain('<CornerSmoothingStyles');
    for (const file of ['theme.tsx', 'theme.native.tsx']) {
      expect(read(file).slice(read(file).indexOf('const KnobBridge ='))).toContain('<KnobContextBoundary');
    }
  });

  it('does not invent a second knob store — cookies still feed PresetContext', () => {
    const src = read('theme.tsx');
    expect(src).toContain('readPresetCookie');
    expect(src).toContain('readOverridesCookie');
    expect(read('theme-provider-shared.tsx')).toContain('PresetContext.Provider');
  });
});
