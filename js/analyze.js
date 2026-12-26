// วิเคราะห์เพลง: BPM + จุดเริ่มบีต + คลื่นเสียง 3 ย่าน (ฟังก์ชันล้วน ใช้ได้ทั้งใน worker และ node)
export const PEAK_RATE = 150;

export function peaks(x, sr) {
  const n = Math.ceil(x.length / sr * PEAK_RATE), low = new Uint8Array(n), mid = new Uint8Array(n), high = new Uint8Array(n);
  const kl = 1 - Math.exp(-2 * Math.PI * 180 / sr), kh = 1 - Math.exp(-2 * Math.PI * 3000 / sr);
  let a = 0, b = 0, top = 0.05; for (const v of x) if (Math.abs(v) > top) top = Math.abs(v);
  const k = 255 / top; // ปรับให้เพลงเบาก็เห็นคลื่นเต็มจอ
  for (let j = 0, i = 0; j < n; j++) {
    const end = Math.min(x.length, Math.floor((j + 1) * sr / PEAK_RATE)); let l = 0, m = 0, h = 0;
    for (; i < end; i++) {
      a += (x[i] - a) * kl; b += (x[i] - b) * kh;
      l = Math.max(l, Math.abs(a)); m = Math.max(m, Math.abs(b - a)); h = Math.max(h, Math.abs(x[i] - b));
    }
    low[j] = Math.min(255, l * k * 1.15); mid[j] = Math.min(255, m * k); high[j] = Math.min(255, h * k * 1.15);
  }
  return { low, mid, high };
}

// ความดังทุก 5ms แยกย่านต่ำ (กระเดื่อง) กับย่านสูง (แฮท/สแนร์) เทียบกับจุดที่ดังสุด ผลจะได้ไม่ขึ้นกับเฟดเดอร์
export const FR = 200;
export function levels(x, sr) {
  const n = Math.floor(x.length / sr * FR), lo = new Float32Array(n), hi = new Float32Array(n), kl = 1 - Math.exp(-2 * Math.PI * 150 / sr);
  let top = 1e-4, a = 0, i = 0; for (const v of x) if (Math.abs(v) > top) top = Math.abs(v);
  for (let j = 0; j < n; j++) {
    const end = Math.floor((j + 1) * sr / FR), m = end - i; let el = 0, eh = 0;
    for (; i < end; i++) { a += (x[i] - a) * kl; const h = x[i] - a; el += a * a; eh += h * h; }
    lo[j] = Math.sqrt(el / m) / top; hi[j] = Math.sqrt(eh / m) / top;
  }
  return { lo, hi };
}
// จังหวะที่เสียง "เพิ่งดังขึ้น"
function onsets(level) {
  const rise = (v, f) => { let p = 0; return v.map((x) => { const y = f(x), up = Math.max(0, y - p); p += (y - p) * 0.6; return up; }); };
  const log = (x) => Math.log1p(300 * x), same = (x) => x, l = rise(level.lo, log), h = rise(level.hi, log);
  const env = l.map((v, i) => v * 1.5 + h[i]), mean = env.reduce((a, b) => a + b, 0) / (env.length || 1);
  for (let i = 0; i < env.length; i++) env[i] -= mean;
  // env (สเกลล็อก) ใช้หา BPM ส่วน lo/hi (ความดังจริง) ใช้วางเส้นบีต
  const lo = rise(level.lo, same), hi = rise(level.hi, same);
  return { env, lo, hi };
}

// พับเข้าหนึ่งบีต: at = ตำแหน่งที่เสียงลงแรงสุด (0-1 บีต), sharp = คมแค่ไหน
function foldPeak(env, period) {
  const B = 120, fold = new Float32Array(B);
  for (let i = 0; i < env.length; i++) fold[Math.floor((i % period) / period * B) % B] += env[i];
  let top = -Infinity, k = 0, sum = 0;
  for (let i = 0; i < B; i++) { sum += fold[i]; const v = fold[i] + 0.6 * (fold[(i + 1) % B] + fold[(i + B - 1) % B]); if (v > top) { top = v; k = i; } }
  return { at: (k + 0.5) / B, sharp: top / (Math.abs(sum) / B * 2.2 + 1e-9), fold };
}
export function phases(x, sr, bpm) { const { lo, hi } = onsets(levels(x, sr)), p = FR * 60 / bpm; return { lo: foldPeak(lo, p), hi: foldPeak(hi, p) }; }

