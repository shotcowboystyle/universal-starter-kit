import { describe, expect, it, vi } from 'vitest';

import { comboboxTriggerBoxProps } from './combobox-trigger-props';

const base = { referenceProps: {}, open: false, listboxId: 'c-listbox', placeholder: 'Pick' };
const onClick = vi.fn<() => void>();

describe(comboboxTriggerBoxProps, () => {
  it('forwards refs, handlers and aria/role/tabIndex from the reference bag only', () => {
    const props = comboboxTriggerBoxProps({
      ...base,
      referenceProps: { ref: 'r', onClick, 'aria-owns': 'x', className: 'drop', title: 'drop' },
    });
    expect(props.ref).toBe('r');
    expect(props.onClick).toBe(onClick);
    expect(props['aria-owns']).toBe('x');
    expect(props.className).toBeUndefined();
    expect(props.title).toBeUndefined();
  });

  it('states the combobox contract and lets it override forwarded values', () => {
    const props = comboboxTriggerBoxProps({ ...base, open: true, referenceProps: { role: 'button', tabIndex: 5 } });
    expect(props).toMatchObject({
      role: 'combobox',
      'aria-haspopup': 'listbox',
      'aria-expanded': true,
      'aria-controls': 'c-listbox',
      tabIndex: 0,
    });
  });

  it('uses tabIndexOverride, and -1 when disabled', () => {
    expect(comboboxTriggerBoxProps({ ...base, tabIndexOverride: 3 }).tabIndex).toBe(3);
    expect(comboboxTriggerBoxProps({ ...base, tabIndexOverride: 3, disabled: true }).tabIndex).toBe(-1);
  });

  it('announces the highlighted row only when the search box is hidden', () => {
    const hidden = comboboxTriggerBoxProps({ ...base, hideSearch: true, activeDescendant: 'opt-1' });
    expect(hidden['aria-autocomplete']).toBe('list');
    expect(hidden['aria-activedescendant']).toBe('opt-1');
    const shown = comboboxTriggerBoxProps({ ...base, activeDescendant: 'opt-1' });
    expect(shown['aria-autocomplete']).toBeUndefined();
    expect(shown['aria-activedescendant']).toBeUndefined();
  });

  it('names a standalone trigger by its placeholder but leaves a labeled one to its Label', () => {
    expect(comboboxTriggerBoxProps(base)['aria-label']).toBe('Pick');
    expect(comboboxTriggerBoxProps({ ...base, id: 'c', hasLabel: true })['aria-label']).toBeUndefined();
    expect(comboboxTriggerBoxProps({ ...base, hasLabel: true })['aria-label']).toBe('Pick');
    expect(comboboxTriggerBoxProps({ ...base, ariaLabel: 'Custom', id: 'c', hasLabel: true })['aria-label']).toBe(
      'Custom',
    );
  });

  it('adds id and aria-describedby only when present', () => {
    const props = comboboxTriggerBoxProps({ ...base, id: 'c', describedBy: 'help' });
    expect(props.id).toBe('c');
    expect(props['aria-describedby']).toBe('help');
    expect(comboboxTriggerBoxProps(base).id).toBeUndefined();
  });
});
