import { paintedDecl } from '@repo/forms/src/shared/painted-css.test-helper.ts';
import { renderWithProviders } from '@repo/test-utils';
import { Preset } from '@repo/theme';
import type { Knobs } from '@repo/theme';
// Regression test for SB-M-301: the borderRadius knob must reach Timeline
// entry rows (previously only the comment composer and empty state responded).
// jsdom's getComputedStyle cannot cascade Tamagui's class-based CSS, so this
// reads the top-left radius the row's own atomic rules paint.
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Timeline } from './Timeline';
import type { TimelineEntry } from './Timeline';

const entries: TimelineEntry[] = [
  {
    id: 'entry-1',
    type: 'comment',
    content: 'Looks good!',
    author: 'Alice',
    timestamp: '2026-01-15T10:00:00Z',
  },
];

const entryRowRadiusClass = (): string | undefined => {
  const author = screen.getByText('Alice');
  let el: HTMLElement | null = author.parentElement;
  for (let i = 0; i < 12 && el; i += 1) {
    const radius = paintedDecl(el, 'border-top-left-radius');
    if (radius !== undefined) {
      return radius;
    }
    el = el.parentElement;
  }
  return undefined;
};

const cardRadius = (borderRadius: Knobs['borderRadius'], compact = false) => {
  renderWithProviders(
    <Preset overrides={{ borderRadius }}>
      <Timeline
        entries={entries}
        compact={compact}
      />
    </Preset>,
  );
  const found = entryRowRadiusClass();
  cleanup();
  return found;
};

describe('Timeline avatar identity shape', () => {
  afterEach(cleanup);

  // Entry and composer avatars both keep their identity circle at
  // `borderRadius: none`, so each one must carry the R-IDENTITY declaration the
  // spec-generated allowlist reads. An undeclared circle is a KNOB-TOTALITY defect.
  it('declares every knob-immune avatar circle at borderRadius:none', () => {
    const { container } = renderWithProviders(
      <Preset overrides={{ borderRadius: 'none' }}>
        <Timeline
          entries={entries}
          onCommentSubmit={() => {}}
        />
      </Preset>,
    );
    // the composer avatar proves the composer branch rendered
    expect(screen.getByPlaceholderText('Add a comment...')).toBeInTheDocument();

    const declared = container.querySelectorAll<HTMLElement>('[data-radius-class="R-IDENTITY"]');
    expect(declared.length).toBeGreaterThanOrEqual(2);
    for (const el of declared) {
      expect(el.dataset.radiusPart).toBe('Avatar');
    }
  });
});

describe('Timeline entry radius knob (SB-M-301)', () => {
  afterEach(cleanup);

  it('entry row border radius follows the borderRadius knob', () => {
    renderWithProviders(
      <Preset overrides={{ borderRadius: 'full' }}>
        <Timeline entries={entries} />
      </Preset>,
    );
    const fullRadiusClass = entryRowRadiusClass();
    cleanup();

    renderWithProviders(
      <Preset overrides={{ borderRadius: 'none' }}>
        <Timeline entries={entries} />
      </Preset>,
    );
    const noneRadiusClass = entryRowRadiusClass();

    expect(fullRadiusClass).toBeDefined();
    expect(fullRadiusClass).not.toBe(noneRadiusClass);
  });
});

describe('Timeline comment card is CONTAINER-CAP on its own padding', () => {
  afterEach(cleanup);

  it('takes the token while it fits the $3 padding', () => {
    expect(cardRadius('none')).toBe('0px');
    expect(cardRadius('medium')).toBe('9px');
  });

  it('caps large and full at the 13px padding', () => {
    expect(cardRadius('large')).toBe('13px');
    expect(cardRadius('full')).toBe('13px');
  });

  it('caps at the compact $2 padding when compact', () => {
    expect(cardRadius('medium', true)).toBe('7px');
  });

  it('declares an OwnInset cap for the constraint audit', () => {
    renderWithProviders(
      <Preset overrides={{ borderRadius: 'full' }}>
        <Timeline entries={entries} />
      </Preset>,
    );
    const card = screen.getByText('Looks good!').closest<HTMLElement>('[data-constraint-container]');
    expect(card?.dataset.constraintContainer).toBe('OwnInset');
    expect(card?.dataset.radiusKnob).toBe('full');
  });
});
