import { ctx, Channel, outLatency } from './engine.js';
import { YouTubeSource } from './youtube.js';
import { fitTaps } from './analyze.js';
import { meta } from './store.js';

const worker = new Worker(new URL('./analyze-worker.js', import.meta.url), { type: 'module' });
const jobs = new Map(); let job = 0;
worker.onmessage = ({ data }) => { jobs.get(data.id)?.(data); jobs.delete(data.id); };
export const runJob = (m) => new Promise((ok) => { jobs.set(++job, ok); worker.postMessage({ id: job, ...m }, [m.x.buffer]); });
// ตัวแยกเสียงร้องหนักและต้องโหลดโมเดล จึงเปิดเมื่อผู้ใช้กดครั้งแรกเท่านั้น
let splitter; const splits = new Map();
function split(m, on) {
  splitter ??= Object.assign(new Worker(new URL('./stems-worker.js', import.meta.url), { type: 'module' }), { onmessage: ({ data }) => splits.get(data.id)?.(data) });
  splits.set(++job, on); splitter.postMessage({ id: job, ...m }, [m.l.buffer, m.r.buffer]);
}
const decode = async (track) => (track.render ? (track.buffer ??= await track.render()) : ctx.decodeAudioData(await track.file.arrayBuffer()));
const workletReady = ctx.audioWorklet.addModule(new URL('./deck-processor.js', import.meta.url));

class FileSource {
  kind = 'file';
  constructor(out, on) { this.out = out; this.on = on; this.st = { p: 0, r: 0, t: 0 }; this.playing = false; this.n = 0; }
  async load(track) {
    await workletReady;
    if (!this.node) {
      this.node = new AudioWorkletNode(ctx, 'deck', { numberOfInputs: 0, outputChannelCount: [2] });
      this.node.connect(this.out);
      this.node.port.onmessage = ({ data }) => {
        if (data.n !== this.n) return; // รายงานเก่าก่อนคำสั่งล่าสุด
        if (data.ended) { this.playing = false; this.on.ended(); return; }
        const was = this.playing; this.st = data; this.playing = data.on; if (was !== data.on) this.on.change();
      };
    }
    const buf = await decode(track);
    const ch = [...Array(Math.min(2, buf.numberOfChannels)).keys()].map((c) => buf.getChannelData(c).slice());
    let info = null;
    if (!track.peaks) {
      const mono = ch[0].slice(); if (ch[1]) for (let i = 0; i < mono.length; i++) mono[i] = (mono[i] + ch[1][i]) / 2;
      info = runJob({ x: mono, sr: buf.sampleRate });
    }
    this.duration = buf.duration; this.st = { p: 0, r: 0, t: ctx.currentTime }; this.playing = false;
    this.send({ t: 'load', ch }, ch.map((c) => c.buffer)); this.setKeyLock(this.keyLock);
    return info;
  }
  send(m, transfer = []) { this.node?.port.postMessage({ ...m, n: ++this.n }, transfer); }
  unload() { this.play(false); }
  raw() { const s = this.st; return Math.max(0, s.p + s.r * Math.min(0.1, Math.max(0, ctx.currentTime - s.t))); }
  pos() { return Math.max(0, this.raw() - (this.playing ? this.st.r * outLatency() : 0)); }
  play(on) { if (on) ctx.resume(); this.playing = on; this.send({ t: 'play', on }); }
  seek(p) { this.st = { ...this.st, p, t: ctx.currentTime }; this.send({ t: 'seek', pos: p }); }
  shift(d) { this.st.p += d; this.send({ t: 'shift', d }); }
  setRate(v) { if (Math.abs(v - (this.rate ?? 0)) > 1e-6) { this.rate = v; this.send({ t: 'tempo', v }); } }
  setKeyLock(on) { this.keyLock = on; this.send({ t: 'keyLock', on }); }
  setVolume() {}
  tick() {}
}

