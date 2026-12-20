import { renderWithProviders } from '@repo/test-utils';
import { useForm } from '@tanstack/react-form';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Form } from '../../Form';
import { getFieldHeight } from '../../shared/utils';

import type { DateRange } from './DateRangePicker';

vi.mock(import('react-native'), () => ({
  Platform: {
    OS: 'web',
    select: (options: { web?: unknown; default?: unknown }) => options.web ?? options.default,
  } as never,
}));

/* oxlint-disable react/jsx-no-useless-fragment -- icon stubs must return an Element to type-check against the icon components; an empty fragment renders nothing */
vi.mock(import('../../icons/lucide'), () => ({
  Calendar: () => <></>,
  ChevronLeft: () => <></>,
  ChevronRight: () => <></>,
  X: () => <></>,
}));
/* oxlint-enable react/jsx-no-useless-fragment */

const loadDateRangePicker = async () => {
  const { DateRangePicker } = await import('./DateRangePicker');
  return DateRangePicker;
};

const getEnabledDayButtons = (root: ParentNode): HTMLButtonElement[] => {
  const allButtons = [...root.querySelectorAll<HTMLButtonElement>('button, [role="button"]')];
  return allButtons.filter((btn) => {
    const text = btn.textContent?.trim() ?? '';
    const isDay = /^\d{1,2}$/u.test(text);
    const disabled =
      btn.hasAttribute('disabled') ||
      btn.getAttribute('aria-disabled') === 'true' ||
      btn.dataset.disabled !== undefined;
    return isDay && !disabled;
  });
};

const skeletonHeight = (el: HTMLElement): number => {
  const attr = el.getAttribute('height');
  if (attr !== null && /^\d+(?<fraction>\.\d+)?$/u.test(attr)) {
    return Number(attr);
  }
  if (el.style.height.endsWith('px')) {
    return Number(el.style.height.slice(0, -2));
  }
  return Number(getComputedStyle(el).height.replace('px', '')) || 0;
};

