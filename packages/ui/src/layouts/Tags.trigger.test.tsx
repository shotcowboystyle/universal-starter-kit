// Regression test for the Tags "Add Tag" trigger scale (post Tags→Chip
// consolidation): the trigger previously rendered as a Tamagui Button whose
// size token set a fixed field height ($4 → 44px) — 2x the Chip pill. The
// visual pill shares ChipFrame/ChipText, so its padding/font/height atomic
// classes must match the pills exactly (size recipe). Since the
// press-floor rollout the interactive trigger is a transparent wrapper
// floored at 44px via the house pressTarget* channel; the chip-scale pill
// nests inside it.
// jsdom's getComputedStyle cannot cascade Tamagui's class-based CSS, and v3
// hashes the atomic class names, so this reads the declarations each
// element's own classes paint (paintedDecl).
import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';
import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Tags } from './Tags';
import type { TagItem } from './Tags';

const tags = [{ id: 'tag-1', label: 'urgent' }];

/** The painted value of each CSS property, `''` where none is set. */
const painted = (el: Element, props: readonly string[]): string[] => props.map((p) => paintedDecl(el, p) ?? '');

const PADDING = ['padding-inline', 'padding-block', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right'];
const BORDER_WIDTH = [
  'border-width',
  'border-top-width',
  'border-bottom-width',
  'border-left-width',
  'border-right-width',
];

/** The painted border width, shorthand or per-edge. */
const edge = (el: Element) => paintedDecl(el, BORDER_WIDTH);

/** Walk up from the chip label to the ChipFrame (first ancestor that paints padding). */
const chipFrameOf = (label: HTMLElement): HTMLElement => {
  let el: HTMLElement | null = label.parentElement;
  for (let i = 0; i < 8 && el; i += 1) {
    if (painted(el, PADDING).some(Boolean)) {
      return el;
    }
    el = el.parentElement;
  }
  throw new Error('chip frame not found');
};

const renderTags = () =>
  renderWithProviders(
    <Tags
      tags={tags}
      onAdd={vi.fn<(tagName: string) => void>()}
      onRemove={vi.fn<(tag: TagItem) => void>()}
    />,
  );

/** The chip-scale visual pill nested inside the wrapper trigger. */
const triggerPillOf = (trigger: HTMLElement): HTMLElement => {
  const pill = chipFrameOf(screen.getByText('Add Tag'));
  if (!trigger.contains(pill)) {
    throw new Error('trigger pill not inside trigger');
  }
  return pill;
};

describe('Tags Add Tag trigger (chip-scale)', () => {
  afterEach(cleanup);

  it('trigger pill padding classes match the chip pill exactly', () => {
    renderTags();
    const chip = chipFrameOf(screen.getByText('urgent'));
    const trigger = screen.getByLabelText('Add Tag');
    const pill = triggerPillOf(trigger);
    expect(painted(pill, PADDING)).toStrictEqual(painted(chip, PADDING));
  });

  it('trigger pill height matches the chip pill (size recipe)', () => {
    renderTags();
    const chip = chipFrameOf(screen.getByText('urgent'));
    const pill = triggerPillOf(screen.getByLabelText('Add Tag'));
    // The pill has no recipe height — it hugs its label — so the two boxes
    // match only if every channel that feeds the box matches. Padding and
    // font are covered by the sibling cases; the one that came apart was the
    // border: the trigger is outlined and the tag chips are not, and while
    // the border width lived on the `outline` variant alone the trigger
    // rendered 2px taller than the chips beside it in the same row.
    expect(painted(pill, ['height'])).toStrictEqual(painted(chip, ['height']));
    expect(painted(pill, BORDER_WIDTH)).toStrictEqual(painted(chip, BORDER_WIDTH));
    expect(painted(pill, BORDER_WIDTH).some(Boolean)).toBe(true);
  });

  /**
   * The RESOLVER owns the outlined hairline floor —
   * `outlined` + `none` draws the enumerated `small` stop, 0.5 — and a
   * component adds no second `Math.max(..., 1)` on top. A local floor made
   * `small` measure the same as `medium` here and nowhere else, so the Tags
   * row was the one outlined control the borderWidth knob could not thin.
   */
  it.each([
    ['none', '0.5px'],
    ['small', '0.5px'],
    ['medium', '1px'],
    ['large', '2px'],
  ] as const)('outlined borderWidth %s resolves to %s, floored only by the resolver', (borderWidth, px) => {
    renderWithProviders(
      <Preset overrides={{ borderWidth, fillStyle: 'outlined' }}>
        <Tags
          tags={tags}
          onAdd={vi.fn<(tagName: string) => void>()}
          onRemove={vi.fn<(tag: TagItem) => void>()}
        />
      </Preset>,
    );
    const pill = triggerPillOf(screen.getByLabelText('Add Tag'));
    const chip = chipFrameOf(screen.getByText('urgent'));
    expect(edge(pill)).toBe(px);
    // The trigger and the chips it sits beside share one box at every stop;
    // a floor on only one of them is what pulled their heights apart.
    expect(edge(chip)).toBe(px);
  });

  it('trigger wrapper carries the 44px press-floor (minHeight class)', () => {
    renderTags();
    const trigger = screen.getByLabelText('Add Tag');
    expect(paintedDecl(trigger, 'min-height')).toBe('44px');
  });

  it('trigger label font size class matches the chip label', () => {
    renderTags();
    const chipLabel = screen.getByText('urgent');
    const triggerLabel = screen.getByText('Add Tag');
    expect(painted(triggerLabel, ['font-size'])).toStrictEqual(painted(chipLabel, ['font-size']));
    expect(paintedDecl(chipLabel, 'font-size')).toBeDefined();
  });

  it('clicking the trigger opens the add-tag panel', async () => {
    renderTags();
    fireEvent.click(screen.getByLabelText('Add Tag'));
    await waitFor(() => {
      expect(document.querySelector('input[placeholder="Add tag..."]')).toBeTruthy();
    });
  });
});
