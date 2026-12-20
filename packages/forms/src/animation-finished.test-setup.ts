/**
 * happy-dom rejects `Animation.finished` on `cancel()` without marking the
 * promise handled, so v3's Spinner (which cancels its Web Animation on
 * unmount and never reads `finished`) surfaces as an unhandled rejection.
 * The Web Animations spec marks that rejection as handled; mirror it here.
 */
// jsdom files (`@vitest-environment jsdom`) have no Web Animations at all.
/** Attaches a rejection handler, so a rejected promise is no longer "unhandled". */
const markHandled = async (promise: Promise<unknown>): Promise<void> => {
  try {
    await promise;
  } catch {
    // Safe to ignore: the spec marks a cancelled animation's `finished` rejection handled.
  }
};

if ('Animation' in globalThis) {
  const { prototype } = globalThis.Animation;
  // oxlint-disable-next-line typescript/unbound-method -- re-bound below with .call(this)
  const { cancel: nativeCancel } = prototype;
  prototype.cancel = function cancel(this: Animation) {
    void markHandled(this.finished);
    nativeCancel.call(this);
  };
}