// rate = ความเร็วที่เพลงกำลังเล่น: คืน BPM ของตัวเพลง ส่วน offset เป็นวินาทีของเสียงที่ส่งเข้ามา
// down = จำนวนบีตจาก offset ถึงบีตแรกของท่อน (null = ไม่แน่ใจ)
export function tempo(x, sr, o = {}) { const l = levels(x, sr), r = tempoOf(l, o); if (r) r.down = downbeat(l, r.bpm * (o.rate ?? 1), r.offset); return r; }
export function tempoOf(level, { rate = 1, snap = 0.06 } = {}) {
  const { env, lo, hi } = onsets(level), n = env.length;
  if (n < FR * 6) return null;
  const ac = (lag) => { let s = 0; for (let i = lag; i < n; i++) s += env[i] * env[i - lag]; return s / (n - lag); };
  const e0 = ac(0); if (!(e0 > 1e-6)) return null;
  const cache = new Map(), at = (lag) => { if (!cache.has(lag)) cache.set(lag, ac(lag)); return cache.get(lag); };
  const near = (lag) => { const k = Math.round(lag); return Math.max(at(k - 1), at(k), at(k + 1)); };
  let best = 0, coarse = 0;
  // ไล่คาบแบบทศนิยม เพราะคาบที่ปัดเป็นเฟรมเต็มจะเลื่อนหลุดยอดเมื่อคูณถึงระดับ 1-2 ห้อง ซึ่งเป็นตัวแยกจังหวะสามออกจากสี่
  for (let song = 70; song <= 185; song *= 1.0025) {
    const lag = FR * 60 / song, a1 = near(lag), a2 = near(lag * 2), a4 = near(lag * 4);
    const odd = a1 < 0.15 * Math.max(a2, a4) ? 0.7 : 1; // ซ้ำที่ 2-4 บีตแต่ไม่ซ้ำที่ 1 บีต = น่าจะเป็นตัวหลอก
    const score = odd * (a1 + a2 + 1.5 * a4 + 1.5 * near(lag * 8)) * Math.exp(-0.5 * (Math.log2(song / 125) / 0.55) ** 2);
    if (score > best) { best = score; coarse = song; }
  }
  if (!coarse) return null;
  // ขยายความละเอียดด้วยพลังงานฟูริเยร์ที่ความถี่บีตและฮาร์มอนิก
  const power = (bpm) => {
    let sum = 0;
    for (const h of [1, 2, 4]) {
      const w = 2 * Math.PI * h * bpm / 60 / FR, cw = Math.cos(w), sw = Math.sin(w); let c = 1, s = 0, re = 0, im = 0;
      for (let i = 0; i < n; i++) { re += env[i] * c; im += env[i] * s; const t = c * cw - s * sw; s = s * cw + c * sw; c = t; }
      sum += Math.hypot(re, im);
    }
    return sum;
  };
  let bpm = coarse;
  for (const [span, step] of [[0.02, 0.0012], [0.0014, 0.0001]]) {
    let top = -1, pick = bpm;
    for (let k = -span; k <= span; k += step) { const b = bpm * (1 + k), p = power(b); if (p > top) { top = p; pick = b; } }
    bpm = pick;
  }
  const song = bpm / rate, fixed = Math.abs(song - Math.round(song)) < snap ? Math.round(song) : Math.round(song * 100) / 100;
  bpm = fixed * rate;
  // วางเส้นบีต: ใช้พลังงานจริงให้เสียงที่ลงหนักสุดชนะ และให้กระเดื่องสำคัญกว่าแฮท ไม่งั้นจะไปเกาะเสียงสวนจังหวะ
  const period = FR * 60 / bpm, k = foldPeak(lo.map((v, i) => 3 * v * v + hi[i] * hi[i]), period).at;
  return { bpm: fixed, exact: song, offset: k * 60 / bpm, confidence: Math.min(1, near(period) / e0) };
}

