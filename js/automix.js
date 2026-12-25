// ครอสเฟดอัตโนมัติ: กดมิกซ์ครั้งเดียว หรือเปิด Auto DJ ให้ไล่เพลงในคลังไปเรื่อยๆ
export class AutoMix {
  constructor({ decks, library, getX, setX, say }) { Object.assign(this, { decks, library, getX, setX, say }); this.on = false; this.secs = 12; this.job = null; this.last = null; }
  other(d) { return d === this.decks.A ? this.decks.B : this.decks.A; }
  live() { const { A, B } = this.decks; if (A.playing && B.playing) return this.getX() <= 0 ? A : B; return A.playing ? A : B.playing ? B : null; }
  feed(d) {
    const busy = [this.decks.A, this.decks.B].map((x) => x.track?.key), t = this.library.next(this.last ?? this.other(d).track?.key, busy);
    if (t) { this.last = t.key; d.load(t); } return !!t;
  }
  toggle(on) {
    this.on = on; if (!on) return;
    const live = this.live(), idle = live ? this.other(live) : this.decks.B;
    if (!live) { const d = this.decks.A; if (!d.track || d.status === 'error') this.feed(d); this.want = d; this.setX(-1); }
    if (!idle.track || idle.status === 'error') this.feed(idle);
  }
  mix() {
    if (this.job) return;
    const from = this.live(), to = from ? this.other(from) : null;
    if (!from) return this.say('กดเล่นสักเด็คก่อน แล้วค่อยสั่งมิกซ์');
    if (!to.track || to.status === 'error') { if (!this.feed(to)) return this.say('ใส่เพลงในเด็คอีกฝั่งก่อน'); }
    this.job = { from, to, t0: null, x0: this.getX(), x1: to === this.decks.A ? -1 : 1 };
  }
  cancel() { this.job = null; }
  tick() {
    if (this.want && this.want.status === 'ready') { this.want.play(true); this.want = null; }
    const j = this.job, t = performance.now() / 1000;
    if (j) {
      if (j.to.status === 'error') { this.job = null; if (this.on) this.feed(j.to); return; }
      if (j.to.status !== 'ready') return;
      if (!j.asked) {
        j.asked = true;
        if (!j.to.playing) {
          const r = j.from.bpm * j.from.tempo / j.to.bpm, near = [0.5, 1, 2].some((m) => Math.abs(r * m - 1) < 0.085);
          if (near) { j.from.synced = false; j.to.synced = true; j.auto = true; }
          j.to.play(true);
        }
      }
      if (!j.to.playing && j.t0 === null) return;
      j.t0 ??= t; const k = Math.min(1, (t - j.t0) / this.secs);
      this.setX(j.x0 + (j.x1 - j.x0) * k, true);
      if (k >= 1) { this.job = null; j.from.play(false); if (j.auto) { j.to.synced = false; j.to.emit(); } if (this.on) this.feed(j.from); }
      return;
    }
    if (!this.on) return;
    const live = this.live();
    if (live && live.duration && (live.duration - live.pos()) / live.tempo < this.secs + 1) this.mix();
  }
  // เพลงจบก่อนครอสเฟดเสร็จ หรือโหลดไม่ขึ้น
  ended(d) { if (this.on && !this.job && !this.live()) { const o = this.other(d); if (o.status === 'ready') { this.setX(o === this.decks.A ? -1 : 1, true); o.play(true); this.feed(d); } else { this.want = o; this.setX(o === this.decks.A ? -1 : 1, true); } } }
  failed(d) { if (this.on && this.job?.to !== d) setTimeout(() => { if (this.on && d.status === 'error') this.feed(d); }, 1200); }
}
