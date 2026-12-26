// กราฟเสียงหลัก: ช่องมิกซ์ (EQ แบบ isolator + ฟิลเตอร์ + เอฟเฟกต์) และมาสเตอร์
export const ctx = new AudioContext({ latencyHint: 'interactive' });
export const outLatency = () => ctx.outputLatency || ctx.baseLatency || 0;
const wake = () => { if (ctx.state !== 'running') ctx.resume(); };
addEventListener('pointerdown', wake, true);
addEventListener('keydown', wake, true);

export const gain = (v = 1, c = ctx) => { const g = c.createGain(); g.gain.value = v; return g; };
export const biquad = (type, f, q, c = ctx) => {
  const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b;
};
const glide = (param, v, t = 0.015) => param.setTargetAtTime(v, ctx.currentTime, t);
export const chain = (...n) => { n.reduce((a, b) => (a.connect(b), b)); return n.at(-1); };

export const master = gain(1), volume = gain(0.9); // master = เสียงรวมทุกอย่าง, volume = ปุ่ม MASTER
const limit = () => { const c = ctx.createDynamicsCompressor(); Object.entries({ threshold: -4, knee: 3, ratio: 20, attack: 0.002, release: 0.15 }).forEach(([k, v]) => { c[k].value = v; }); return c; };
export const limiter = limit();
export const masterMeter = ctx.createAnalyser(); masterMeter.fftSize = 1024;
chain(master, volume, limiter, masterMeter, ctx.destination);
export const setMaster = (v) => glide(volume.gain, v);

// อัดเสียงรวมเป็นไฟล์ แยกสายก่อนปุ่ม MASTER หรี่ลำโพงแล้วไฟล์ยังดังเท่าเดิม
const TYPES = [['audio/mp4;codecs=mp4a.40.2', 'm4a'], ['audio/webm;codecs=opus', 'webm'], ['audio/mp4', 'm4a'], ['audio/ogg;codecs=opus', 'ogg']];
export function record() {
  const [type, ext] = TYPES.find(([t]) => globalThis.MediaRecorder?.isTypeSupported(t)) ?? []; if (!type) return null;
  const tap = gain(0.9), out = ctx.createMediaStreamDestination(), parts = [], rec = new MediaRecorder(out.stream, { mimeType: type, audioBitsPerSecond: 256000 });
  chain(master, tap, limit(), out); rec.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); }; rec.start(1000);
  return { ext, stop: () => new Promise((ok) => { rec.onstop = () => { master.disconnect(tap); ok(new Blob(parts, { type: type.split(';')[0] })); }; rec.stop(); }) };
}

// Linkwitz-Riley 4 สองจุดตัด: รวมกลับแล้วแบน และบิดซ้ายสุดคือเงียบจริง (Q ของ LP/HP ใน WebAudio เป็น dB)
const BUTTER = -3.0103;
export function isolator(c, f1 = 260, f2 = 2600) {
  const input = gain(1, c), out = gain(1, c), low = gain(1, c), mid = gain(1, c), high = gain(1, c);
  const lr = (type, f) => [biquad(type, f, BUTTER, c), biquad(type, f, BUTTER, c)];
  chain(input, ...lr('lowpass', f1), biquad('allpass', f2, Math.SQRT1_2, c), low, out);
  const rest = chain(input, ...lr('highpass', f1));
  chain(rest, ...lr('lowpass', f2), mid, out);
  chain(rest, ...lr('highpass', f2), high, out);
  return { input, out, low, mid, high };
}

let impulse;
function reverbIR() {
  if (impulse) return impulse;
  const n = ctx.sampleRate * 2.6; impulse = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = impulse.getChannelData(c); let lp = 0;
    for (let i = 0; i < n; i++) { lp += (Math.random() * 2 - 1 - lp) * (0.7 - 0.5 * i / n); d[i] = lp * (1 - i / n) ** 3; }
  }
  return impulse;
}
const crushCurve = (() => {
  const c = new Float32Array(4096), steps = 5;
  for (let i = 0; i < c.length; i++) c[i] = Math.round((i / (c.length - 1) * 2 - 1) * steps) / steps;
  return c;
})();

