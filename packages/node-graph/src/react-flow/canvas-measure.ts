import type { NodeRect } from '../model/index';

/** The slice of a React Flow node the canvas reads boxes from. */
interface BoxedNode {
  readonly id: string;
  readonly position: { readonly x: number; readonly y: number };
  readonly width?: number;
  readonly height?: number;
  readonly measured?: { readonly width?: number; readonly height?: number };
}

/**
 * The boxes React Flow's ResizeObserver has actually reported, by node id. A
 * node that has not been measured yet, or measured to zero, is left out so the
 * layout engine falls back to the seed size for it.
 */
export const collectMeasuredSizes = (nodes: readonly BoxedNode[]) => {
  const sizes: Record<string, { width: number; height: number }> = {};
  for (const node of nodes) {
    const width = node.measured?.width ?? 0;
    const height = node.measured?.height ?? 0;
    if (width > 0 && height > 0) {
      sizes[node.id] = { width, height };
    }
  }
  return sizes;
};

/** A node's rect for hit testing: the measured box, else the declared one, else empty. */
export const nodeRectOf = (node: BoxedNode): NodeRect => ({
  id: node.id,
  rect: {
    x: node.position.x,
    y: node.position.y,
    width: node.measured?.width ?? node.width ?? 0,
    height: node.measured?.height ?? node.height ?? 0,
  },
});

/** `nodes` with exactly the `wanted` ids marked selected. */
export const selectOnly = <T extends { readonly id: string }>(nodes: readonly T[], wanted: ReadonlySet<string>): T[] =>
  nodes.map((node) => ({ ...node, selected: wanted.has(node.id) }));
