import { renderWithProviders } from '@repo/test-utils';
import { useForm } from '@tanstack/react-form';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { Form } from '../../Form';
import { getFieldHeight } from '../../shared/utils';

// oxlint-disable-next-line vitest/prefer-import-in-mock -- stubs the whole react-native module with a minimal Platform; the real Platform type is not satisfiable
vi.mock('react-native', () => ({
  Platform: {
    OS: 'web',
    select: <T,>(options: { web?: T; default?: T }) => options.web ?? options.default,
  },
}));

/* oxlint-disable react/jsx-no-useless-fragment -- icon stubs must return an Element to type-check against the icon components; an empty fragment renders nothing */
vi.mock(import('../../icons/lucide'), () => ({
  Calendar: () => <></>,
  ChevronLeft: () => <></>,
  ChevronRight: () => <></>,
  X: () => <></>,
}));
/* oxlint-enable react/jsx-no-useless-fragment */

const loadMultiDatePicker = async () => {
  const { MultiDatePicker } = await import('./MultiDatePicker');
  return MultiDatePicker;
};

const queryRequired = (root: ParentNode, selector: string): HTMLElement => {
  const el = root.querySelector<HTMLElement>(selector);
  if (el === null) {
    throw new Error(`Expected ${selector} to be rendered`);
  }
  return el;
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
  if (attr !== null && attr !== '' && /^\d+(?:\.\d+)?$/u.test(attr)) {
    return Number(attr);
  }
  if (el.style.height.endsWith('px')) {
    return Number(el.style.height.slice(0, -2));
  }
  return Number(getComputedStyle(el).height.replace('px', '')) || 0;
};

describe('MultiDatePicker', () => {
  it('handles disabled state', async () => {
    const MultiDatePicker = await loadMultiDatePicker();
    const result = renderWithProviders(
      <MultiDatePicker
        label="Dates"
        name="dates"
        placeholder="Pick dates"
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
    const MultiDatePicker = await loadMultiDatePicker();
    const result = renderWithProviders(
      <MultiDatePicker
        label="Dates"
        name="dates"
      />,
    );
    const trigger = queryRequired(result.container, '[data-testid="date-picker-trigger"]');
    const labelFor = queryRequired(result.container, 'label').getAttribute('for');
    expect(trigger.id).toBeTruthy();
    expect(labelFor).toBe(trigger.id);
    expect(trigger.getAttribute('aria-labelledby')).toBe(`${trigger.id}-label`);
  });

  it('selects dates and clears selection', async () => {
    const MultiDatePicker = await loadMultiDatePicker();
    const result = renderWithProviders(
      <MultiDatePicker
        label="Dates"
        name="dates"
        placeholder="Pick dates"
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
      expect(getEnabledDayButtons(document.body).length).toBeGreaterThan(0);
    });

    const dayButtons = getEnabledDayButtons(document.body);
    await act(async () => {
      fireEvent.click(dayButtons[0]);
      fireEvent.click(dayButtons[1]);
    });

    const input = result.container.querySelector('input');
    await waitFor(() => {
      expect(input?.value).toContain(',');
    });

    const iconButton = result.container.querySelector('button');
    if (iconButton) {
      await act(async () => {
        fireEvent.click(iconButton);
      });
    }

    await waitFor(() => {
      expect(input?.value ?? '').toBe('');
    });
  });

  describe('late-arriving value display (create-mode seeding)', () => {
    // The form branch displays from `selectedDates`, which only user picks
    // and the standalone `value` prop used to update — a field value applied
    // AFTER first paint (create-mode engine seeding, setFieldValue) never
    // rendered. Adopting a programmatic value must not emit onChange.
    it('form-integrated: a field value set after mount displays, without onChange', async () => {
      const MultiDatePicker = await loadMultiDatePicker();
      const onChange = vi.fn<(value: Date[]) => void>();
      let formApi: { setFieldValue: (name: 'dates', value: Date[]) => void } | undefined;
      const TestComponent = () => {
        const form = useForm({ defaultValues: { dates: [] as Date[] } });
        useEffect(() => {
          formApi = form as unknown as typeof formApi;
        }, [form]);
        return (
          <Form form={form}>
            <MultiDatePicker
              label="Dates"
              name="dates"
              onChange={onChange}
            />
          </Form>
        );
      };
      const result = renderWithProviders(<TestComponent />);
      const getInput = () => result.container.querySelector('input');
      expect(getInput()?.value ?? '').toBe('');

      await act(async () => {
        formApi?.setFieldValue('dates', [new Date(2026, 2, 5)]);
      });
      await waitFor(() => {
        expect(getInput()?.value).toBe('Mar 5, 2026');
      });
      expect(onChange).not.toHaveBeenCalled();
    });
  });

  describe('design law', () => {
    it('renders a skeleton at the control recipe height', async () => {
      const MultiDatePicker = await loadMultiDatePicker();
      const result = renderWithProviders(
        <MultiDatePicker
          label="Loading"
          name="l"
          skeleton
        />,
      );
      expect(result.container.querySelector('input')).toBeNull();
      const skeleton = queryRequired(result.container, '[data-multidate-skeleton]');
      expect(skeletonHeight(skeleton)).toBe(getFieldHeight('4'));
    });

    it('rings the outer trigger box, never the inner field', async () => {
      const MultiDatePicker = await loadMultiDatePicker();
      const result = renderWithProviders(
        <MultiDatePicker
          label="Dates"
          name="dates"
        />,
      );
      const input = result.container.querySelector('input');
      expect(input?.className).toMatch(/mp-input-area/u);
      const box = result.container.querySelector('.mp-composite-ring');
      expect(box).toBeTruthy();
      expect(box?.contains(input)).toBe(true);
    });
  });
});
