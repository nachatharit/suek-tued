// ตัวเล่นไฟล์เสียงระดับแซมเปิล: ปรับความเร็ว สแครช ลูป เบรก และเกต
// KEY LOCK (WSOLA): หั่นเสียงเป็นเม็ดละ 30ms เล่นที่ความเร็วเดิม แล้ววางซ้อนกันตามความเร็วใหม่ เสียงจึงไม่สูงต่ำตาม
const H = Math.round(sampleRate * 0.03), WIDE = Math.round(sampleRate * 0.01), TIGHT = Math.round(sampleRate * 0.001);
const FADE = Float32Array.from({ length: H }, (_, k) => 0.5 - 0.5 * Math.cos(Math.PI * k / H));
class DeckProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.l = this.r = null;
    this.len = 0; this.pos = 0; this.rate = 0; this.tempo = 1; this.env = 0;
    this.playing = false; this.mode = 'normal'; this.target = 0;
    this.loop = { on: false, in: 0, out: 0 };
    this.gate = { on: false, period: 1, offset: 0, depth: 1 }; this.gateEnv = 1;
    this.old = 0; this.oldN = 0; this.oldR = 1; // ตำแหน่งเดิมที่ใช้ crossfade กันเสียงคลิกตอนกระโดด
    this.keyLock = this.grain = false; this.a = this.b = 0; this.i = H; // เม็ดเก่า เม็ดใหม่ และเดินไปกี่แซมเปิลแล้ว
    this.blocks = 0;
    this.port.onmessage = (e) => this.on(e.data);
  }
  on(m) {
    this.n = m.n;
    switch (m.t) {
      case 'load':
        this.l = m.ch[0]; this.r = m.ch[1] ?? m.ch[0]; this.len = this.l.length;
        this.pos = 0; this.rate = 0; this.env = 0; this.playing = false; this.mode = 'normal'; this.loop.on = false; this.oldN = 0; this.regrain();
        this.voc = null; this.mix = this.mixTo = 1; this.sing = this.singTo = 0;
        break;
      case 'play': this.playing = m.on; if (m.on) { this.mode = 'normal'; this.rate = this.tempo; } break;
      case 'tempo': this.tempo = m.v; break;
      case 'seek': this.jump(m.pos * sampleRate); break;
      case 'shift': this.jump(this.pos + m.d * sampleRate); break;
      case 'loop': this.loop = { on: m.on, in: m.in * sampleRate, out: m.out * sampleRate }; break;
      case 'gate': this.gate = m.v; break;
      case 'voice': this.voc = m.ch; break; // เสียงร้องที่แยกไว้ (16 บิต) ดนตรีล้วน = เพลงเดิมลบเสียงร้อง
      case 'part': this.mixTo = m.mix; this.singTo = m.sing / 32768; break;
      case 'keyLock': this.keyLock = m.on; break;
      case 'scratch': this.mode = m.on ? 'scratch' : 'normal'; this.target = this.pos; break;
      case 'scratchBy': this.target += m.d * sampleRate; break;
      case 'brake': if (this.playing) this.mode = 'brake'; break;
      case 'spin': if (this.playing) { this.mode = 'spin'; this.rate = -4; } break;
    }
    this.report();
  }
  jump(p) {
    this.leave(); this.pos = Math.max(0, Math.min(this.len - 1, p)); this.regrain();
  }
  // จำเสียงที่กำลังดังไว้เฟดออก ก่อนย้ายตำแหน่งหรือสลับวิธีเล่น
  leave() {
    if (this.env > 0.01) { this.old = this.grain ? (this.i * 2 > H ? this.b : this.a) + this.i : this.pos; this.oldR = this.grain ? 1 : this.rate; this.oldN = 256; }
  }
  regrain() { this.b = Math.round(this.pos) - H; this.i = H; }
  // เม็ดถัดไป: เริ่มใกล้ตำแหน่งเพลงที่สุดเท่าที่คลื่นยังต่อกับเม็ดเดิมสนิท ถ้ามีเสียงเพิ่งกระแทก (กลอง) ให้ลงตรงเวลาก่อน
  next() {
    const { l, r } = this, c = this.b + H, p = Math.round(this.pos + (this.rate - 1) * H); let at = p;
    if (p !== c && Math.min(c, p - WIDE - H) > 0 && Math.max(c, p + WIDE) + H < this.len) {
      const hard = (q) => { let e = 1e-9; for (let k = 0; k < H; k += 4) { const v = l[q + k] + r[q + k] - l[q + k - 1] - r[q + k - 1]; e += v * v; } return e; };
      const span = hard(p) > 2 * hard(p - H) ? TIGHT : WIDE;
      const find = (from, to, hop, step) => {
        let cc = 1e-9, best = -Infinity, o1 = 0; for (let k = 0; k < H; k += step) { const x = l[c + k] + r[c + k]; cc += x * x; }
        for (let o = from; o <= to; o += hop) {
          let xy = 0, yy = 1e-9; for (let k = 0; k < H; k += step) { const y = l[p + o + k] + r[p + o + k]; xy += (l[c + k] + r[c + k]) * y; yy += y * y; }
          const v = xy / Math.sqrt(yy * cc) - 0.2 * Math.abs(o) / WIDE; if (v > best) { best = v; o1 = o; }
        }
        return o1;
      };
      const o = find(-span, span, 6, 6); at = p + find(o - 6, o + 6, 1, 2);
    }
    this.a = c; this.b = at; this.i = 0;
  }
  report() { this.port.postMessage({ p: this.pos / sampleRate, r: this.env > 0.01 || this.playing ? this.rate : 0, t: currentTime, on: this.playing, n: this.n }); }
  read(d, p) {
    const i = Math.floor(p), f = p - i;
    if (i < 1 || i + 2 >= this.len) return 0;
    const a = d[i - 1], b = d[i], c = d[i + 1], e = d[i + 2];
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)));
  }
  // เสียงของแซมเปิลนี้จากแทร็ก d (เพลงเต็มหรือเสียงร้อง ใช้ตำแหน่งเดียวกันเสมอ)
  now(d, grain) {
    let v; if (grain) { const w = FADE[this.i]; v = (d[this.a + this.i] ?? 0) * (1 - w) + (d[this.b + this.i] ?? 0) * w; } else v = this.read(d, this.pos);
    if (this.oldN > 0) { const k = this.oldN / 256; v = v * (1 - k) + this.read(d, this.old) * k; }
    return v;
  }
  stop() { this.playing = false; this.mode = 'normal'; this.rate = 0; this.env = 0; }
  process(_, outputs) {
    const [L, R] = outputs[0];
    if (!this.l) return true;
    const { loop, gate } = this, grain = this.keyLock && this.mode === 'normal'; // สแครช เบรก และหมุนย้อน ใช้เสียงแผ่นจริงเสมอ
    if (grain !== this.grain) { this.leave(); this.grain = grain; this.regrain(); }
    for (let i = 0; i < L.length; i++) {
      if (this.mode === 'scratch') {
        this.rate += ((this.target - this.pos) / (0.015 * sampleRate) - this.rate) * 0.004;
      } else if (this.mode === 'brake') {
        this.rate -= 1 / (0.9 * sampleRate);
        if (this.rate <= 0) { this.stop(); break; }
      } else if (this.mode === 'spin') {
        this.rate += 4 / (1.1 * sampleRate);
        if (this.rate >= 0) { this.stop(); break; }
      } else if (this.playing) {
        this.rate += (this.tempo - this.rate) * 0.002;
      }
      const audible = this.playing || this.mode === 'scratch';
      this.env += ((audible ? 1 : 0) - this.env) * 0.01;
      if (!audible && this.env < 0.001) { this.env = 0; this.rate = 0; break; }

      if (grain && this.i >= H) this.next();
      let l = this.now(this.l, grain), r = this.now(this.r, grain);
      if (this.voc) {
        this.mix += (this.mixTo - this.mix) * 0.001; this.sing += (this.singTo - this.sing) * 0.001;
        if (Math.abs(this.sing) > 1e-9) { l = l * this.mix + this.now(this.voc[0], grain) * this.sing; r = r * this.mix + this.now(this.voc[1], grain) * this.sing; }
      }
      if (grain) this.i++;
      if (this.oldN > 0) { this.old += this.oldR; this.oldN--; }
      let g = 1;
      if (gate.on) {
        const x = (this.pos / sampleRate - gate.offset) / gate.period;
        g = x - Math.floor(x) < 0.5 ? 1 : 1 - gate.depth;
      }
      this.gateEnv += (g - this.gateEnv) * 0.01;
      const v = this.env * this.gateEnv;
      L[i] = l * v; R[i] = r * v;

      this.pos += this.rate;
      if (loop.on && this.mode === 'normal' && this.pos >= loop.out && this.pos < loop.out + sampleRate / 10) {
        this.jump(this.pos - (loop.out - loop.in));
      }
      if (this.pos < 0) { this.pos = 0; if (this.mode === 'spin') { this.stop(); break; } }
      if (this.pos >= this.len) {
        this.pos = this.len - 1;
        if (this.mode !== 'scratch') { this.stop(); this.port.postMessage({ ended: true, n: this.n }); break; }
      }
    }
    if (++this.blocks % 4 === 0) this.report();
    return true;
  }
}
registerProcessor('deck', DeckProcessor);