// หาบีตแรกของห้อง/ท่อน จากจุดที่เพลงเปลี่ยนท่อน (กลองเข้า เบสหาย ดรอป) ซึ่งแทบทุกเพลงลงตรงต้นห้องเสมอ
// คืนจำนวนบีตที่ต้องเลื่อนจาก offset (0-15.5) ลงท้าย .5 = เส้นบีตเดิมไปเกาะเสียงสวนจังหวะ, null = หลักฐานไม่พอ
export function downbeat({ lo, hi }, bpm, offset) {
  const q = FR * 15 / bpm, o = offset * FR - q / 2, n = Math.floor((lo.length - o) / q), w = 16; if (n < 3 * w) return null; // ช่องละ 1/4 บีต เทียบ 1 ห้องก่อนกับหลัง
  const nov = new Float32Array(n + 1);
  for (const v of [lo, hi]) {
    const e = new Float64Array(n); let mean = 0;
    for (let k = 0; k < n; k++) { const a = Math.max(0, Math.round(o + k * q)), b = Math.round(o + (k + 1) * q); for (let i = a; i < b; i++) e[k] += v[i] ** 2 / (b - a); mean += e[k] / n; }
    const L = new Float64Array(n + 1); e.forEach((x, k) => { L[k + 1] = L[k] + 10 * Math.log10(x + mean * 0.01 + 1e-12); });
    for (let k = w; k <= n - w; k++) nov[k] += Math.abs(L[k + w] - 2 * L[k] + L[k - w]) / w;
  }
  const bin = new Float32Array(32), put = (h, v) => { bin[((h % 32) + 32) % 32] += v; }; let top = 0;
  for (let k = w; k <= n - w; k++) {
    let peak = nov[k] > 1.5; for (let j = Math.max(0, k - 8); peak && j <= Math.min(n, k + 8); j++) if (nov[j] > nov[k] || (nov[j] === nov[k] && j < k)) peak = false;
    if (!peak) continue; const v = nov[k] / 2; top = Math.max(top, nov[k]); put(Math.floor(k / 2), v); put(Math.ceil(k / 2), v);
  }
  const bar = Array.from({ length: 8 }, (_, h) => bin[h] + bin[h + 8] + bin[h + 16] + bin[h + 24]), all = bar.reduce((a, b) => a + b, 0), half = (bar[1] + bar[3] + bar[5] + bar[7]) / all;
  const best = [0, 1, 2, 3, 4, 5, 6, 7].filter((h) => h % 2 === (half > 0.6 ? 1 : 0)).reduce((a, b) => (bar[b] > bar[a] ? b : a));
  if (top < 5 || bar[best] < 0.3 * all) return null;
  return [best, best + 8, best + 16, best + 24].reduce((a, b) => (bin[b] > bin[a] ? b : a)) / 2;
}

