import { iso6392 } from 'iso-639-2';
import type { Message } from './link';

// The PC sends both two-letter tags and the three-letter tags found in media
// files. Older TV browsers don't have Intl.DisplayNames.
const languages = new Map<string, string>();
for (const { name, iso6391, iso6392B, iso6392T } of iso6392) {
  const label = iso6391 === 'el' ? 'Greek' : name.split(';')[0];
  for (const code of [iso6391, iso6392B, iso6392T]) {
    if (code) languages.set(code, label);
  }
}

export function trackLabel(track: Message) {
  const raw: string = track.language?.trim() || '';
  const code = raw.toLowerCase().split(/[-_]/)[0];
  const language = code === 'und' || code === 'zxx' ? '' : languages.get(code) || raw;
  let title: string = track.title?.trim() || '';
  const layout: string = track.layout?.trim() || '';
  if (!language) return { name: title || 'Track ' + (track.index + 1), detail: layout };

  // Keep "English SDH" distinct from "English" without repeating the language.
  const lower = title.toLowerCase().replace(/\.(srt|ass|ssa|vtt)$/, '');
  const prefix = [language.toLowerCase(), raw.toLowerCase()].find((p) => lower === p || lower.startsWith(p + ' '));
  if (prefix) title = lower === prefix ? '' : title.slice(prefix.length).replace(/^[\s·-]+/, '');
  if (/^track\s*\d+$/i.test(title) || title.toLowerCase() === layout.toLowerCase()) title = '';
  return { name: language, detail: [title, layout].filter(Boolean).join(' · ') };
}

export function selectedTrack(stream: Message, kind: string, fallback: string) {
  const tracks: Message[] = stream[kind + 'Tracks'] || [];
  const index = stream[kind + 'Track'] ?? -1;
  const current = tracks.find((t) => t.index === index);
  if (current) return trackLabel(current);
  const off = kind === 'subtitle' && index === -1 && tracks.length > 0;
  return { name: off ? 'Off' : fallback, detail: '' };
}
