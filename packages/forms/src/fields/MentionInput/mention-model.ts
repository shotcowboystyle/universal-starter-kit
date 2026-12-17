export interface MentionItem {
  id: string;
  display: string;
  avatar?: string;
  description?: string;
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- opaque consumer payload carried through selection; no owner type exists
  metadata?: Record<string, unknown>;
}

export interface MentionConfig {
  trigger: string;
  data: MentionItem[];
  allowSpace?: boolean;
  insertSpace?: boolean;
  menuHeight?: number;
  menuWidth?: number;
}

export interface MentionData {
  type: string;
  id: string;
  display: string;
  position: number;
  length: number;
}

export interface MentionValue {
  text: string;
  mentions: MentionData[];
}

/** Normalize string / object / empty seeds into the field value. */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- boundary parser for untyped form values; exported helper alongside the component
export const parseMentionValue = (raw: unknown): MentionValue => {
  // oxlint-disable anti-slop/no-runtime-typeof -- this IS the parse boundary: it classifies an untyped seed
  if (typeof raw === 'string') {
    return { text: raw, mentions: [] };
  }
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
    // SAFETY: raw is a non-null, non-array object; every property is read as unknown and re-checked below.
    const o = raw as { text?: unknown; mentions?: unknown };
    return {
      text: typeof o.text === 'string' ? o.text : '',
      // SAFETY: seeds are produced by this component (emit), so a mentions array holds MentionData entries.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Array.isArray narrows to any[]; element shape is trusted per the SAFETY note
      mentions: Array.isArray(o.mentions) ? (o.mentions as MentionData[]) : [],
    };
  }
  // oxlint-enable anti-slop/no-runtime-typeof
  return { text: '', mentions: [] };
};

const SLUG_ID = /^[A-Za-z][\w.-]*$/u;

export const mentionSecondary = (item: MentionItem, trigger: string): string | undefined => {
  if (item.description !== undefined && item.description !== '') {
    return item.description;
  }
  if (item.id && item.id !== item.display && SLUG_ID.test(item.id)) {
    return `${trigger}${item.id}`;
  }
  return undefined;
};

export const mentionForDelete = (
  mentions: MentionData[],
  cursor: number,
  key: 'Backspace' | 'Delete',
): MentionData | undefined => {
  if (key === 'Backspace') {
    return mentions.find((m) => cursor > m.position && cursor <= m.position + m.length);
  }
  return mentions.find((m) => cursor >= m.position && cursor < m.position + m.length);
};

const isWordBreak = (char: string | undefined, allowSpace: boolean): boolean =>
  char === '\n' || (char === ' ' && !allowSpace);

export const menuDimensionByToken = (token: string, compactValue: number, roomyValue: number): number => {
  if (token === '$3') {
    return compactValue;
  }
  if (token === '$5') {
    return roomyValue;
  }
  return 200;
};

/** Shift surviving mentions by the edit; drop those the edit overlapped or corrupted. */
const shiftMentions = (
  mentions: MentionData[],
  editPosition: number,
  lengthDiff: number,
  newText: string,
): MentionData[] => {
  const next: MentionData[] = [];
  for (const m of mentions) {
    const mention = { ...m };
    const mentionEnd = mention.position + mention.length;
    if (editPosition >= mentionEnd) {
      next.push(mention);
    } else if (editPosition <= mention.position) {
      mention.position += lengthDiff;
      const expectedText = `${mention.type}${mention.display}`;
      const actualText = newText.slice(mention.position, mention.position + mention.length);
      if (actualText === expectedText) {
        next.push(mention);
      }
    }
  }
  return next;
};

export interface TriggerHit {
  trigger: string;
  query: string;
  wordStart: number;
}

/** The first configured trigger whose word ends at `position`, with the query typed after it. */
export const findTrigger = (
  currentText: string,
  position: number,
  triggerMap: ReadonlyMap<string, MentionConfig>,
): TriggerHit | null => {
  for (const [trigger, config] of triggerMap) {
    const allowSpace = config.allowSpace ?? false;
    let wordStart = position;
    while (wordStart > 0 && !isWordBreak(currentText[wordStart - 1], allowSpace)) {
      wordStart -= 1;
    }
    const currentWord = currentText.slice(wordStart, position);
    if (currentWord.startsWith(trigger)) {
      return { trigger, query: currentWord.slice(trigger.length), wordStart };
    }
  }
  return null;
};

