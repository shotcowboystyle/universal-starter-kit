const TEST_SUITES = ['unit', 'integration', 'e2e', 'visual'] as const;

export type TestSuite = (typeof TEST_SUITES)[number];

/** The requested suites in run order; `e2e` ends the run (it manages its own environment), so nothing after it runs. */
export const suitesToRun = (requested: string[]): TestSuite[] => {
  const included = TEST_SUITES.filter((suite) => requested.includes(suite));
  const e2eIndex = included.indexOf('e2e');
  return e2eIndex === -1 ? included : included.slice(0, e2eIndex + 1);
};
