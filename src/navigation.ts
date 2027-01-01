import { scrollForFocus } from './motion';

// Use explicit row order for shelves and grids, geometry for variable-width controls.
const controls =
  'button:not([disabled]):not([data-jump]),input:not([disabled]),.detail p[tabindex],[role="slider"]';
const visible = (el: HTMLElement) =>
  el.offsetWidth > 0 && (!el.matches('.detail p') || el.scrollHeight > el.clientHeight);
const scope = () => document.querySelector('[data-modal]') || document;
export function buttons() {
  return Array.from(scope().querySelectorAll<HTMLElement>(controls)).filter(visible);
}
export function focus(id?: string) {
  // Opening the rail or returning to a card should not measure every tile.
  if (id) {
    const named = scope().querySelector<HTMLElement>('[data-focus="' + CSS.escape(id) + '"]');
    if (named?.matches(controls) && visible(named)) return select(named);
  }
  const all = buttons();
  const target =
    (id && all.find((el) => el.dataset.focus === id)) ||
    all.find((el) => el.hasAttribute('data-default')) ||
    all.find((el) => !el.closest('nav')) ||
    all[0];
  if (target) select(target);
}
// The chevron mirrors Down for pointer users without adding another D-pad stop.
export function focusBelow() {
  const below = document.querySelector('.chapters');
  const target =
    below?.querySelector<HTMLElement>('.seasons [aria-pressed="true"]') ||
    below?.querySelector<HTMLElement>('.card, :scope > button');
  if (target) select(target);
}
function jumpToTop() {
  const main = document.activeElement?.closest<HTMLElement>('main.library');
  if (!main || document.querySelector('[data-modal]')) return;
  // Move the focus too, so the next Down continues from the top of this page.
  const target = main.querySelector<HTMLElement>(
    '.hero .actions button:enabled, input[name="query"], .grid .card, .columns button, .filters button'
  );
  if (!target) return;
  target.focus({ preventScroll: true });
  scrollForFocus(main, 'scrollTop', true, () => {
    main.scrollTop = 0;
  });
}
function select(target: HTMLElement) {
  const main = target.closest<HTMLElement>('main.library');
  const animate = !!main?.contains(document.activeElement);
  target.focus({ preventScroll: true });
  if (target.closest('nav')) return;
  if (!main) return target.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  const row = target.closest('.rail, .season-scroll');
  const align = () => revealTarget(target, main);
  scrollForFocus(main, 'scrollTop', animate, () => {
    if (row) scrollForFocus(row, 'scrollLeft', animate, align);
    else align();
  });
}
function revealTarget(target: HTMLElement, main: HTMLElement) {
  const firstRow =
    target.parentElement?.matches('.grid') &&
    target.offsetTop === (target.parentElement.firstElementChild as HTMLElement).offsetTop;
  if (target.closest('.hero') || (firstRow && !main.classList.contains('detail'))) {
    main.scrollTop = 0;
    return;
  }
  const chapters = target.closest<HTMLElement>('.chapters');
  if (chapters && (firstRow || target.closest('.seasons') || !chapters.querySelector('.card'))) {
    // Reveal the heading as well as the focused control, even for a short season.
    const tabs = target.closest<HTMLElement>('.season-scroll');
    if (tabs) {
      // scrollIntoView would also move the whole page before we align the heading.
      const box = tabs.getBoundingClientRect(),
        tab = target.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(tabs).paddingLeft);
      if (tab.left < box.left + pad) tabs.scrollLeft += tab.left - box.left - pad;
      else if (tab.right > box.right - pad) tabs.scrollLeft += tab.right - box.right + pad;
    }
    main.scrollTop = chapters.offsetTop;
    return;
  }
  if (main.classList.contains('home')) {
    const section = target.closest('section');
    const row = target.closest('.rail');
    if (row && section) {
      const top = section.offsetTop - main.scrollTop,
        height = section.offsetHeight;
      // Keep a shelf heading and its posters together. Moving across it
      // should never change the vertical position of the library.
      if (top < 0 || top + height > main.clientHeight + 1)
        main.scrollTop = section.offsetTop - (main.clientHeight - height) / 2;
      const box = row.getBoundingClientRect(),
        tile = target.getBoundingClientRect();
      const pad = window.innerWidth * 0.004;
      if (tile.left < box.left + pad) row.scrollLeft += tile.left - box.left - pad;
      else if (tile.right > box.right - pad) row.scrollLeft += tile.right - box.right + pad;
      return;
    }
  }
  target.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
