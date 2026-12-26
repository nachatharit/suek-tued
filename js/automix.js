// มิกซ์แบบดีเจ: กดมิกซ์ครั้งเดียว หรือเปิด Auto DJ ให้ไล่เพลงในคลังไปเรื่อยๆ
// ลำดับงานของหนึ่งมิกซ์: รอต้นท่อนของเพลงที่ดังอยู่ -> เพลงใหม่วิ่งเงียบๆ ล่วงหน้าจนจังหวะล็อก -> เปลี่ยนเพลงตรงบีตแรกของห้อง
export const STYLES = { blend: 'เฟดยาว', cut: 'ตัดฉับ', gate: 'สับเสียง', echo: 'ทิ้งเอคโค่', brake: 'เบรกแผ่น' };

export class AutoMix {
  constructor({ decks, library, getX, setX, say, bpm = () => 0, lift = () => {} }) {
    Object.assign(this, { decks, library, getX, setX, say, bpm, sendoff: lift });
    this.on = false; this.secs = 12; this.each = Infinity; this.style = 'auto'; this.lift = true; this.flow = false;
    this.job = null; this.played = new Set(); this.t = performance.now() / 1000; this.turn = 0; this.ease = null;
  }
  other(d) { return d === this.decks.A ? this.decks.B : this.decks.A; }
  live() { const { A, B } = this.decks; if (A.playing && B.playing) return this.getX() <= 0 ? A : B; return A.playing ? A : B.playing ? B : null; }
  // เพลงถัดไป = เพลงบนสุดของคลังที่ยังไม่ได้เล่นในรอบนี้ (เพลงที่เพิ่งเพิ่มอยู่บนสุด จึงได้เล่นก่อน) ครบทุกเพลงแล้วเริ่มรอบใหม่
  feed(d, now = this.other(d).track?.key) {
    const rest = () => this.library.tracks.filter((t) => !t.error && t.key !== now && !this.played.has(t.key));
    let list = rest(); if (!list.length) { this.played.clear(); list = rest(); }
    const t = this.flow ? this.nearest(list, this.other(d).bpm) : list[0];
    if (t) { this.played.add(t.key); d.load(t); } return !!t;
  }
  // ให้จังหวะไหล: เลือกเพลงที่ความเร็วใกล้เพลงที่ดังอยู่ที่สุด แต่เพลงที่ผู้ใช้เพิ่มเองยังได้เล่นก่อนเพลงตัวอย่างเสมอ
  nearest(list, now) {
    const mine = list.filter((t) => this.library.own?.(t)), from = mine.length ? mine : list;
    const far = (t) => { const b = this.bpm(t); if (!b || !now) return 0.12; const o = Math.log2(b / now); return Math.abs(o - Math.round(o)); }; // ยังไม่รู้ BPM = ถือว่าห่างราว 8%
    return from.reduce((a, b) => (far(b) < far(a) - 1e-6 ? b : a), from[0]);
  }
  toggle(on) {
    this.on = on; this.want = this.ease = null; if (!on) return;
    // เก็บไว้เฉพาะเพลงที่กำลังดัง หรือที่ผู้ใช้เลือกใส่เด็คเอง (d.picked) เพลงเดโมที่ใส่รอไว้ตอนเปิดเว็บให้เปลี่ยนเป็นเพลงบนสุดของคลัง
    const { A, B } = this.decks, live = this.live(), mine = (d) => d.playing || (d.track && d.picked === d.track.key && d.status !== 'error');
    const first = live ?? (mine(B) && !mine(A) ? B : A), next = this.other(first);
    this.played = new Set([first, next].filter(mine).map((d) => d.track.key)); A.heard = B.heard = 0;
    if (!mine(first)) this.feed(first, mine(next) ? next.track.key : null);
    if (!mine(next)) this.feed(next);
    if (!live) { this.want = first; this.setX(first === A ? -1 : 1); }
  }
  mix(auto = false) {
    if (this.job) return;
    const from = this.live(), to = from ? this.other(from) : null;
    if (!from) return this.say('กดเล่นสักเด็คก่อน แล้วค่อยสั่งมิกซ์');
    if (!to.track || to.status === 'error') { if (!this.feed(to)) return this.say('ใส่เพลงในเด็คอีกฝั่งก่อน'); }
    this.job = { from, to, auto, x0: this.getX(), x1: to === this.decks.A ? -1 : 1 };
  }
  cancel() { if (this.job) { this.job.hush?.(); this.tidy(this.job); this.job = null; } }
  // คืนทุกอย่างที่ตัวมิกซ์ไปจับ: เอฟเฟกต์ เบส และการล็อกจังหวะ
  tidy(j) { if (j.fx) { Object.assign(j.from.fx, j.fx); j.from.applyFx(); } for (const d of [j.from, j.to]) { d.bass(1); d.lock = 1; d.emit(); } if (j.sync) j.to.synced = false; }

