import { setMaster, masterMeter, rms, ctx } from './engine.js';
import { Deck, syncTo } from './deck.js';
import { Library } from './library.js';
import { Listener } from './listen.js';
import { AutoMix } from './automix.js';
import { pads, presets, rows, DrumMachine } from './sampler.js';
import { parseYouTube } from './youtube.js';
import { $, h, knob, digits, mmss, toast, icon } from './ui.js';
import { zoom, overview, spectrum } from './draw.js';
import { load, meta, save, YT } from './store.js';

const NAME = { A: 'แดง', B: 'น้ำเงิน' };
const FX = [['echo', 'ECHO'], ['reverb', 'REVERB'], ['flanger', 'FLANGER'], ['crush', 'CRUSH'], ['gate', 'GATE']];
const BEATS = [[0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1, '1'], [2, '2']];
const LOOPS = [[0.25, '¼'], [0.5, '½'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16']];
const lib = new Library(), drums = new DrumMachine(), decks = {}, ui = {};
let xfade = 0, sharp = load('sharp', false), masterVol = 0.9, ear = null;

const other = (d) => (d === decks.A ? decks.B : decks.A);
function leader() {
  const { A, B } = decks;
  if (A.synced && B.playing) return B; if (B.synced && A.playing) return A;
  if (A.playing && B.playing) return xfade <= 0 ? A : B;
  return A.playing ? A : B.playing ? B : null;
}

/* ---------- เด็ค ---------- */
function hold(btn, down, up) {
  btn.addEventListener('pointerdown', (e) => { if (e.button) return; btn.setPointerCapture(e.pointerId); down(e); });
  for (const t of ['pointerup', 'pointercancel']) btn.addEventListener(t, up);
}
function buildDeck(id) {
  const root = $(`#deck${id}`), u = (ui[id] = {}), video = h('div', { class: 'video' });
  const d = (decks[id] = new Deck(id, video));
  const B = (label, on, cls = '', title) => h('button', { type: 'button', class: cls, onclick: on, title }, label);
  u.title = h('h2'); u.by = h('p'); u.bpm = h('output', { class: 'digits big' }); u.el = h('output', { class: 'digits' }); u.rem = h('output', { class: 'digits' }); u.pct = h('output', { class: 'digits' });
  u.over = h('canvas', { class: 'over', title: 'คลิกเพื่อข้ามไปตำแหน่งนั้น', onclick: (e) => { if (d.duration) d.leap(e.offsetX / u.over.clientWidth * d.duration); } });
  u.art = h('div', { class: 'art' }); u.plate = h('div', { class: 'plate' }, u.art, h('div', { class: 'mark' }));
  u.jog = h('div', { class: 'jog', title: 'กลางแผ่น: สแครช / ขอบแผ่น: ดันจังหวะ' }, h('div', { class: 'disc' }), u.plate); jog(u.jog, d);
  u.spec = h('canvas', { class: 'spec' }); u.msg = h('div', { class: 'msg' });
  u.tempo = h('input', { type: 'range', class: 'v', min: -1000, max: 1000, value: 0, 'aria-label': `ความเร็วเด็ค${NAME[id]}`, id: `tempo${id}`, oninput: () => { d.synced = false; d.setTempo(1 - u.tempo.value / 1000 * d.range); d.applyFx(); paint(d); }, ondblclick: () => { d.synced = false; d.setTempo(1); d.applyFx(); paint(d); } });
  u.range = h('button', { type: 'button', class: 'mini', title: 'ช่วงความเร็ว', onclick: () => { d.range = { 0.08: 0.16, 0.16: 0.5, 0.5: 0.08 }[d.range]; paint(d); } });
  u.play = h('button', { type: 'button', class: 'play', 'aria-label': 'เล่น', onclick: () => press(d, 'play') }, icon('play'), icon('pause'));
  u.cue = h('button', { type: 'button', class: 'cue', title: 'หยุดอยู่: ตั้งจุดคิว หรือกดค้างเพื่อลองฟัง / เล่นอยู่: กลับไปจุดคิว' }, 'CUE'); hold(u.cue, () => d.cueDown(), () => d.cueUp());
  u.sync = B('SYNC', () => press(d, 'sync'), 'sync', 'ล็อกจังหวะให้ตรงกับอีกเด็ค');
  u.tap = h('button', { type: 'button', class: 'tap', title: 'เคาะตามจังหวะเพลงเพื่อหา BPM', onpointerdown: () => press(d, 'tap'), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { press(d, 'tap'); e.preventDefault(); } } }, 'TAP');
  u.auto = B('AUTO', () => { if (!d.track) toast(`ใส่เพลงในเด็ค${NAME[id]}ก่อน`); else ear.auto(d); }, 'autoBpm', 'ให้เว็บฟังเสียงแท็บนี้เพื่อหา BPM (ต้องกดอนุญาตครั้งแรก)');
  const nudge = (dir, l) => { const b = B(l, null, '', dir < 0 ? 'ดึงช้าลงนิด (กดค้างได้)' : 'ดันเร็วขึ้นนิด (กดค้างได้)'); let t; hold(b, () => { d.nudge(dir); t = setInterval(() => d.nudge(dir), 70); }, () => clearInterval(t)); return b; };
  u.pads = h('div', { class: 'row pads' }, d.cues.map((_, i) => h('button', { type: 'button', title: 'ว่าง: ตั้งจุด / ตั้งแล้ว: กระโดดไป / Shift+คลิก: ลบ', onclick: (e) => d.hot(i, e.shiftKey), oncontextmenu: (e) => { e.preventDefault(); d.hot(i, true); } }, h('b', {}, i + 1), h('span'))));
  u.loops = h('div', { class: 'row seg' }, LOOPS.map(([v, l]) => h('button', { type: 'button', value: v, onclick: () => { if (!d.setLoop(v)) toast(d.track ? 'ลูปต้องรู้ BPM ก่อน เคาะ TAP ตามจังหวะสัก 8 ครั้ง' : 'ใส่เพลงในเด็คนี้ก่อน'); } }, l)));
  u.fx = h('div', { class: 'row seg fxs' }, FX.map(([k, l]) => h('button', { type: 'button', value: k, onclick: () => { const f = d.fx; if (f.name === k) f.on = !f.on; else { f.name = k; f.on = true; } d.applyFx(); paint(d); } }, l)));
  u.fxBeat = h('select', { 'aria-label': 'ความยาวเอฟเฟกต์ (บีต)', onchange: (e) => { d.fx.beats = +e.target.value; d.applyFx(); } }, BEATS.map(([v, l]) => h('option', { value: v, selected: v === 0.5 }, `${l} บีต`)));
  u.wet = h('input', { type: 'range', class: 'hz', min: 0, max: 100, value: 50, 'aria-label': 'ปริมาณเอฟเฟกต์', oninput: () => { d.fx.wet = u.wet.value / 100; d.applyFx(); } });
  u.brake = B('BRAKE', () => d.brake(), '', 'แผ่นค่อยๆ หยุด'); u.spin = B('SPINBACK', () => d.spin(), '', 'หมุนแผ่นย้อน');
  const grid = (l, f, t) => B(l, () => { if (d.bpm) f(); else toast('ยังไม่มี BPM เคาะ TAP ตามจังหวะก่อน'); }, '', t);
  u.q = B('Q', () => { d.quantize = !d.quantize; paint(d); }, '', 'Quantize: คิวและการกระโดดเกาะบีตเสมอ');
  root.append(
    h('header', {}, h('b', { class: 'corner' }, NAME[id]), h('div', { class: 'name' }, u.title, u.by), h('div', { class: 'tempo' }, u.bpm, h('small', {}, 'BPM'))),
    u.over,
    h('div', { class: 'times' }, u.el, u.pct, u.rem),
    h('div', { class: 'stage' }, u.jog, h('div', { class: 'screen' }, video, u.spec, u.msg), h('div', { class: 'pitch' }, u.tempo, u.range)),
    h('div', { class: 'row trans' }, u.cue, u.play, u.sync, u.auto, u.tap, nudge(-1, '−'), nudge(1, '+')),
    u.pads,
    h('div', { class: 'pair' }, h('label', {}, 'ลูป'), u.loops, h('label', {}, 'ข้าม'), h('div', { class: 'row seg' }, [[-16, '−16'], [-4, '−4'], [4, '+4'], [16, '+16']].map(([n, l]) => B(l, () => d.jump(n), '', `ข้าม ${l} บีต`)))),
    h('div', { class: 'pair' }, h('label', {}, 'กริด'), h('div', { class: 'row seg' }, grid('÷2', () => d.setGrid(d.bpm / 2)), grid('×2', () => d.setGrid(d.bpm * 2)), grid('−.1', () => d.setGrid(+(d.bpm - 0.1).toFixed(2))), grid('+.1', () => d.setGrid(+(d.bpm + 0.1).toFixed(2))), grid('◂', () => d.setGrid(d.bpm, d.offset - 0.01), 'เลื่อนเส้นบีตไปซ้าย 10ms'), grid('▸', () => d.setGrid(d.bpm, d.offset + 0.01), 'เลื่อนเส้นบีตไปขวา 10ms'), grid('⇄', () => d.setGrid(d.bpm, d.offset + d.beat / 2), 'สลับครึ่งบีต: ใช้เมื่อเส้นบีตลงสวนจังหวะ'), u.q), h('label', {}, 'แผ่น'), h('div', { class: 'row seg' }, u.brake, u.spin)),
    h('div', { class: 'pair fxrow' }, h('label', {}, 'FX'), u.fx, u.fxBeat, u.wet),
  );
  d.addEventListener('change', () => { paint(d); if (u._bpm !== d.bpm) { u._bpm = d.bpm; lib.changed(); } });
  d.addEventListener('ready', () => { lib.changed(); });
  d.addEventListener('ended', () => auto.ended(d));
  d.addEventListener('fail', () => { toast(`เด็ค${NAME[id]}: ${d.error}`); lib.changed(); auto.failed(d); });
  root.addEventListener('dragover', (e) => { e.preventDefault(); root.classList.add('drop'); });
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('drop'); });
  root.addEventListener('drop', async (e) => { e.preventDefault(); root.classList.remove('drop'); const t = await dropped(e); if (t?.[0]) put(t[0], d); });
  paint(d);
}
function jog(el, d) {
  let last = null, edge = false, acc = 0, sent = 0; const ang = (e) => { const r = el.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2); };
  el.addEventListener('pointerdown', (e) => {
    if (d.status !== 'ready') return; const r = el.getBoundingClientRect(); el.setPointerCapture(e.pointerId); last = ang(e); acc = 0;
    edge = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) > r.width * 0.42;
    if (!edge) { d.scratching = true; if (d.kind === 'file') { ctx.resume(); d.file.send({ t: 'scratch', on: true }); } }
    el.classList.add('held');
  });
  el.addEventListener('pointermove', (e) => {
    if (last == null) return; const a = ang(e); let da = a - last; last = a; da -= Math.round(da / (2 * Math.PI)) * 2 * Math.PI; const sec = da / (2 * Math.PI) * 1.8;
    if (edge) { const x = sec * 0.12; if (d.synced && d.beat) d.phase += x / d.beat; else d.src.shift(x); } else if (d.kind === 'file') d.file.send({ t: 'scratchBy', d: sec });
    else { acc += sec; if (performance.now() - sent > 110 && Math.abs(acc) > 0.03) { sent = performance.now(); d.seek(d.pos() + acc); acc = 0; } }
  });
  for (const t of ['pointerup', 'pointercancel']) el.addEventListener(t, () => { if (last == null) return; last = null; el.classList.remove('held'); if (!edge) { d.scratching = false; if (d.kind === 'file') d.file.send({ t: 'scratch', on: false }); else if (acc) d.seek(d.pos() + acc); } });
}
function press(d, what) {
  if (!d.track) return toast(`ใส่เพลงในเด็ค${NAME[d.id]}ก่อน`);
  if (what === 'play') return d.play();
  if (what === 'tap') { if (!d.tap()) toast('กดเล่นก่อน แล้วเคาะ TAP ให้ตรงจังหวะเพลง'); return; }
  if (what === 'sync') {
    if (d.synced) { d.synced = false; return paint(d); }
    const o = other(d), need = !d.bpm ? d : !o.bpm ? o : null;
    if (need) return toast(need.track ? `เด็ค${NAME[need.id]}ยังไม่มี BPM กดเล่นแล้วกด AUTO หรือเคาะ TAP ก่อน` : `ใส่เพลงในเด็ค${NAME[need.id]}ก่อน`);
    o.synced = false; d.synced = true; d.phase = 0; d.aligned = 0; paint(o); paint(d);
  }
}
const on = (el, v) => { el.classList.toggle('on', !!v); el.setAttribute('aria-pressed', !!v); };
function paint(d) {
  const u = ui[d.id], t = d.track, yt = d.kind === 'yt', root = $(`#deck${d.id}`);
  u.title.textContent = t?.title ?? 'ยังไม่มีเพลง'; u.by.textContent = t ? t.author || ' ' : 'ลากเพลง ลิงก์ YouTube หรือไฟล์มาวางตรงนี้';
  root.classList.toggle('yt', yt); root.classList.toggle('file', d.kind === 'file'); root.classList.toggle('playing', d.playing);
  u.art.style.backgroundImage = t?.thumb ? `url("${t.thumb}")` : '';
  u.msg.textContent = d.status === 'loading' ? (d.src.ad ? '' : yt ? 'กำลังโหลดจาก YouTube…' : 'กำลังเปิดเพลง…') : d.status === 'error' ? d.error : d.status === 'empty' ? 'จอเด็ค' + NAME[d.id] : '';
  u.play.setAttribute('aria-label', d.playing ? 'หยุด' : 'เล่น'); on(u.play, d.playing); on(u.sync, d.synced); on(u.q, d.quantize); on(u.auto, ear?.force === d);
  [...u.pads.children].forEach((b, i) => { b.classList.toggle('set', d.cues[i] != null); b.lastChild.textContent = d.cues[i] == null ? '' : mmss(d.cues[i]); b.setAttribute('aria-label', `ฮอตคิว ${i + 1}${d.cues[i] == null ? ' ว่าง' : ''}`); });
  [...u.loops.children].forEach((b) => on(b, d.loop.on && +b.value === d.loop.beats));
  [...u.fx.children].forEach((b) => { on(b, d.fx.on && b.value === d.fx.name); b.disabled = yt && b.value !== 'gate'; b.title = b.disabled ? 'YouTube ไม่เปิดเสียงให้แต่ง ใช้ได้กับไฟล์เพลง' : ''; });
  u.spin.disabled = yt; u.range.textContent = `±${d.range * 100}`;
  u.tempo.value = Math.max(-1000, Math.min(1000, (1 - d.tempo) / d.range * 1000));
  ui.strip?.[d.id]?.classList.toggle('noeq', yt); ui.strip?.[d.id]?.querySelectorAll('.knob:not(:first-child) .dial').forEach((k) => { k.tabIndex = yt ? -1 : 0; k.setAttribute('aria-disabled', yt); });
}

