import { describe, expect, it } from 'vitest';

import { cardStateProps, liftStyle, resolveOverlayPos, shouldLoadMore } from './kanban-column-math';
import type { OverlayPosOptions } from './kanban-column-math';

const nothingElse = { estimateSize: 100, hasMore: true, isLoading: false };
const metrics = (remaining: number) => ({ scrollTop: 0, clientHeight: 400, scrollHeight: 400 + remaining });

describe(shouldLoadMore, () => {
  it('loads when scrolled within two cards of the end', () => {
    expect(shouldLoadMore(metrics(199), nothingElse)).toBe(true);
  });

  it('waits while more than two cards remain', () => {
    expect(shouldLoadMore(metrics(200), nothingElse)).toBe(false);
  });

  it('never loads without a scroll node, without more pages or while loading', () => {
    expect(shouldLoadMore(null, nothingElse)).toBe(false);
    expect(shouldLoadMore(metrics(0), { ...nothingElse, hasMore: false })).toBe(false);
    expect(shouldLoadMore(metrics(0), { ...nothingElse, hasMore: new Map<string, boolean>().get('hasMore') })).toBe(
      false,
    );
    expect(shouldLoadMore(metrics(0), { ...nothingElse, isLoading: true })).toBe(false);
  });
});

describe(cardStateProps, () => {
  const idle = { ghost: false, isFocused: false, isNew: false, draggable: false };

  it('rests as a pointer-cursor card with no outline', () => {
    expect(cardStateProps(idle)).toStrictEqual({ outlineWidth: 0, cursor: 'pointer' });
  });

  it('marks draggable cards with the grab cursor', () => {
    expect(cardStateProps({ ...idle, draggable: true })).toMatchObject({
      'data-kanban-draggable': 'true',
      cursor: 'grab',
    });
  });

  it('fades in new cards', () => {
    expect(cardStateProps({ ...idle, isNew: true })).toMatchObject({ enterStyle: { opacity: 0, scale: 0.97 } });
  });

  it('draws the ghost as a dashed silhouette', () => {
    expect(cardStateProps({ ...idle, ghost: true })).toMatchObject({ borderStyle: 'dashed' });
  });

  it('fills and flags the focused card', () => {
    expect(cardStateProps({ ...idle, isFocused: true })).toMatchObject({
      backgroundColor: '$accentBackground',
      'data-kanban-focused': 'true',
    });
  });
});

describe(resolveOverlayPos, () => {
  const settleTo = { x: 1, y: 1 };
  const keyboardPos = { x: 2, y: 2 };
  const pointerPos = { x: 3, y: 3 };
  const initialPos = { x: 4, y: 4 };
  const all: Omit<OverlayPosOptions, 'phase'> = { settleTo, keyboardPos, pointerPos, initialPos };
  const none: Omit<OverlayPosOptions, 'phase'> = {
    settleTo: new Map<string, { x: number; y: number }>().get('k'),
    keyboardPos: new Map<string, { x: number; y: number }>().get('k'),
    pointerPos: null,
    initialPos: new Map<string, { x: number; y: number }>().get('k'),
  };

  it('pins settling to its destination', () => {
    expect(resolveOverlayPos({ ...all, phase: 'settling' })).toBe(settleTo);
  });

  it('pins keyboard mode to its slot', () => {
    expect(resolveOverlayPos({ ...all, phase: 'keyboard' })).toBe(keyboardPos);
  });

  it('tracks the pointer, falling back to the initial position', () => {
    expect(resolveOverlayPos({ ...all, phase: 'pointer' })).toBe(pointerPos);
    expect(resolveOverlayPos({ ...all, pointerPos: null, phase: 'pointer' })).toBe(initialPos);
  });

  it('falls back through whatever position is known, then to nothing', () => {
    expect(resolveOverlayPos({ ...none, keyboardPos, phase: 'pointer' })).toBe(keyboardPos);
    expect(resolveOverlayPos({ ...none, settleTo, phase: 'pointer' })).toBe(settleTo);
    expect(resolveOverlayPos({ ...none, phase: 'settling' })).toBeNull();
  });
});

describe(liftStyle, () => {
  it('raises, tilts and shadows a lifted card', () => {
    expect(liftStyle(true)).toMatchObject({ scale: 1.03, rotate: '2.5deg', shadowRadius: 20 });
  });

  it('lays a settling card flat', () => {
    expect(liftStyle(false)).toStrictEqual({ scale: 1, rotate: '0deg' });
  });
});
