const loop = 'M3 11V9q0-3 3-3h13m-3-3 3 3-3 3M21 13v2q0 3-3 3H5m3 3-3-3 3-3';
const icons: Record<string, string> = {
  'My Camera': 'M2 7h5l2-3h6l2 3h5v13H2zM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  folder: 'M2 19V5h7l3 3h9v4M2 19l3-8h18l-3 8z',
  Home: 'M3 10 12 3l9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  Films: 'M3 10h18v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 10 2 6l18-4 1 4z M7 5l3 3m4-5 3 4',
  Shows: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2z M8 22h8 M10 9l5 3-5 3z',
  season: 'M3 9h18v12H3z M5 5h14 M8 2h8',
  series: 'M3 4h18v13H3z M8 21h8 M12 17v4 M7 10l3 3 6-6',
  Anime:
    'M4 10 4.4 3.2 9 6.5a12 12 0 0 1 6 0l4.6-3.3L20 10a7.5 7.5 0 0 1-1.5 8.4C15.2 21.6 8.8 21.6 5.5 18.4A7.5 7.5 0 0 1 4 10Z M8.6 12v.95m6.8-.95v.95M11.25 15.5 12 16l.75-.5 M1.4 13.6l3 .65m-2.6 3.5 3-1.05m17.8-3.1-3 .65m2.6 3.5-3-1.05',
  Queues: 'M3 5h18M3 11h11M3 17h7M16 14l6 4-6 4z',
  Search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
  Settings:
    'm10 2-.7 2.6-2.1 1.2-2.6-.7-2 3.6 2 1.9v2.8l-2 1.9 2 3.6 2.6-.7 2.1 1.2L10 22h4l.7-2.6 2.1-1.2 2.6.7 2-3.6-2-1.9v-2.8l2-1.9-2-3.6-2.6.7-2.1-1.2L14 2z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  'Mystery pick': 'M10 5Q9 13 2 14q7 1 8 8 1-7 8-8-7-1-8-9ZM18 2v7m-3.5-3.5h7',
  play: 'M6 3v18l15-9z',
  pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
  stop: 'M5 5h14v14H5z',
  previous: 'M5 5v14M19 5 8 12l11 7z',
  next: 'M19 5v14M5 5l11 7-11 7z',
  audio: 'M3 10h4l5-5v14l-5-5H3zM16 9q3 3 0 6M19 6q6 6 0 12',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
  subtitle: 'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2zM6 11h3m4 0h5m-12 4h7m3 0h2',
  quality: 'M4 4h16v16H4z M8 8h8v8H8z',
  loop,
  loopOff: 'M3 3l18 18M3 11V9q0-3 3-3M10 6h9m-3-3 3 3-3 3M21 13v2q0 3-3 3M14 18H5m3 3-3-3 3-3',
  loopOne: loop + 'M10.5 10.5 12.5 9v6',
  restart: 'M4 9a8.5 8.5 0 1 1 0 6M4 3v6h6',
  check: 'm5 12 4 4L19 6',
  spinner: 'M12 3a9 9 0 1 1-9 9',
  close: 'M6 6l12 12M6 18 18 6',
  back: 'M20 12H4m7-7-7 7 7 7',
  right: 'm9 5 7 7-7 7',
  down: 'm5 9 7 7 7-7',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v6m0-10v.5',
  hide: 'M3 12h18',
  shuffle: 'M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2q3 0 5-4m4-6q2-2 4-2h3m-3-3 3 3-3 3',
  pc: 'M2 4h20v13H2zM8 21h8m-4-4v4',
  phone: 'M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2zM11 18h2',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2'
};
export function Icon({ name }: { name: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      stroke="currentColor"
      stroke-width="1.85"
      stroke-linecap="round"
      stroke-linejoin="round"
      fill={['play', 'pause', 'stop', 'previous', 'next'].includes(name) ? 'currentColor' : 'none'}
    >
      <path d={icons[name]} />
    </svg>
  );
}