// เส้นตรงที่ฟิตกับการเคาะ: คืน BPM กับจุดเริ่มบีตในเวลาเพลง
export function fitTaps(taps) {
  if (taps.length < 4) return null;
  const gaps = taps.slice(1).map((t, i) => t - taps[i]).filter((g) => g > 0.2 && g < 1.5).sort((a, b) => a - b);
  if (!gaps.length) return null;
  let period = gaps[gaps.length >> 1], start = taps[0], idx = [];
  const fit = () => {
    const n = idx.length, mx = idx.reduce((a, b) => a + b) / n, my = idx.reduce((a, _, i) => a + taps[i], 0) / n;
    let num = 0, den = 0; idx.forEach((x, i) => { num += (x - mx) * (taps[i] - my); den += (x - mx) ** 2; });
    if (den) { period = num / den; start = my - period * mx; }
  };
  // นับบีตไปทีละเคาะโดยฟิตใหม่ทุกครั้ง ช่วงเว้นยาวกลางเพลงจะได้ไม่นับผิด
  taps.forEach((t, i) => { idx.push(i ? Math.max(idx[i - 1] + 1, Math.round((t - start) / period)) : 0); if (i > 2) fit(); });
  // ปัดเป็นเลขกลมเฉพาะเมื่อต่างกันไม่เกินความคลาดเคลื่อนของมือ (2 SE) ยิ่งเคาะนานยิ่งเชื่อทศนิยมได้
  let bpm = 60 / period;
  const n = taps.length, mx = idx.reduce((a, b) => a + b) / n, den = idx.reduce((s, x) => s + (x - mx) ** 2, 0);
  const sd = Math.sqrt(taps.reduce((s, t, i) => s + (t - start - idx[i] * period) ** 2, 0) / Math.max(1, n - 2));
  const se = bpm * (sd / Math.sqrt(den)) / period;
  if (Math.abs(bpm - Math.round(bpm)) < Math.min(0.5, Math.max(0.1, 2 * se))) {
    bpm = Math.round(bpm); const p = 60 / bpm;
    start = taps.reduce((s, t, i) => s + t - idx[i] * p, 0) / n;
  }
  const p = 60 / bpm;
  return { bpm: Math.round(bpm * 100) / 100, offset: ((start % p) + p) % p };
}

// เสียงกวาด 15-19kHz สั้นๆ เบาๆ ไว้จับเวลาว่าเสียงที่ปล่อยออกไปวนกลับมาถึงตัวฟังช้าแค่ไหน
export function chirp(sr) {
  const n = Math.round(sr * 0.1), x = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / sr; x[i] = Math.sin(2 * Math.PI * (15000 * t + 20000 * t * t)) * Math.sin(Math.PI * i / n) ** 2; }
  return x;
}
export function findChirp(x, sr, at) {
  const c = chirp(sr), from = Math.max(0, Math.round(at * sr)), lags = Math.min(Math.round(sr * 0.9), x.length - from - c.length);
  let top = 0, lag = 0, sum = 0;
  for (let k = 0; k < lags; k++) { let s = 0; for (let i = 0; i < c.length; i++) s += c[i] * x[from + k + i]; s = Math.abs(s); sum += s * s; if (s > top) { top = s; lag = k; } }
  return { delay: lag / sr, score: top / (Math.sqrt(sum / lags) || 1) };
}

