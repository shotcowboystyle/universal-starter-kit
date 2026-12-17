/** Wraps around: forward past the last row lands on 0, backward past 0 on the last row. */
export const stepIndex = (index: number, forward: boolean, count: number): number => {
  if (forward) {
    return index + 1 >= count ? 0 : index + 1;
  }
  return index - 1 < 0 ? count - 1 : index - 1;
};

export const isDownKey = (key: string): boolean => key === 'ArrowDown' || key === 'j';
export const isUpKey = (key: string): boolean => key === 'ArrowUp' || key === 'k';

interface KeyLike {
  key: string;
  code: string;
}

export const isActivateKey = ({ key, code }: KeyLike): boolean => key === 'Enter' || code === 'Space' || key === ' ';

export type ListKeyAction = 'down' | 'up' | 'activate';

/** What a key does inside an open list; null for keys the list ignores. */
export const listKeyAction = (event: KeyLike): ListKeyAction | null => {
  if (isDownKey(event.key)) {
    return 'down';
  }
  if (isUpKey(event.key)) {
    return 'up';
  }
  return isActivateKey(event) ? 'activate' : null;
};

/** Enter always closes a list after picking; Space closes it only for single-select. */
export const closesAfterActivate = ({ key, code }: KeyLike, multiple = false): boolean =>
  key === 'Enter' || code === 'Enter' || !multiple;

/** The row the highlight lands on after an arrow: from nothing it enters at the near edge, otherwise it steps and wraps. */
export const nextListIndex = (previous: number | null, forward: boolean, count: number): number => {
  if (previous === null) {
    return forward ? 0 : count - 1;
  }
  return stepIndex(previous, forward, count);
};

interface KeyEventLike extends KeyLike {
  preventDefault: () => void;
  stopPropagation: () => void;
}

export interface ItemKeyActions {
  select: () => void;
  close: () => void;
  markKeyboard: () => void;
  move: (to: number) => void;
}

/** A key pressed on an option row: Enter/Space pick it (Space closes only single-select), arrows and j/k move the highlight. */
export const runItemKey = (
  event: KeyEventLike,
  { index, count, multiple }: { index: number; count: number; multiple: boolean | undefined },
  actions: ItemKeyActions,
) => {
  const action = listKeyAction(event);
  if (action === null) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (action === 'activate') {
    actions.select();
    if (closesAfterActivate(event, multiple)) {
      actions.close();
    }
    return;
  }
  actions.markKeyboard();
  if (count > 0) {
    actions.move(stepIndex(index, action === 'down', count));
  }
};
