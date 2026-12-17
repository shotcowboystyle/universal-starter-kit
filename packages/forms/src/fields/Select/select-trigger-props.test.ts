import { describe, expect, it, vi } from 'vitest';

import { selectTriggerBoxProps } from './select-trigger-props';

const base = {
  referenceProps: {},
  disabled: false,
  open: false,
  id: 'sel',
  hasLabel: false,
  placeholder: 'Pick one',
};
const onClick = vi.fn<() => void>();

describe(selectTriggerBoxProps, () => {
  it('forwards the ref, handlers and aria props of the reference bag and drops the rest', () => {
    const props = selectTriggerBoxProps({
      ...base,
      referenceProps: { ref: 'r', onClick, 'aria-owns': 'x', role: 'button', tabIndex: 3, className: 'drop' },
    });
    expect(props.ref).toBe('r');
    expect(props.onClick).toBe(onClick);
    expect(props['aria-owns']).toBe('x');
    expect(props.className).toBeUndefined();
  });

  it('pins the combobox contract over whatever the bag carried', () => {
    const props = selectTriggerBoxProps({ ...base, open: true, referenceProps: { role: 'button', tabIndex: 3 } });
    expect(props).toMatchObject({ role: 'combobox', tabIndex: 0, 'aria-haspopup': 'listbox', 'aria-expanded': true });
    expect(selectTriggerBoxProps({ ...base, disabled: true }).tabIndex).toBe(-1);
  });

  it('names a standalone trigger from the placeholder but leaves a labeled one to its Label', () => {
    expect(selectTriggerBoxProps(base)['aria-label']).toBe('Pick one');
    expect(selectTriggerBoxProps({ ...base, hasLabel: true })['aria-label']).toBeUndefined();
    expect(selectTriggerBoxProps({ ...base, ariaLabel: 'Color', hasLabel: true })['aria-label']).toBe('Color');
    expect(
      selectTriggerBoxProps({ referenceProps: {}, open: false, hasLabel: true, placeholder: 'Pick one' })['aria-label'],
    ).toBe('Pick one');
  });

  it('adds id and describedby only when present', () => {
    expect(selectTriggerBoxProps({ ...base, id: '' })).not.toHaveProperty('id');
    expect(selectTriggerBoxProps({ ...base, describedBy: 'd' })['aria-describedby']).toBe('d');
  });
});
