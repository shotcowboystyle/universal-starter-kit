/**
 * The worker's dispatch, called directly: it is pure, and the inline runners
 * call it on their own thread, so this is the protocol every runner answers.
 */

import { describe, expect, it } from 'vitest';

import { runLayoutMessage } from './worker.entry';

const request = {
  nodes: [
    { id: 'a', width: 100, height: 50, position: { x: 0, y: 0 } },
    { id: 'b', width: 100, height: 50, position: { x: 0, y: 0 } },
  ],
  edges: [{ id: 'a->b', source: 'a', target: 'b' }],
};

describe(runLayoutMessage, () => {
  it('answers a ping with a pong', () => {
    expect(runLayoutMessage({ t: 'ping' })).toStrictEqual({ t: 'pong' });
  });

  it('answers a layout request with the result, tagged with the request id', () => {
    const response = runLayoutMessage({ t: 'layout', id: 7, request });
    expect(response?.t).toBe('result');
    expect(response).toMatchObject({ id: 7 });
  });

  it('reports a failing layout as data, never as a throw', () => {
    const response = runLayoutMessage({ t: 'layout', id: 9, request: null });
    expect(response).toMatchObject({ t: 'error', id: 9 });
  });

  it.each([undefined, null, 'ping', 42, { t: 'unknown' }, {}])('ignores %j', (data) => {
    expect(runLayoutMessage(data)).toBeUndefined();
  });
});
