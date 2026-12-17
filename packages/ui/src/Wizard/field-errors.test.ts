import { describe, expect, it } from 'vitest';

import { collectErrors } from './field-errors';

describe(collectErrors, () => {
  it('validates fields in order with the submit cause, labelling failures', async () => {
    const calls: string[] = [];
    const form = {
      validateField: (name: string, cause?: string) => {
        calls.push(`${name}:${cause}`);
        return name === 'email' ? 'Enter an email' : null;
      },
      getFieldMeta: (name: string) => (name === 'name' ? { errors: ['Name is required'] } : { errors: [] }),
    };
    const items = await collectErrors(form, ['name', 'email', 'age'], { email: 'Email address' });
    expect(calls).toStrictEqual(['name:submit', 'email:submit', 'age:submit']);
    expect(items).toMatchObject([
      { name: 'name', id: 'name', error: 'Name is required' },
      { name: 'email', id: 'email', error: 'Enter an email', label: 'Email address' },
    ]);
  });

  it('awaits async validators', async () => {
    const form = { validateField: async () => 'Taken' };
    await expect(collectErrors(form, ['handle'], {})).resolves.toMatchObject([{ name: 'handle', error: 'Taken' }]);
  });

  it('reports nothing when the form has no validators', async () => {
    await expect(collectErrors({}, ['a'], {})).resolves.toStrictEqual([]);
  });

  it('prefers the field meta error over the validator result', async () => {
    const form = { validateField: () => 'ignored', getFieldMeta: () => ({ errors: ['Required'] }) };
    await expect(collectErrors(form, ['a'], {})).resolves.toMatchObject([{ error: 'Required' }]);
  });

  it('stringifies non-string meta errors', async () => {
    const form = { getFieldMeta: (name: string) => ({ errors: [name === 'a' ? new Error('boom') : 42] }) };
    await expect(collectErrors(form, ['a', 'b'], {})).resolves.toMatchObject([
      { name: 'a', error: 'Error: boom' },
      { name: 'b', error: '42' },
    ]);
  });

  it.each([[''], [false], [7]])('treats the validator result %j as valid', async (result) => {
    const form = { validateField: () => result };
    await expect(collectErrors(form, ['a'], {})).resolves.toStrictEqual([]);
  });

  it.each([[''], [false]])('treats the meta error %j as valid', async (metaError) => {
    const form = { getFieldMeta: () => ({ errors: [metaError] }) };
    await expect(collectErrors(form, ['a'], {})).resolves.toStrictEqual([]);
  });
});
