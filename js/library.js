import { parseYouTube, videoInfo, playlistIds, searchYouTube } from './youtube.js';
import { demos } from './sampler.js';
import { load, save, YT } from './store.js';

const STARTER = [
  ['TW9d8vYrVFQ', 'Elektronomia - Sky High', 'NoCopyrightSounds'], ['3nQNiWdeH2Q', 'Janji - Heroes Tonight (feat. Johnning)', 'NoCopyrightSounds'],
  ['K4DyBUG242c', 'Cartoon, Jéja - On & On (feat. Daniel Levi)', 'NoCopyrightSounds'], ['J2X5mJ3HDYE', 'DEAF KEV - Invincible', 'NoCopyrightSounds'],
  ['p7ZsBPK656s', 'Disfigure - Blank', 'NoCopyrightSounds'], ['jK2aIUmmdP4', 'Different Heaven & EH!DE - My Heart', 'NoCopyrightSounds'],
].map(([id, title, author]) => ({ id, title, author }));

const yt = (t) => ({ ...t, key: `yt:${t.id}`, thumb: `https://i.ytimg.com/vi/${t.id}/mqdefault.jpg` });

export class Library extends EventTarget {
  tracks = [...demos, ...(YT ? load('crate', STARTER).map(yt) : [])];
  results = null;
  get apiKey() { return load('apiKey', ''); }
  set apiKey(v) { save('apiKey', v.trim()); }
  // รวมหลายการเปลี่ยนแปลงเป็นครั้งเดียว (เพลย์ลิสต์ทยอยได้ชื่อทีละเพลง)
  changed() { this.timer ??= setTimeout(() => { this.timer = null; this.flush(); }, 80); }
  flush() { save('crate', this.tracks.filter((t) => t.id).map(({ id, title, author, dur }) => ({ id, title, author, dur }))); this.dispatchEvent(new Event('change')); }
  find(key) { return this.tracks.find((t) => t.key === key) ?? this.results?.find((t) => t.key === key); }
  add(list) {
    const fresh = list.filter((t) => !this.tracks.some((x) => x.key === t.key));
    if (fresh.length) { this.tracks.unshift(...fresh); this.changed(); }
    return list.map((t) => this.find(t.key));
  }
  clear() { this.tracks = [...demos]; this.changed(); }
  remove(key) { this.tracks = this.tracks.filter((t) => t.key !== key); this.changed(); }
  move(key, before) {
    const t = this.find(key); if (key === before || !this.tracks.includes(t)) return;
    this.tracks = this.tracks.filter((x) => x !== t); const i = this.tracks.findIndex((x) => x.key === before);
    this.tracks.splice(i < 0 ? this.tracks.length : i, 0, t); this.changed();
  }
  addFiles(files) {
    return this.add([...files].filter((f) => /^(audio|video)\//.test(f.type) || /\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(f.name))
      .map((file) => ({ key: `f:${file.name}:${file.size}`, title: file.name.replace(/\.[^.]+$/, ''), author: 'ไฟล์ในเครื่อง', file })));
  }
  // ลิงก์คลิปหรือเพลย์ลิสต์ -> เพลงในคลัง
  async addLink(text) {
    const p = parseYouTube(text); if (!p) return null;
    const have = p.video && this.find(`yt:${p.video}`); if (have && this.tracks.includes(have)) return Object.assign([have], { had: true });
    if (p.video) { const info = await videoInfo(p.video); return this.add([yt({ id: p.video, ...info })]); }
    const added = this.add((await playlistIds(p.list)).map((id) => yt({ id, title: 'กำลังดึงชื่อเพลง…', author: '' })));
    const todo = added.filter((t) => t.title.startsWith('กำลังดึง'));
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let t; (t = todo.shift());) { try { Object.assign(t, await videoInfo(t.id)); } catch (e) { t.title = `คลิป ${t.id}`; t.error = e.message; } this.changed(); }
    }));
    return added;
  }
  async search(q) { this.results = (await searchYouTube(q, this.apiKey)).map(yt); this.dispatchEvent(new Event('change')); }
  next(after, busy) {
    const n = this.tracks.length, from = this.tracks.findIndex((t) => t.key === after);
    for (let i = 1; i <= n; i++) { const t = this.tracks[(from + i) % n]; if (!t.error && !busy.includes(t.key)) return t; }
    return null;
  }
}