describe('DateRangePicker', () => {
  it('handles disabled state', async () => {
    const DateRangePicker = await loadDateRangePicker();
    const result = renderWithProviders(
      <DateRangePicker
        label="Range"
        name="range"
        placeholder="Pick a range"
        disabled
      />,
    );

    const input = result.container.querySelector('input');
    expect(input).toBeTruthy();
    expect(input?.getAttribute('aria-disabled')).toBe('true');

    const clickable = result.container.querySelector("input,button,[role='button']");
    if (clickable) {
      // BOTH halves of a real click: FloatingPanel's opener is
      // `useClick(..., { event: "mousedown" })` and a disabled trigger is
      // pointerEvents-none, so `click` alone measures nothing (SB-M-614).
      fireEvent.mouseDown(clickable);
      fireEvent.click(clickable);
    }
    expect(result.findTextElement('Select a month')).toBeUndefined();
    expect(document.querySelector('[data-testid="floating-panel-viewport"]')).toBeNull();
  });

  // SB-KS-04: the trigger carried no id, so the label pointed at nothing and
  // the control had no accessible name at all.
  it('the trigger carries the field id the sibling label resolves to', async () => {
    const DateRangePicker = await loadDateRangePicker();
    const result = renderWithProviders(
      <DateRangePicker
        label="Range"
        name="range"
      />,
    );
    const trigger = result.container.querySelector<HTMLElement>('[data-testid="date-picker-trigger"]')!;
    const label = result.container.querySelector<HTMLLabelElement>('label')!;
    expect(trigger?.id).toBeTruthy();
    expect(label.htmlFor).toBe(trigger.id);
    expect(trigger.getAttribute('aria-labelledby')).toBe(`${trigger.id}-label`);
  });

  it('selects a start and end date', async () => {
    const DateRangePicker = await loadDateRangePicker();
    const result = renderWithProviders(
      <DateRangePicker
        label="Range"
        name="range"
        placeholder="Pick a range"
      />,
    );

    const trigger = result.container.querySelector("input,button,[role='button']");
    expect(trigger).toBeTruthy();

    await act(async () => {
      if (trigger) {
        fireEvent.click(trigger);
      }
    });

    await waitFor(() => {
      expect(getEnabledDayButtons(document.body).length).toBeGreaterThan(1);
    });

    const dayButtons = getEnabledDayButtons(document.body);
    await act(async () => {
      fireEvent.click(dayButtons[0]);
    });

    const input = result.container.querySelector('input');
    await waitFor(() => {
      expect(input?.value ?? '').toContain('end date');
    });

    await act(async () => {
      fireEvent.click(dayButtons[1]);
    });

    await waitFor(() => {
      expect(input?.value ?? '').not.toContain('end date');
      expect(input?.value ?? '').toContain('–');
    });
  });

  describe('late-arriving value display (create-mode seeding)', () => {
    // The form branch displays from `rangeStart`/`rangeEnd`, which only user
    // picks and the standalone `value` prop used to update — a field value
    // applied AFTER first paint (create-mode engine seeding, setFieldValue)
    // never rendered. Adopting a programmatic value must not emit onChange
    // (a seeded value is not a user edit).
    it('form-integrated: a field value set after mount displays, without onChange', async () => {
      const DateRangePicker = await loadDateRangePicker();
      const onChange = vi.fn<(value: DateRange | null) => void>();
      type Range = { start: Date; end: Date } | null;
      let formApi: { setFieldValue: (name: 'range', value: Range) => void } | undefined;
      const TestComponent = () => {
        const form = useForm({ defaultValues: { range: null as Range } });
        useEffect(() => {
          formApi = form as unknown as typeof formApi;
        }, [form]);
        return (
          <Form form={form}>
            <DateRangePicker
              label="Range"
              name="range"
              onChange={onChange}
            />
          </Form>
        );
      };
      const result = renderWithProviders(<TestComponent />);
      const getInput = () => result.container.querySelector('input');
      expect(getInput()?.value ?? '').toBe('');

      await act(async () => {
        formApi?.setFieldValue('range', {
          start: new Date(2026, 2, 5),
          end: new Date(2026, 2, 12),
        });
      });
      await waitFor(() => {
        expect(getInput()?.value).toBe('Mar 5, 2026 – Mar 12, 2026');
      });
      expect(onChange).not.toHaveBeenCalled();
    });

    it('form-integrated: clearing the field value programmatically clears the display', async () => {
      const DateRangePicker = await loadDateRangePicker();
      const onChange = vi.fn<(value: DateRange | null) => void>();
      type Range = { start: Date; end: Date } | null;
      let formApi: { setFieldValue: (name: 'range', value: Range) => void } | undefined;
      const TestComponent = () => {
        const form = useForm({
          defaultValues: {
            range: { start: new Date(2026, 2, 5), end: new Date(2026, 2, 12) } as Range,
          },
        });
        useEffect(() => {
          formApi = form as unknown as typeof formApi;
        }, [form]);
        return (
          <Form form={form}>
            <DateRangePicker
              label="Range"
              name="range"
              onChange={onChange}
            />
          </Form>
        );
      };
      const result = renderWithProviders(<TestComponent />);
      const getInput = () => result.container.querySelector('input');
      await waitFor(() => {
        expect(getInput()?.value).toBe('Mar 5, 2026 – Mar 12, 2026');
      });

      await act(async () => {
        formApi?.setFieldValue('range', null);
      });
      await waitFor(() => {
        expect(getInput()?.value ?? '').toBe('');
      });
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('design law', () => {
    it('renders a skeleton at the control recipe height', async () => {
      const DateRangePicker = await loadDateRangePicker();
      const result = renderWithProviders(
        <DateRangePicker
          label="Loading"
          name="l"
          skeleton
        />,
      );
      expect(result.container.querySelector('input')).toBeNull();
      const skeleton = result.container.querySelector<HTMLElement>('[data-daterange-skeleton]')!;
      expect(skeleton).toBeTruthy();
      expect(skeletonHeight(skeleton)).toBe(getFieldHeight('4'));
    });

    it('rings the outer trigger box, never the inner field', async () => {
      const DateRangePicker = await loadDateRangePicker();
      const result = renderWithProviders(
        <DateRangePicker
          label="Range"
          name="range"
        />,
      );
      const input = result.container.querySelector('input');
      expect(input?.className).toMatch(/mp-input-area/u);
      const box = result.container.querySelector('.mp-composite-ring');
      expect(box).toBeTruthy();
      expect(box?.contains(input)).toBe(true);
    });

    it('paints range stripes with semantic fill, not a named motion', async () => {
      const DateRangePicker = await loadDateRangePicker();
      const result = renderWithProviders(
        <DateRangePicker
          label="Range"
          value={{ start: new Date(2026, 2, 5), end: new Date(2026, 2, 12) }}
        />,
      );
      const trigger = result.container.querySelector('[data-testid="date-picker-trigger"]');
      expect(trigger).toBeTruthy();
      await act(async () => {
        if (trigger) {
          fireEvent.mouseDown(trigger);
          fireEvent.click(trigger);
        }
      });
      await waitFor(() => {
        expect(document.querySelector('[data-range-stripe]')).toBeTruthy();
      });
      const stripe = document.querySelector<HTMLElement>('[data-range-stripe]')!;
      expect(stripe.dataset.rangeStripe).toMatch(/in-range|range-start|range-end/u);
      expect(stripe.getAttribute('transition')).not.toBe('quick');
    });
  });
});
