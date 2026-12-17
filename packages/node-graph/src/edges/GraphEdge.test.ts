import { describe, expect, it } from 'vitest';

import { Position } from '../react-flow/xy';

import type { EdgePathKind } from './edge-style';
import { buildEdgePath } from './GraphEdge';

const geometry = {
  sourceX: 0,
  sourceY: 0,
  targetX: 200,
  targetY: 100,
  sourcePosition: Position.Right,
  targetPosition: Position.Left,
};

describe(buildEdgePath, () => {
  it('draws a cubic curve for bezier', () => {
    const [d, labelX, labelY] = buildEdgePath('bezier', geometry);
    expect(d).toMatch(/^M\s*0,?0\s*C/u);
    expect([labelX, labelY]).toStrictEqual([100, 50]);
  });

  it('draws one straight segment for straight', () => {
    const [d, labelX, labelY] = buildEdgePath('straight', geometry);
    expect(d).toBe('M 0,0L 200,100');
    expect([labelX, labelY]).toStrictEqual([100, 50]);
  });

  it('draws step with a zero corner radius and smoothstep with the default one', () => {
    const [step] = buildEdgePath('step', geometry);
    const [smooth] = buildEdgePath('smoothstep', geometry);
    expect(step).toContain('Q 100,0 100,0');
    expect(smooth).not.toBe(step);
  });

  it('refuses a path kind it has no builder for', () => {
    // SAFETY: simulates a kind arriving over a JSON boundary that the type system cannot see.
    expect(() => buildEdgePath('wavy' as EdgePathKind, geometry)).toThrow('unknown path kind wavy');
  });
});
