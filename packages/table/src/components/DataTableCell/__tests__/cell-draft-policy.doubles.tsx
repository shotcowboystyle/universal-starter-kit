// Field doubles for the vi.mock factories in ../cell-draft-policy.test.tsx. They live in their own module
// because vi.mock is hoisted above this spec's imports and top-level consts.
import React from 'react';

export interface DateRangeFixture {
  start: string;
  end: string;
}

export const createMock = (name: string) => {
  const Comp = ({ ref }: { ref?: React.Ref<HTMLDivElement> }) =>
    React.createElement('div', {
      'data-testid': `mock-${name}`,
      'data-component': name,
      ref,
    });
  Comp.displayName = `Mock${name}`;
  return Comp;
};

/** Uncontrolled like the real standalone Stepper: typing stays internal and
 * onChange fires the parsed number on blur (commitStandalone). */
export const MockStepper = ({ defaultValue, onChange }: any) => {
  const [text, setText] = React.useState(defaultValue == null ? '' : String(defaultValue));
  return (
    <input
      data-testid="stepper-input"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
      }}
      onBlur={() => onChange?.(text === '' ? null : Number(text))}
    />
  );
};

/** Uncontrolled like the real standalone PhoneInput: emits per keystroke. */
export const MockPhoneInput = ({ defaultValue, onChange }: any) => {
  const [text, setText] = React.useState(defaultValue ?? '');
  return (
    <input
      data-testid="phone-input"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onChange?.(event.target.value);
      }}
    />
  );
};

/** Controlled like the real OTPInput: emits the code per digit change. */
export const MockOTPInput = ({ value, onChange }: any) => (
  <input
    data-testid="otp-input"
    value={value ?? ''}
    onChange={(event) => onChange?.(event.target.value)}
  />
);

/** Single-select commits immediately on option click (category a). */
export const MockSelect = ({ value, onValueChange }: any) => (
  <button
    type="button"
    data-testid="select-trigger"
    onClick={() => onValueChange?.('beta')}>
    {String(value ?? '')}
  </button>
);

/** Controlled like the real TextArea: emits text per change. */
export const MockTextArea = ({ value, onChangeText }: any) => (
  <textarea
    data-testid="textarea-input"
    value={value ?? ''}
    onChange={(event) => onChangeText?.(event.target.value)}
  />
);

/** Options render as toggle buttons with aria-pressed (mirrors Tamagui
 * ToggleGroup items: single type emits only on change). */
export const MockToggleGroup = ({ value, onValueChange, options, type }: any) => {
  const multipleSelected = Array.isArray(value) ? value : [];
  const selected = type === 'multiple' ? multipleSelected : value;
  return (
    <div
      data-testid="toggle-group"
      data-value={JSON.stringify(selected)}>
      {(options ?? []).map((option: any) => {
        const pressed = type === 'multiple' ? (selected as string[]).includes(option.value) : option.value === selected;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={pressed}
            data-testid={`toggle-${option.value}`}
            onClick={() => {
              if (type === 'multiple') {
                const next = pressed
                  ? (selected as string[]).filter((v) => v !== option.value)
                  : [...(selected as string[]), option.value];
                onValueChange?.(next);
                return;
              }
              if (option.value !== selected) {
                onValueChange?.(option.value);
              }
            }}>
            {option.label}
          </button>
        );
      })}
    </div>
  );
};
export const MockRadioGroup = ({ value, onValueChange, options }: any) => (
  <div
    data-testid="radio-group"
    data-value={String(value ?? '')}>
    {(options ?? []).map((option: any) => (
      <button
        key={option.value}
        type="button"
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- mirrors Tamagui's button-based radio items, which CellOptionsEditor matches by role
        role="radio"
        aria-checked={option.value === value}
        data-testid={`radio-${option.value}`}
        onClick={() => {
          if (option.value !== value) {
            onValueChange?.(option.value);
          }
        }}>
        {option.label}
      </button>
    ))}
  </div>
);

/**
 * Functional FloatingPanel fake: trigger toggles open; children render only
 * while open; Escape inside closes it (mirrors the popover/sheet contract
 * CellOptionsEditor and CellModalEditor rely on).
 */
export const MockFloatingPanel = ({
  open,
  onOpenChange,
  trigger,
  children,
  disabled,
}: {
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  trigger?: React.ReactNode;
  children?: React.ReactNode;
  disabled?: boolean;
}) => (
  <div data-testid="mock-FloatingPanel">
    {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions -- test double: the face inside owns the button role and keyboard handling */}
    <div
      data-testid="floating-panel-trigger"
      onClick={() => {
        if (disabled !== true) {
          onOpenChange?.(open !== true);
        }
      }}>
      {trigger}
    </div>
    {open === true ? (
      // oxlint-disable-next-line jsx-a11y/no-static-element-interactions -- test double: catches Escape bubbling from the panel content like the real panel's listener
      <div
        data-testid="floating-panel-content"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            onOpenChange?.(false);
          }
        }}>
        {children}
      </div>
    ) : null}
  </div>
);

/** Mirrors the real DateRangePicker: picking a start date is internal-only
 * (no emit); onChange fires only when the range completes. */
export const describeRange = (pendingStart: string | null, value: DateRangeFixture | null | undefined): string => {
  if (pendingStart !== null && pendingStart !== '') {
    return `${pendingStart} – end date`;
  }
  if (value) {
    return `${value.start} – ${value.end}`;
  }
  return 'empty';
};

export const MockDateRangePicker = ({
  value,
  onChange,
}: {
  value?: DateRangeFixture | null;
  onChange?: (next: DateRangeFixture) => void;
}) => {
  const [pendingStart, setPendingStart] = React.useState<string | null>(null);
  const display = describeRange(pendingStart, value);
  return (
    <div>
      <span data-testid="daterange-display">{display}</span>
      <button
        type="button"
        data-testid="daterange-pick-start"
        aria-label="Pick start"
        onClick={() => {
          setPendingStart('2026-08-18');
        }}
      />
      <button
        type="button"
        data-testid="daterange-complete"
        aria-label="Complete range"
        onClick={() => {
          setPendingStart(null);
          onChange?.({ start: '2026-08-18', end: '2026-08-22' });
        }}
      />
    </div>
  );
};

/** Controlled like the real MultiDatePicker: emits the accumulated array on
 * every toggle. */
export const MockMultiDatePicker = ({ value, onChange }: any) => {
  const dates: string[] = Array.isArray(value) ? value : [];
  return (
    <div>
      <span data-testid="multidate-display">{dates.join(',')}</span>
      <button
        type="button"
        data-testid="multidate-toggle-a"
        aria-label="Toggle A"
        onClick={() => onChange?.([...dates, 'A'])}
      />
      <button
        type="button"
        data-testid="multidate-toggle-b"
        aria-label="Toggle B"
        onClick={() => onChange?.([...dates, 'B'])}
      />
    </div>
  );
};
