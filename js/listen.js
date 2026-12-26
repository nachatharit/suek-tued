// ฟังเสียงแท็บตัวเอง (หลังผู้ใช้กดอนุญาต) เพื่อหา BPM และตำแหน่งบีตของเด็ค YouTube
// เสียงใช้คำนวณในเครื่องแล้วทิ้ง ไม่บันทึกและไม่ส่งออกไปไหน
import { ctx, limiter, gain, outLatency } from './engine.js';
import { runJob } from './deck.js';
import { chirp } from './analyze.js';
import { meta } from './store.js';

const FIRST = 9, EVERY = 3, KEEP = 60; // วินาที: ฟังก่อนเดาครั้งแรก / เดาซ้ำทุก / ฟังนานสุดเพื่อเก็บรายละเอียด
const audible = (d) => d.playing && d.trim * d.level * d.xf > 0.02;

export class Listener {
  constructor({ decks, drums, say, name }) { Object.assign(this, { decks: [decks.A, decks.B], drums, say, name }); this.rec = null; this.force = null; this.run = 0; }
  get live() { return this.track?.readyState === 'live'; }
  async open() {
    if (this.live) return true;
    let stream; const asked = performance.now();
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, preferCurrentTab: true, selfBrowserSurface: 'include' });
    } catch (e) {
      // ถูกปฏิเสธในพริบตา = เบราว์เซอร์ไม่ได้ขึ้นหน้าต่างถามเลย กดซ้ำก็ไม่ช่วย
      this.say(e.name === 'NotAllowedError' && performance.now() - asked > 400 ? 'ยังไม่ได้อนุญาตให้ฟังเสียงแท็บ กด AUTO อีกครั้ง หรือเคาะ TAP แทนได้' : `เบราว์เซอร์นี้แชร์เสียงแท็บไม่ได้ เปิด ${location.host} ใน Chrome หรือ Edge บนคอม หรือเคาะ TAP แทน`); return false;
    }
    const [audio] = stream.getAudioTracks();
    if (!audio) { stream.getTracks().forEach((t) => t.stop()); this.say('ยังไม่ได้เสียง กด AUTO ใหม่แล้วเปิดสวิตช์แชร์เสียงแท็บด้วย'); return false; }
    stream.getVideoTracks().forEach((t) => t.stop()); // ใช้แค่เสียง
    await ctx.audioWorklet.addModule(new URL('./tap-processor.js', import.meta.url));
    this.track = audio; this.src = ctx.createMediaStreamSource(new MediaStream([audio]));
    this.node = new AudioWorkletNode(ctx, 'tap', { numberOfOutputs: 1 }); this.src.connect(this.node); this.node.connect(ctx.destination); // เอาต์พุตเงียบ ต่อไว้ให้ทำงาน
    this.node.port.onmessage = ({ data }) => { const r = this.rec; if (r && data.run === r.run) { r.t0 ??= data.t; r.x.push(data.x); r.n += data.x.length; } };
    audio.onended = () => { this.close(); this.say('หยุดฟังเสียงแท็บแล้ว'); };
    return true;
  }
  close() { this.stop(); this.force = null; this.track?.stop(); this.src?.disconnect(); this.node?.disconnect(); this.track = null; for (const d of this.decks) { d.hint = ''; d.emit(); } }
  async auto(d) {
    if (this.force === d) { this.force = null; this.stop(); d.hint = ''; d.emit(); return; }
    if (!(await this.open())) return;
    this.stop(); this.force = d; d.emit();
  }
  stop() { if (this.rec) { this.rec = null; this.node?.port.postMessage({ on: false }); } }
  begin(d) {
    const at = ctx.currentTime + 0.25, b = ctx.createBufferSource(), c = chirp(ctx.sampleRate);
    b.buffer = new AudioBuffer({ length: c.length, sampleRate: ctx.sampleRate }); b.buffer.copyToChannel(c, 0); b.connect(gain(0.05)).connect(limiter); b.start(at);
    this.rec = { d, track: d.track, tempo: d.tempo, run: ++this.run, at, t0: null, x: [], n: 0, log: [], next: FIRST, tries: [], delay: null, done: null, sure: false };
    this.node.port.postMessage({ on: true, run: this.run });
  }
  blocked(d) {
    const other = this.decks.find((x) => x !== d);
    if (!d.playing) return 'กดเล่นเพลงนี้ แล้วเว็บจะฟังหา BPM ให้';
    if (audible(other)) return `เด็ค${this.name[other.id]}ดังอยู่ เลยฟังเพลงนี้แยกไม่ได้ หยุดหรือดึงเฟดเดอร์ฝั่งนั้นลงก่อน`;
    if (this.drums.on) return 'หยุดเครื่องตีกลองก่อน จะได้ฟังเฉพาะเพลงนี้';
    if (!audible(d)) return 'ดันเฟดเดอร์ฝั่งนี้ขึ้นก่อน เว็บถึงจะได้ยินเพลง';
    return '';
  }
  tick() {
    if (!this.live) return;
    if (this.force && this.force.kind !== 'yt') this.force = null;
    const r = this.rec, d = this.force ?? (r?.done && r.d.bpm === r.done ? r.d : null) ?? this.decks.find((x) => x.kind === 'yt' && x.status === 'ready' && !x.bpm);
    if (r && (r.d !== d || r.track !== d.track)) { r.d.hint = ''; this.stop(); return; }
    if (!d) return;
    const why = d.status === 'ready' ? this.blocked(d) : ' ';
    if (why || (r?.done && this.decks.some((x) => x.synced))) { d.hint = r?.done ? '' : why; this.stop(); return; }
    if (!r) { this.begin(d); d.hint = 'กำลังฟังหา BPM…'; return; }
    // เพลงกระโดดหรือเปลี่ยนความเร็วกลางคัน: เริ่มฟังใหม่
    const t = ctx.currentTime, p = d.pos(), [t1, p1] = r.log.at(-1) ?? [t, p];
    if (d.tempo !== r.tempo || Math.abs(p - p1 - d.tempo * (t - t1)) > 0.12) { this.stop(); return; }
    if (t > t1 || !r.log.length) r.log.push([t, p]);
    const secs = r.n / ctx.sampleRate;
    if (r.sure) d.hint = '';
    else if (r.done) d.hint = `ราวๆ ${r.done} BPM ฟังต่อให้แม่นขึ้น… ${Math.floor(secs)} วิ`;
    else d.hint = secs > 30 ? 'ยังจับจังหวะไม่ชัด ฟังต่ออยู่ หรือเคาะ TAP แทนได้' : `กำลังฟังหา BPM… ${Math.floor(secs)} วิ`;
    if (secs > 20 && !r.keyed) { r.keyed = true; this.key(r); }
    if (r.done && secs > KEEP) { d.hint = ''; this.key(r); this.stop(); return; }
    if (!r.busy && secs >= r.next) { r.next = secs + EVERY; r.busy = true; this.guess(r).finally(() => { r.busy = false; }); }
  }
  heard(r) { const all = new Float32Array(r.n); let o = 0; for (const b of r.x) { if (o + b.length > r.n) break; all.set(b, o); o += b.length; } return all; }
  // หาคีย์จากเสียงเดียวกัน (YouTube ไม่เปลี่ยนเสียงสูงต่ำตามความเร็ว)
  async key(r) { const { key } = await runJob({ kind: 'key', x: this.heard(r), sr: ctx.sampleRate }); if (key) { meta.set(r.track.key, { key }); r.d.emit(); } }
  async guess(r) {
    const sr = ctx.sampleRate, all = this.heard(r);
    if (r.delay === null) {
      const c = await runJob({ kind: 'delay', x: all.slice(0, sr * 1.6), sr, at: r.at - r.t0 }); if (this.rec !== r) return;
      if (c.score < 14) { this.close(); this.say('ไม่ได้ยินเสียงจากหน้านี้ กด AUTO ใหม่แล้วเลือกแชร์แท็บ "ศึกตื๊ด"'); return; }
      r.delay = c.delay;
    }
    const from = Math.max(0, r.n - KEEP * sr), x = all.slice(from), secs = x.length / sr;
    const g = await runJob({ kind: 'tempo', x, sr, rate: r.tempo, snap: Math.max(0.08, Math.min(0.4, 5 / secs)) }); if (this.rec !== r || !g.tempo) return;
    // เวลาในเสียงที่จับได้ -> ตำแหน่งในเพลง ชดเชยความหน่วงของการจับเสียง
    const base = r.log.map(([t, p]) => p - r.tempo * t).sort((a, b) => a - b)[r.log.length >> 1];
    const at = r.t0 + from / sr + g.tempo.offset - r.delay + outLatency(), beat = 60 / g.tempo.bpm, p = base + r.tempo * at;
    const mod = (x, m) => ((x % m) + m) % m, T = r.tries, down = g.tempo.down;
    // รู้บีตแรกของท่อนแล้วจำไว้ รอบหลังที่ไม่แน่ใจให้ปรับแค่เศษ ไม่ย้ายห้อง
    if (down != null) r.bar = mod(p + down * beat, 16 * beat); else if (r.bar != null) { const e = (p - r.bar) / (beat / 2); r.bar += (e - Math.round(e)) * beat / 2; }
    const offset = r.bar ?? mod(p, beat); T.push(g.tempo.exact); r.info = { ...g.tempo, offset, delay: r.delay, secs };
    // ค่าใกล้กันสองครั้ง = ใช้คร่าวๆ ได้, นิ่งสามครั้ง = ยืนยัน แล้วฟังเงียบๆ ต่อเพื่อเก็บทศนิยม (ช่วงอินโทรมักเดาเพี้ยนได้ถึง 1%)
    const spread = (n) => { const v = T.slice(-n); return v.length < n ? 1 : Math.max(...v) / Math.min(...v) - 1; };
    if (r.done ? Math.abs(g.tempo.exact / r.done - 1) > 0.012 : spread(2) > 0.004) return; // ยืนยันแล้วห้ามพลิกไปค่าอื่น
    r.done = g.tempo.bpm; if (this.force === r.d) this.force = null;
    r.d.setGrid(g.tempo.bpm, offset);
    if (!r.sure && secs >= 15 && spread(3) < 0.0012) { r.sure = true; this.say(`เด็ค${this.name[r.d.id]}: ${g.tempo.bpm} BPM กด SYNC ได้แล้ว`); }
  }
}