/* ---------- มิกเซอร์ ---------- */
const strip = (id) => {
  const d = decks[id], c = d.channel, k = (label, f, o = {}) => knob({ label, on: f, id: `${label}${id}`, ...o });
  const meter = h('div', { class: 'meter' }, h('i')); ui[id].meter = meter.firstChild;
  const fader = h('input', { type: 'range', class: 'v fader', min: 0, max: 100, value: 100, id: `fader${id}`, 'aria-label': `ความดังเด็ค${NAME[id]}`, oninput: (e) => { d.level = (e.target.value / 100) ** 1.5; } });
  const knobs = h('div', { class: 'knobs' }, k('GAIN', (v) => { d.trim = v; }, { min: 0, max: 2, value: 1, fmt: (v) => `${Math.round(v * 100)}%` }),
    k('HI', (v) => c.setEq('high', v)), k('MID', (v) => c.setEq('mid', v)), k('LOW', (v) => c.setEq('low', v)), k('FILTER', (v) => c.setFilter(v)));
  return h('div', { class: `strip ${id.toLowerCase()}` }, id === 'A' ? [knobs, fader, meter] : [meter, fader, knobs]);
};
function setX(v, fromAuto) { xfade = Math.max(-1, Math.min(1, v)); if (!fromAuto) auto.cancel(); ui.x.value = xfade * 1000; applyX(); }
function applyX() {
  const k = (xfade + 1) / 2;
  if (sharp) { decks.A.xf = Math.min(1, (1 - k) / 0.08); decks.B.xf = Math.min(1, k / 0.08); }
  else { decks.A.xf = Math.cos(k * Math.PI / 2); decks.B.xf = Math.sin(k * Math.PI / 2); }
}
function buildMixer() {
  ui.strip = { A: strip('A'), B: strip('B') };
  ui.x = h('input', { type: 'range', class: 'hz x', id: 'xfader', min: -1000, max: 1000, value: 0, 'aria-label': 'ครอสเฟดเดอร์', oninput: () => setX(ui.x.value / 1000), ondblclick: () => setX(0) });
  const curve = h('button', { type: 'button', class: 'mini', title: 'นุ่ม: ไล่เสียงเข้าหากัน / คัท: ตัดฉับ', onclick: () => { sharp = !sharp; save('sharp', sharp); curve.textContent = sharp ? 'คัท' : 'นุ่ม'; applyX(); } }, sharp ? 'คัท' : 'นุ่ม');
  const mm = h('div', { class: 'meter flat' }, h('i')); ui.mm = mm.firstChild;
  $('#mixer').append(h('div', { class: 'strips' }, ui.strip.A, ui.strip.B), h('p', { class: 'why' }, 'EQ และฟิลเตอร์ใช้กับ YouTube ไม่ได้ เพราะ YouTube ไม่เปิดเสียงให้แต่ง'),
    h('div', { class: 'xbox' }, h('div', { class: 'ropes' }, ui.x), h('div', { class: 'xfoot' }, h('b', {}, 'แดง'), curve, h('b', {}, 'น้ำเงิน'))),
    h('div', { class: 'mast' }, knob({ label: 'MASTER', min: 0, max: 1, value: masterVol, id: 'master', on: (v) => { masterVol = v; setMaster(v); decks.A.masterVol = decks.B.masterVol = v; } }), mm));
  decks.A.masterVol = decks.B.masterVol = masterVol;
}