  // เลือกท่าเปลี่ยนเพลงให้เหมาะ: ความเร็วใกล้กันซ้อนเพลงได้ ความเร็วห่างกันต้องตัดหรือเบรก
  pick(sync, from) {
    const known = !!from.bpm, file = from.kind === 'file', can = { blend: true, cut: true, brake: true, gate: known, echo: known && file };
    if (this.style !== 'auto') return can[this.style] ? this.style : 'cut';
    const list = sync ? ['blend', 'cut', 'blend', file ? 'echo' : 'gate', 'blend', 'gate'] : known ? [file ? 'echo' : 'brake', 'cut', 'brake'] : ['blend', 'brake'];
    return list[this.turn++ % list.length];
  }
  // วางแผนครั้งเดียวตอนเพลงใหม่พร้อม: T = วินาทีที่เปลี่ยนเพลง, lead = ให้เพลงใหม่วิ่งเงียบๆ ล่วงหน้ากี่วินาที
  plan(j, t) {
    const { from, to } = j, bps = from.bpm * from.tempo / 60 || 0, r = from.bpm * from.tempo / to.bpm;
    const m = bps && to.bpm ? [1, 0.5, 2].find((k) => Math.abs(r * k - 1) < 0.085) : 0, yt = to.kind === 'yt';
    j.hot = to.playing; j.sync = !!m && !j.hot; j.style = this.pick(!!m, from); j.bps = bps; this.ease = null;
    let p = to.pos(), lead = 0, seek = false;
    if (!j.hot) {
      const p0 = p;
      if (m) { // เพลงใหม่ต้องถึงต้นห้องพอดีตอน T; YouTube เริ่มช้าไม่แน่นอน จึงเผื่อไว้ 2 ห้อง
        const bar = 4 * to.beat, need = bar * (yt ? 2 : 1); let e = to.offset + Math.ceil((p - to.offset) / bar - 0.05) * bar;
        while (e < need) e += bar; p = e - need; lead = need / (r * m);
      } else { const back = Math.min(p, 1); p -= back; lead = back / to.tempo || (yt ? 0.15 : 0); }
      seek = Math.abs(p - p0) > 0.02; if (seek) to.seek(p);
    }
    const run = { gate: 8, cut: 8, brake: 8, echo: 2 }[j.style] ?? 0, wait = Math.max(lead + (seek && yt ? 1 : 0), Math.min(run / bps || 0, 4), j.style === 'brake' ? 1 : 0);
    j.len = j.style !== 'blend' ? 0 : m ? Math.max(4, Math.round(this.secs * bps / 4) * 4) / bps : this.secs;
    j.lead = lead; j.T = t + wait;
    if (bps) { // ลงตรงต้นท่อน 16 บีต ถ้าเพลงเหลือไม่พอหรือผู้ใช้กดเองใช้ต้นห้อง 4 บีต
      const b = from.beatAt(), left = (from.duration - from.pos()) / from.tempo || Infinity, at = (q) => t + (Math.ceil((b + wait * bps) / q - 0.02) * q - b) / bps;
      j.T = j.auto && at(16) - t + j.len < left ? at(16) : Math.min(at(4), Math.max(t + wait, t + left - 0.5));
    }
    if (this.lift && ['cut', 'gate', 'brake'].includes(j.style)) { const n = Math.min(8, Math.floor((j.T - t) * bps / 4 + 0.02) * 4); j.hush = this.sendoff(j.T - t - (n / bps || 0), 1 / bps || 0.5, n); }
  }
  fx(d, j, name, beats, wet) { j.fx ??= { ...d.fx }; if (d.fx.on && d.fx.name === name && d.fx.beats === beats) return; Object.assign(d.fx, { name, beats, wet, on: true }); d.applyFx(); d.emit(); }

