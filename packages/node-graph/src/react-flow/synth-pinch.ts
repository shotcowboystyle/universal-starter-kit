import { reactFlowPaneSelector } from './xy';

/**
 * A desktop Chrome with no touch emulation has no `Touch` constructor at all.
 * Returning is honest: "the pinch did nothing" and "the browser has no touch"
 * are different findings and only one is a bug. The caller learns which from
 * the perf run's own `didMove`.
 */
// oxlint-disable-next-line anti-slop/no-runtime-typeof -- `Touch` may be an undeclared global; a bare reference would throw
const touchSupported = (): boolean => typeof Touch === 'function' && typeof TouchEvent === 'function';

const SPREAD_PX = 60;

/**
 * Synthesized pinch, design §13.2. Dispatched on the PANE, because that is the
 * element d3-zoom binds its touch listener to.
 *
 * It lives beside the canvas for the reason everything else does: the pane
 * exists only in the realm the canvas paints in, and on native that realm is
 * the WebView. A story on the Hermes side has no pane to dispatch on.
 */
export const synthPinch = (root: ParentNode | null | undefined, scale: number, steps: number): void => {
  const pane = root?.querySelector<HTMLElement>(reactFlowPaneSelector);
  if (!pane || !touchSupported()) {
    return;
  }
  const box = pane.getBoundingClientRect();
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  const point = (id: number, x: number, y: number) =>
    new Touch({ identifier: id, target: pane, clientX: x, clientY: y });
  const send = (type: string, points: Touch[]) => {
    pane.dispatchEvent(
      new TouchEvent(type, {
        bubbles: true,
        cancelable: true,
        touches: points,
        targetTouches: points,
        changedTouches: points,
      }),
    );
  };
  const total = Math.max(1, Math.round(steps));
  send('touchstart', [point(1, cx - SPREAD_PX, cy), point(2, cx + SPREAD_PX, cy)]);
  let step = 0;
  const advance = () => {
    step += 1;
    const half = SPREAD_PX * (1 + (scale - 1) * (step / total));
    send('touchmove', [point(1, cx - half, cy), point(2, cx + half, cy)]);
    if (step < total) {
      globalThis.requestAnimationFrame(advance);
    } else {
      send('touchend', []);
    }
  };
  globalThis.requestAnimationFrame(advance);
};
