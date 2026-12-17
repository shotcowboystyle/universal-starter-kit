// cspell:ignore Löschen
import { Alert } from 'react-native';
import { describe, expect, it, vi } from 'vitest';

import { confirmDelete, translateOr } from '@/lib/confirm-delete';

describe(translateOr, () => {
  it('returns the translation, passing the options through', () => {
    const t = vi.fn<(key: string, options?: Record<string, unknown>) => string>(() => 'Löschen');

    expect(translateOr(t, 'common.delete', 'Delete', { count: 1 })).toBe('Löschen');
    expect(t).toHaveBeenCalledWith('common.delete', { count: 1 });
  });

  it('falls back when the translation is empty', () => {
    expect(translateOr(() => '', 'common.delete', 'Delete')).toBe('Delete');
  });
});

describe(confirmDelete, () => {
  it('shows a cancel button and a destructive delete button that confirms', () => {
    const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
    const onConfirm = vi.fn<() => void>();

    confirmDelete({ title: 'Delete?', message: 'Sure?', cancelLabel: 'No', deleteLabel: 'Yes' }, onConfirm);

    expect(alert).toHaveBeenCalledWith('Delete?', 'Sure?', [
      { text: 'No', style: 'cancel' },
      { text: 'Yes', style: 'destructive', onPress: onConfirm },
    ]);
    alert.mockRestore();
  });
});
