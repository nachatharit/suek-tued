// แยกเสียงร้องออกจากดนตรี ทำในเครื่องผู้ใช้ทั้งหมด เพลงไม่ถูกส่งออกไปไหน
// โมเดล Spleeter 2 stems ของ Deezer (MIT) รันด้วย onnxruntime-web โหลดเมื่อกดใช้ครั้งแรกแล้วเก็บไว้ในเบราว์เซอร์
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/', HF = 'https://huggingface.co/csukuangfj/sherpa-onnx-spleeter-2stems-fp16/resolve/93ba771920ade509f8cbd6825b1a90856c797e08/';
const RATE = 44100, N = 4096, HOP = 1024, FRAMES = 512, BINS = 1024, WIN = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
const COS = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N)), SIN = Float32Array.from({ length: N / 2 }, (_, i) => Math.sin(2 * Math.PI * i / N));
const REV = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 1; b < N; b <<= 1) r = (r << 1) | (i & b ? 1 : 0); return r; });

// dir = -1 ไปหน้า, 1 ย้อนกลับ (ยังไม่หาร N)
function fft(re, im, dir) {
  for (let i = 0; i < N; i++) { const j = REV[i]; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
  for (let half = 1, step = N / 2; half < N; half <<= 1, step >>= 1) for (let i = 0; i < N; i += half * 2) for (let k = 0; k < half; k++) {
    const c = COS[k * step], s = dir * SIN[k * step], p = i + k, q = p + half, a = re[q] * c - im[q] * s, b = re[q] * s + im[q] * c;
    re[q] = re[p] - a; im[q] = im[p] - b; re[p] += a; im[p] += b;
  }
}
// แปลงอัตราแซมเปิลแบบ sinc 32 จุด
export function resample(x, from, to) {
  if (from === to) return x;
  const gcd = (a, b) => (b ? gcd(b, a % b) : a), g = gcd(from, to), up = to / g, down = from / g, T = 32, fc = Math.min(1, to / from) * 0.95, n = Math.floor(x.length * up / down), y = new Float32Array(n);
  const tap = new Float32Array(up * T); for (let p = 0; p < up; p++) for (let k = 0; k < T; k++) { const u = k - T / 2 + 1 - p / up; tap[p * T + k] = (u ? Math.sin(Math.PI * fc * u) / (Math.PI * u) : fc) * (0.5 + 0.5 * Math.cos(Math.PI * Math.max(-1, Math.min(1, u / (T / 2))))); }
  for (let i = 0; i < n; i++) { const at = i * down, c = Math.floor(at / up) - T / 2 + 1, p = (at % up) * T; let s = 0; for (let k = Math.max(0, -c); k < T && c + k < x.length; k++) s += x[c + k] * tap[p + k]; y[i] = s; }
  return y;
}

// คืนเสียงร้องสองช่อง (ดนตรี = เพลงเดิมลบเสียงร้อง) run(ชื่อโมเดล, ขนาดสเปกตรัม) -> สเปกตรัมที่โมเดลเดา
export async function vocals(l, r, run, progress = () => {}) {
  const n = l.length, frames = Math.ceil((n + N) / HOP), out = [new Float32Array(n), new Float32Array(n)], parts = Math.ceil(frames / FRAMES), X = new Float32Array(2 * FRAMES * BINS);
  const RE = Array.from({ length: FRAMES }, () => new Float32Array(N)), IM = Array.from({ length: FRAMES }, () => new Float32Array(N));
  for (let part = 0; part < parts; part++) {
    for (let f = 0; f < FRAMES; f++) {
      const re = RE[f], im = IM[f], at = (part * FRAMES + f) * HOP - N + HOP; // สองช่องในการแปลงครั้งเดียว: ซ้าย = จริง ขวา = จินตภาพ
      for (let i = 0; i < N; i++) { const q = at + i, w = q >= 0 && q < n ? WIN[i] : 0; re[i] = w && l[q] * w; im[i] = w && r[q] * w; }
      fft(re, im, -1);
      for (let k = 0; k < BINS; k++) { const m = (N - k) % N, a = re[k], b = im[k], c = re[m], d = im[m]; X[f * BINS + k] = Math.hypot(a + c, b - d) / 2; X[(FRAMES + f) * BINS + k] = Math.hypot(b + d, c - a) / 2; }
    }
    const [V, A] = await run(X);
    for (let f = 0; f < FRAMES; f++) {
      const re = RE[f], im = IM[f], at = (part * FRAMES + f) * HOP - N + HOP; if (at >= n) break;
      for (let k = 0; k < BINS; k++) {
        const m = (N - k) % N, i = f * BINS + k, j = i + FRAMES * BINS, gl = (V[i] ** 2 + 5e-11) / (V[i] ** 2 + A[i] ** 2 + 1e-10), gr = (V[j] ** 2 + 5e-11) / (V[j] ** 2 + A[j] ** 2 + 1e-10);
        const lr = (re[k] + re[m]) / 2 * gl, li = (im[k] - im[m]) / 2 * gl, rr = (im[k] + im[m]) / 2 * gr, ri = (re[m] - re[k]) / 2 * gr;
        re[k] = lr - ri; im[k] = li + rr; re[m] = lr + ri; im[m] = rr - li;
      }
      re.fill(0, BINS, N - BINS + 1); im.fill(0, BINS, N - BINS + 1); // เกิน 11kHz ให้เป็นของดนตรี
      fft(re, im, 1); const g = 1 / N / 1.5;
      for (let i = Math.max(0, -at); i < N && at + i < n; i++) { const w = WIN[i] * g; out[0][at + i] += re[i] * w; out[1][at + i] += im[i] * w; }
    }
    progress((part + 1) / parts);
  }
  return out;
}

let model;
async function open(say) {
  const files = ['vocals.fp16.onnx', 'accompaniment.fp16.onnx'].map((f) => HF + f).concat(`${ORT}ort-wasm-simd-threaded.wasm`), box = await caches.open('tued-stems'), got = files.map(() => 0);
  const data = await Promise.all(files.map(async (url, i) => {
    const old = await box.match(url); if (old) return old.arrayBuffer();
    const res = await fetch(url); if (!res.ok) throw new Error(`โหลดไม่ได้ ${res.status}`);
    const parts = [], rd = res.body.getReader(); for (let c; !(c = await rd.read()).done;) { parts.push(c.value); got[i] += c.value.length; say({ mb: got.reduce((a, b) => a + b) / 1e6 }); }
    const blob = new Blob(parts); await box.put(url, new Response(blob)); return blob.arrayBuffer();
  }));
  const ort = await import(`${ORT}ort.wasm.min.mjs`); Object.assign(ort.env.wasm, { wasmPaths: ORT, wasmBinary: data[2], numThreads: 1 });
  const nets = []; for (const d of data.slice(0, 2)) nets.push(await ort.InferenceSession.create(new Uint8Array(d), { executionProviders: ['wasm'] }));
  return async (x) => { const o = []; for (const s of nets) o.push((await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [2, 1, FRAMES, BINS]) }))[s.outputNames[0]].data); return o; };
}
globalThis.onmessage = async ({ data: { id, l, r, sr } }) => {
  try {
    const run = await (model ??= open((p) => postMessage({ id, ...p }))), [a, b] = await vocals(resample(l, sr, RATE), resample(r, sr, RATE), run, (p) => postMessage({ id, p }));
    const pcm = [a, b].map((x) => { const y = resample(x, RATE, sr), z = new Int16Array(l.length); for (let i = 0; i < z.length; i++) z[i] = Math.max(-32768, Math.min(32767, (y[i] ?? 0) * 32768)); return z; }); // 16 บิตพอ และกินแรมครึ่งเดียว
    postMessage({ id, ch: pcm }, pcm.map((z) => z.buffer));
  } catch (e) { model = null; postMessage({ id, error: String(e.message ?? e) }); }
};
