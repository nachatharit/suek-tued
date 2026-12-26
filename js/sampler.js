// เสียงสังเคราะห์ล้วน: กลอง แพดเอฟเฟกต์ และเครื่องตีกลอง 16 ช่องที่เกาะบีตของเด็ค
import { ctx, master, gain, biquad, chain, outLatency } from './engine.js';

let noiseBuf;
function noise(c, t, len) {
  if (!noiseBuf) { noiseBuf = new AudioBuffer({ length: 96000, sampleRate: 48000 }); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const n = c.createBufferSource(); n.buffer = noiseBuf; n.loop = true; n.start(t, Math.random()); n.stop(t + len); return n;
}
function osc(c, type, f, t, len) { const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.start(t); o.stop(t + len); return o; }
function env(c, t, a, d, v) { const g = gain(0, c); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(v, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); return g; }

export const drum = {
  kick(c, out, t, v = 1) { const o = osc(c, 'sine', 165, t, 0.45); o.frequency.exponentialRampToValueAtTime(46, t + 0.09); chain(o, env(c, t, 0.002, 0.38, v), out); chain(noise(c, t, 0.02), biquad('highpass', 2500, 0, c), env(c, t, 0.001, 0.012, v * 0.35), out); },
  clap(c, out, t, v = 1) { for (const d of [0, 0.011, 0.023]) chain(noise(c, t + d, 0.22), biquad('bandpass', 1500, 1.1, c), env(c, t + d, 0.001, d === 0.023 ? 0.17 : 0.02, v * 0.9), out); },
  hat(c, out, t, v = 1) { chain(noise(c, t, 0.07), biquad('highpass', 8200, 0, c), env(c, t, 0.001, 0.045, v * 0.5), out); },
  open(c, out, t, v = 1) { chain(noise(c, t, 0.3), biquad('highpass', 7000, 0, c), env(c, t, 0.001, 0.22, v * 0.4), out); },
  bell(c, out, t, v = 1) { const f = biquad('bandpass', 2600, 1, c); for (const h of [562, 845]) chain(osc(c, 'square', h, t, 0.25), f); chain(f, env(c, t, 0.001, 0.16, v * 0.4), out); },
};

export const sampleBus = gain(0.75); sampleBus.connect(master);
const now = () => ctx.currentTime + 0.005;
function horn(t, len) { for (const [f, v] of [[466, 0.2], [470, 0.2], [588, 0.14], [233, 0.16]]) { const o = osc(ctx, 'sawtooth', f * 0.92, t, len + 0.1); o.frequency.exponentialRampToValueAtTime(f, t + 0.04); const g = gain(0); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.012); g.gain.setValueAtTime(v, t + len); g.gain.linearRampToValueAtTime(0, t + len + 0.06); chain(o, biquad('lowpass', 4200, 0), g, sampleBus); } }
function boom(t, out) { const o = osc(ctx, 'sine', 130, t, 2.4); o.frequency.exponentialRampToValueAtTime(27, t + 1.1); chain(o, env(ctx, t, 0.004, 2.2, 1), out); const f = biquad('lowpass', 3000, 0); f.frequency.setValueAtTime(3000, t); f.frequency.exponentialRampToValueAtTime(90, t + 1.2); chain(noise(ctx, t, 1.6), f, env(ctx, t, 0.003, 1.4, 0.5), out); }
// เสียงส่งก่อนเปลี่ยนเพลง: ลมไต่ขึ้น + รัวกลองถี่ขึ้นเรื่อยๆ แล้วลงตูมตรงบีตแรกของเพลงใหม่ คืนฟังก์ชันไว้ตัดทิ้งกลางคัน
export function lift(at, beat, beats) {
  const out = gain(0.7), end = at + beat * beats; out.connect(sampleBus);
  if (beats) {
    const f = biquad('bandpass', 400, 4), g = gain(0.0001); f.frequency.setValueAtTime(400, at); f.frequency.exponentialRampToValueAtTime(8000, end);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.45, end); g.gain.linearRampToValueAtTime(0, end + 0.02); chain(noise(ctx, at, beat * beats + 0.05), f, g, out);
    for (let b = 0; b < beats; b += beats - b > 4 ? 1 : beats - b > 2 ? 0.5 : 0.25) { const t = at + b * beat, v = 0.15 + 0.4 * b / beats; chain(noise(ctx, t, 0.14), biquad('highpass', 900, 0), env(ctx, t, 0.001, 0.1, v), out); chain(osc(ctx, 'triangle', 190 + 90 * b / beats, t, 0.1), env(ctx, t, 0.001, 0.07, v), out); }
  }
  boom(end, out);
  return () => { out.gain.setTargetAtTime(0, ctx.currentTime, 0.02); setTimeout(() => out.disconnect(), 300); };
}
export const pads = [
  { key: 'Z', name: 'แตรลม', play() { const t = now(); horn(t, 0.09); horn(t + 0.16, 0.09); horn(t + 0.32, 0.62); } },
  { key: 'X', name: 'ระฆังยก', play() { const t = now(); for (const k of [0, 0.2, 0.4]) for (const [f, v, d] of [[830, 0.3, 1.6], [1245, 0.18, 1.1], [2217, 0.16, 0.7], [3490, 0.1, 0.35]]) chain(osc(ctx, 'sine', f, t + k, d + 0.1), env(ctx, t + k, 0.001, d, v), sampleBus); } },
  { key: 'C', name: 'ไซเรน', play() { const t = now(), o = osc(ctx, 'square', 620, t, 2.4), l = osc(ctx, 'sine', 3.2, t, 2.4); chain(l, gain(330)).connect(o.frequency); const g = gain(0); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.16, t + 0.03); g.gain.setValueAtTime(0.16, t + 2); g.gain.linearRampToValueAtTime(0, t + 2.35); chain(o, biquad('lowpass', 2600, 0), g, sampleBus); } },
  { key: 'V', name: 'เลเซอร์', play() { const t = now(); for (const k of [0, 0.12, 0.24]) { const o = osc(ctx, 'sawtooth', 3600, t + k, 0.2); o.frequency.exponentialRampToValueAtTime(110, t + k + 0.16); chain(o, env(ctx, t + k, 0.002, 0.17, 0.3), sampleBus); } } },
  { key: 'B', name: 'บูม', play() { boom(now(), sampleBus); } },
  { key: 'N', name: 'ไรเซอร์', play() { const t = now(), f = biquad('bandpass', 300, 6), g = gain(0.0001); f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(9000, t + 3.6); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.7, t + 3.6); g.gain.linearRampToValueAtTime(0, t + 3.65); chain(noise(ctx, t, 3.7), f, g, sampleBus); const o = osc(ctx, 'sawtooth', 110, t, 3.7); o.frequency.exponentialRampToValueAtTime(1760, t + 3.6); chain(o, gain(0.12), g); } },
  { key: 'M', name: 'รัวกลอง', play(bpm) { const t = now(), s = 60 / (bpm || 128) / 4; for (let i = 0; i < 16; i++) { const at = t + i * s, v = 0.25 + 0.045 * i; chain(noise(ctx, at, 0.14), biquad('highpass', 900, 0), env(ctx, at, 0.001, 0.1, v), sampleBus); chain(osc(ctx, 'triangle', 195 + i * 5, at, 0.1), env(ctx, at, 0.001, 0.07, v), sampleBus); } } },
  { key: ',', name: 'คนดูเฮ', play() { const t = now(); for (let i = 0; i < 9; i++) { const f = 480 + i * 190, b = biquad('bandpass', f, 5); b.frequency.setValueAtTime(f * 0.8, t); b.frequency.linearRampToValueAtTime(f * (1.05 + Math.random() * 0.2), t + 0.5); chain(noise(ctx, t, 2.6), b, env(ctx, t + Math.random() * 0.1, 0.35, 2, 0.34), sampleBus); } } },
];

