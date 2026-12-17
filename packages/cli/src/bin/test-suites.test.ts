import { describe, expect, it } from 'vitest';

import { suitesToRun } from './test-suites';

describe(suitesToRun, () => {
  it('keeps the requested suites in run order, ignoring unknown names', () => {
    expect(suitesToRun(['visual', 'bogus', 'unit'])).toStrictEqual(['unit', 'visual']);
    expect(suitesToRun(['integration', 'unit'])).toStrictEqual(['unit', 'integration']);
  });

  it('stops after e2e', () => {
    expect(suitesToRun(['visual', 'e2e', 'unit'])).toStrictEqual(['unit', 'e2e']);
    expect(suitesToRun(['e2e'])).toStrictEqual(['e2e']);
  });

  it('runs nothing for no known suite', () => {
    expect(suitesToRun([])).toStrictEqual([]);
    expect(suitesToRun(['bogus'])).toStrictEqual([]);
  });
});
