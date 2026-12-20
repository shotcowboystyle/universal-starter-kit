import { renderWithProviders } from '@repo/test-utils';
import {
  MIN_PRESS_TARGET,
  Preset,
  createThemesBuilder,
  defaultAccentTheme,
  defaultBaseTheme,
  defaultBuilderOptions,
  sizeRecipeForToken,
} from '@repo/theme';
import { defaultConfig as configWithoutAnimations } from '@tamagui/config/v5';
import { animationsCSS } from '@tamagui/config/v5-css';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { TamaguiProvider, createTamagui } from 'tamagui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Form } from '../../Form';
import { __resetDevWarnSeen } from '../../shared/dev-warn';
import { paintedDecl } from '../../shared/painted-css.test-helper';

import { ToggleGroup } from './index';

const elevationWrapperFor = (segment: HTMLElement): HTMLElement => {
  // v3 wraps the segment in theme `<span>`s; the wrapper is the nearest div.
  const wrapper = segment.parentElement!.closest('div')!;
  expect(wrapper?.getAttribute('style') ?? '').toMatch(/box-shadow/u);
  return wrapper;
};

// The stock test themes carry no accent ramp, so token resolution for the
// selected mark is invisible under renderWithProviders. Mount the house
// builder themes (the same ones apps run) to assert the real resolved fill —
// the pattern Progress.test.tsx established.
const houseThemes = createThemesBuilder(defaultBaseTheme, defaultAccentTheme, defaultBuilderOptions).themes();

const houseConfig = createTamagui({
  ...configWithoutAnimations,
  animations: animationsCSS,
  themes: houseThemes as any,
});

const renderWithHouseThemes = (ui: ReactElement) =>
  render(
    <TamaguiProvider
      config={houseConfig}
      defaultTheme="light"
      disableInjectCSS>
      {ui}
    </TamaguiProvider>,
  );

/**
 * First three numeric groups (h, s, l) of an hsla() string — the digit prefix
 * Tamagui embeds in the atomic class it generates for a concrete color value.
 */

const options = [
  { label: 'Left', value: 'left' },
  { label: 'Center', value: 'center' },
  { label: 'Right', value: 'right' },
];

const corners = (el: HTMLElement) => [
  paintedDecl(el, ['border-start-start-radius', 'border-top-left-radius', 'border-radius']),
  paintedDecl(el, ['border-start-end-radius', 'border-top-right-radius', 'border-radius']),
];