export class Deck extends EventTarget {
  constructor(id, videoHost) {
    super();
    this.id = id; this.channel = new Channel(); this.track = null; this.src = null; this.status = 'empty';
    this.cues = Array(8).fill(null); this.cue = 0; this.loop = { on: false, in: 0, out: 0, beats: 0 };
    this.tempo = 1; this.range = 0.08; this.bpm = 0; this.offset = 0; this.synced = false; this.phase = 0; this.quantize = true;
    this.trim = 1; this.level = 1; this.xf = 1; this.fx = { name: 'echo', wet: 0.5, beats: 0.5, on: false }; this.fade = 1; this.taps = []; this.start = 0;
    this.lock = 1; // ซิงก์ให้ตรงทุกกี่บีต: 1 = ตรงบีต, 4 = ตรงต้นห้อง (ใช้ตอนมิกซ์อัตโนมัติ)
    const on = {
      change: () => this.emit(), ended: () => { this.emit(); this.dispatchEvent(new Event('ended')); },
      ready: (d) => { Object.assign(this.track, { title: d.title || this.track.title, author: d.author || this.track.author, dur: d.dur }); this.toStart(); },
      error: (msg) => { this.fail(msg); },
    };
    this.yt = new YouTubeSource(videoHost, on); this.file = new FileSource(this.channel.trim, on);
  }
  emit() { this.dispatchEvent(new Event('change')); }
  fail(msg) { this.status = 'error'; this.error = msg; if (this.track) this.track.error = msg; this.emit(); this.dispatchEvent(new Event('fail')); }
  get playing() { return !!this.src?.playing; }
  get kind() { return this.src?.kind; }
  get beat() { return this.bpm ? 60 / this.bpm : 0; }
  get duration() { return this.src?.duration || this.track?.dur || 0; }
  pos() { return this.src?.pos() ?? 0; }
  raw() { return this.src?.raw() ?? 0; }
  beatAt(p = this.pos()) { return this.bpm ? (p - this.offset) / this.beat : 0; }

