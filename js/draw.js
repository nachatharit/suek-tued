import { PEAK_RATE } from './analyze.js';
// คลื่นแยกสี: เบสแดง เสียงกลางเขียว เสียงแหลมฟ้า (เหมือนกันทั้งสองเด็ค) ส่วนสีประจำเด็คใช้กับเพลงที่ไม่มีคลื่นเสียง
const BANDS = ['#ff3b30', '#35d873', '#a9dcff'];
const TINT = { A: ['#ff4d17', '#ffb26b', '#ffffff'], B: ['#1f6bff', '#86c0ff', '#ffffff'] }, HEAD = '#ffffff';
const PAD = ['#ff4b40', '#ff8f3f', '#2f9bff', '#ffc93d', '#3ddc6e', '#c77dff', '#22d3e0', '#8f7bff'];
const FONT = '600 12px Kanit, sans-serif';

export function fit(cv) {
  const r = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); cv._dirty = true; }
  const g = cv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); return [g, w, h];
}
const band = (arr, i, n) => { let m = 0; for (let k = i; k < i + n; k++) if (arr[k] > m) m = arr[k]; return m / 255; };

// คลื่นเสียงวิ่งผ่านเข็มกลางจอ แกนเวลาหารด้วยความเร็ว สองเด็คที่ BPM ตรงกันเส้นบีตจึงตรงกัน
export function zoom(cv, d, up) {
  const [g, w, h] = fit(cv), pps = Math.max(70, w / 11), c = TINT[d.id];
  g.fillStyle = '#0d0b0e'; g.fillRect(0, 0, w, h);
  const hint = d.src?.ad ? 'โฆษณาจาก YouTube กำลังเล่น จบแล้วเพลงพร้อมทันที กดข้ามในจอวิดีโอได้' : d.hint;
  let said = false; const say = (text) => { said = true; g.font = '500 14px Kanit, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#0d0b0e'; g.fillRect(8, h / 2 - 14, g.measureText(text).width + 16, 28); g.fillStyle = '#fff'; g.fillText(text, 16, h / 2); };
  if (d.track && d.duration) {
    const pos = d.pos(), X = (t) => w / 2 + (t - pos) / d.tempo * pps, t0 = pos - w / 2 / pps * d.tempo, t1 = pos + w / 2 / pps * d.tempo;
    if (d.loop.on) { g.fillStyle = 'rgba(255,198,26,.24)'; g.fillRect(X(d.loop.in), 0, X(d.loop.out) - X(d.loop.in), h); }
    const pk = d.kind === 'file' && d.track.peaks, base = up ? h : 0, dir = up ? -1 : 1;
    if (pk) {
      const n = 2, per = n / PEAK_RATE, bw = Math.max(1, per / d.tempo * pps - 0.35);
      [['low', 0.94, 0], ['mid', 0.72, 1], ['high', 0.5, 2]].forEach(([k, s, i]) => {
        g.fillStyle = BANDS[i]; g.beginPath();
        for (let q = Math.max(0, Math.floor(t0 / per)); q < Math.min(pk.low.length / n, t1 / per); q++) { const v = band(pk[k], q * n, n) * s * h; if (v > 0.5) g.rect(X(q * per), base, bw, dir * v); }
        g.fill();
      });
    }
    if (d.bpm) {
      for (let b = Math.ceil(d.beatAt(Math.max(0, t0))); ; b++) {
        const t = d.offset + b * d.beat; if (t > Math.min(t1, d.duration)) break;
        const x = X(t), bar = ((b % 4) + 4) % 4 === 0;
        if (!pk) { g.fillStyle = b % 2 ? c[0] : c[1]; g.globalAlpha = bar ? 1 : 0.5; const bh = bar ? h * 0.62 : h * 0.34; g.fillRect(x, up ? h - bh : 0, d.beat / d.tempo * pps * 0.55, bh); g.globalAlpha = 1; }
        g.fillStyle = bar ? '#fff' : 'rgba(255,255,255,.4)'; const tk = bar ? 14 : 6; g.fillRect(x - 0.5, up === !!pk ? 0 : h - tk, bar ? 2 : 1, tk);
      }
    } else if (!pk) say(hint || (d.kind === 'file' ? 'กำลังหา BPM…' : 'ยังไม่รู้จังหวะ กด AUTO ให้เว็บฟังหา BPM เอง หรือเคาะ TAP 8 ครั้งขึ้นไป'));
    if (d.bpm && hint) say(hint);
    if (d.start && d.start > t0 && d.start < t1) mark(g, X(d.start), h);
    d.cues.forEach((t, i) => { if (t != null && t > t0 && t < t1) flag(g, X(t), up ? 0 : h - 16, i + 1, h); });
  } else if (hint) say(hint); // เพลงใหม่ที่ยังไม่รู้ความยาว โฆษณาขึ้นก่อนเสมอ
  if (!said) { g.fillStyle = HEAD; g.fillRect(w / 2 - 1, 0, 2, h); }
}
// จุดเริ่มเพลง: สามเหลี่ยมเขียวชี้ไปทางขวา
function mark(g, x, h) { g.fillStyle = '#3ddc6e'; g.fillRect(x, 0, 1.5, h); g.beginPath(); g.moveTo(x, h / 2 - 7); g.lineTo(x + 11, h / 2); g.lineTo(x, h / 2 + 7); g.fill(); }
function flag(g, x, y, n, h) { g.fillStyle = PAD[n - 1]; g.fillRect(x, 0, 1.5, h); g.fillRect(x, y, 15, 16); g.fillStyle = '#0d0b0e'; g.font = FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(n, x + 7.5, y + 9); }