describe(ToggleGroup, () => {
  describe('without form context', () => {
    it('renders all options', () => {
      const result = renderWithProviders(
        <ToggleGroup
          label="Alignment"
          name="align"
          options={options}
        />,
      );
      expect(result.findTextElement('Left')).toBeDefined();
      expect(result.findTextElement('Center')).toBeDefined();
      expect(result.findTextElement('Right')).toBeDefined();
    });

    it('renders required label with asterisk', () => {
      const result = renderWithProviders(
        <ToggleGroup
          label="Required"
          name="req"
          options={options}
          required
        />,
      );
      const label = result.container.querySelector('label');
      expect(label?.textContent).toContain('*');
    });

    it('renders with helper text', () => {
      const result = renderWithProviders(
        <ToggleGroup
          label="Align"
          name="a"
          options={options}
          helperText="Choose alignment"
        />,
      );
      expect(result.findTextElement('Choose alignment')).toBeDefined();
    });

    it('renders skeleton placeholder', () => {
      const result = renderWithProviders(
        <ToggleGroup
          label="Loading"
          name="l"
          options={options}
          skeleton
        />,
      );
      expect(result.findTextElement('Left')).toBeUndefined();
    });

    it('renders disabled state', () => {
      const result = renderWithProviders(
        <ToggleGroup
          label="Disabled"
          name="d"
          options={options}
          disabled
        />,
      );
      expect(result.findTextElement('Left')).toBeDefined();
    });

    it('fires canonical onChange and the deprecated onValueChange alias once each', () => {
      const onChange = vi.fn<(value: string | string[]) => void>();
      const onValueChange = vi.fn<(value: string | string[]) => void>();
      const result = renderWithProviders(
        <ToggleGroup
          label="Alignment"
          name="align"
          options={options}
          onChange={onChange}
          // oxlint-disable-next-line typescript/no-deprecated -- this test pins the deprecated alias
          onValueChange={onValueChange}
        />,
      );
      const center = result.findTextElement('Center');
      expect(center).toBeDefined();
      if (center) {
        fireEvent.click(center);
      }
      expect(onChange).toHaveBeenCalledExactlyOnceWith('center');
      expect(onValueChange).toHaveBeenCalledExactlyOnceWith('center');
    });
  });

  describe('with form context', () => {
    it('renders inside form', () => {
      const result = renderWithProviders(
        <Form
          formOptions={{ defaultValues: { align: 'left' } }}
          submitText="Submit">
          <ToggleGroup
            name="align"
            label="Alignment"
            options={options}
          />
        </Form>,
      );
      expect(result.findTextElement('Left')).toBeDefined();
    });
  });

  describe('disabledReason', () => {
    let warnSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      __resetDevWarnSeen();
      warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
      warnSpy.mockRestore();
      __resetDevWarnSeen();
    });

    it('group reason takes the helper slot and silences bare-disabled', () => {
      renderWithProviders(
        <ToggleGroup
          label="Alignment"
          options={options}
          disabled
          disabledReason="Locked while the report is generating"
        />,
      );
      expect(screen.getByText('Locked while the report is generating')).toBeInTheDocument();
      expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('bare-disabled'));
    });

    it('DEV-warns bare-disabled for a group disabled without a reason', () => {
      renderWithProviders(
        <ToggleGroup
          label="Alignment"
          options={options}
          disabled
        />,
      );
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('bare-disabled'));
    });

    it('explained disabled item renders its reason line, is described by it, and blocks change', () => {
      const onChange = vi.fn<(value: string | string[]) => void>();
      renderWithProviders(
        <ToggleGroup
          label="Alignment"
          options={[
            { label: 'Left', value: 'left' },
            {
              label: 'Center',
              value: 'center',
              disabled: true,
              disabledReason: 'Center layout needs the pro plan',
            },
          ]}
          onChange={onChange}
        />,
      );
      const reason = screen.getByText('Center layout needs the pro plan');
      expect(reason).toBeInTheDocument();
      const reasonId = reason.getAttribute('id');
      expect(reasonId).toBeTruthy();
      const described = document.querySelector(`[aria-describedby="${reasonId}"]`);
      expect(described).toBeTruthy();
      expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('bare-disabled'));

      const center = screen.getByText('Center');
      fireEvent.click(center);
      expect(onChange).not.toHaveBeenCalled();

      const left = screen.getByText('Left');
      fireEvent.click(left);
      expect(onChange).toHaveBeenCalledWith('left');
    });

    it('DEV-warns bare-disabled for a disabled item without a reason', () => {
      renderWithProviders(
        <ToggleGroup
          label="Alignment"
          options={[
            { label: 'Left', value: 'left' },
            { label: 'Center', value: 'center', disabled: true },
          ]}
        />,
      );
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('bare-disabled'));
    });
  });

  describe('selected mark (one emphasis)', () => {
    it('fills the selected segment with the accent-tinted surface, never the neutral tier', () => {
      const { container } = renderWithHouseThemes(
        <ToggleGroup
          label="Alignment"
          options={options}
          defaultValue="left"
        />,
      );
      // Segmented-control selection strength is pinned at TINTED: the
      // accent ramp's surface tier in a light scheme
      // is its palest step (accent11) — the same channel ViewSwitcher takes.
      const tint = houseThemes.light.accent11;
      expect(tint).toBeTruthy();
      const selected = container.querySelector('[data-state="on"]')!;
      const idle = container.querySelector('[data-state="off"]')!;
      expect(selected).toBeTruthy();
      expect(idle).toBeTruthy();
      expect(paintedDecl(selected, 'background-color')).toBe(tint);
      expect(paintedDecl(idle, 'background-color')).not.toBe(tint);
      // Ink marks selection nowhere: the old neutral $color8 fill is gone.
      expect(paintedDecl(selected, 'background-color')).not.toBe('var(--color8)');
    });
  });

  describe('segmented anatomy', () => {
    it('does not paint a border on every segment — selected is fill, idle is chromeless', () => {
      const { container } = renderWithHouseThemes(
        <ToggleGroup
          label="Alignment"
          options={options}
          defaultValue="left"
        />,
      );
      const segments = [...container.querySelectorAll('[data-state]')] as HTMLElement[];
      expect(segments).toHaveLength(3);
      for (const segment of segments) {
        expect(paintedDecl(segment, ['border-width', 'border-top-width'])).toBe('0px');
      }
    });

    it('squares interior corners and rounds only the outer edges', () => {
      const { container } = renderWithHouseThemes(
        <ToggleGroup
          label="Alignment"
          options={options}
          defaultValue="center"
        />,
      );
      const segments = [...container.querySelectorAll('[data-state]')] as HTMLElement[];
      expect(segments).toHaveLength(3);
      const [first, middle, last] = segments;
      // stackRadiusProps paints per-corner radii: the middle is square.
      expect(corners(middle)).toStrictEqual(['0px', '0px']);
      expect(corners(first)).not.toStrictEqual(corners(middle));
      expect(corners(last)).not.toStrictEqual(corners(middle));
    });

    it('rings the focused segment, never the group frame', () => {
      const { container } = renderWithHouseThemes(
        <ToggleGroup
          label="Alignment"
          options={options}
          defaultValue="left"
        />,
      );
      const group = container.querySelector('[role="group"]')!;
      expect(group).toBeTruthy();
      // Ring on the container is the known-bad segmented pattern: square
      // outline over a rounded frame, and it paints on mouse via :focus-within.
      expect(paintedDecl(group, 'outline-width')).not.toBe('2px');
    });

    it('paints segment height from the size recipe; press floor is hitSlop not minHeight', () => {
      const { container } = renderWithHouseThemes(
        <ToggleGroup
          label="Alignment"
          options={options}
          defaultValue="left"
        />,
      );
      const segments = [...container.querySelectorAll('[data-state]')] as HTMLElement[];
      expect(segments.length).toBeGreaterThan(0);
      const recipe = sizeRecipeForToken('4');
      for (const segment of segments) {
        expect(getComputedStyle(segment).height).toBe(`${recipe.height}px`);
        // The 44px floor is hitSlop, never a painted minHeight.
        expect(paintedDecl(segment, 'min-height')).not.toBe('44px');
        expect(MIN_PRESS_TARGET).toBe(44);
      }
    });

    it('applies the animation knob as transition on each segment (SB-M-221)', () => {
      const { container } = renderWithHouseThemes(
        <ToggleGroup
          label="Alignment"
          options={options}
          defaultValue="left"
        />,
      );
      const segments = [...container.querySelectorAll('[data-state]')] as HTMLElement[];
      expect(segments.length).toBeGreaterThan(0);
      for (const segment of segments) {
        expect(segment.style.transition).not.toBe('');
        expect(segment.style.transitionDuration).toMatch(/\dms/u);
        expect(segment.style.transitionDuration).not.toMatch(/^0m?s$/u);
      }
    });
  });

  describe('per-segment elevation wrapper', () => {
    // The wrapper only exists to carry a shadow, and the default stop paints
    // none on a control, so these render at elevation medium.
    it("lays the wrapper out as a row so the segment's zero flex-basis sizes width, not height", () => {
      const { container } = renderWithHouseThemes(
        <Preset overrides={{ elevation: 'medium' }}>
          <ToggleGroup
            label="Alignment"
            options={options}
            defaultValue="left"
          />
        </Preset>,
      );
      const segments = [...container.querySelectorAll('[data-state]')] as HTMLElement[];
      expect(segments).toHaveLength(3);
      for (const segment of segments) {
        expect(getComputedStyle(segment).flexBasis).toBe('0px');
        const wrapper = elevationWrapperFor(segment);
        expect(getComputedStyle(wrapper).flexDirection).toBe('row');
        expect(getComputedStyle(wrapper).flexGrow).toBe('1');
      }
    });

    it('keeps the row wrapper in the vertical orientation', () => {
      const { container } = renderWithHouseThemes(
        <Preset overrides={{ elevation: 'medium' }}>
          <ToggleGroup
            label="Alignment"
            options={options}
            defaultValue="left"
            orientation="vertical"
          />
        </Preset>,
      );
      const segments = [...container.querySelectorAll('[data-state]')] as HTMLElement[];
      expect(segments).toHaveLength(3);
      for (const segment of segments) {
        expect(getComputedStyle(segment).flexBasis).toBe('0px');
        expect(getComputedStyle(elevationWrapperFor(segment)).flexDirection).toBe('row');
      }
    });

    it('leaves the group frame flat while the segments carry the shadow (E-FLAT)', () => {
      const { container } = renderWithHouseThemes(
        <Preset overrides={{ elevation: 'medium' }}>
          <ToggleGroup
            label="Alignment"
            options={options}
            defaultValue="left"
          />
        </Preset>,
      );
      const group = container.querySelector('[role="group"]')!;
      expect(group).toBeTruthy();
      expect(paintedDecl(group, 'box-shadow')).toBeUndefined();
      expect(group.getAttribute('style') ?? '').not.toMatch(/box-shadow/u);
    });
  });

  describe('one tab stop', () => {
    it('exposes exactly one tab stop among the segments', () => {
      const { container } = renderWithHouseThemes(
        <ToggleGroup
          label="Alignment"
          options={options}
          defaultValue="center"
        />,
      );
      const segments = [...container.querySelectorAll('[data-state]')] as HTMLElement[];
      expect(segments).toHaveLength(3);
      expect(segments.map((el) => el.getAttribute('tabindex'))).toStrictEqual(['-1', '0', '-1']);
    });
  });

  describe('edge cases', () => {
    it('keeps duplicate option values as distinct segments (SB-M-220)', () => {
      const { container } = renderWithHouseThemes(
        <ToggleGroup
          label="Dup"
          options={[
            { label: 'One', value: 'same' },
            { label: 'Two', value: 'same' },
          ]}
        />,
      );
      const segments = [...container.querySelectorAll('[data-state]')] as HTMLElement[];
      expect(segments).toHaveLength(2);
      expect(segments.map((el) => el.id).filter(Boolean)).toHaveLength(2);
      expect(new Set(segments.map((el) => el.id)).size).toBe(2);
    });

    it('places interior seams on logical inline edges so RTL does not invert rounding', () => {
      const { container } = renderWithHouseThemes(
        <ToggleGroup
          label="Alignment"
          options={options}
          defaultValue="left"
        />,
      );
      const seams = [...container.querySelectorAll('[data-mp-toggle-seam]')] as HTMLElement[];
      expect(seams.length).toBeGreaterThan(0);
      for (const seam of seams) {
        expect(paintedDecl(seam, 'inset-inline-end') ?? seam.style.insetInlineEnd).toBe('0px');
        expect(seam.style.right).toBe('');
      }
    });

    it('blocks change when readOnly (SB-M-218)', () => {
      const onChange = vi.fn<(value: string | string[]) => void>();
      const result = renderWithProviders(
        <ToggleGroup
          label="Alignment"
          options={options}
          defaultValue="left"
          readOnly
          onChange={onChange}
        />,
      );
      const center = result.findTextElement('Center');
      expect(center).toBeDefined();
      if (center) {
        fireEvent.click(center);
      }
      expect(onChange).not.toHaveBeenCalled();
    });

    it('sizes skeleton segments from the control recipe, never a 60px literal', () => {
      const recipe = sizeRecipeForToken('4');
      const { container } = renderWithHouseThemes(
        <ToggleGroup
          label="Loading"
          options={options}
          skeleton
        />,
      );
      const skels = [...container.querySelectorAll('[data-mp-toggle-skeleton]')] as HTMLElement[];
      expect(skels).toHaveLength(options.length);
      const expectedWidth = recipe.paddingHorizontal * 2 + 40;
      for (const skel of skels) {
        expect(getComputedStyle(skel).height).toBe(`${recipe.height}px`);
        expect(getComputedStyle(skel).width).toBe(`${expectedWidth}px`);
        expect(getComputedStyle(skel).width).not.toBe('60px');
      }
    });
  });
});
