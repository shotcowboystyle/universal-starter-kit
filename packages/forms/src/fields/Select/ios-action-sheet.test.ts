import { describe, expect, it, vi } from 'vitest';

import { openIosActionSheet, openIosSelectSheet } from './ios-action-sheet';
import type { ActionSheetModule } from './ios-action-sheet';

const fakeSheet = () => {
  const show = vi.fn<ActionSheetModule['showActionSheetWithOptions']>();
  return { show, sheet: { showActionSheetWithOptions: show } };
};

const handlers = () => ({
  labels: ['Apple', 'Pear'],
  cancelLabel: 'Cancel',
  onPick: vi.fn<(index: number) => void>(),
  onCancel: vi.fn<() => void>(),
});

describe(openIosActionSheet, () => {
  it('lists the labels with a trailing cancel row', () => {
    const { show, sheet } = fakeSheet();
    openIosActionSheet(sheet, handlers());
    const [[config]] = show.mock.calls;
    expect(config).toStrictEqual({ options: ['Apple', 'Pear', 'Cancel'], cancelButtonIndex: 2 });
  });

  it('reports the picked row, and the cancel row as a cancellation', () => {
    const { show, sheet } = fakeSheet();
    const h = handlers();
    openIosActionSheet(sheet, h);
    const [[, choose]] = show.mock.calls;
    choose(1);
    expect(h.onPick).toHaveBeenCalledExactlyOnceWith(1);
    choose(2);
    expect(h.onCancel).toHaveBeenCalledOnce();
  });

  it('does nothing where the module is missing', () => {
    expect(() => {
      openIosActionSheet(undefined, handlers());
    }).not.toThrow();
  });
});

describe(openIosSelectSheet, () => {
  const options = [
    { label: 'Apple', value: 'apple' },
    { label: 'Pear', value: 'pear' },
  ];

  it('selects the value of the picked row and blurs on dismissal', () => {
    const { show, sheet } = fakeSheet();
    const onSelect = vi.fn<(value: string) => void>();
    const onBlur = vi.fn<() => void>();
    openIosSelectSheet(sheet, { options, cancelLabel: 'Cancel', onSelect, onBlur });
    const [[, choose]] = show.mock.calls;
    choose(1);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('pear');
    choose(2);
    expect(onBlur).toHaveBeenCalledOnce();
  });

  it('tolerates a missing blur handler', () => {
    const { show, sheet } = fakeSheet();
    openIosSelectSheet(sheet, { options, cancelLabel: 'Cancel', onSelect: vi.fn<(value: string) => void>() });
    const [[, choose]] = show.mock.calls;
    expect(() => {
      choose(2);
    }).not.toThrow();
  });

  it('does not open while disabled', () => {
    const { show, sheet } = fakeSheet();
    openIosSelectSheet(sheet, {
      options,
      cancelLabel: 'Cancel',
      disabled: true,
      onSelect: vi.fn<(value: string) => void>(),
    });
    expect(show).not.toHaveBeenCalled();
  });
});