// หาคีย์เพลง: รวมพลังงานของแต่ละโน้ต (12 เสียง) ทั้งเพลง แล้วเทียบกับแบบของ 24 คีย์ คืนรหัสวงล้อ Camelot เช่น 8A
const MAJOR = [1.2, 0, 1, 0, 1, 1, 0, 1.1, 0, 1, 0, 1], MINOR = [1.2, 0, 1, 1, 0, 1, 0, 1.1, 1, 0, 1, 0], BANDS = [[60, 150, 0.5], [150, 400, 1], [400, 1000, 1], [1000, 2000, 1]];
const NOTE = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const wheel = (pc, minor) => `${((pc + (minor ? 3 : 0)) * 7 + 7) % 12 + 1}${minor ? 'A' : 'B'}`;
export const keyName = (code) => { for (const minor of [0, 1]) for (let p = 0; p < 12; p++) if (wheel(p, minor) === code) return NOTE[p] + (minor ? 'm' : ''); return ''; };
// มิกซ์แล้วไม่เพี้ยนกัน = เลขเดียวกัน หรือตัวอักษรเดียวกันแล้วเลขติดกัน
export const mixable = (a, b) => { if (!a || !b) return false; const d = Math.abs(parseInt(a) - parseInt(b)); return d === 0 || (a.at(-1) === b.at(-1) && (d === 1 || d === 11)); };

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const w = -2 * Math.PI / len, cw = Math.cos(w), sw = Math.sin(w), half = len >> 1;
    for (let i = 0; i < n; i += len) { let c = 1, s = 0; for (let k = i; k < i + half; k++) { const q = k + half, a = re[q] * c - im[q] * s, b = re[q] * s + im[q] * c; re[q] = re[k] - a; im[q] = im[k] - b; re[k] += a; im[k] += b; const t = c * cw - s * sw; s = s * cw + c * sw; c = t; } }
  }
}
export function chroma(x, sr) {
  // ย่อเหลือราว 11-12kHz พอสำหรับโน้ตดนตรี แล้วเก็บเฉพาะยอดความถี่ 60-2000Hz
  const D = Math.max(1, Math.round(sr / 11500)), T = 8 * D, tap = Float32Array.from({ length: T }, (_, i) => { const u = (i - (T - 1) / 2) / D; return (u ? Math.sin(Math.PI * 0.9 * u) / (Math.PI * u) : 0.9) * (0.5 - 0.5 * Math.cos(2 * Math.PI * (i + 0.5) / T)) / D; });
  const N = 8192, rate = sr / D, n = Math.floor((x.length - T) / D), hop = Math.max(N / 2, Math.floor((n - N) / 400)), fine = new Float64Array(120); // 10 ช่องต่อเสียง ไว้หาว่าเพลงจูนเพี้ยนไปเท่าไร
  for (let at = 0; at + N <= n; at += hop) {
    const re = new Float32Array(N), im = new Float32Array(N);
    for (let i = 0; i < N; i++) { let s = 0; const o = (at + i) * D; for (let k = 0; k < T; k++) s += x[o + k] * tap[k]; re[i] = s * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); }
    fft(re, im);
    for (const [f0, f1, w] of BANDS) { // แต่ละย่านมีน้ำหนักเท่ากัน กระเดื่องกับแฮทจะได้ไม่กลบโน้ต
      const m = (k) => Math.hypot(re[k], im[k]), hits = []; let top = 1e-3, sum = 1e-9;
      for (let k = Math.ceil(f0 * N / rate); k <= f1 * N / rate; k++) {
        const v = m(k), p = m(k - 1), q = m(k + 1); top = Math.max(top, v); if (v <= p || v < q) continue;
        const a = Math.log(p + 1e-12), b = Math.log(v), c = Math.log(q + 1e-12); hits.push([(k + 0.5 * (a - c) / (a - 2 * b + c)) * rate / N, v]);
      }
      const loud = hits.filter(([, v]) => v > top * 0.15); for (const [, v] of loud) sum += v;
      for (const [f, v] of loud) fine[((Math.round(120 * Math.log2(f / 261.6256)) % 120) + 120) % 120] += w * v / sum;
    }
  }
  let re = 0, im = 0; fine.forEach((v, i) => { re += v * Math.cos(2 * Math.PI * i / 10); im += v * Math.sin(2 * Math.PI * i / 10); });
  const tune = Math.atan2(im, re) / (2 * Math.PI) * 10, out = new Float64Array(12); // เพลงที่จูนไม่ตรง A=440 เลื่อนกลับก่อนนับ
  fine.forEach((v, i) => { out[((Math.round((i - tune) / 10) % 12) + 12) % 12] += v; });
  return out.map((v, i) => Math.max(0, v - 0.1 * out[(i + 8) % 12])); // หักโอเวอร์โทนที่ 5 ซึ่งดังเป็นโน้ตหลอกสูงขึ้นไปคู่สามเมเจอร์
}
export function keyOf(x, sr) { return keyFrom(chroma(x, sr)); }
export function keyFrom(c) {
  const norm = (v) => { const m = v.reduce((a, b) => a + b, 0) / 12, d = Array.from(v, (y) => y - m), s = Math.hypot(...d) || 1; return d.map((y) => y / s); }, u = norm(c), all = [];
  for (const [minor, prof] of [[0, norm(MAJOR)], [1, norm(MINOR)]]) for (let p = 0; p < 12; p++) all.push([prof.reduce((s, v, i) => s + v * u[(i + p) % 12], 0), wheel(p, minor)]);
  all.sort((a, b) => b[0] - a[0]); return all[0][0] > 0.35 ? all[0][1] : null; // เสียงที่ไม่มีโน้ตชัด (กลองล้วน) ไม่ตอบ
}
