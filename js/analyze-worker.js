import { peaks, tempo, phases, findChirp, keyOf } from './analyze.js';
onmessage = ({ data: { id, kind, x, sr, at, rate, snap } }) => {
  if (kind === 'delay') return postMessage({ id, ...findChirp(x, sr, at) });
  if (kind === 'phase') return postMessage({ id, ...phases(x, sr, rate) });
  if (kind === 'tempo') return postMessage({ id, tempo: tempo(x, sr, { rate, snap }) });
  if (kind === 'key') return postMessage({ id, key: keyOf(x, sr) });
  const p = peaks(x, sr);
  postMessage({ id, peaks: p, tempo: tempo(x, sr), key: keyOf(x, sr) }, [p.low.buffer, p.mid.buffer, p.high.buffer]);
};
