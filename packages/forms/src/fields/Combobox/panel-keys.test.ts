import { describe, expect, it, vi } from 'vitest';

import { dispatchPanelKey, isNode, isTextEntryTarget, listenForPanelKeys } from './panel-keys';

const press = (key: string, target?: EventTarget) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  (target ?? document.body).dispatchEvent(event);
  return event;
};

const handlers = () => ({
  stopEscape: true,
  onEscape: vi.fn<() => void>(),
  onCommit: vi.fn<(key: string) => void>(),
});

describe(dispatchPanelKey, () => {
  it('escapes, commits on Enter and Space, and ignores other keys', () => {
    const h = handlers();
    dispatchPanelKey(new KeyboardEvent('keydown', { key: 'Escape' }), h);
    dispatchPanelKey(new KeyboardEvent('keydown', { key: 'Enter' }), h);
    dispatchPanelKey(new KeyboardEvent('keydown', { key: ' ' }), h);
    dispatchPanelKey(new KeyboardEvent('keydown', { key: 'a' }), h);
    expect(h.onEscape).toHaveBeenCalledOnce();
    expect(h.onCommit.mock.calls).toStrictEqual([['Enter'], [' ']]);
  });

  it('leaves Space alone inside a text field, but not Enter', () => {
    const input = document.createElement('input');
    document.body.append(input);
    const h = handlers();
    dispatchPanelKey(Object.defineProperty(new KeyboardEvent('keydown', { key: ' ' }), 'target', { value: input }), h);
    dispatchPanelKey(
      Object.defineProperty(new KeyboardEvent('keydown', { key: 'Enter' }), 'target', { value: input }),
      h,
    );
    expect(h.onCommit.mock.calls).toStrictEqual([['Enter']]);
    input.remove();
  });

  it('only stops Escape from bubbling when asked', () => {
    const stopping = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    const stop = vi.spyOn(stopping, 'stopPropagation');
    dispatchPanelKey(stopping, handlers());
    expect(stop).toHaveBeenCalledOnce();
    const passing = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    const pass = vi.spyOn(passing, 'stopPropagation');
    dispatchPanelKey(passing, { ...handlers(), stopEscape: false });
    expect(pass).not.toHaveBeenCalled();
  });
});

describe(isTextEntryTarget, () => {
  it('accepts inputs except checkboxes', () => {
    const text = document.createElement('input');
    const box = document.createElement('input');
    box.type = 'checkbox';
    expect(isTextEntryTarget(text)).toBe(true);
    expect(isTextEntryTarget(box)).toBe(false);
    expect(isTextEntryTarget(document.createElement('div'))).toBe(false);
    expect(isTextEntryTarget(null)).toBe(false);
  });
});

describe(isNode, () => {
  it('narrows real nodes only', () => {
    expect(isNode(document.body)).toBe(true);
    expect(isNode(null)).toBe(false);
    expect(isNode(new EventTarget())).toBe(false);
  });
});

describe(listenForPanelKeys, () => {
  it('dispatches accepted keys until unsubscribed', () => {
    const h = handlers();
    const stop = listenForPanelKeys(() => true, h);
    press('Enter');
    stop();
    press('Enter');
    expect(h.onCommit).toHaveBeenCalledOnce();
  });

  it('skips events the filter rejects', () => {
    const h = handlers();
    const stop = listenForPanelKeys(() => false, h);
    press('Escape');
    stop();
    expect(h.onEscape).not.toHaveBeenCalled();
  });
});
