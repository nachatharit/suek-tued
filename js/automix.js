// ครอสเฟดอัตโนมัติ: กดมิกซ์ครั้งเดียว หรือเปิด Auto DJ ให้ไล่เพลงในคลังไปเรื่อยๆ
export class AutoMix {
  constructor({ decks, library, getX, setX, say }) { Object.assign(this, { decks, library, getX, setX, say }); this.on = false; this.secs = 12; this.each = Infinity; this.job = null; this.played = new Set(); this.t = performance.now() / 1000; }
  other(d) { return d === this.decks.A ? this.decks.B : this.decks.A; }
  live() { const { A, B } = this.decks; if (A.playing && B.playing) return this.getX() <= 0 ? A : B; return A.playing ? A : B.playing ? B : null; }
  // เพลงถัดไป = เพลงบนสุดของคลังที่ยังไม่ได้เล่นในรอบนี้ (เพลงที่เพิ่งเพิ่มอยู่บนสุด จึงได้เล่นก่อน) ครบทุกเพลงแล้วเริ่มรอบใหม่
  feed(d, now = this.other(d).track?.key) {
    const pick = () => this.library.tracks.find((t) => !t.error && t.key !== now && !this.played.has(t.key));
    let t = pick(); if (!t) { this.played.clear(); t = pick(); }
    if (t) { this.played.add(t.key); d.load(t); } return !!t;
  }
  toggle(on) {
    this.on = on; this.want = null; if (!on) return;
    // เก็บไว้เฉพาะเพลงที่กำลังดัง หรือที่ผู้ใช้เลือกใส่เด็คเอง (d.picked) เพลงเดโมที่ใส่รอไว้ตอนเปิดเว็บให้เปลี่ยนเป็นเพลงบนสุดของคลัง
    const { A, B } = this.decks, live = this.live(), mine = (d) => d.playing || (d.track && d.picked === d.track.key && d.status !== 'error');
    const first = live ?? (mine(B) && !mine(A) ? B : A), next = this.other(first);
    this.played = new Set([first, next].filter(mine).map((d) => d.track.key)); A.heard = B.heard = 0;
    if (!mine(first)) this.feed(first, mine(next) ? next.track.key : null);
    if (!mine(next)) this.feed(next);
    if (!live) { this.want = first; this.setX(first === A ? -1 : 1); }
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
    if (this.on) { const d = this.live(); if (d) this.played.add(d.track.key); }
    if (this.want && this.want.status === 'ready') { this.want.play(true); this.want = null; }
    const j = this.job, t = performance.now() / 1000, now = j ? j.to : this.live();
    if (now?.playing) now.heard += t - this.t; this.t = t; // เวลาที่เพลงนี้เล่นมาแล้วจริงๆ (หยุดหรือกระโดดในเพลงไม่นับ) นับตั้งแต่เริ่มเฟดเข้า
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
      if (k >= 1) { this.job = null; j.from.play(false); j.from.picked = null; if (j.auto) { j.to.synced = false; j.to.emit(); } if (this.on) this.feed(j.from); }
      return;
    }
    if (!this.on) return;
    const live = this.live();
    if (live && (live.heard >= this.each || (live.duration && (live.duration - live.pos()) / live.tempo < this.secs + 1))) this.mix();
  }
  // เพลงจบก่อนครอสเฟดเสร็จ หรือโหลดไม่ขึ้น
  ended(d) { if (this.on && !this.job && !this.live()) { this.want = this.other(d); this.setX(d === this.decks.B ? -1 : 1, true); this.feed(d); } }
  failed(d) { if (this.on && this.job?.to !== d) setTimeout(() => { if (this.on && d.status === 'error') this.feed(d); }, 1200); }
}
