import type { Link, Message } from './link';
import { Icon } from './icons';
import { focus } from './navigation';
import { trackLabel } from './tracks';

const languageName = (language: string) => trackLabel({ language }).name;
type Result = { language: string; release: string; detail: string };

// One dialog belongs to one video. Never apply a late result to a new
// episode, even when the new player has also opened subtitle search.
export class SubtitleSearch {
  query = '';
  language = '';
  preferred = '';
  picking = false;
  status = '';
  results: Result[] = [];
  private token = '';
  private pending?: AbortController;
  private languages: string[];
  private saving = false;

  constructor(
    readonly host: Link,
    readonly item: Message,
    readonly playing: boolean,
    private draw: (id?: string) => void,
    readonly close: () => void,
    private saved: (response: Message) => void
  ) {
    this.languages = ['', ...(host.subtitleLanguages || [])];
  }

  cancel() {
    this.pending?.abort();
    this.host.send({ type: 'tv-subtitle-cancel' });
  }

  async search(language = this.language) {
    if (this.saving) return;
    this.picking = false;
    this.language = language;
    this.results = [];
    this.status = 'Searching OpenSubtitles…';
    this.pending?.abort();
    const { signal } = (this.pending = new AbortController());
    const query = this.query.trim();
    this.draw('sub-search');
    try {
      const response = await this.host.ask('tv-subtitle-search', { id: this.item.id, query, language }, signal);
      if (signal.aborted) return;
      if (!query && !this.query.trim()) this.query = response.query;
      if (!language) this.preferred = response.languages.map(languageName).join(', ');
      this.token = response.search;
      this.results = response.results;
      this.status = this.results.length ? '' : 'No subtitles found. Try another title or language.';
    } catch (e) {
      if (signal.aborted) return;
      this.status = (e as Error).message;
    }
    const select =
      !this.picking && this.results.length && document.activeElement?.matches('[data-focus="sub-search"]');
    this.draw(select ? 'sub-result0' : undefined);
  }

  async download(index: number) {
    if (this.saving || !this.results[index]) return;
    this.saving = true;
    this.pending?.abort();
    const { signal } = (this.pending = new AbortController());
    this.status = 'Downloading subtitles…';
    this.results = [];
    this.draw('sub-back');
    try {
      const response = await this.host.ask(
        'tv-subtitle-download',
        { id: this.item.id, search: this.token, index },
        signal
      );
      if (!signal.aborted) this.saved(response);
    } catch (e) {
      if (signal.aborted) return;
      this.saving = false;
      this.status = (e as Error).message;
      this.draw('sub-search');
    }
  }

  chooseLanguage() {
    if (this.saving) return;
    this.picking = !this.picking;
    this.draw(this.picking ? 'sub-lang' + this.languages.indexOf(this.language) : 'sub-language');
  }

  navigate(key: string, current: HTMLElement) {
    const id = current.dataset.focus;
    const down = key === 'Down';
    if (this.picking) {
      if (id === 'sub-back') {
        if (down) focus('sub-lang' + this.languages.indexOf(this.language));
        return;
      }
      const i = Number(current.dataset.index);
      const columns = 4;
      if (key === 'Up' && i < columns) return focus('sub-back');
      if ((key === 'Left' && i % columns === 0) || (key === 'Right' && i % columns === columns - 1)) return;
      if (down && Math.floor(i / columns) === Math.floor((this.languages.length - 1) / columns)) return;
      const next = i + (down ? columns : key === 'Up' ? -columns : key === 'Left' ? -1 : 1);
      if (next < this.languages.length || down) focus('sub-lang' + Math.min(next, this.languages.length - 1));
      return;
    }
    if (this.saving) return;
    if (id === 'sub-back') {
      if (down) focus('sub-search');
    } else if (current.dataset.index != null) {
      const next = Number(current.dataset.index) + (down ? 1 : -1);
      if (down || key === 'Up') {
        if (next < 0) focus('sub-language');
        else if (next < this.results.length) focus('sub-result' + next);
      }
    } else if (key === 'Up') focus('sub-back');
    else if (down) {
      if (id === 'sub-query') focus('sub-language');
      else if (this.results.length) focus('sub-result0');
    } else if (key === 'Left') focus(id === 'sub-search' ? 'sub-language' : 'sub-query');
    else if (key === 'Right' && id !== 'sub-search') focus(id === 'sub-query' ? 'sub-language' : 'sub-search');
  }

  render() {
    return (
      <div
        class="veil subtitle-veil"
        onMouseDown={(e) => {
          if (!(e.target as Element).closest('button,input')) e.preventDefault();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) this.close();
        }}
      >
        <div
          class="confirm subtitle-finder"
          data-modal
          role="dialog"
          aria-modal="true"
          aria-labelledby="finder-title"
        >
          <div class="tray-top">
            <Icon name="subtitle" />
            <h2 id="finder-title">{this.picking ? 'Subtitle language' : 'Download subtitles'}</h2>
            <span>OpenSubtitles.com</span>
            <button class="round" data-focus="sub-back" aria-label="Back" onClick={this.close}>
              <Icon name="close" />
            </button>
          </div>
          {this.picking ? (
            <div class="language-grid" key="languages">
              {this.languages.map((code, i) => (
                <button
                  data-index={i}
                  data-focus={'sub-lang' + i}
                  aria-pressed={this.language === code}
                  onClick={() => void this.search(code)}
                >
                  <span>{code ? languageName(code) : 'PC preferences'}</span>
                </button>
              ))}
            </div>
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void this.search();
                }}
              >
                <input
                  data-focus="sub-query"
                  name="subtitle-query"
                  aria-label="Title"
                  maxLength={160}
                  placeholder={this.item.title}
                  value={this.query}
                  disabled={this.saving}
                  onInput={(e) => {
                    this.query = e.currentTarget.value;
                  }}
                />
                <button
                  type="button"
                  data-focus="sub-language"
                  disabled={this.saving}
                  onClick={() => this.chooseLanguage()}
                >
                  <span>{this.language ? languageName(this.language) : this.preferred || 'PC preferences'}</span>
                  <Icon name="down" />
                </button>
                <button type="submit" data-focus="sub-search" disabled={this.saving}>
                  <Icon name="Search" /> Search
                </button>
              </form>
              {this.status ? (
                <p role="status">{this.status}</p>
              ) : (
                <div class="options">
                  {this.results.map(({ language, release, detail }, i) => (
                    <button data-index={i} data-focus={'sub-result' + i} onClick={() => void this.download(i)}>
                      <span>
                        <strong>
                          {languageName(language)}
                          {language.includes('-') ? ' (' + language.split('-')[1] + ')' : ''}
                        </strong>
                        {release}
                        <small>{detail}</small>
                      </span>
                      <Icon name="download" />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    );
  }
}