  async load(track) {
    const token = (this.token = {});
    this.src?.unload();
    Object.assign(this, { track, status: 'loading', error: '', cue: 0, taps: [], synced: false, phase: 0, tempo: 1, fade: 1, hint: '', heard: 0, stems: null, part: 'all' });
    this.loop = { on: false, in: 0, out: 0, beats: 0 }; this.slip = null; this.fx.on = false; this.applyFx();
    const m = meta.get(track.key); this.bpm = m.bpm ?? 0; this.offset = m.offset ?? 0; this.cues = m.cues ?? Array(8).fill(null); this.start = m.start ?? 0; this.lock = 1; this.channel.setBass(1);
    this.src = track.id ? this.yt : this.file; delete track.error; this.emit();
    try {
      if (track.id) { await this.yt.load(track.id); this.yt.setRate(1); return; }
      const pending = await this.file.load(track); if (this.token !== token) return;
      this.file.rate = null; this.file.setRate(1); track.dur = this.file.duration;
      this.toStart();
      const info = await pending; if (!info) return;
      track.peaks = info.peaks; if (info.key) meta.set(track.key, { key: info.key });
      if (info.tempo && !meta.get(track.key).bpm) {
        const { bpm, offset, down } = info.tempo, grid = { bpm, offset: offset + (down ?? 0) * 60 / bpm }; meta.set(track.key, grid);
        if (this.token === token) Object.assign(this, grid);
      }
      if (this.token === token) this.emit();
    } catch (e) {
      if (this.token === token) this.fail(track.id ? e.message : 'เปิดไฟล์นี้ไม่ได้ ลองไฟล์ MP3, WAV, M4A หรือ OGG');
    }
  }
  play(on = !this.playing) {
    if (!this.src || this.status === 'error') return;
    this.fade = 1; this.braking = null; this.yt.braking = false; this.aligned = 0; this.src.play(on); this.emit();
  }
  // โหลดเสร็จ: ไปรอที่จุดเริ่มที่ผู้ใช้ตั้งไว้ (ถ้ามี)
  toStart() { this.status = 'ready'; if (this.start) { this.cue = this.start; this.seek(this.start); } this.emit(); this.dispatchEvent(new Event('ready')); }
  setStart() {
    if (!this.src) return; const p = this.pos(), bar = 4 * this.beat;
    this.start = this.start ? 0 : bar && this.quantize ? Math.max(0, this.offset + Math.round((p - this.offset) / bar) * bar) : p;
    meta.set(this.track.key, { start: this.start }); this.emit();
  }
  seek(t) { if (this.src) this.src.seek(Math.max(0, Math.min(t, this.duration - 0.05))); }
  // กระโดดแบบไม่หลุดจังหวะ: ปัดระยะทางให้เป็นจำนวนบีตเต็ม
  leap(t) {
    if (this.playing && this.quantize && this.bpm) { const p = this.src.raw(), d = t - p; t = p + Math.round(d / this.beat) * this.beat; if (t < 0) t += this.beat; }
    this.seek(t);
  }
  snap(t) { return this.quantize && this.bpm ? Math.max(0, this.offset + Math.round((t - this.offset) / this.beat) * this.beat) : t; }
  cueDown() {
    if (!this.src) return;
    if (this.playing) { this.src.play(false); this.seek(this.cue); this.emit(); return; }
    if (Math.abs(this.pos() - this.cue) > 0.03) { this.cue = this.snap(this.pos()); this.seek(this.cue); this.emit(); return; }
    this.preview = true; this.src.play(true); this.emit();
  }
  cueUp() { if (!this.preview) return; this.preview = false; this.src.play(false); this.seek(this.cue); this.emit(); }
  hot(i, del) {
    if (!this.src) return;
    if (del) this.cues[i] = null; else if (this.cues[i] == null) this.cues[i] = this.snap(this.pos()); else { this.leap(this.cues[i]); return; }
    this.save(); this.emit();
  }
  jump(beats) { this.seek(this.src?.raw() + beats * (this.beat || 0.5)); }
  setLoop(beats) {
    if (!this.src || !this.bpm) return false;
    const L = this.loop;
    if (L.on && L.beats === beats) L.on = false;
    else {
      const start = L.on ? L.in : (() => { const g = Math.min(beats, 1) * this.beat; return this.offset + Math.floor((this.src.raw() - this.offset) / g + 0.02) * g; })();
      this.loop = { on: true, in: Math.max(0, start), out: Math.max(0, start) + beats * this.beat, beats };
    }
    this.pushLoop(); this.emit(); return true;
  }
  // รัวลูปสั้น ปล่อยแล้วไปต่อตรงที่เพลงควรจะอยู่ถ้าไม่ได้รัว
  roll(beats) {
    if (!this.src || !this.bpm) return false;
    this.slip = { p: this.src.raw(), t: this.playing && performance.now() }; this.loop.on = false; return this.setLoop(beats);
  }
  // แยกเสียงร้องกับดนตรี (ไฟล์เท่านั้น) stems: null = ยังไม่แยก, ข้อความ = กำลังทำ, true = พร้อม
  async separate() {
    const { track, token } = this; if (this.kind !== 'file' || this.stems || !track) return; const say = (s) => { this.stems = s; this.emit(); }; say('กำลังเตรียม…');
    const buf = await decode(track), l = buf.getChannelData(0).slice(), r = buf.numberOfChannels > 1 ? buf.getChannelData(1).slice() : l.slice();
    split({ l, r, sr: buf.sampleRate }, (m) => {
      if (this.token !== token) return; // เปลี่ยนเพลงไปแล้ว
      if (m.mb) say(`กำลังโหลดตัวแยกเสียง ${Math.round(m.mb)}/54 MB`); else if (m.p) say(`กำลังแยก ${Math.round(m.p * 100)}%`);
      else if (m.error) { say(null); this.dispatchEvent(new CustomEvent('splitfail', { detail: m.error })); } else { this.file.send({ t: 'voice', ch: m.ch }, m.ch.map((c) => c.buffer)); say(true); }
    });
  }
  setPart(k) { this.part = k; const [mix, sing] = { all: [1, 0], music: [1, -1], voice: [0, 1] }[k]; this.file.send({ t: 'part', mix, sing }); this.emit(); }
  // SLICER: ท่อนละ 8 บีตหั่นเป็น 8 ชิ้น กดค้างชิ้นไหนชิ้นนั้นเล่นวน (ยังตรงจังหวะ) ปล่อยแล้วเพลงเดินต่อเหมือนไม่เคยหยุด
  slice(i) {
    if (this.kind !== 'file' || !this.bpm) return false;
    const s = (this.slip ??= { p: this.src.raw(), t: this.playing && performance.now() }), b = this.beatAt(s.p + (s.t ? (performance.now() - s.t) / 1000 * this.tempo : 0));
    const at = Math.max(0, this.offset + (Math.floor(b / 8) * 8 + i) * this.beat); this.loop = { on: true, in: at, out: at + this.beat, beats: 1 };
    this.seek(at + (b - Math.floor(b)) * this.beat); this.pushLoop(); this.emit(); return true;
  }
  rollOff() {
    const s = this.slip; if (!s) return; this.slip = null; this.loop.on = false; this.pushLoop();
    if (s.t && this.playing) this.seek(s.p + (performance.now() - s.t) / 1000 * this.tempo); this.emit();
  }
  pushLoop() {
    this.file.send({ t: 'loop', on: this.loop.on, in: this.loop.in, out: this.loop.out });
    if (this.loop.on && this.playing && this.src.raw() > this.loop.out) this.seek(this.loop.in + ((this.src.raw() - this.loop.in) % (this.loop.out - this.loop.in)));
  }
  setTempo(v) { this.tempo = v; }
  tap() {
    if (!this.playing) return false;
    const p = this.pos(); if (this.taps.length && p <= this.taps.at(-1)) this.taps = [];
    this.taps.push(p);
    const f = fitTaps(this.taps); if (f) this.setGrid(f.bpm, f.offset);
    this.emit(); return true;
  }
  setGrid(bpm, offset = this.offset) { this.bpm = bpm; this.offset = bpm ? offset : 0; this.phase = 0; this.save(); this.applyFx(); this.emit(); }
  save() { if (this.track) meta.set(this.track.key, { bpm: this.bpm, offset: this.offset, cues: this.cues }); }
  nudge(dir) { if (this.synced && this.beat) this.phase += dir * 0.01 / this.beat; else this.src?.shift(dir * 0.01); }

