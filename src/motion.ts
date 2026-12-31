// Focus moves immediately. Only the viewport travels, so holding a direction
// can change the destination without waiting for the previous move to finish.
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const journeys = new WeakMap<Element, { end: number; frame: number }>();

export function destination(view: Element) {
  return journeys.get(view)?.end ?? view.scrollTop;
}

export function cancelScroll(view: Element) {
  const previous = journeys.get(view);
  if (previous) {
    cancelAnimationFrame(previous.frame);
    journeys.delete(view);
  }
}

export function scrollForFocus(
  view: Element,
  axis: 'scrollLeft' | 'scrollTop',
  animate: boolean | 'jump',
  align: () => void
) {
  const previous = journeys.get(view);
  const start = view[axis];
  // Measure from the logical destination. In particular a second Down
  // should reveal the next row even when the first is still moving.
  if (previous) view[axis] = previous.end;
  align();
  const end = view[axis];
  const smooth = animate && !reduced.matches && Math.abs(end - start) > 1;
  if (smooth && previous?.end === end) {
    view[axis] = start;
    return;
  }
  cancelScroll(view);
  // Don't start a fresh glide from a half-finished one on each key repeat.
  // align() has already put this view at the latest logical destination.
  if (!smooth || (previous && animate !== 'jump')) return;

  const horizontal = axis === 'scrollLeft';
  const distance = Math.abs(end - start) / (horizontal ? window.innerWidth : window.innerHeight);
  const jump = animate === 'jump';
  const duration = jump ? Math.min(280, 160 + distance * 60) : Math.min(165, 95 + distance * 70);
  const began = performance.now();
  let last = began;
  const run = { end, frame: 0 };
  view[axis] = start;
  function tick(now: number) {
    if (!view.isConnected) return;
    const t = Math.max(0, (now - began) / duration);
    // On a busy TV, finish rather than replaying a few widely spaced frames.
    if (t >= 1 || now - last > 75 || reduced.matches) {
      view[axis] = end;
      journeys.delete(view);
      return;
    }
    last = now;
    // A confirmed jump starts at rest. Let a single step travel most of
    // the way in the first half so the focus ring comes into view promptly.
    const progress = jump ? t * t * (3 - 2 * t) : t * (2 - t);
    view[axis] = start + (end - start) * progress;
    run.frame = requestAnimationFrame(tick);
  }
  journeys.set(view, run);
  run.frame = requestAnimationFrame(tick);
}
