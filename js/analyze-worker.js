import { peaks, tempo, phases, findChirp } from './analyze.js';
onmessage = ({ data: { id, kind, x, sr, at, rate, snap } }) => {
  if (kind === 'delay') return postMessage({ id, ...findChirp(x, sr, at) });
  if (kind === 'phase') return postMessage({ id, ...phases(x, sr, rate) });
  if (kind === 'tempo') return postMessage({ id, tempo: tempo(x, sr, { rate, snap }) });
  const p = peaks(x, sr);
  postMessage({ id, peaks: p, tempo: tempo(x, sr) }, [p.low.buffer, p.mid.buffer, p.high.buffer]);
};