/** Items of `config` whose display or id contains `query` (case-insensitive). */
export const filterSuggestions = (config: MentionConfig | undefined, query: string): MentionItem[] => {
  if (!config) {
    return [];
  }
  const needle = query.toLowerCase();
  return config.data.filter(
    (item) => item.display.toLowerCase().includes(needle) || item.id.toLowerCase().includes(needle),
  );
};

export interface MentionEdit {
  value: MentionValue;
  cursor: number;
}

/** The value and caret after the user typed `newText`, shifting or dropping mentions the edit touched. */
export const textChangeEdit = (
  current: MentionValue,
  newText: string,
  domCaret: number | null,
  prevCursor: number,
): MentionEdit => {
  const lengthDiff = newText.length - current.text.length;
  const grown = Math.max(0, lengthDiff);
  // On web the RN onSelectionChange callback never fires, so the caller reads
  // the caret straight off the DOM textarea (already updated by input time)
  const editPosition = domCaret === null ? prevCursor : Math.max(0, domCaret - grown);
  const mentions =
    lengthDiff === 0 ? current.mentions : shiftMentions(current.mentions, editPosition, lengthDiff, newText);
  return {
    value: { text: newText, mentions },
    cursor: domCaret ?? Math.max(0, Math.min(editPosition + grown, newText.length)),
  };
};

interface InsertInput {
  current: MentionValue;
  hit: TriggerHit;
  cursor: number;
  item: MentionItem;
  insertSpace: boolean;
}

/** The value and caret after replacing the trigger word ending at `cursor` with the picked mention. */
export const insertMentionEdit = ({ current, hit, cursor, item, insertSpace }: InsertInput): MentionEdit => {
  const { wordStart, trigger } = hit;
  const mentionText = `${trigger}${item.display}`;
  const suffix = insertSpace ? ' ' : '';
  const insertedLength = mentionText.length + suffix.length;
  const positionDiff = insertedLength - (cursor - wordStart);
  const adjusted = current.mentions.map((m) =>
    m.position > wordStart ? { ...m, position: m.position + positionDiff } : m,
  );
  const newMention: MentionData = {
    type: trigger,
    id: item.id,
    display: item.display,
    position: wordStart,
    length: mentionText.length,
  };
  return {
    value: {
      text: current.text.slice(0, wordStart) + mentionText + suffix + current.text.slice(cursor),
      mentions: [...adjusted, newMention],
    },
    cursor: wordStart + insertedLength,
  };
};

/** The value and caret after deleting a whole mention token. */
export const removeMentionEdit = (current: MentionValue, mention: MentionData): MentionEdit => {
  const text = current.text.slice(0, mention.position) + current.text.slice(mention.position + mention.length);
  const mentions: MentionData[] = [];
  for (const m of current.mentions) {
    if (m.position !== mention.position || m.id !== mention.id) {
      mentions.push(m.position > mention.position ? { ...m, position: m.position - mention.length } : m);
    }
  }
  return { value: { text, mentions }, cursor: mention.position };
};

export type SuggestionKeyAction = 'next' | 'previous' | 'pick' | 'close';

/** What a key does to an open suggestion list; null for keys the list ignores. With nothing to pick, only Escape acts. */
export const suggestionKeyAction = (key: string, count: number): SuggestionKeyAction | null => {
  if (key === 'Escape') {
    return 'close';
  }
  if (count === 0) {
    return null;
  }
  const actions = new Map<string, SuggestionKeyAction>([
    ['ArrowDown', 'next'],
    ['ArrowUp', 'previous'],
    ['Enter', 'pick'],
    ['Tab', 'pick'],
  ]);
  return actions.get(key) ?? null;
};

/** The highlighted index after stepping, wrapping at both ends. */
export const stepIndex = (current: number, count: number, action: 'next' | 'previous'): number => {
  if (action === 'next') {
    return current < count - 1 ? current + 1 : 0;
  }
  return current > 0 ? current - 1 : count - 1;
};