const P = (...hits) => Array.from({ length: 16 }, (_, i) => hits.includes(i));
export const presets = {
  'สามช่า': [P(0, 6, 8, 14), P(8, 10, 12), P(0, 2, 4, 6, 8, 10, 12, 14), P(0, 4, 8, 12)],
  'รถแห่': [P(0, 3, 6, 8, 11, 14), P(4, 12, 15), P(0, 2, 4, 6, 8, 10, 12, 14), P(2, 6, 10, 13)],
  'เฮาส์': [P(0, 4, 8, 12), P(4, 12), P(2, 6, 10, 14), P(3, 11)],
  'แทรป': [P(0, 6, 7, 10), P(8), P(0, 2, 4, 6, 8, 9, 10, 12, 13, 14, 15), P()],
};
export const rows = [['kick', 'กระเดื่อง'], ['clap', 'แคลป'], ['hat', 'แฮท'], ['bell', 'คาวเบลล์']];

export class DrumMachine {
  constructor() { this.on = false; this.bus = gain(0.6); this.bus.connect(master); this.pattern = presets['สามช่า'].map((r) => [...r]); this.bpm = 128; this.next = null; this.step = -1; }
  start(on) { this.on = on; this.next = null; this.t0 = ctx.currentTime + 0.06; this.step = -1; this.marks = []; }
  // deck = เด็คหลักที่กำลังเล่น ถ้าไม่มีใช้นาฬิกาตัวเอง
  tick(deck) {
    if (!this.on) return;
    const t = ctx.currentTime, locked = deck?.playing && deck.bpm;
    const bps = (locked ? deck.bpm * deck.tempo : this.bpm) / 60 * 4;
    const lead = locked && deck.kind === 'yt' ? outLatency() * bps : 0; // YT รายงานตำแหน่งที่ "ได้ยิน" แล้ว จึงต้องตีล่วงหน้า
    const cur = locked ? (deck.raw() - deck.offset) / deck.beat * 4 + lead : (t - this.t0) * bps;
    if (this.src !== (locked ? deck : null)) { this.src = locked ? deck : null; this.next = null; }
    if (this.next === null || Math.abs(this.next - cur) > 3) this.next = Math.ceil(cur);
    while (this.next < cur + 0.1 * bps) {
      const at = Math.max(t, t + (this.next - cur) / bps), s = ((this.next % 16) + 16) % 16;
      rows.forEach(([name], i) => { if (this.pattern[i][s]) drum[name](ctx, this.bus, at, s % 4 ? 0.75 : 1); });
      this.marks.push([at, s]); this.next++;
    }
    while (this.marks.length && this.marks[0][0] <= t) this.step = this.marks.shift()[1];
  }
}

