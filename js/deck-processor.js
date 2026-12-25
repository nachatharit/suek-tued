// ตัวเล่นไฟล์เสียงระดับแซมเปิล: ปรับความเร็ว สแครช ลูป เบรก และเกต
class DeckProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.l = this.r = null;
    this.len = 0; this.pos = 0; this.rate = 0; this.tempo = 1; this.env = 0;
    this.playing = false; this.mode = 'normal'; this.target = 0;
    this.loop = { on: false, in: 0, out: 0 };
    this.gate = { on: false, period: 1, offset: 0, depth: 1 }; this.gateEnv = 1;
    this.old = 0; this.oldN = 0; // ตำแหน่งเดิมที่ใช้ crossfade กันเสียงคลิกตอนกระโดด
    this.blocks = 0;
    this.port.onmessage = (e) => this.on(e.data);
  }
  on(m) {
    this.n = m.n;
    switch (m.t) {
      case 'load':
        this.l = m.ch[0]; this.r = m.ch[1] ?? m.ch[0]; this.len = this.l.length;
        this.pos = 0; this.rate = 0; this.env = 0; this.playing = false; this.mode = 'normal'; this.loop.on = false; this.oldN = 0;
        break;
      case 'play': this.playing = m.on; if (m.on) { this.mode = 'normal'; this.rate = this.tempo; } break;
      case 'tempo': this.tempo = m.v; break;
      case 'seek': this.jump(m.pos * sampleRate); break;
      case 'shift': this.jump(this.pos + m.d * sampleRate); break;
      case 'loop': this.loop = { on: m.on, in: m.in * sampleRate, out: m.out * sampleRate }; break;
      case 'gate': this.gate = m.v; break;
      case 'scratch': this.mode = m.on ? 'scratch' : 'normal'; this.target = this.pos; break;
      case 'scratchBy': this.target += m.d * sampleRate; break;
      case 'brake': if (this.playing) this.mode = 'brake'; break;
      case 'spin': if (this.playing) { this.mode = 'spin'; this.rate = -4; } break;
    }
    this.report();
  }
  jump(p) {
    if (this.env > 0.01) { this.old = this.pos; this.oldN = 256; }
    this.pos = Math.max(0, Math.min(this.len - 1, p));
  }
  report() { this.port.postMessage({ p: this.pos / sampleRate, r: this.env > 0.01 || this.playing ? this.rate : 0, t: currentTime, on: this.playing, n: this.n }); }
  read(d, p) {
    const i = Math.floor(p), f = p - i;
    if (i < 1 || i + 2 >= this.len) return 0;
    const a = d[i - 1], b = d[i], c = d[i + 1], e = d[i + 2];
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - e + f * (3 * (b - c) + e - a)));
  }
  stop() { this.playing = false; this.mode = 'normal'; this.rate = 0; this.env = 0; }
  process(_, outputs) {
    const [L, R] = outputs[0];
    if (!this.l) return true;
    const { loop, gate } = this;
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

      let l = this.read(this.l, this.pos), r = this.read(this.r, this.pos);
      if (this.oldN > 0) {
        const k = this.oldN / 256;
        l = l * (1 - k) + this.read(this.l, this.old) * k;
        r = r * (1 - k) + this.read(this.r, this.old) * k;
        this.old += this.rate; this.oldN--;
      }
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
        this.old = this.pos; this.oldN = 256;
        this.pos -= loop.out - loop.in;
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
