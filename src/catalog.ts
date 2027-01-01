import type { Link, Message } from './link';

export type Shelf = {
  filters: Message;
  items: Message[];
  total: number;
  next: number;
  fetching?: boolean;
  error?: string;
  location?: string;
};
export const shelf = (filters: Message): Shelf => ({ filters, items: [], total: 0, next: 0 });
export const more = (s: Shelf) => s.next === 0 || s.items.length < s.total;

// A queue can contain the same file twice. Page position, never media ID,
// determines which entries have arrived.
export async function append(link: Link, s: Shelf) {
  if (s.fetching || !more(s)) return;
  s.fetching = true;
  s.error = '';
  try {
    const m = await link.ask('browse', { ...s.filters, page: s.next });
    if ((m.page != null && m.page !== s.next) || (!m.entries.length && s.next > 0)) {
      s.total = s.items.length;
      return;
    }
    s.items.push(...m.entries);
    s.total = m.total ?? s.items.length;
    s.location = m.location;
    s.next++;
  } finally {
    s.fetching = false;
  }
}
export function category(e: Message) {
  return ['', 'Movie', 'Show', 'Anime'].indexOf(e.kind);
}
export const serial = (e: Message) => ['series', 'season', 'episode'].includes(e.level);
export function duration(min: number) {
  return min > 0
    ? [min >= 60 && Math.floor(min / 60) + 'h', min % 60 && (min % 60) + 'm'].filter(Boolean).join(' ')
    : '';
}
export const episodeLabel = (e: Message) =>
  [e.season > 0 ? 'S' + e.season : e.season === 0 ? 'Special' : '', e.episode != null ? 'E' + e.episode : '']
    .filter(Boolean)
    .join(' · ');
export const formatMeta = (e: Message) =>
  [e.kind, e.year, serial(e) ? episodeLabel(e) : '', duration(e.runtimeMinutes)].filter(Boolean).join('   ·   ');

export const poolNames = ['All titles', 'Unwatched', 'Watched'];
export const types = ['Any type', 'Films', 'Shows', 'Anime'];
export const lengths = ['Any length', '30 min or less', 'Up to 2 hours', 'Long night'];
export type Deck = {
  pool: number;
  kind: number;
  length: number;
  seen: Set<string>;
  pick?: Message;
  message?: string;
};
export const deck = (): Deck => ({ pool: 0, kind: 0, length: 0, seen: new Set() });

// Only commit titles that actually reach the screen. Pending draws share
// the current history until a filter changes.
export function recordPick(d: Deck, pick?: Message) {
  d.pick = pick;
  if (!pick) return;
  if (d.seen.has(pick.id)) d.seen.clear();
  d.seen.add(pick.id);
}

export function fits(e: Message, d: Deck) {
  if (e.placeholder || (d.kind && category(e) !== d.kind)) return false;
  if (
    (d.pool === 1 && (e.positionMs || e.watched)) ||
    (d.pool === 2 && !e.watched && !e.positionMs && e.homeSection !== 'continue')
  )
    return false;
  if (!d.length) return true;
  if (d.length === 3) {
    if (!serial(e)) return e.runtimeMinutes > 120;
    return (e.episodes || Number(/(\d+) episodes?\b/i.exec(e.caption)?.[1])) >= 6;
  }
  return e.runtimeMinutes > 0 && e.runtimeMinutes <= (d.length === 1 ? 30 : 120);
}
const random = (n: number) => Math.floor(Math.random() * n);
// Start at a random page and stop at the first page with an unseen match.
// Keep a candidate for the next round in case every page and Home are exhausted.
export async function drawPick(link: Link, d: Deck, home: Message[], current: () => boolean) {
  const filters = d.pool === 1 ? { unwatched: true } : { category: d.kind };
  let first: Message | undefined;
  let nextRound: Message | undefined;
  const pick = (items: Message[]) => {
    const matches = items.filter((e) => fits(e, d));
    first ??= matches[0];
    const others = matches.filter((e) => e.id !== d.pick?.id);
    const unseen = others.filter((e) => !d.seen.has(e.id));
    if (unseen.length) return unseen[random(unseen.length)];
    if (others.length) nextRound ??= others[random(others.length)];
  };
  const m = await link.ask('browse', filters);
  if (!current()) return;
  const count = Math.max(1, Math.ceil(m.total / (m.pageSize || 40))),
    start = random(count);
  for (let i = 0; i < count; i++) {
    const page = (start + i) % count;
    const entries = page === 0 ? m.entries : (await link.ask('browse', { ...filters, page })).entries;
    if (!current()) return;
    const choice = pick(entries);
    if (choice) return choice;
  }
  return (
    pick(
      home.filter((e) =>
        d.pool === 2
          ? e.homeSection === 'continue'
          : d.pool === 1
            ? ['suggestions', 'unwatched'].includes(e.homeSection)
            : true
      )
    ) ||
    nextRound ||
    first
  );
}