export function overview(cv, d) {
  const [g, w, h] = fit(cv), c = TINT[d.id], pk = d.kind === 'file' && d.track?.peaks, dur = d.duration;
  if (cv._dirty || cv._pk !== pk) {
    cv._dirty = false; cv._pk = pk; const o = (cv._img ??= document.createElement('canvas')); o.width = cv.width; o.height = cv.height;
    const q = o.getContext('2d'); q.setTransform(cv.width / w, 0, 0, cv.width / w, 0, 0); q.fillStyle = '#0d0b0e'; q.fillRect(0, 0, w, h);
    if (pk) { const n = pk.low.length / w; [['low', 1, 0], ['mid', 0.7, 1], ['high', 0.45, 2]].forEach(([k, s, i]) => { q.fillStyle = BANDS[i]; for (let x = 0; x < w; x++) { const v = band(pk[k], Math.floor(x * n), Math.ceil(n)) * s * (h - 4); q.fillRect(x, h - v, 1, v); } }); }
  }
  g.drawImage(cv._img, 0, 0, w, h); if (!d.track || !dur) return;
  const x = d.pos() / dur * w;
  if (pk) { g.fillStyle = 'rgba(13,11,14,.62)'; g.fillRect(0, 0, x, h); }
  else { g.fillStyle = c[1]; g.fillRect(0, h - 10, x, 10); g.fillStyle = 'rgba(255,255,255,.35)'; for (let m = 60; m < dur; m += 60) g.fillRect(m / dur * w, h - 14, 1, 14); }
  if (d.loop.on) { g.fillStyle = 'rgba(255,198,26,.55)'; g.fillRect(d.loop.in / dur * w, 0, Math.max(2, (d.loop.out - d.loop.in) / dur * w), h); }
  if (d.start) mark(g, d.start / dur * w, h);
  d.cues.forEach((t, i) => { if (t != null) flag(g, t / dur * w, 0, i + 1, h); });
  g.fillStyle = HEAD; g.fillRect(x - 1, 0, 2, h);
}

// จอของเด็คตอนเล่นไฟล์: แท่งความถี่
export function spectrum(cv, d) {
  const [g, w, h] = fit(cv), an = d.channel.meter, buf = (cv._b ??= new Uint8Array(an.frequencyBinCount)); an.getByteFrequencyData(buf);
  g.fillStyle = '#0d0b0e'; g.fillRect(0, 0, w, h); const n = 24, bw = w / n;
  for (let i = 0; i < n; i++) {
    const a = Math.floor(1 + 340 * (i / n) ** 2.1), b = Math.max(a + 1, Math.floor(1 + 340 * ((i + 1) / n) ** 2.1)); let m = 0; for (let k = a; k < b; k++) m = Math.max(m, buf[k]);
    const seg = Math.round(m / 255 * 14); for (let s = 0; s < 14; s++) { g.fillStyle = s < seg ? (s > 11 ? '#ff3b30' : TINT[d.id][s > 7 ? 1 : 0]) : '#1d191f'; g.fillRect(i * bw + 1.5, h - (s + 1) * (h / 14) + 1.5, bw - 3, h / 14 - 3); }
  }
}