// เพลงเดโมสองเพลงที่แต่งด้วยโค้ด ไว้ลองเครื่องได้ทันทีแม้ไม่มีไฟล์
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
// เรนเดอร์ทีละห้องแล้ววางต่อกัน ห้องที่เหมือนกันใช้ซ้ำ (เรนเดอร์ทั้งเพลงรวดเดียวช้ากว่าหลายสิบเท่า)
async function demo({ bpm, chords, lead, groove, bars = 56 }) {
  const beat = 60 / bpm, sr = ctx.sampleRate, bar = 4 * beat, tail = 1;
  const song = new AudioBuffer({ length: Math.ceil(sr * (bars * bar + 0.5)), sampleRate: sr, numberOfChannels: 2 }), cache = new Map();
  for (let b = 0; b < bars; b++) {
    const brk = b >= 32 && b < 40, at = (n) => b >= n;
    const o = { ch: b % chords.length, brk, clap: at(4) && !brk, hat: at(4), bell: at(8), bass: at(8) && !brk, stab: at(12), lead: brk || (at(16) && b < 52), fill: b % 8 === 7 }, key = JSON.stringify(o);
    if (!cache.has(key)) cache.set(key, renderBar(o));
    const part = await cache.get(key), pos = Math.round(b * bar * sr);
    for (let c = 0; c < 2; c++) { const d = song.getChannelData(c), p = part.getChannelData(c); for (let i = 0; i < p.length && pos + i < d.length; i++) d[pos + i] += p[i]; }
  }
  return song;
  function renderBar(o) {
    const c = new OfflineAudioContext(2, Math.ceil(sr * (bar + tail)), sr), out = gain(0.62, c), drums = gain(0.9, c), duck = gain(1, c), lp = biquad('lowpass', 9000, 0, c);
    drums.connect(out); chain(duck, lp, out, c.destination);
    const dl = c.createDelay(1), fb = gain(0.35, c); dl.delayTime.value = beat * 0.75; chain(dl, fb, dl); fb.connect(duck);
    const T = (s) => s * beat / 4, ch = chords[o.ch];
    const note = (type, n, t, len, v, cut) => { const w = osc(c, type, hz(n), t, len + 0.15), f = biquad('lowpass', cut, 3, c); f.frequency.setTargetAtTime(cut * 0.35, t, len * 0.5); const g = gain(0, c); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.006); g.gain.setTargetAtTime(0, t + len * 0.8, 0.03); return chain(w, f, g, duck), g; };
    if (!o.brk) for (const s of groove.kick) { drum.kick(c, drums, T(s), 0.95); duck.gain.setValueAtTime(0.28, T(s)); duck.gain.linearRampToValueAtTime(1, T(s) + beat * 0.42); }
    if (o.clap) for (const s of groove.clap) drum.clap(c, drums, T(s), 0.5);
    if (o.hat) for (const s of groove.hat) drum.hat(c, drums, T(s), 0.7);
    if (o.bell && groove.bell) for (const s of groove.bell) drum.bell(c, drums, T(s), 0.45);
    if (o.fill) for (let s = 8; s < 16; s++) drum.clap(c, drums, T(s), 0.1 + (s - 8) * 0.05);
    if (o.bass) for (const s of groove.bass) note('sawtooth', ch[0] - 24, T(s), beat * 0.32, 0.42, 620);
    if (o.stab) for (const s of o.brk ? [0, 8] : groove.stab) for (const n of ch) for (const d of [-0.07, 0.07]) note('sawtooth', n + d, T(s), beat * (o.brk ? 1.8 : 0.3), 0.075, o.brk ? 1800 : 3600);
    if (o.lead) lead.slice(o.ch * 16, o.ch * 16 + 16).forEach((n, i) => { if (n != null) note('square', n, T(i), beat * 0.22, 0.11, 4200).connect(dl); });
    return c.startRendering();
  }
}
const _ = null;
export const demos = [
  { key: 'demo:1', title: 'ยกหนึ่ง (เพลงเดโม)', author: 'สังเคราะห์ในเครื่อง ใช้ EQ และสแครชได้ครบ', dur: 107.2, render: () => demo({
    bpm: 126, chords: [[57, 60, 64], [53, 57, 60], [60, 64, 67], [55, 59, 62]],
    lead: [76, _, 72, _, 69, _, 72, 76, _, 79, _, 76, _, 72, _, _, 77, _, 72, _, 69, _, 72, 77, _, 76, _, 72, _, 69, _, _, 79, _, 76, _, 72, _, 76, 79, _, 84, _, 79, _, 76, _, _, 78, _, 74, _, 71, _, 74, 78, _, 79, _, 74, _, 71, _, _],
    groove: { kick: [0, 4, 8, 12], clap: [4, 12], hat: [2, 6, 10, 14], bass: [2, 3, 6, 10, 11, 14], stab: [0, 3, 6, 10] } }) },
  { key: 'demo:2', title: 'ยกสอง สามช่า (เพลงเดโม)', author: 'สังเคราะห์ในเครื่อง ใช้ EQ และสแครชได้ครบ', dur: 102.3, render: () => demo({
    bpm: 132, chords: [[57, 60, 64], [57, 60, 64], [62, 65, 69], [55, 59, 62]],
    lead: [69, _, _, 72, 74, _, 76, _, 79, _, 76, 74, 72, _, 69, _, 69, _, 72, _, 74, 76, 74, 72, 69, _, 67, _, 69, _, _, _, 74, _, _, 76, 79, _, 81, _, 79, _, 76, _, 74, _, 72, _, 74, _, 71, _, 67, _, 71, 74, 76, _, 74, _, 71, _, 67, _],
    groove: { kick: [0, 4, 8, 12], clap: [8, 10, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14], bell: [0, 4, 8, 12], bass: [0, 3, 6, 8, 11, 14], stab: [2, 6, 10, 14] } }) },
];