/* ---------- คลังเพลง ---------- */
function put(track, d) {
  if (!track) return; if (d.playing && d.level * d.xf > 0.3 && !confirmSwap(d, track)) return;
  if (track.id && !lib.tracks.includes(track)) lib.add([track]); auto.last = track.key; d.load(track);
}
// กันพลาด: เด็คที่กำลังออกเสียงต้องสั่งโหลดซ้ำอีกครั้งภายใน 3 วิ
let swap = {};
function confirmSwap(d, t) { if (swap.d === d && swap.t === t && Date.now() - swap.at < 3000) return true; swap = { d, t, at: Date.now() }; toast(`เด็ค${NAME[d.id]}กำลังออกเสียงอยู่ กดอีกครั้งเพื่อเปลี่ยนเพลงเลย`); return false; }
const row = (t, found) => h('li', { class: `track${t.error ? ' bad' : ''}`, draggable: true, ondragstart: (e) => { e.dataTransfer.setData('text/x-tued', t.key); e.dataTransfer.effectAllowed = 'copyMove'; },
  ondragover: found ? null : (e) => e.preventDefault(), ondrop: found ? null : (e) => { const k = e.dataTransfer.getData('text/x-tued'); if (k) { e.preventDefault(); e.stopPropagation(); lib.move(k, t.key); } } },
h('span', { class: 'thumb', style: t.thumb ? `background-image:url("${t.thumb}")` : '' }),
h('span', { class: 'what' }, h('b', {}, t.title), h('small', {}, t.error ?? t.author)),
h('span', { class: 'num' }, bpmOf(t)), h('span', { class: 'num' }, t.dur ? mmss(t.dur) : ''),
h('button', { type: 'button', class: 'to a', onclick: () => put(t, decks.A), 'aria-label': `ใส่เด็คแดง: ${t.title}` }, 'แดง'), h('button', { type: 'button', class: 'to b', onclick: () => put(t, decks.B), 'aria-label': `ใส่เด็คน้ำเงิน: ${t.title}` }, 'น้ำเงิน'),
found ? h('button', { type: 'button', class: 'rm', title: 'เก็บเข้าคลัง', 'aria-label': 'เก็บเข้าคลัง', onclick: () => { lib.add([t]); toast('เก็บเข้าคลังแล้ว'); } }, '+') : h('button', { type: 'button', class: 'rm', title: 'เอาออกจากคลัง', 'aria-label': `เอาออก: ${t.title}`, onclick: () => lib.remove(t.key) }, icon('x')));
const bpmOf = (t) => { const b = meta.get(t.key).bpm; return b ? String(Math.round(b * 10) / 10) : ''; };
function drawLib() {
  const q = $('#q').value.trim().toLowerCase(), link = parseYouTube(q) || /^https?:/.test(q);
  const show = q && !link ? lib.tracks.filter((t) => `${t.title} ${t.author}`.toLowerCase().includes(q)) : lib.tracks;
  const old = $('#crate .list')?.scrollTop ?? 0, list = h('ul', { class: 'list' }, show.map((t) => row(t)));
  $('#crate').replaceChildren(list, ...(show.length ? [] : [h('p', { class: 'hint' }, !YT ? 'ไม่มีเพลงนี้ในคลัง กด "เปิดไฟล์เพลง" เพื่อเพิ่ม' : q ? 'ไม่มีเพลงนี้ในคลัง กด "เพิ่ม / ค้นหา" เพื่อหาบน YouTube' : 'คลังว่างอยู่ วางลิงก์ YouTube หรือเปิดไฟล์เพลงเพื่อเริ่ม')])); list.scrollTop = old;
  $('#count').textContent = `${lib.tracks.length} เพลง`;
  $('#results').replaceChildren(...(lib.results ? [h('div', { class: 'resHead' }, h('h3', {}, lib.results.length ? 'ผลค้นหาจาก YouTube' : 'ไม่เจอเพลงนี้บน YouTube'), h('button', { type: 'button', class: 'mini', onclick: () => { lib.results = null; drawLib(); } }, 'ปิด')), h('ul', { class: 'list found' }, lib.results.map((t) => row(t, true)))] : []));
}
async function dropped(e) {
  const k = e.dataTransfer.getData('text/x-tued'); if (k) return [lib.find(k)];
  if (e.dataTransfer.files.length) { const t = lib.addFiles(e.dataTransfer.files); if (!t.length) toast('ไฟล์นี้ไม่ใช่ไฟล์เสียง'); return t; }
  return link(e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain'));
}
async function link(text) {
  if (!YT) { toast('หน้านี้เล่น YouTube ไม่ได้ ลากไฟล์เพลงมาวางแทนได้เลย'); return null; }
  if (!parseYouTube(text)) { toast('ลิงก์นี้ไม่ใช่คลิปหรือเพลย์ลิสต์ YouTube'); return null; }
  try { const t = await lib.addLink(text); toast(t.had ? `"${t[0].title}" อยู่ในคลังแล้ว` : t.length > 1 ? `เพิ่ม ${t.length} เพลงเข้าคลังแล้ว` : `เพิ่ม "${t[0].title}" แล้ว`); return t; } catch (e) { toast(e.message); return null; }
}
function notice(q) {
  const box = $('#notice'); box.hidden = false;
  const key = h('input', { id: 'apiKey', type: 'password', autocomplete: 'off', placeholder: 'YouTube Data API key', 'aria-label': 'YouTube Data API key', value: lib.apiKey });
  box.replaceChildren(
    h('p', {}, 'หาเพลงบน YouTube แล้วคัดลอกลิงก์ กลับมาหน้านี้กด ⌘V ได้เลย เพลงจะเข้าคลังเอง'),
    h('a', { class: 'btn gold', target: '_blank', rel: 'noopener', href: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}` }, `ค้น "${q}" บน YouTube`),
    h('form', { onsubmit: (e) => { e.preventDefault(); if (!key.value.trim()) return; lib.apiKey = key.value; box.hidden = true; find(q); } }, h('p', {}, 'อยากค้นในหน้านี้เลย ใส่ API key ฟรีจาก Google Cloud (เก็บไว้ในเบราว์เซอร์นี้เท่านั้น)'), key, h('button', { class: 'btn' }, 'ใช้ key นี้')));
}
async function find(q) {
  if (!lib.apiKey) return notice(q);
  try { await lib.search(q); } catch (e) { toast(e.message); notice(q); }
}
$('#find').addEventListener('submit', async (e) => { e.preventDefault(); const q = $('#q').value.trim(); if (!q || !YT) return; if (parseYouTube(q) || /^https?:/.test(q)) { if (await link(q)) { $('#q').value = ''; drawLib(); } } else find(q); });
$('#q').addEventListener('input', drawLib);
if (!YT) {
  $('#find [type=submit]').remove(); $('#fileBtn').classList.add('gold');
  $('#q').placeholder = 'หาชื่อเพลงในคลัง'; $('#q').setAttribute('aria-label', 'หาชื่อเพลงในคลัง');
  $('#notice').hidden = false; $('#notice').append(h('p', {}, 'ลากไฟล์เพลงมาวางบนเด็คหรือในคลังได้เลย เพลงเล่นจากเครื่องคุณ ไม่ได้อัปโหลดไปไหน ส่วนเพลงจาก YouTube ใช้ในหน้านี้ไม่ได้ เพราะ claude.ai ไม่ให้ฝังเว็บอื่น'));
}
let wipe = 0;
$('#clear').addEventListener('click', () => { if (Date.now() - wipe < 3000) { lib.clear(); wipe = 0; toast('ล้างคลังแล้ว เหลือแค่เพลงเดโม'); } else { wipe = Date.now(); toast('กดอีกครั้งเพื่อลบทุกเพลงออกจากคลัง'); } });
$('#files').addEventListener('change', (e) => { lib.addFiles(e.target.files); e.target.value = ''; });
$('#fileBtn').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#files').click(); } });
const typing = (e) => e.target.closest?.('input:not([type=range]), textarea, select, dialog');
addEventListener('paste', (e) => { if (typing(e)) return; const t = e.clipboardData.getData('text'); if (e.clipboardData.files.length) lib.addFiles(e.clipboardData.files); else if (t) link(t); });
const libEl = $('.lib'); libEl.addEventListener('dragover', (e) => e.preventDefault());
libEl.addEventListener('drop', (e) => { e.preventDefault(); if (!e.dataTransfer.getData('text/x-tued')) dropped(e); });
lib.addEventListener('change', drawLib);

/* ---------- แซมเปลอร์และกลอง ---------- */
const hit = (i) => { const b = $('#samples').children[i]; pads[i].play(leader()?.bpm * leader()?.tempo || drums.bpm); b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); };
$('#samples').append(...pads.map((p, i) => h('button', { type: 'button', onpointerdown: () => hit(i), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hit(i); } } }, h('b', {}, p.name), h('kbd', {}, p.key))));
const cells = [];
function buildDrums() {
  const go = h('button', { type: 'button', class: 'btn gold', id: 'drumGo', onclick: () => { drums.start(!drums.on); on(go, drums.on); go.textContent = drums.on ? 'หยุดกลอง' : 'ตีกลอง'; } }, 'ตีกลอง');
  const show = () => cells.flat().forEach((b) => { on(b, drums.pattern[b._r][b._s]); });
  const bpm = h('input', { type: 'number', id: 'drumBpm', min: 60, max: 200, value: drums.bpm, 'aria-label': 'BPM กลอง', onchange: () => { drums.bpm = Math.max(60, Math.min(200, +bpm.value || 128)); bpm.value = drums.bpm; } });
  $('#drumBar').append(go, h('div', { class: 'row seg' }, Object.keys(presets).map((n) => h('button', { type: 'button', onclick: () => { drums.pattern = presets[n].map((r) => [...r]); show(); } }, n)), h('button', { type: 'button', onclick: () => { drums.pattern = rows.map(() => Array(16).fill(false)); show(); } }, 'ล้าง')),
    h('label', { class: 'pick' }, bpm, ' BPM'), h('label', { class: 'pick' }, 'ดัง ', h('input', { type: 'range', class: 'hz', id: 'drumVol', min: 0, max: 100, value: 60, oninput: (e) => { drums.bus.gain.value = e.target.value / 100; } })));
  $('#drums').append(...rows.map(([, name], r) => h('div', { class: 'lane' }, h('span', {}, name), (cells[r] = drums.pattern[r].map((_, s) => { const b = h('button', { type: 'button', 'aria-label': `${name} ช่อง ${s + 1}`, onclick: () => { drums.pattern[r][s] = !drums.pattern[r][s]; show(); } }); b._r = r; b._s = s; return b; })))));
  show();
}

/* ---------- เริ่มเครื่อง ---------- */
buildDeck('A'); buildDeck('B');
ear = new Listener({ decks, drums, say: toast, name: NAME });
const auto = new AutoMix({ decks, library: lib, getX: () => xfade, setX, say: toast });
buildMixer(); buildDrums(); applyX(); drawLib(); paint(decks.A); paint(decks.B);
const bulbs = Array.from({ length: 16 }, () => h('i')); $('#bulbs').append(...bulbs);
$('#mix').addEventListener('click', () => auto.mix());
$('#mixSecs').addEventListener('change', (e) => { auto.secs = +e.target.value; });
$('#autoDj').addEventListener('click', (e) => { auto.toggle(!auto.on); on(e.currentTarget, auto.on); });
$('#help').addEventListener('click', () => $('#keys').showModal());

// เปิดมาแล้วกดเล่นได้เลย
for (const [d, key] of [[decks.A, 'demo:1'], [decks.B, 'demo:2']]) { const t = lib.find(key); if (t) d.load(t); }

setInterval(() => {
  const lead = leader();
  for (const d of [decks.A, decks.B]) { if (!d.src) continue; if (d.synced) syncTo(d, other(d)); else d.src.setRate(d.tempo); d.tick(); }
  drums.tick(lead); auto.tick(); ear.tick();
}, 20);

const buf = new Float32Array(1024), db = (v) => Math.max(0, Math.min(1, 1 + 20 * Math.log10(v * 1.8 + 1e-6) / 42));
let lastStep = -1;
(function frame() {
  for (const d of [decks.A, decks.B]) {
    const u = ui[d.id], pos = d.pos(), dur = d.duration;
    digits(u.bpm, d.bpm ? (d.bpm * d.tempo).toFixed(1) : '--.-'); digits(u.el, mmss(pos)); digits(u.rem, `-${mmss((dur - pos) / d.tempo)}`); digits(u.pct, `${d.tempo >= 1 ? '+' : '−'}${Math.abs((d.tempo - 1) * 100).toFixed(1)}%`);
    if (d.synced && u._t !== d.tempo) { u._t = d.tempo; u.tempo.value = Math.max(-1000, Math.min(1000, (1 - d.tempo) / d.range * 1000)); }
    u.plate.style.transform = `rotate(${(pos / 1.8 * 360) % 360}deg)`;
    zoom($(`#zoom${d.id}`), d, d.id === 'A'); overview(u.over, d); if (d.kind === 'file') spectrum(u.spec, d);
    u.meter.style.transform = `scaleY(${d.kind === 'yt' ? (d.playing ? Math.min(1, d.trim * d.level * d.xf) : 0) : db(d.channel.level())})`;
  }
  ui.mm.style.transform = `scaleX(${db(rms(masterMeter, buf))})`;
  const l = leader(), n = l?.bpm ? ((Math.floor(l.beatAt()) % 16) + 16) % 16 : drums.on ? drums.step : -1;
  bulbs.forEach((b, i) => { b.className = i === n ? 'now' : n >= 0 && i < n ? 'lit' : ''; });
  const st = drums.on ? drums.step : -1; if (st !== lastStep) { cells.forEach((r) => { r[lastStep]?.classList.remove('now'); r[st]?.classList.add('now'); }); lastStep = st; }
  $('#drumSrc').textContent = l?.bpm ? `เกาะจังหวะเด็ค${NAME[l.id]}` : 'ใช้ BPM ของตัวเอง'; $('#mix').classList.toggle('busy', !!auto.job);
  requestAnimationFrame(frame);
})();

/* ---------- คีย์ลัด (อิงตำแหน่งปุ่ม ใช้แป้นไทยได้) ---------- */
const K = { KeyW: ['A', 'play'], KeyQ: ['A', 'cue'], KeyE: ['A', 'sync'], KeyR: ['A', 'tap'], KeyT: ['A', 'auto'], KeyA: ['A', 'n-'], KeyS: ['A', 'n+'], KeyD: ['A', 'loop'], KeyF: ['A', 'fx'],
  KeyO: ['B', 'play'], KeyI: ['B', 'cue'], KeyP: ['B', 'sync'], KeyU: ['B', 'tap'], KeyY: ['B', 'auto'], KeyK: ['B', 'n-'], KeyL: ['B', 'n+'], KeyJ: ['B', 'loop'], KeyH: ['B', 'fx'] };
for (let i = 0; i < 4; i++) { K[`Digit${i + 1}`] = ['A', i]; K[`Digit${[7, 8, 9, 0][i]}`] = ['B', i]; }
const SAMP = ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Comma'];
addEventListener('keydown', (e) => {
  if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  const s = SAMP.indexOf(e.code); if (s >= 0) { if (!e.repeat) hit(s); return; }
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { if (e.target.type === 'range') return; e.preventDefault(); return setX(xfade + (e.code === 'ArrowLeft' ? -0.1 : 0.1)); }
  if (e.code === 'Space') { if (e.target.closest?.('button, [tabindex]')) return; e.preventDefault(); return auto.mix(); }
  const k = K[e.code]; if (!k) return; const d = decks[k[0]], a = k[1]; e.preventDefault();
  if (a === 'n-' || a === 'n+') return d.nudge(a === 'n-' ? -1 : 1); if (e.repeat) return;
  if (a === 'cue') d.cueDown(); else if (typeof a === 'number') d.hot(a, e.shiftKey); else if (a === 'auto') { if (d.kind === 'yt') ear.auto(d); } else if (a === 'loop') ui[d.id].loops.children[4].click(); else if (a === 'fx') { d.fx.on = !d.fx.on; if (d.kind === 'yt') d.fx.name = 'gate'; d.applyFx(); paint(d); } else press(d, a);
});
addEventListener('keyup', (e) => { const k = K[e.code]; if (k?.[1] === 'cue') decks[k[0]].cueUp(); });
$('#keyTable').append(h('tr', {}, h('th', {}, ''), h('th', {}, 'แดง'), h('th', {}, 'น้ำเงิน')), ...[['เล่น / หยุด', 'W', 'O'], ['CUE', 'Q', 'I'], ['SYNC', 'E', 'P'], ['TAP', 'R', 'U'], ...(YT ? [['AUTO (ฟังหา BPM จาก YouTube)', 'T', 'Y']] : []), ['ดึง / ดันจังหวะ', 'A S', 'K L'], ['ลูป 4 บีต', 'D', 'J'], ['เปิดปิด FX', 'F', 'H'], ['ฮอตคิว 1–4 (Shift = ลบ)', '1 2 3 4', '7 8 9 0']].map((r) => h('tr', {}, h('td', {}, r[0]), h('td', {}, h('kbd', {}, r[1])), h('td', {}, h('kbd', {}, r[2])))),
  ...[['ครอสเฟดเดอร์', '← →'], ['มิกซ์ไปอีกฝั่ง', 'Space'], ['แซมเปลอร์', 'Z X C V B N M ,']].map((r) => h('tr', {}, h('td', {}, r[0]), h('td', { colSpan: 2 }, h('kbd', {}, r[1])))));

window.tued = { ear, decks, drums, auto, lib, ctx, leader, setX }; // ไว้ส่องค่าใน console
