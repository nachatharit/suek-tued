// อัดเสียงแท็บเป็นก้อน พร้อมเวลาของแซมเปิลแรก (เวลาเดียวกับ ctx.currentTime)
class TapProcessor extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.x = new Float32Array(4096); this.n = 0; this.port.onmessage = (e) => { this.on = e.data.on; this.run = e.data.run; this.n = 0; }; }
  process([input]) {
    if (!this.on) return true;
    for (let i = 0; i < 128; i++) {
      if (this.n === 0) this.t = currentTime + i / sampleRate;
      const l = input[0]?.[i] ?? 0, r = input[1]?.[i] ?? l;
      this.x[this.n++] = (l + r) / 2;
      if (this.n === 4096) { this.port.postMessage({ run: this.run, t: this.t, x: this.x.slice() }); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('tap', TapProcessor);
