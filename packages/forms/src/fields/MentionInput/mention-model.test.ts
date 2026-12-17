import { describe, expect, it } from 'vitest';

import {
  filterSuggestions,
  findTrigger,
  insertMentionEdit,
  mentionForDelete,
  menuDimensionByToken,
  removeMentionEdit,
  stepIndex,
  suggestionKeyAction,
  textChangeEdit,
} from './mention-model';
import type { MentionConfig, MentionData, MentionValue } from './mention-model';

const people: MentionConfig = {
  trigger: '@',
  data: [
    { id: 'ada', display: 'Ada Lovelace' },
    { id: 'grace', display: 'Grace Hopper' },
  ],
};
const triggers = new Map([[people.trigger, people]]);

const mentionAt = (position: number, display: string, id: string): MentionData => ({
  type: '@',
  id,
  display,
  position,
  length: display.length + 1,
});

describe(findTrigger, () => {
  it('finds the trigger word ending at the caret and its query', () => {
    expect(findTrigger('hi @gr', 6, triggers)).toStrictEqual({ trigger: '@', query: 'gr', wordStart: 3 });
  });

  it('stops at a space unless the trigger allows spaces, and at a newline always', () => {
    expect(findTrigger('@ada lo', 7, triggers)).toBeNull();
    const spaced = new Map([['@', { ...people, allowSpace: true }]]);
    expect(findTrigger('@ada lo', 7, spaced)).toStrictEqual({ trigger: '@', query: 'ada lo', wordStart: 0 });
    expect(findTrigger('@a\nb', 4, spaced)).toBeNull();
  });
});

describe(filterSuggestions, () => {
  it('matches display or id case-insensitively and yields nothing for an unknown config', () => {
    expect(filterSuggestions(people, 'HOP').map((item) => item.id)).toStrictEqual(['grace']);
    expect(filterSuggestions(people, 'ada').map((item) => item.id)).toStrictEqual(['ada']);
    expect(filterSuggestions(undefined, 'a')).toStrictEqual([]);
  });
});

describe(mentionForDelete, () => {
  const mentions = [mentionAt(2, 'Ada', 'ada')];

  it('backspace eats a token the caret is inside or at the end of, delete one it is at the start of', () => {
    expect(mentionForDelete(mentions, 6, 'Backspace')).toBe(mentions[0]);
    expect(mentionForDelete(mentions, 2, 'Backspace')).toBeUndefined();
    expect(mentionForDelete(mentions, 2, 'Delete')).toBe(mentions[0]);
    expect(mentionForDelete(mentions, 6, 'Delete')).toBeUndefined();
  });
});

describe(textChangeEdit, () => {
  const current: MentionValue = { text: 'a @Ada b', mentions: [mentionAt(2, 'Ada', 'ada')] };

  it('shifts mentions after an insertion before them and drops one the edit corrupted', () => {
    const shifted = textChangeEdit(current, 'xx a @Ada b', 2, 0);
    expect(shifted.value.mentions[0].position).toBe(5);
    expect(shifted.cursor).toBe(2);
    const corrupted = textChangeEdit(current, 'X@Adz b', 1, 0);
    expect(corrupted.value.mentions).toStrictEqual([]);
  });

  it('keeps mentions when the length is unchanged and estimates the caret without a DOM caret', () => {
    const same = textChangeEdit(current, 'a @Ada c', null, 4);
    expect(same.value.mentions).toBe(current.mentions);
    expect(same.cursor).toBe(4);
  });
});

describe(insertMentionEdit, () => {
  it('replaces the trigger word, appends a space and shifts later mentions', () => {
    const later = mentionAt(8, 'Grace', 'grace');
    const edit = insertMentionEdit({
      current: { text: 'hi @a and', mentions: [later] },
      hit: { trigger: '@', query: 'a', wordStart: 3 },
      cursor: 5,
      item: people.data[0],
      insertSpace: true,
    });
    expect(edit.value.text).toBe('hi @Ada Lovelace  and');
    expect(edit.cursor).toBe(3 + '@Ada Lovelace'.length + 1);
    expect(edit.value.mentions[0].position).toBe(8 + ('@Ada Lovelace '.length - 2));
    expect(edit.value.mentions[1]).toStrictEqual({
      type: '@',
      id: 'ada',
      display: 'Ada Lovelace',
      position: 3,
      length: '@Ada Lovelace'.length,
    });
  });

  it('omits the space when the trigger opts out', () => {
    const edit = insertMentionEdit({
      current: { text: '@a', mentions: [] },
      hit: { trigger: '@', query: 'a', wordStart: 0 },
      cursor: 2,
      item: people.data[1],
      insertSpace: false,
    });
    expect(edit.value.text).toBe('@Grace Hopper');
    expect(edit.cursor).toBe('@Grace Hopper'.length);
  });
});

describe(removeMentionEdit, () => {
  it('removes the token, shifts later mentions back and parks the caret where it was', () => {
    const first = mentionAt(0, 'Ada', 'ada');
    const second = mentionAt(5, 'Grace', 'grace');
    const edit = removeMentionEdit({ text: '@Ada @Grace', mentions: [first, second] }, first);
    expect(edit.value.text).toBe(' @Grace');
    expect(edit.value.mentions).toStrictEqual([{ ...second, position: 1 }]);
    expect(edit.cursor).toBe(0);
  });
});

describe(menuDimensionByToken, () => {
  it('maps the compact and roomy tokens and defaults the rest', () => {
    expect(menuDimensionByToken('$3', 1, 2)).toBe(1);
    expect(menuDimensionByToken('$5', 1, 2)).toBe(2);
    expect(menuDimensionByToken('$4', 1, 2)).toBe(200);
  });
});

describe(suggestionKeyAction, () => {
  it('maps navigation, pick and close keys, ignoring others', () => {
    expect(suggestionKeyAction('ArrowDown', 2)).toBe('next');
    expect(suggestionKeyAction('ArrowUp', 2)).toBe('previous');
    expect(suggestionKeyAction('Enter', 2)).toBe('pick');
    expect(suggestionKeyAction('Tab', 2)).toBe('pick');
    expect(suggestionKeyAction('Escape', 2)).toBe('close');
    expect(suggestionKeyAction('a', 2)).toBeNull();
  });

  it('only lets Escape act on an empty list', () => {
    expect(suggestionKeyAction('Escape', 0)).toBe('close');
    expect(suggestionKeyAction('ArrowDown', 0)).toBeNull();
    expect(suggestionKeyAction('Enter', 0)).toBeNull();
  });
});

describe(stepIndex, () => {
  it('wraps past either end', () => {
    expect(stepIndex(0, 3, 'next')).toBe(1);
    expect(stepIndex(2, 3, 'next')).toBe(0);
    expect(stepIndex(1, 3, 'previous')).toBe(0);
    expect(stepIndex(0, 3, 'previous')).toBe(2);
  });
});
