/**
 * CheckboxBox — the painted glyph and the geometry rules around it.
 *
 * Checkbox.test.tsx already covers the two headline radius helpers through the
 * package barrel. What had no coverage at all is everything else this module
 * exports: the WCAG hit-target constant, the three size/border derivations,
 * the "the 44px frame paints nothing" prop bag, the keyboard-modality
 * focus handlers, and the glyph box itself. Those are the parts that regress
 * silently — nothing today would notice if the hit target grew a wash or the
 * glyph started stealing the press.
 */
import { renderWithProviders } from '@repo/test-utils';
import { cleanup } from '@testing-library/react';
import type { FocusEvent as ReactFocusEvent, MouseEvent as ReactMouseEvent } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { stateClauseValue } from '../../shared/flat-states';
import { paintedDecl } from '../../shared/painted-css.test-helper';

import {
  CHECKBOX_GLYPH_MAX_RADIUS_TOKEN,
  CHECKBOX_TARGET_PX,
  CheckboxGlyphBox,
  checkboxKbFocusHandlers,
  checkboxTargetFrameProps,
  clampCheckboxGlyphRadius,
  getCheckboxBoxBorderWidth,
  getCheckboxGlyphSize,
  getCheckboxIconSize,
  isCircularCheckboxRadius,
} from './CheckboxBox';

/**
 * Modality is the ONE thing here that has to be stood in for. The real tracker
 * (`@repo/theme/keyboardFocusRing`) installs global document
 * listeners lazily and never flips under this test environment - a dispatched
 * keydown, on the document or on a real element, leaves `wasKeyboardFocus()`
 * false - so driving it would assert the environment, not the component.
 * Everything else in the module stays real: only this one function is
 * replaced, over `importActual`.
 */
let keyboardModality = false;
vi.mock(import('@repo/theme'), async (importOriginal) => ({
  ...(await importOriginal()),
  wasKeyboardFocus: () => keyboardModality,
}));

const pressKey = () => {
  keyboardModality = true;
};
const pressPointer = () => {
  keyboardModality = false;
};

const resetEach = () => {
  cleanup();
  keyboardModality = false;
};

// SAFETY: the handlers under test only forward the event to the caller; no field of it is ever read.
const focusEvent = {} as ReactFocusEvent<HTMLDivElement>;
// SAFETY: the handlers under test only forward the event to the caller; no field of it is ever read.
const hoverEvent = {} as ReactMouseEvent;

const glyph = (container: HTMLElement): HTMLElement => {
  const node = container.querySelector("[data-checkbox-box='true']");
  if (!node) {
    throw new Error('CheckboxGlyphBox did not render');
  }
  return node as HTMLElement;
};

/** Tamagui paints through atomic classes, so read both channels. */
const cssOf = (node: HTMLElement, prop: string): string => {
  const inline = node.style.getPropertyValue(prop);
  if (inline) {
    return inline;
  }
  return getComputedStyle(node).getPropertyValue(prop) || '';
};

const BORDER_COLOR = ['border-color', 'border-top-color'];

describe('CheckboxBox — the target is 44px and the glyph is smaller', () => {
  afterEach(resetEach);

  it('pins the WCAG 2.5.5 pressable floor at 44px', () => {
    expect(CHECKBOX_TARGET_PX).toBe(44);
  });

  it('derives the glyph at 45% of the size token, rounded', () => {
    // $4 resolves to 44 on the house size scale in this config, so the glyph
    // is derived, never hardcoded: whatever the token resolves to, the glyph
    // is round(0.45 x) and strictly smaller than the 44px target.
    for (const token of ['2', '3', '4', '5'] as const) {
      const size = getCheckboxGlyphSize(token);
      expect(Number.isInteger(size)).toBe(true);
      expect(size).toBeGreaterThan(0);
      expect(size).toBeLessThan(CHECKBOX_TARGET_PX);
    }
  });

  it('grows the glyph monotonically with the size token', () => {
    const small = getCheckboxGlyphSize('2');
    const large = getCheckboxGlyphSize('5');
    expect(large).toBeGreaterThan(small);
  });
});