  run(j, t) {
    const { from, to, style } = j, s = t - j.T, beat = s * j.bps;
    if (!j.go && s >= -j.lead) {
      j.go = true;
      if (!to.playing) { if (j.sync) { from.synced = false; Object.assign(to, { synced: true, lock: 4, phase: 0, aligned: 0 }); } to.play(true); }
    }
    if (style === 'gate' && beat >= -8 && s < 0) this.fx(from, j, 'gate', beat < -4 ? 0.5 : 0.25, 1);
    if (style === 'echo' && beat >= -2) this.fx(from, j, 'echo', 0.75, 0.8);
    if (style === 'brake' && s >= -0.9 && !j.slow) { j.slow = true; to.synced = false; from.brake(); } // เลิกเกาะก่อน ไม่งั้นเพลงใหม่ช้าตามแผ่นที่กำลังหยุด
    if (s < 0) { if (!j.hot && j.x0 !== -j.x1) { j.x0 = -j.x1; this.setX(j.x0, true); } return; } // เฟดเดอร์ไม่ได้อยู่ฝั่งเพลงเดิม: ดึงกลับก่อน เพลงใหม่ต้องยังเงียบอยู่
    if (!to.playing && !j.live) { if (from.playing) j.T += j.bps ? 4 / j.bps : 0.1; return; } // เพลงใหม่ยังไม่ออกเสียง (โฆษณาหรือเน็ตช้า) เลื่อนไปห้องหน้า
    j.live = true;
    const k = j.len ? Math.min(1, s / j.len) : 1; this.setX(j.x0 + (j.x1 - j.x0) * k, true);
    if (j.len && j.sync) { from.bass(k < 0.5 ? 1 : 0); to.bass(k < 0.5 ? 0 : 1); } // สลับเบสกลางทาง เบสสองเพลงจะได้ไม่ตีกัน (เฉพาะไฟล์)
    if (k < 1 || s < 0.15) return;
    this.job = null; this.tidy(j); from.play(false); from.picked = null;
    if (this.on) { if (j.sync) this.ease = { d: to, v: to.tempo }; this.feed(from); }
  }
  tick() {
    const j = this.job, t = performance.now() / 1000, dt = t - this.t, now = j ? j.to : this.live(); this.t = t;
    if (now?.playing) now.heard += dt; // เวลาที่เพลงนี้เล่นมาแล้วจริงๆ (หยุดหรือกระโดดในเพลงไม่นับ)
    if (this.on && !j && now) this.played.add(now.track.key);
    if (this.want && this.want.status === 'ready') { this.want.play(true); this.want = null; }
    if (j) {
      if (j.to.status === 'error') { this.cancel(); if (this.on) this.feed(j.to); return; }
      if (j.to.status !== 'ready') return;
      if (j.T === undefined) this.plan(j, t);
      return this.run(j, t);
    }
    if (this.ease) this.settle(dt);
    if (this.on && now && this.left(now) <= 0) this.mix(true);
  }
  // อีกกี่วินาทีต้องเริ่มเตรียมมิกซ์: ครบเวลาต่อเพลง หรือเหลือท้ายเพลงแค่พอเฟด (เผื่อรอต้นท่อน 16 บีต)
  left(d) {
    const wait = d.bpm ? 16 * 60 / d.bpm / d.tempo : 0;
    return Math.min(this.each - d.heard - 1 - wait, d.duration ? (d.duration - d.pos()) / d.tempo - this.secs - 1 - wait : Infinity);
  }
  // หลังมิกซ์: ค่อยๆ คืนความเร็วเดิมของเพลงจนไม่มีใครรู้สึก (0.4% ต่อวินาที) ผู้ใช้ขยับความเร็วเองเมื่อไรก็เลิก
  settle(dt) {
    const e = this.ease, { d } = e, gap = 1 - d.tempo; if (d.tempo !== e.v || d.synced || !d.playing) { this.ease = null; return; }
    e.v = Math.abs(gap) <= 0.004 * dt ? 1 : d.tempo + Math.sign(gap) * 0.004 * dt; d.setTempo(e.v); if (e.v === 1) this.ease = null;
  }
  // ข้อความสั้นๆ บนจอกลางเครื่อง
  status() {
    const j = this.job, t = performance.now() / 1000;
    if (j) { if (j.T === undefined) return 'รอเพลงถัดไปโหลด'; const s = Math.ceil(j.T - t); return s > 0 ? `${STYLES[j.style]} ใน ${s} วิ` : `กำลัง${STYLES[j.style]}`; }
    const d = this.on && this.live(); if (!d) return ''; const s = this.left(d) + (d.bpm ? 8 * 60 / d.bpm : 0);
    return Number.isFinite(s) ? `เปลี่ยนเพลงใน ${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}` : 'AUTO DJ';
  }
  // เพลงจบก่อนครอสเฟดเสร็จ หรือโหลดไม่ขึ้น
  ended(d) { if (this.on && !this.job && !this.live()) { this.want = this.other(d); this.setX(d === this.decks.B ? -1 : 1, true); this.feed(d); } }
  failed(d) { if (this.on && this.job?.to !== d) setTimeout(() => { if (this.on && d.status === 'error') this.feed(d); }, 1200); }
}
