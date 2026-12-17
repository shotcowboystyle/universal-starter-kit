import { describe, expect, it } from 'vitest';

import { applyParamsPatch, mergeRouteAndSearchParams } from './search-params';

describe(applyParamsPatch, () => {
  it('sets present values and deletes null or undefined ones', () => {
    const searchParams = new URLSearchParams('a=1&b=2&c=3');

    const result = applyParamsPatch(searchParams, {
      a: '10',
      b: null,
      d: 'new',
      ...Object.fromEntries([['c', undefined]]),
    });

    expect(result).toBe(searchParams);
    expect(result.toString()).toBe('a=10&d=new');
  });

  it('leaves the search params untouched without a patch', () => {
    expect(applyParamsPatch(new URLSearchParams('a=1')).toString()).toBe('a=1');
    expect(applyParamsPatch(new URLSearchParams('a=1'), null).toString()).toBe('a=1');
  });
});

describe(mergeRouteAndSearchParams, () => {
  it('keeps route params, skipping undefined ones, and adds search params', () => {
    expect(
      mergeRouteAndSearchParams(
        Object.fromEntries([
          ['id', '7'],
          ['gone', undefined],
        ]),
        new URLSearchParams('q=x'),
      ),
    ).toStrictEqual({
      id: '7',
      q: 'x',
    });
  });

  it('turns a key shared by route and search params into an array and keeps appending', () => {
    expect(mergeRouteAndSearchParams({ id: '7' }, new URLSearchParams('id=8&id=9'))).toStrictEqual({
      id: ['7', '8', '9'],
    });
  });

  it('overwrites an empty route value with the search value', () => {
    expect(mergeRouteAndSearchParams({ id: '' }, new URLSearchParams('id=8'))).toStrictEqual({ id: '8' });
  });
});
