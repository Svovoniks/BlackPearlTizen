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
  if (!smooth) return;

  const horizontal = axis === 'scrollLeft';
  const distance = Math.abs(end - start) / (horizontal ? window.innerWidth : window.innerHeight);
  const jump = animate === 'jump';
  const duration = jump
    ? Math.min(480, 225 + distance * 110)
    : previous
      ? 160
      : Math.min(290, 145 + distance * 145);
  const began = performance.now();
  const run = { end, frame: 0 };
  view[axis] = start;
  function tick(now: number) {
    if (!view.isConnected) return;
    const t = Math.max(0, (now - began) / duration);
    if (t >= 1 || reduced.matches) {
      view[axis] = end;
      journeys.delete(view);
      return;
    }
    // A confirmed jump starts at rest. Single steps keep their quick response.
    const progress = jump ? t * t * (3 - 2 * t) : t * (1 + t * (1 - t));
    view[axis] = start + (end - start) * progress;
    run.frame = requestAnimationFrame(tick);
  }
  journeys.set(view, run);
  run.frame = requestAnimationFrame(tick);
}