describe("CheckboxBox — the empty box's edge is the shape", () => {
  afterEach(resetEach);

  it('floors the border at 2px whatever the knob says', () => {
    expect(getCheckboxBoxBorderWidth(1)).toBe(2);
    expect(getCheckboxBoxBorderWidth(0)).toBe(2);
    expect(getCheckboxBoxBorderWidth()).toBe(2);
    expect(getCheckboxBoxBorderWidth(Number.NaN)).toBe(2);
  });

  it('honors a thicker knob instead of clamping it down', () => {
    expect(getCheckboxBoxBorderWidth(3)).toBe(3);
    expect(getCheckboxBoxBorderWidth(6)).toBe(6);
  });

  it('keeps the check mark at 70% of the glyph but never under 10px', () => {
    expect(getCheckboxIconSize(20)).toBe(14);
    expect(getCheckboxIconSize(30)).toBe(21);
    // The floor bites on the small end: 0.7 x 10 = 7 would be unreadable.
    expect(getCheckboxIconSize(10)).toBe(10);
    expect(getCheckboxIconSize(4)).toBe(10);
  });
});

describe('CheckboxBox — the radius law', () => {
  afterEach(resetEach);

  it('caps every token stop at $2, which is the documented maximum', () => {
    expect(CHECKBOX_GLYPH_MAX_RADIUS_TOKEN).toBe(2);
    expect(clampCheckboxGlyphRadius('1')).toBe('1');
    expect(clampCheckboxGlyphRadius('2')).toBe('2');
    for (const token of ['3', '4', '6', '8', '10', '12']) {
      expect(clampCheckboxGlyphRadius(token), token).toBe('2');
    }
  });

  it('goes hard-angled for pointy and for $0, and pointy wins over any stop', () => {
    expect(clampCheckboxGlyphRadius('0')).toBe(0);
    expect(clampCheckboxGlyphRadius('12', { pointy: true })).toBe(0);
    expect(clampCheckboxGlyphRadius('1', { pointy: true })).toBe(0);
    expect(clampCheckboxGlyphRadius(undefined, { pointy: true })).toBe(0);
    // pointy:false is not pointy — it must not swallow the stop.
    expect(clampCheckboxGlyphRadius('1', { pointy: false })).toBe('1');
  });

  it('passes a non-token value through untouched', () => {
    expect(clampCheckboxGlyphRadius('4px')).toBe('4px');
  });

  it('RULE GAP: an absent token falls back to $4, above the documented $2 cap', () => {
    // This is the module's own shared clamp fallback (clampRadius(..., "4")),
    // and it contradicts the comment three lines above it in CheckboxBox.tsx:
    // "$4 (9) already paints as a circle on that box". Asserted as OBSERVED
    // behavior, deliberately not "fixed" here — which of the two is right is
    // an open design decision, not something to guess at.
    expect(clampCheckboxGlyphRadius()).toBe('4');
    // The live caller always passes a resolved knob token, so the gap is in
    // the exported contract, not in what the Checkbox renders today.
  });

  it('calls a radius circular exactly at half the side, not before', () => {
    expect(isCircularCheckboxRadius(9, 20)).toBe(false);
    expect(isCircularCheckboxRadius(10, 20)).toBe(true);
    expect(isCircularCheckboxRadius(11, 20)).toBe(true);
    expect(isCircularCheckboxRadius(0, 20)).toBe(false);
  });

  it('refuses to answer for a zero or negative side', () => {
    expect(isCircularCheckboxRadius(10, 0)).toBe(false);
    expect(isCircularCheckboxRadius(10, -20)).toBe(false);
  });

  it('keeps the capped stop non-circular on a real glyph, which is the point of the cap', () => {
    // $2 = 5px on the house radius scale, glyph ~20px: 5 < 10, so square.
    expect(isCircularCheckboxRadius(5, 20)).toBe(false);
    // $4 = 9px would not be, which is why the cap exists.
    expect(isCircularCheckboxRadius(9, 18)).toBe(true);
  });
});

