import { allKept, keep, throwOut } from '../store';

/** A song: one that came with the game (`url`), or one the player added (`file`). */
export interface Song { id: string; name: string; url?: string; file?: Blob }
const KIND = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i;
/** "01 - Some_Song.mp3" as a person would write it. */
export const titleOf = (file: string) => file.split('/').pop()!.replace(KIND, '').replace(/_/g, ' ').replace(/^(\d{1,3}\s*[-.)]|0\d)\s*/, '').trim() || 'Untitled';
export const isSong = (f: { name: string; type: string }) => f.type.startsWith('audio/') || KIND.test(f.name);

/** Everything dropped into the project's `music` folder. */
const BUNDLED: Song[] = Object.entries(import.meta.glob('../../music/*.{mp3,m4a,aac,ogg,oga,opus,wav,flac,MP3,M4A,WAV,FLAC}', { query: '?url', import: 'default', eager: true }) as Record<string, string>).map(([path, url]) => ({ id: `game:${path}`, name: titleOf(path), url }));

/** The player's own soundtrack. Songs they add are kept in this browser and never leave it. */
export class Music {
  songs: Song[] = [...BUNDLED];
  on = true; shuffle = false; volume = 0.6;
  /** Which song is up, and whether you can hear it. */
  now?: Song;
  get playing() { return !!this.el && !this.el.paused; }
  /** The list, the song or the sound changed. */
  changed: () => void = () => {};
  /** A new song came on. */
  started: (s: Song) => void = () => {};
  private el?: HTMLAudioElement; private src = ''; private past: string[] = []; private silent = false; private bad = 0;

  constructor() {
    const s = globalThis.localStorage; if (!s) return; this.on = s.getItem('music') !== '0'; this.shuffle = s.getItem('music-shuffle') === '1'; const v = Number(s.getItem('music-volume') ?? 0.6); if (v >= 0 && v <= 1) this.volume = v;
  }
  async load() { try { const own = await allKept<Song>('music'); this.songs = [...BUNDLED, ...own.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))]; this.changed(); } catch { /* no storage, as in some private windows: the game's own songs still play */ } }
  /** Add files. Returns how many were songs, and whether they'll still be here next time. */
  async add(files: Iterable<File>) {
    let n = 0, kept = true; const t = Date.now();
    for (const f of files) if (isSong(f)) {
      const s: Song = { id: `own:${t}-${n++}`, name: titleOf(f.name), file: f }; this.songs.push(s);
      try { await keep('music', s.id, s); } catch { kept = false; }
    }
    if (n) this.changed(); return { n, kept };
  }
  async remove(s: Song) { this.songs = this.songs.filter((q) => q !== s); if (this.now === s) { const was = this.playing; this.stop(); if (was) this.next(); } this.changed(); if (s.file) await throwOut('music', s.id).catch(() => {}); }

  /** Start if there's something to play and it isn't playing. Has to follow a click or a key the first time. */
  begin() { if (this.on && !this.playing && this.songs.length) { if (this.now) this.go(); else this.next(); } }
  play(s: Song) {
    this.on = true; this.save(); if (this.now === s && this.el) { this.go(); return; }
    if (this.now) this.past.push(this.now.id); this.now = s;
    const el = (this.el ??= this.make()); if (this.src) URL.revokeObjectURL(this.src); this.src = s.file ? URL.createObjectURL(s.file) : ''; el.src = this.src || s.url!; this.level(); this.go(); this.started(s); this.changed();
  }
  next() {
    const L = this.songs; if (!L.length) return; const i = L.findIndex((s) => s === this.now); let k = (i + 1) % L.length;
    if (this.shuffle && L.length > 1) { const fresh = L.map((_, j) => j).filter((j) => j !== i && !this.past.slice(-Math.floor(L.length / 2)).includes(L[j].id)); k = fresh.length ? fresh[Math.floor(Math.random() * fresh.length)] : k; }
    if (L[k] === this.now && this.el) { this.el.currentTime = 0; this.go(); } else this.play(L[k]);
  }
  pause() { this.on = false; this.save(); this.el?.pause(); this.changed(); }
  toggle() { if (this.playing) this.pause(); else { this.on = true; this.save(); this.begin(); } }
  setVolume(v: number) { this.volume = v; this.save(); this.level(); }
  setShuffle(on: boolean) { this.shuffle = on; this.save(); }
  /** The game's sound was turned off or on: music goes with it. */
  mute(on: boolean) { this.silent = on; this.level(); }

  private make() {
    const el = new Audio(); el.preload = 'auto';
    el.onended = () => { this.bad = 0; this.next(); }; el.onplaying = () => { this.bad = 0; this.changed(); }; el.onpause = () => this.changed();
    el.onerror = () => { if (el.getAttribute('src') && ++this.bad < this.songs.length) this.next(); else this.changed(); }; // a file this browser can't play: skip it
    return el;
  }
  /** Quieter at the bottom of the slider than a straight line would be, as ears expect. */
  private level() { if (this.el) { this.el.volume = this.volume ** 1.6; this.el.muted = this.silent; } }
  private go() { void this.el?.play().catch(() => {}); }
  private stop() { this.el?.pause(); this.el?.removeAttribute('src'); this.now = undefined; }
  private save() { const s = globalThis.localStorage; s?.setItem('music', `${+this.on}`); s?.setItem('music-shuffle', `${+this.shuffle}`); s?.setItem('music-volume', `${this.volume}`); }
}

