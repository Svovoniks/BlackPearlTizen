// Geometry-based focus handles rails, grids and variable-width player controls.
export function buttons() {
  const root = document.querySelector('[data-modal]') || document;
  return Array.from(
    root.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),.detail p[tabindex]')
  ).filter((el) => el.offsetWidth > 0 && (!el.matches('.detail p') || el.scrollHeight > el.clientHeight));
}
export function focus(id?: string) {
  const all = buttons();
  const target =
    (id && all.find((el) => el.dataset.focus === id)) ||
    all.find((el) => el.hasAttribute('data-default')) ||
    all[0];
  if (target) select(target);
}
function select(target: HTMLElement) {
  target.focus({ preventScroll: true });
  target.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
export function move(key: string) {
  const current = document.activeElement as HTMLElement;
  const all = buttons();
  if (!all.includes(current)) return focus();
  const box = current.getBoundingClientRect();
  const horizontal = key === 'Left' || key === 'Right';
  const sign = key === 'Right' || key === 'Down' ? 1 : -1;
  let best: HTMLElement | undefined,
    score = Infinity;
  for (const el of all) {
    if (el === current) continue;
    const b = el.getBoundingClientRect();
    const dx = (b.left + b.right - box.left - box.right) / 2,
      dy = (b.top + b.bottom - box.top - box.bottom) / 2;
    const along = (horizontal ? dx : dy) * sign,
      across = Math.abs(horizontal ? dy : dx);
    if (along < 4 || (horizontal && across > box.height * 0.65)) continue;
    const distance = along + 3 * across;
    if (distance < score) {
      score = distance;
      best = el;
    }
  }
  if (best) select(best);
}
export const keyNames: Record<number, string> = {
  37: 'Left',
  38: 'Up',
  39: 'Right',
  40: 'Down',
  13: 'OK',
  65376: 'Done',
  65385: 'Cancel',
  10009: 'Back',
  27: 'Back',
  415: 'Play',
  19: 'Pause',
  10252: 'Toggle',
  413: 'Stop',
  417: 'Forward',
  412: 'Rewind',
  10232: 'Previous',
  10233: 'Next'
};