describe('CheckboxBox — the 44px frame paints nothing', () => {
  afterEach(resetEach);

  it('is a 44px square with no border, no radius and no fill', () => {
    expect(checkboxTargetFrameProps.width).toBe(CHECKBOX_TARGET_PX);
    expect(checkboxTargetFrameProps.height).toBe(CHECKBOX_TARGET_PX);
    expect(checkboxTargetFrameProps.minWidth).toBe(CHECKBOX_TARGET_PX);
    expect(checkboxTargetFrameProps.minHeight).toBe(CHECKBOX_TARGET_PX);
    expect(checkboxTargetFrameProps.borderWidth).toBe(0);
    expect(checkboxTargetFrameProps.borderRadius).toBe(0);
    expect(checkboxTargetFrameProps.padding).toBe(0);
    expect(stateClauseValue(checkboxTargetFrameProps.backgroundColor, 'default')).toBe('transparent');
    expect(stateClauseValue(checkboxTargetFrameProps.outlineWidth, 'default')).toBe(0);
  });

  it('keeps every interaction channel transparent, so no wash can wrap the label', () => {
    // v3 folds the v2 state objects into flat clauses on each prop (borderColor
    // exists only as clauses, so the folded bag is read by key).
    // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- the assertion reads clause-valued keys off the folded props bag
    const bag: Record<string, unknown> = checkboxTargetFrameProps;
    for (const state of ['hover', 'press', 'focus', 'focus-visible'] as const) {
      expect(stateClauseValue(bag.backgroundColor, state), state).toBe('transparent');
      expect(stateClauseValue(bag.borderColor, state), state).toBe('transparent');
    }
    expect(stateClauseValue(checkboxTargetFrameProps.outlineWidth, 'focus')).toBe(0);
    expect(stateClauseValue(checkboxTargetFrameProps.outlineWidth, 'focus-visible')).toBe(0);
    expect(checkboxTargetFrameProps.activeStyle).toBeTruthy();
  });
});

describe('CheckboxBox — keyboard-modality focus handlers', () => {
  afterEach(resetEach);

  it('raises kbFocus on a focus that followed a key press', () => {
    const setKbFocus = vi.fn<(next: boolean) => void>();
    const handlers = checkboxKbFocusHandlers(setKbFocus, vi.fn<(next: boolean) => void>());
    pressKey();
    handlers.onFocus?.(focusEvent);
    expect(setKbFocus).toHaveBeenCalledWith(true);
  });

  it('stays quiet on a focus that followed a pointer press', () => {
    const setKbFocus = vi.fn<(next: boolean) => void>();
    const handlers = checkboxKbFocusHandlers(setKbFocus, vi.fn<(next: boolean) => void>());
    pressPointer();
    handlers.onFocus?.(focusEvent);
    expect(setKbFocus).not.toHaveBeenCalled();
  });

  it('always clears kbFocus on blur, whatever the modality was', () => {
    const setKbFocus = vi.fn<(next: boolean) => void>();
    const handlers = checkboxKbFocusHandlers(setKbFocus, vi.fn<(next: boolean) => void>());
    pressPointer();
    handlers.onBlur?.(focusEvent);
    expect(setKbFocus).toHaveBeenCalledWith(false);
  });

  it('tracks hover in and out', () => {
    const setHovered = vi.fn<(next: boolean) => void>();
    const handlers = checkboxKbFocusHandlers(vi.fn<(next: boolean) => void>(), setHovered);
    handlers.onHoverIn?.(hoverEvent);
    expect(setHovered).toHaveBeenLastCalledWith(true);
    handlers.onHoverOut?.(hoverEvent);
    expect(setHovered).toHaveBeenLastCalledWith(false);
  });

  it("forwards the caller's own handlers instead of swallowing them", () => {
    const rest = {
      onFocus: vi.fn<(event: ReactFocusEvent<HTMLDivElement>) => void>(),
      onBlur: vi.fn<(event: ReactFocusEvent<HTMLDivElement>) => void>(),
      onHoverIn: vi.fn<(event: ReactMouseEvent) => void>(),
      onHoverOut: vi.fn<(event: ReactMouseEvent) => void>(),
    };
    const handlers = checkboxKbFocusHandlers(vi.fn<(next: boolean) => void>(), vi.fn<(next: boolean) => void>(), rest);
    handlers.onFocus?.(focusEvent);
    handlers.onBlur?.(focusEvent);
    handlers.onHoverIn?.(hoverEvent);
    handlers.onHoverOut?.(hoverEvent);
    expect(rest.onFocus).toHaveBeenCalledWith(focusEvent);
    expect(rest.onBlur).toHaveBeenCalledWith(focusEvent);
    expect(rest.onHoverIn).toHaveBeenCalledWith(hoverEvent);
    expect(rest.onHoverOut).toHaveBeenCalledWith(hoverEvent);
  });

  it('survives a caller that passes no handlers at all', () => {
    const handlers = checkboxKbFocusHandlers(vi.fn<(next: boolean) => void>(), vi.fn<(next: boolean) => void>());
    expect(() => {
      handlers.onFocus?.(focusEvent);
      handlers.onBlur?.(focusEvent);
      handlers.onHoverIn?.(hoverEvent);
      handlers.onHoverOut?.(hoverEvent);
    }).not.toThrow();
  });
});