  bass(k) { this.channel.setBass(k); }
  brake() { if (!this.playing) return; if (this.kind === 'file') this.file.send({ t: 'brake' }); else { this.braking = { t: performance.now(), rate: this.tempo }; this.yt.braking = true; } }
  spin() { if (this.playing && this.kind === 'file') this.file.send({ t: 'spin' }); }
  applyFx() {
    const { name, wet, beats, on } = this.fx, sec = beats * (this.beat || 0.5);
    const file = this.src?.kind === 'file';
    this.channel.setFx(on && name !== 'gate' ? name : '', wet, sec / this.tempo);
    this.file.send({ t: 'gate', v: { on: on && name === 'gate' && file, period: sec, offset: this.offset, depth: wet } });
  }
  tick() {
    const s = this.src; if (!s) return;
    if (this.loop.on && this.kind === 'yt' && this.playing) { const p = s.pos(); if (p >= this.loop.out && p < this.loop.out + 0.5) s.seek(this.loop.in + (p - this.loop.out)); }
    if (this.braking) {
      const k = (performance.now() - this.braking.t) / 900; this.fade = Math.max(0, 1 - k); s.send(this.braking.rate * (1 - k * 0.8));
      if (k >= 1) { this.braking = null; s.play(false); setTimeout(() => { s.braking = false; this.fade = 1; }, 300); }
    }
    s.tick(); if (this.fx.on && this.fx.name === 'sweep') this.channel.sweep(this.beatAt() / this.fx.beats / 2);
    let v = this.trim * this.level * this.xf;
    this.channel.setLevel(this.level * this.xf); this.channel.setTrim(this.trim);
    if (this.kind === 'yt') {
      if (this.fx.on && this.fx.name === 'gate' && this.playing) { const x = this.beatAt() / this.fx.beats; if (x - Math.floor(x) >= 0.5) v *= 1 - this.fx.wet; }
      s.setVolume(Math.min(1, v * this.fade * this.masterVol));
    }
  }
}

// ล็อก s ให้ตรงบีตของ m เรียกทุก tick
export function syncTo(s, m) {
  if (!s.synced || !s.bpm || !m?.bpm) return;
  const target = m.bpm * m.tempo;
  const mult = [0.5, 1, 2].reduce((a, b) => (Math.abs(Math.log(target * b / s.bpm)) < Math.abs(Math.log(target * a / s.bpm)) ? b : a));
  const tempo = target * mult / s.bpm;
  if (Math.abs(tempo - s.tempo) > 1e-5) { s.tempo = tempo; s.applyFx(); }
  let rate = tempo; s.drift = null;
  if (m.playing && s.playing && !s.scratching) {
    s.aligned ||= performance.now();
    let e = m.beatAt() * mult - s.beatAt() + s.phase; e -= Math.round(e / s.lock) * s.lock; const sec = e * s.beat; s.drift = sec;
    if (performance.now() - s.aligned > (s.kind === 'yt' ? 500 : 60)) {
      if (s.kind === 'file') { if (Math.abs(sec) > 0.06) s.src.seek(s.src.raw() + sec); else if (Math.abs(sec) > 0.002) rate *= 1 + Math.max(-0.02, Math.min(0.02, sec * 1.5)); }
      else if (Math.abs(sec) > 0.18) { s.src.seek(s.pos() + sec); s.aligned = performance.now(); } else if (Math.abs(sec) > 0.002) s.src.shift(sec);
    }
  }
  s.src.setRate(rate);
}
