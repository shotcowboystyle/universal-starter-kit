import { semanticGroups } from '../color-rules';

const knobKeys = [
  'fillStyle',
  'borderRadius',
  'cornerSmoothing',
  'borderWidth',
  'elevation',
  'space',
  'size',
  'density',
  'textAccent',
  'headingFont',
  'bodyFont',
  'fontWeight',
  'animation',
  'fieldLabelPlacement',
  'requiredMarking',
  'tableZebra',
  'bulkBarPlacement',
  'selectAllScope',
  'timestampStyle',
  'disabledStyle',
  'formAutofocus',
];

const stateKnobKeys = ['elevation', 'borderWidth', 'borderRadius'] as const;
const stateNames = ['hover', 'press', 'focus', 'focusVisible'] as const;

const present = (value: string | undefined): value is string => value !== undefined && value !== '';

const textOr = (value: string | undefined, fallback: string): string => (present(value) ? value : fallback);

export interface SnapshotInput {
  knobValues: Record<string, string | undefined>;
  activePreset?: string;
  activeProfile?: string;
  schemeSetting?: string;
  schemeValue?: string;
  currentColor?: string;
  lightColors: string[];
  darkColors: string[];
}

/** A `- **label**: value` line, or nothing when the value is absent. */
const optionalLine = (label: string, value: string | undefined): string[] =>
  present(value) ? [`- **${label}**: ${value}`] : [];

const configurationLines = (input: SnapshotInput): string[] => [
  '## Configuration',
  `- **Preset**: ${textOr(input.activePreset, '(none / custom)')}`,
  ...optionalLine('Profile', input.activeProfile),
  ...optionalLine('Scheme setting', input.schemeSetting),
  ...optionalLine('Resolved scheme', input.schemeValue),
  `- **Theme color**: ${textOr(input.currentColor, '(none)')}`,
  '',
];

const knobLines = (knobValues: Record<string, string | undefined>): string[] => {
  const stateRows = stateNames.flatMap((state) =>
    stateKnobKeys.flatMap((key) => {
      const val = knobValues[`${state}.${key}`];
      return present(val) ? [`| ${state}.${key} | ${val} |`] : [];
    }),
  );
  return [
    '## Knobs',
    '| Knob | Value |',
    '|------|-------|',
    ...knobKeys.map((key) => `| ${key} | ${textOr(knobValues[key], '(default)')} |`),
    ...stateRows,
    '',
  ];
};

const semanticGroupLines = (): string[] => [
  '## Semantic Groups',
  '',
  '| Group | Steps |',
  '|-------|-------|',
  ...semanticGroups.map((g) => `| ${g.label} | ${g.from}–${g.to} |`),
  '',
];

const colorModeLines = (label: string, colors: string[]): string[] => {
  const heading = `### ${label} mode`;
  if (colors.length === 0) {
    return [heading, '_(no theme colors available)_', ''];
  }
  const rows = colors.slice(0, 12).map((color, i) => `| $color${i + 1} | ${color || '(empty)'} |`);
  return [heading, '| Token | Hex |', '|-------|-----|', ...rows, ''];
};

export const buildSnapshot = (input: SnapshotInput): string =>
  [
    '# Theme Snapshot',
    `Generated: ${new Date().toISOString()}`,
    '',
    ...configurationLines(input),
    ...knobLines(input.knobValues),
    ...semanticGroupLines(),
    '## Theme Colors ($color1–$color12)',
    '',
    ...colorModeLines('light', input.lightColors),
    ...colorModeLines('dark', input.darkColors),
  ].join('\n');