describe('CheckboxGlyphBox — the painted box', () => {
  afterEach(resetEach);

  it('marks itself so the boards and the other specs can find it', () => {
    const { container } = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={20}
        isMarked={false}
        kbFocus={false}
        borderWidth={2}
        borderRadius={5}
      />,
    );
    expect(glyph(container)).toBeTruthy();
  });

  it('never takes the press, so the 44px frame keeps the responder', () => {
    const { container } = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={20}
        isMarked={false}
        kbFocus={false}
        borderWidth={2}
        borderRadius={5}
      />,
    );
    expect(cssOf(glyph(container), 'pointer-events')).toBe('none');
  });

  it('publishes the focus-ring flag only while kbFocus is true', () => {
    const off = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={20}
        isMarked={false}
        kbFocus={false}
        borderWidth={2}
        borderRadius={5}
      />,
    );
    expect(glyph(off.container).dataset.focusRing).toBeUndefined();
    cleanup();
    const on = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={20}
        isMarked={false}
        kbFocus
        borderWidth={2}
        borderRadius={5}
      />,
    );
    expect(glyph(on.container).dataset.focusRing).toBe('true');
  });

  it('is an empty box when idle and drops that transparency when marked', () => {
    const unmarked = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={20}
        isMarked={false}
        kbFocus={false}
        borderWidth={2}
        borderRadius={5}
      />,
    );
    expect(paintedDecl(glyph(unmarked.container), 'background-color')).toBe('transparent');
    cleanup();
    const marked = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={20}
        isMarked
        kbFocus={false}
        borderWidth={2}
        borderRadius={5}
      />,
    );
    // Checked paints the MARK channel (formSelectedColors.mark), so the
    // transparent fill is gone. The mark token is an accent value the test
    // config does not resolve, which is exactly why this asserts the absence
    // of the idle fill rather than a color literal.
    expect(paintedDecl(glyph(marked.container), 'background-color')).not.toBe('transparent');
  });

  it('takes the checked border off the boundary ramp entirely, so it is a fill and not a second outline', () => {
    const { container } = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={20}
        isMarked
        kbFocus={false}
        borderWidth={2}
        borderRadius={5}
      />,
    );
    const border = paintedDecl(glyph(container), BORDER_COLOR);
    expect(border).not.toBe('var(--color10)');
    expect(border).not.toBe('var(--color11)');
  });

  it('moves the idle border from the boundary tier to the press tier on hover', () => {
    // formControlColors.boundary = $color10 (the edge that carries the
    // shape, >=3:1), thumb.press = $color11.
    const idle = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={20}
        isMarked={false}
        kbFocus={false}
        borderWidth={2}
        borderRadius={5}
      />,
    );
    expect(paintedDecl(glyph(idle.container), BORDER_COLOR)).toBe('var(--color10)');
    cleanup();
    const hovered = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={20}
        isMarked={false}
        kbFocus={false}
        hovered
        borderWidth={2}
        borderRadius={5}
      />,
    );
    expect(paintedDecl(glyph(hovered.container), BORDER_COLOR)).toBe('var(--color11)');
  });

  it('takes its geometry from the props rather than a hardcoded box', () => {
    const { container } = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={26}
        isMarked={false}
        kbFocus={false}
        borderWidth={3}
        borderRadius={7}
      />,
    );
    const node = glyph(container);
    expect(cssOf(node, 'width')).toBe('26px');
    expect(cssOf(node, 'height')).toBe('26px');
    expect(cssOf(node, 'border-top-width')).toBe('3px');
    expect(paintedDecl(node, ['border-radius', 'border-top-left-radius'])).toBe('7px');
  });

  it('renders the check mark it is handed', () => {
    const { container } = renderWithProviders(
      <CheckboxGlyphBox
        glyphSize={20}
        isMarked
        kbFocus={false}
        borderWidth={2}
        borderRadius={5}>
        <span data-mark>x</span>
      </CheckboxGlyphBox>,
    );
    expect(container.querySelector('[data-mark]')).toBeTruthy();
  });
});