export function move(key: string) {
  const current = document.activeElement as HTMLElement;
  // Groups with a logical order take precedence over geometric distance.
  // The middle of a wide episode card can be closer than the season tabs.
  const parent = current.parentElement;
  const horizontal = key === 'Left' || key === 'Right';
  const sign = key === 'Right' || key === 'Down' ? 1 : -1;
  const home = current.closest('main.home');
  if (home && parent?.matches('.actions,.rail')) {
    if (horizontal) {
      const adjacent = sign > 0 ? current.nextElementSibling : current.previousElementSibling;
      if (adjacent instanceof HTMLButtonElement) select(adjacent);
      return;
    }
    const rows = Array.from(home.querySelectorAll('.hero .actions,.rail'));
    const row = rows.indexOf(parent);
    // Wheel scrolling can leave the focused hero outside the viewport.
    if (row === 0 && key === 'Up') return select(current);
    const destination = rows[row + sign];
    if (!destination) return;
    // One press moves one shelf, even if a sparse row sits between two long ones.
    const cards = Array.from(destination.querySelectorAll('button'));
    if (destination.matches('.actions')) return select(cards[0]);
    const box = current.getBoundingClientRect(),
      x = box.left + box.width / 2;
    const distance = (e: HTMLElement) => {
      const rect = e.getBoundingClientRect();
      return Math.abs(rect.left + rect.width / 2 - x);
    };
    // Tiles are ordered left to right. Stop measuring after the nearest one.
    let nearest = cards[0],
      best = distance(nearest);
    for (let i = 1; i < cards.length; i++) {
      const next = distance(cards[i]);
      if (next >= best) break;
      nearest = cards[i];
      best = next;
    }
    return select(nearest);
  }
  // A long track list scrolls under the fixed search button. Don't let
  // a clipped option compete with the button for the next Up or Down.
  if (!horizontal && current.closest('.tray')?.querySelector('.find-subtitles')) {
    if (current.matches('.find-subtitles')) {
      const next = document.querySelector<HTMLElement>(sign > 0 ? '.tray .options button' : '.tray-top button');
      if (next) select(next);
    } else if (parent?.matches('.options')) {
      const next = sign > 0 ? current.nextElementSibling : current.previousElementSibling;
      if (next instanceof HTMLButtonElement) select(next);
      else if (sign < 0) focus('find-subtitles');
    } else if (sign > 0) focus('find-subtitles');
    return;
  }
  if (parent?.matches('.palettes')) {
    if (key === 'Up') return focus(parent.dataset.from || 'size');
    if (horizontal) {
      const next = sign > 0 ? current.nextElementSibling : current.previousElementSibling;
      if (next instanceof HTMLButtonElement) select(next);
    }
    return;
  }
  if (current.closest('.columns') && !horizontal) {
    const choices = Array.from(current.closest('section')!.querySelectorAll('button'));
    const next = choices[choices.indexOf(current as HTMLButtonElement) + sign];
    if (next) return select(next);
    if (sign > 0) {
      const palettes = document.querySelector<HTMLElement>('.palettes')!;
      palettes.dataset.from = current.dataset.focus;
      select(palettes.querySelector<HTMLElement>('[aria-pressed="true"]')!);
    }
    return;
  }
  if (current.closest('.columns') && horizontal) {
    const column = current.closest('section')!;
    const next = sign > 0 ? column.nextElementSibling : column.previousElementSibling;
    if (next) {
      const i = Array.from(column.querySelectorAll('button')).indexOf(current as HTMLButtonElement);
      const choices = next.querySelectorAll('button');
      return select(choices[Math.min(i, choices.length - 1)]);
    }
    return;
  }
  if (key === 'Down' && current.closest('.detail .actions')) return focusBelow();
  if (key === 'Up' && parent?.matches('.chapters') && !parent.querySelector('.card')) return focus('play');
  if (parent?.matches('.season-scroll')) {
    if (key === 'Up') return focus('play');
    if (key === 'Down') {
      const first = document.querySelector<HTMLElement>('.episodes .card, .chapters > button');
      if (first) select(first);
      return;
    }
  }
  if (parent?.matches('.grid')) {
    const columns = getComputedStyle(parent).gridTemplateColumns.split(' ').length;
    const i = Number(current.dataset.slot),
      n = parent.childElementCount;
    if (horizontal) {
      if ((sign === 1 && i % columns === columns - 1) || (sign === -1 && i % columns === 0)) return;
      if (i + sign >= 0 && i + sign < n) return select(parent.children[i + sign] as HTMLElement);
      return;
    }
    if (i + columns * sign >= 0) {
      if (sign < 0 || Math.floor(i / columns) < Math.floor((n - 1) / columns))
        return select(parent.children[Math.min(i + columns * sign, n - 1)] as HTMLElement);
      if (!parent.nextElementSibling?.matches('button')) return;
    } else if (parent.closest('.chapters')) {
      const season = document.querySelector<HTMLElement>('.seasons [aria-pressed="true"]');
      return season ? select(season) : focus('play');
    } else if (document.querySelector('input[name="query"]')) return focus('query');
  }
  let all = buttons();
  if (!all.includes(current)) return focus();
  // A short settings row ends well before the Slideshow button. Choose
  // the adjacent row first, then the closest horizontal position in it.
  if (!horizontal) {
    const rows = '.camera-heading, .slide-options, .camera-selection';
    const row = current.closest(rows);
    const next = sign > 0 ? row?.nextElementSibling : row?.previousElementSibling;
    if (next?.matches(rows)) all = all.filter((el) => next.contains(el));
  }
  const box = current.getBoundingClientRect();

  let best: HTMLElement | undefined,
    score = Infinity;
  for (const el of all) {
    if (el === current || el.closest('nav')) continue;
    const b = el.getBoundingClientRect();
    const dx = (b.left + b.right - box.left - box.right) / 2,
      dy = (b.top + b.bottom - box.top - box.bottom) / 2;
    const along = (horizontal ? dx : dy) * sign,
      across = Math.abs(horizontal ? dy : dx);
    if (!horizontal && Math.abs(dy) < Math.min(b.height, box.height) * 0.48) continue;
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

// Back and Select wait for release. Up can jump as soon as the hold completes.
export function arrowShortcuts(send: (key: string) => void) {
  const holdMs = 750;
  let held: { key: string; target: Element | null; start: number; timer: number } | undefined;
  const hint = document.createElement('div');
  hint.className = 'hold-help';
  function cancel() {
    if (!held) return;
    clearTimeout(held.timer);
    held.target?.classList.remove('holding');
    hint.remove();
    held = undefined;
  }
  function press(key: 'Left' | 'Right' | 'Up') {
    if (held?.key === key) return;
    cancel();
    const target = document.activeElement;
    // A remote can take several hundred milliseconds to send a tap's keyup.
    // Keep the jump prompt out of ordinary navigation and off unscrolled pages.
    const hintMs = key === 'Up' ? 500 : 220;
    held = {
      key,
      target,
      start: performance.now(),
      timer: window.setTimeout(() => {
        if (!held || document.activeElement !== target) return cancel();
        const remaining = holdMs - (performance.now() - held.start);
        if (key === 'Up' && remaining <= 0) return release(key, true);
        const action = key === 'Up' ? 'jump to top' : key === 'Right' ? 'select' : 'go back';
        const main = target?.closest('main.library');
        if (key !== 'Up' || (main && main.scrollTop > 0)) {
          target?.classList.add('holding');
          hint.textContent = 'Hold to ' + action;
          hint.style.setProperty('--fill-ms', Math.max(0, remaining) + 'ms');
          document.body.appendChild(hint);
        }
        held.timer = window.setTimeout(() => {
          if (key === 'Up') return release(key, true);
          hint.textContent = 'Release to ' + action;
        }, remaining);
      }, hintMs)
    };
  }
  function release(key: string, completed = false) {
    if (!held || held.key !== key) return;
    const { target, start } = held;
    cancel();
    if (target !== document.activeElement || document.hidden) return;
    if (!completed && performance.now() - start < holdMs) send(key);
    else if (key === 'Up') jumpToTop();
    else send(key === 'Right' ? 'OK' : 'Back');
  }
  return { press, release, cancel };
}