/** The song list in Settings, Sound. Returns a function that shows it again. */
export function musicPanel(el: HTMLElement, m: Music, say: (s: string) => void) {
  el.innerHTML = `<h3>Your music</h3><div class="sliders"><label for="pref-music">Music volume</label><input id="pref-music" type="range" min="0" max="1" step="0.05" aria-describedby="note-music"><output for="pref-music"></output><p id="note-music">Just the songs. The engine and everything else stay as they are.</p></div>
    <div class="chips"><button type="button" class="primary" data-m="add">Add songs</button><button type="button" data-m="play"></button><button type="button" data-m="next">Next song</button><button type="button" data-m="shuffle" aria-pressed="false">Shuffle</button></div>
    <input type="file" accept="audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.flac" multiple hidden aria-label="Choose songs"><p class="empty">No songs yet. Add some from your computer, or drop them anywhere on the game. They stay in this browser.</p><div class="list songs"></div>`;
  const $ = <T extends HTMLElement>(q: string) => el.querySelector<T>(q)!, vol = $<HTMLInputElement>('#pref-music'), pick = $<HTMLInputElement>('input[type=file]');
  const add = async (files: Iterable<File>) => {
    const { n, kept } = await m.add(files); if (!n) return say("Those aren't songs this can play"); m.begin();
    say(!kept ? `Added ${n === 1 ? 'the song' : `${n} songs`}, but there's no room to keep ${n === 1 ? 'it' : 'them'} for next time` : n === 1 ? 'Song added' : `${n} songs added`);
  };
  vol.oninput = () => { m.setVolume(+vol.value); show(); };
  $('[data-m=add]').onclick = () => pick.click(); pick.onchange = () => { void add([...(pick.files ?? [])]); pick.value = ''; };
  $('[data-m=play]').onclick = () => m.toggle(); $('[data-m=next]').onclick = () => { m.on = true; m.next(); }; $('[data-m=shuffle]').onclick = () => { m.setShuffle(!m.shuffle); show(); };
  addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  addEventListener('drop', (e) => { const f = [...(e.dataTransfer?.files ?? [])]; if (f.length) { e.preventDefault(); void add(f); } });
  const show = () => {
    vol.value = `${m.volume}`; const text = m.volume ? `${Math.round(m.volume * 100)}%` : 'Off'; vol.setAttribute('aria-valuetext', text); $('output').textContent = text;
    const any = m.songs.length > 0; $('.empty').hidden = any; for (const k of ['play', 'next', 'shuffle']) $(`[data-m=${k}]`).hidden = !any;
    $('[data-m=play]').textContent = m.playing ? 'Pause' : 'Play'; $('[data-m=shuffle]').classList.toggle('on', m.shuffle); $('[data-m=shuffle]').setAttribute('aria-pressed', `${m.shuffle}`);
    const all = () => [...el.querySelectorAll<HTMLElement>('.songs button')], at = all().indexOf(document.activeElement as HTMLElement); // keep a controller's place in the list
    $('.songs').replaceChildren(...m.songs.map((s) => {
      const row = document.createElement('div'), b = document.createElement('button'), n = document.createElement('b'); b.type = 'button'; n.textContent = s.name; b.append(n); b.classList.toggle('on', s === m.now); if (s === m.now) b.setAttribute('aria-current', 'true'); b.onclick = () => m.play(s); row.append(b);
      if (s.file) { const x = document.createElement('button'); x.type = 'button'; x.className = 'out'; x.textContent = 'Remove'; x.setAttribute('aria-label', `Remove ${s.name}`); x.onclick = () => void m.remove(s); row.append(x); }
      return row;
    }));
    if (at >= 0) all()[Math.min(at, all().length - 1)]?.focus({ preventScroll: true });
  };
  m.changed = show; show(); return show;
}