export class Channel {
  constructor() {
    this.trim = gain(1); this.eq = isolator(ctx);
    this.lp = biquad('lowpass', ctx.sampleRate / 2, 0); this.hp = biquad('highpass', 0, 0);
    this.fader = gain(1); this.out = gain(1); this.meter = ctx.createAnalyser(); this.meter.fftSize = 1024;
    chain(this.trim, this.eq.input);
    chain(this.eq.out, this.lp, this.hp, this.fader);
    // เอฟเฟกต์อยู่หลังเฟดเดอร์ เพื่อให้หางเอคโค่ลอยต่อได้หลังดึงเพลงออก
    this.dry = gain(1); chain(this.fader, this.dry, this.out);
    chain(this.out, this.meter); this.out.connect(master);
    this.send = { echo: gain(0), reverb: gain(0), flanger: gain(0), crush: gain(0), phaser: gain(0), sweep: gain(0), robot: gain(0) };
    Object.values(this.send).forEach((s) => this.fader.connect(s));

    this.delay = ctx.createDelay(4); this.delay.delayTime.value = 0.35; const fb = gain(0.58);
    chain(this.send.echo, this.delay, biquad('highpass', 250, 0), biquad('lowpass', 5200, 0), fb, this.delay);
    fb.connect(this.out);
    const conv = ctx.createConvolver(); conv.buffer = reverbIR(); chain(this.send.reverb, conv, gain(1.6), this.out);
    const fl = ctx.createDelay(0.05); fl.delayTime.value = 0.004; const flFb = gain(0.72);
    chain(this.send.flanger, fl, flFb, fl); fl.connect(this.out);
    this.lfo = ctx.createOscillator(); this.lfo.frequency.value = 0.25; chain(this.lfo, gain(0.0032)).connect(fl.delayTime); this.lfo.start();
    const sh = ctx.createWaveShaper(); sh.curve = crushCurve;
    chain(this.send.crush, sh, biquad('lowpass', 7000, 0), gain(0.8), this.out);
    const ap = [300, 500, 900, 1600, 2800, 4800].map((f) => biquad('allpass', f, 0.6)), ph = ctx.createOscillator(), wide = gain(1400); ph.frequency.value = 0.2; chain(ph, wide); ap.forEach((b) => wide.connect(b.detune)); ph.start();
    chain(this.send.phaser, ...ap, this.out); this.ph = ph;
    this.wah = biquad('lowpass', 800, 11); chain(this.send.sweep, this.wah, gain(0.9), this.out);
    const ring = gain(0), tone = ctx.createOscillator(); tone.frequency.value = 85; tone.connect(ring.gain); tone.start(); chain(this.send.robot, ring, gain(1.5), this.out);
    this.buf = new Float32Array(1024); this.low = this.bass = 1;
  }
  setTrim(v) { glide(this.trim.gain, v); }
  setEq(band, v) { const g = v < 0 ? (1 + v) ** 2 : 1 + v; if (band === 'low') this.low = g; glide(this.eq[band].gain, band === 'low' ? g * this.bass : g); }
  setBass(k) { if (k !== this.bass) { this.bass = k; glide(this.eq.low.gain, this.low * k, 0.08); } } // ตัวมิกซ์อัตโนมัติสลับเบส โดยไม่ไปขยับปุ่ม LOW ของผู้ใช้
  setFilter(v) {
    const ny = ctx.sampleRate / 2, a = Math.abs(v), on = a > 0.03;
    glide(this.lp.frequency, on && v < 0 ? 18000 * (90 / 18000) ** a : ny);
    glide(this.hp.frequency, on && v > 0 ? 20 * (7000 / 20) ** a : 0);
    glide(this.lp.Q, on && v < 0 ? 7 : 0); glide(this.hp.Q, on && v > 0 ? 7 : 0);
  }
  setLevel(v) { glide(this.fader.gain, v, 0.006); }
  setFx(name, wet, beatSec) {
    for (const k in this.send) glide(this.send[k].gain, k === name ? wet : 0);
    glide(this.dry.gain, ['crush', 'sweep', 'robot'].includes(name) ? 1 - wet : 1);
    if (name === 'echo') glide(this.delay.delayTime, Math.min(3.9, beatSec), 0.03);
    if (name === 'flanger') glide(this.lfo.frequency, 1 / Math.max(0.5, beatSec * 8));
    if (name === 'phaser') glide(this.ph.frequency, 1 / Math.max(0.5, beatSec * 8));
  }
  sweep(x) { glide(this.wah.frequency, 220 * 32 ** (0.5 - 0.5 * Math.cos(2 * Math.PI * x))); } // เปิดปิดฟิลเตอร์ตามบีต x = รอบ
  level() { return rms(this.meter, this.buf); }
}
export function rms(an, buf) {
  an.getFloatTimeDomainData(buf); let s = 0;
  for (const x of buf) s += x * x;
  return Math.sqrt(s / buf.length);
}
