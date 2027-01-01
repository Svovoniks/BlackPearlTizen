// Commit the real scroll once. Moving through every intermediate position
// makes a TV paint posters and run visibility callbacks on the way there.
// A short compositor animation keeps the direction visible without making
// focus, scroll restoration or the next press wait for a frame.
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const moving = new WeakMap<Element, Animation>();

export function scrollForFocus(
  view: Element,
  axis: 'scrollLeft' | 'scrollTop',
  animate: boolean,
  align: () => void
) {
  const start = view[axis];
  align();
  const delta = view[axis] - start;
  if (!delta) return;
  const previous = moving.get(view);
  previous?.cancel();
  moving.delete(view);
  // Repeats and reversals go straight to the new target. The camera has a
  // fixed scrollbar inside its viewport, which must never move with it.
  if (!animate || previous || reduced.matches || !view.animate || view.classList.contains('gallery')) return;
  const horizontal = axis === 'scrollLeft';
  const limit = horizontal ? window.innerWidth * 0.012 : window.innerHeight * 0.035;
  const offset = Math.sign(delta) * Math.min(limit, Math.abs(delta));
  const transform = horizontal ? `translateX(${offset}px)` : `translateY(${offset}px)`;
  const motion = view.animate([{ transform }, { transform: 'none' }], { duration: 110, easing: 'ease-out' });
  moving.set(view, motion);
  motion.onfinish = () => {
    if (moving.get(view) === motion) moving.delete(view);
  };
}
