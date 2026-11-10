/** Shared timing for sprig's animations. */

export const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

/** People who ask their device for less motion get none of the animations started from code. */
export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** An exit animation's end. Browsers can pause animations in a background tab, and the action after it must still happen. */
export function ended(animation: Animation, ms: number) {
  return Promise.race([animation.finished.catch(() => undefined), new Promise((done) => window.setTimeout(done, ms + 80))]);
}
