import { setMaster, masterMeter, rms, ctx, outLatency, record } from './engine.js';
import { Deck, syncTo } from './deck.js';
import { Library } from './library.js';
import { Listener } from './listen.js';
import { AutoMix, STYLES } from './automix.js';
import { pads, presets, rows, sampleBus, DrumMachine, lift } from './sampler.js';
import { parseYouTube } from './youtube.js';
import { $, h, knob, digits, mmss, toast, icon, saveFile } from './ui.js';
import { zoom, overview, spectrum } from './draw.js';
import { load, meta, save, YT } from './store.js';
import { keyName, mixable } from './analyze.js';

const NAME = { A: 'ซ้าย', B: 'ขวา' };
const FX = [['echo', 'ECHO'], ['reverb', 'REVERB'], ['flanger', 'FLANGER'], ['gate', 'GATE'], ['phaser', 'PHASER'], ['sweep', 'SWEEP'], ['crush', 'CRUSH'], ['robot', 'ROBOT']];
const BEATS = [[0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1, '1'], [2, '2']];
const LOOPS = [[0.25, '¼'], [0.5, '½'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16'], [32, '32']], ROLLS = [[0.125, '⅛'], ...LOOPS.slice(0, 7)];
const MODES = [['cue', 'HOT CUE', 'ตั้งจุดแล้วกระโดดกลับมาได้'], ['roll', 'ROLL', 'กดค้างเพื่อรัวจังหวะ ปล่อยแล้วเพลงเดินต่อเหมือนไม่เคยหยุด'], ['loop', 'LOOP', 'วนลูปตามจำนวนบีต'], ['slice', 'SLICER', 'หั่นเพลง 8 บีตเป็น 8 ชิ้น กดค้างชิ้นไหนชิ้นนั้นเล่น ปล่อยแล้วเพลงเดินต่อ (ไฟล์เพลง)'], ['smp', 'SAMPLER', 'เสียงเอฟเฟกต์ 8 เสียง']];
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
const RING = '<svg viewBox="0 0 100 100" aria-hidden="true">' + [48.4, 46.3, 44.2].map((q) => `<circle cx="50" cy="50" r="${q}" pathLength="360" stroke-dasharray="0 2.5"/>`).join('') + '</svg>';
const NEEDBPM = 'ลูปต้องรู้ BPM ก่อน กด AUTO หรือเคาะ TAP ตามจังหวะสัก 8 ครั้ง';
function loop(d, beats) { if (!d.setLoop(beats)) toast(d.track ? NEEDBPM : 'ใส่เพลงในเด็คนี้ก่อน'); }
function buildDeck(id) {
  const u = (ui[id] = { mode: 'cue', size: 4 }), video = h('div', { class: 'video' }), host = [`#deck${id}`, `#screen${id}`, `#head${id}`, `#foot${id}`].map((s) => $(s)), [root, screen, head, foot] = host; u.host = host;
  const d = (decks[id] = new Deck(id, video));
  const B = (label, on, cls = '', title) => h('button', { type: 'button', class: cls, onclick: on, title }, label), led = (label, on, cls, title) => { const b = B(null, on, `led ${cls}`, title); b.append(h('i'), label); return b; };
  // จอเหนือเครื่อง: วิดีโอ ชื่อเพลง คลื่นเสียง กริดบีต
  u.title = h('h2'); u.by = h('p'); u.bpm = h('output', { class: 'digits big' }); u.key = h('span', { class: 'key' }); u.el = h('output', { class: 'digits' }); u.rem = h('output', { class: 'digits' }); u.pct = h('output', { class: 'digits' });
  u.over = h('canvas', { class: 'over', title: 'คลิกเพื่อข้ามไปตำแหน่งนั้น', onclick: (e) => { if (d.duration) d.leap(e.offsetX / u.over.clientWidth * d.duration); } });
  u.spec = h('canvas', { class: 'spec' }); u.msg = h('div', { class: 'msg' }); u.stems = h('div', { class: 'stems' }); screen.append(video, u.spec, u.stems, u.msg);
  head.append(h('b', { class: 'side' }, NAME[id]), h('div', { class: 'name' }, u.title, u.by), u.key, h('div', { class: 'tempo' }, u.bpm, h('small', {}, 'BPM')));
  const grid = (l, f, t) => B(l, () => { if (d.bpm) f(); else toast('ยังไม่มี BPM เคาะ TAP ตามจังหวะก่อน'); }, '', t);
  foot.append(u.over, h('div', { class: 'times' }, u.el, h('div', { class: 'row seg grid' }, grid('÷2', () => d.setGrid(d.bpm / 2), 'BPM หาร 2'), grid('×2', () => d.setGrid(d.bpm * 2), 'BPM คูณ 2'), grid('−.1', () => d.setGrid(+(d.bpm - 0.1).toFixed(2)), 'ลด BPM 0.1'), grid('+.1', () => d.setGrid(+(d.bpm + 0.1).toFixed(2)), 'เพิ่ม BPM 0.1'), grid('◂', () => d.setGrid(d.bpm, d.offset - 0.01), 'เลื่อนเส้นบีตไปซ้าย 10ms'), grid('▸', () => d.setGrid(d.bpm, d.offset + 0.01), 'เลื่อนเส้นบีตไปขวา 10ms'), grid('⇄', () => d.setGrid(d.bpm, d.offset + d.beat / 2), 'สลับครึ่งบีต: ใช้เมื่อเส้นบีตลงสวนจังหวะ'), grid('1▸', () => d.setGrid(d.bpm, d.offset + d.beat), 'เลื่อนต้นห้องไป 1 บีต: ใช้เมื่อเส้นยาวไม่ตรงบีตแรกของห้อง')), u.rem));
  // แผงบน: ความเร็ว ซิงก์ ลูป กระโดด
  const tempo = () => { d.synced = false; d.setTempo(1 + u.tempo.value / 1000 * d.range); d.applyFx(); paint(d); }, reset = () => { u.tempo.value = 0; tempo(); };
  u.tempo = h('input', { type: 'range', class: 'hz cap', min: -1000, max: 1000, value: 0, 'aria-label': `ความเร็วเด็ค${NAME[id]}`, id: `tempo${id}`, oninput: tempo, ondblclick: reset });
  u.range = B('', () => { d.range = { 0.08: 0.16, 0.16: 0.5, 0.5: 0.08 }[d.range]; paint(d); }, 'flat', 'ช่วงความเร็ว');
  u.sync = led('SYNC', () => press(d, 'sync'), 'white', 'ล็อกจังหวะให้ตรงกับอีกเด็ค');
  u.tap = h('button', { type: 'button', class: 'led green tap', title: 'เคาะตามจังหวะเพลงเพื่อหา BPM', onpointerdown: () => press(d, 'tap'), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { press(d, 'tap'); e.preventDefault(); } } }, h('i'), 'TAP');
  u.auto = led('AUTO', () => { if (!d.track) toast(`ใส่เพลงในเด็ค${NAME[id]}ก่อน`); else ear.auto(d); }, 'red autoBpm', 'ให้เว็บฟังเสียงแท็บนี้เพื่อหา BPM (ต้องกดอนุญาตครั้งแรก)');
  u.lock = led('KEY LOCK', () => { d.file.setKeyLock(!d.file.keyLock); save(`lock${id}`, d.file.keyLock); paint(d); }, 'white keyLock', 'ปรับความเร็วแล้วเสียงไม่สูงต่ำตาม (YouTube เป็นแบบนี้อยู่แล้ว)'); d.file.keyLock = load(`lock${id}`, true);
  u.q = led('Q', () => { d.quantize = !d.quantize; paint(d); }, 'white', 'Quantize: คิวและการกระโดดเกาะบีตเสมอ');
  const size = (k) => { u.size = Math.max(0.25, Math.min(32, u.size * k)); if (d.loop.on) d.setLoop(u.size); paint(d); };
  u.loop = B('', () => loop(d, u.size), 'y', 'เปิด/ปิดลูป'); u.brake = B('BRAKE', () => d.brake(), 'r', 'แผ่นค่อยๆ หยุด'); u.spin = B('SPINBACK', () => d.spin(), 'r', 'หมุนแผ่นย้อน');
  u.start = B('จุดเริ่ม', () => { if (!d.track) return toast(`ใส่เพลงในเด็ค${NAME[id]}ก่อน`); d.setStart(); toast(d.start ? `จำไว้แล้ว เพลงนี้จะเริ่มที่ ${mmss(d.start)} ทุกครั้ง` : 'ลบจุดเริ่มแล้ว เพลงนี้จะเริ่มจากต้นเพลง'); }, 'g');
  // แผ่นและปุ่มรอบแผ่น
  u.jbpm = h('output', { class: 'digits' }); u.jrem = h('output', { class: 'digits' });
  u.art = h('div', { class: 'art' }); u.plate = h('div', { class: 'plate' }); u.plate.innerHTML = RING; u.hand = h('div', { class: 'hand' }, h('i'));
  u.jog = h('div', { class: 'jog', title: 'กลางแผ่น: สแครช / ขอบแผ่น: ดันจังหวะ' }, u.plate, h('div', { class: 'disc' }), h('div', { class: 'eye' }, u.art, u.hand, h('div', { class: 'read' }, u.pct, u.jbpm, u.jrem))); jog(u.jog, d);
  u.play = h('button', { type: 'button', class: 'round play', 'aria-label': 'เล่น', onclick: () => press(d, 'play') }, icon('play'), icon('pause'));
  u.cue = h('button', { type: 'button', class: 'round cue', title: 'หยุดอยู่: ตั้งจุดคิว หรือกดค้างเพื่อลองฟัง / เล่นอยู่: กลับไปจุดคิว' }, 'CUE'); hold(u.cue, () => d.cueDown(), () => d.cueUp());
  const nudge = (dir, l) => { const b = B(l, null, 'flat', dir < 0 ? 'ดึงช้าลงนิด (กดค้างได้)' : 'ดันเร็วขึ้นนิด (กดค้างได้)'); let t; hold(b, () => { d.nudge(dir); t = setInterval(() => d.nudge(dir), 70); }, () => clearInterval(t)); return b; };
  root.append(
    h('div', { class: 'panel' },
      h('div', { class: 'slot' }, u.tempo),
      h('div', { class: 'keys' }, u.range, B('RESET', reset, 'flat', 'กลับไปความเร็วเดิมของเพลง'), h('span', { class: 'gap' }), u.auto, u.lock, u.tap, u.sync, u.q),
      h('div', { class: 'keys' }, u.loop, B('½X', () => size(0.5), 'y', 'ลูปสั้นลงครึ่งหนึ่ง'), B('2X', () => size(2), 'y', 'ลูปยาวขึ้นเท่าตัว'), u.start, h('span', { class: 'gap' }), u.brake, u.spin),
      h('div', { class: 'keys jump' }, h('span', { class: 'lab' }, 'BEAT JUMP'), [[-16, '−16'], [-4, '−4'], [-1, '−1'], [1, '+1'], [4, '+4'], [16, '+16']].map(([n, l]) => B(l, () => d.jump(n), 'bl', `ข้าม ${l} บีต`)))),
    h('div', { class: 'well' }, u.jog, h('div', { class: 'tr' }, u.cue), h('div', { class: 'bend' }, h('span', { class: 'lab' }, 'PITCH BEND'), h('div', {}, nudge(-1, '−'), nudge(1, '+'))), h('div', { class: 'br' }, u.play)),
  );
  // แพดสี 8 ปุ่ม (วางอยู่บนมิกเซอร์) เปลี่ยนหน้าที่ด้วยปุ่มโหมด
  u.modes = h('div', { class: 'modes' }, MODES.map(([k, l, t]) => h('button', { type: 'button', value: k, title: t, onclick: () => { u.mode = k; d.rollOff(); paint(d); } }, l)));
  const down = (i, e) => { if (u.mode === 'cue') d.hot(i, e.shiftKey); else if (u.mode === 'slice') { if (!d.slice(i)) toast(!d.track ? 'ใส่เพลงในเด็คนี้ก่อน' : d.kind === 'yt' ? 'SLICER ใช้กับ YouTube ไม่ได้ เพราะ YouTube กระโดดช้ากว่าจังหวะ ใช้กับไฟล์เพลงแทน' : NEEDBPM); } else if (u.mode === 'loop') loop(d, LOOPS[i][0]); else if (u.mode === 'smp') hit(i); else if (!d.roll(ROLLS[i][0])) toast(d.track ? NEEDBPM : 'ใส่เพลงในเด็คนี้ก่อน'); };
  u.pads = h('div', { class: 'pads' }, d.cues.map((_, i) => {
    const b = h('button', { type: 'button', onclick: (e) => { if (e.detail) return; down(i, e); setTimeout(() => d.rollOff(), 400); }, oncontextmenu: (e) => { e.preventDefault(); if (u.mode === 'cue') d.hot(i, true); } }, h('b'), h('span')); // detail 0 = กดจากคีย์บอร์ด
    hold(b, (e) => down(i, e), () => d.rollOff()); return b;
  }));
  // เอฟเฟกต์: เลือกชื่อ แล้วคันโยกเปิดปิด
  u.fx = h('div', { class: 'fxs' }, FX.map(([k, l]) => h('button', { type: 'button', value: k, onclick: () => { const f = d.fx; if (f.name === k) f.on = !f.on; else { f.name = k; f.on = true; } d.applyFx(); paint(d); } }, l)));
  let was, at; u.paddle = h('button', { type: 'button', class: 'paddle', 'aria-label': `เปิดปิดเอฟเฟกต์เด็ค${NAME[id]}`, title: 'กดหนึ่งที: เปิดค้าง / กดค้าง: เปิดเฉพาะตอนกด', onclick: (e) => { if (!e.detail) fxOn(d, !d.fx.on); } }, h('i'));
  hold(u.paddle, () => { was = d.fx.on; at = performance.now(); fxOn(d, true); }, () => { if (was || performance.now() - at > 350) fxOn(d, false); });
  d.addEventListener('change', () => { paint(d); const seen = `${d.bpm} ${d.track && meta.get(d.track.key).key}`; if (u._seen !== seen) { u._seen = seen; lib.changed(); } });
  d.addEventListener('ready', () => { lib.changed(); });
  d.addEventListener('splitfail', () => toast('แยกเสียงร้องไม่สำเร็จ เช็กอินเทอร์เน็ตแล้วลองใหม่'));
  d.addEventListener('ended', () => auto.ended(d));
  d.addEventListener('fail', () => { toast(`เด็ค${NAME[id]}: ${d.error}`); lib.changed(); auto.failed(d); });
  const mark = (v) => host.forEach((el) => el.classList.toggle('drop', v));
  for (const el of host) {
    el.addEventListener('dragover', (e) => { e.preventDefault(); mark(true); });
    el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) mark(false); });
    el.addEventListener('drop', async (e) => { e.preventDefault(); mark(false); const t = await dropped(e); if (t?.[0]) put(t[0], d); });
  }
  paint(d);
}
function fxOn(d, v) { if (d.kind === 'yt') d.fx.name = 'gate'; d.fx.on = v; d.applyFx(); paint(d); }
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
  const u = ui[d.id], t = d.track, yt = d.kind === 'yt';
  u.title.textContent = t?.title ?? 'ยังไม่มีเพลง'; u.by.textContent = t ? t.author || ' ' : 'ลากเพลง ลิงก์ YouTube หรือไฟล์มาวางตรงนี้';
  u.host.forEach((el) => { el.classList.toggle('yt', yt); el.classList.toggle('file', d.kind === 'file'); el.classList.toggle('playing', d.playing); });
  u.art.style.backgroundImage = t?.thumb ? `url("${t.thumb}")` : '';
  u.msg.textContent = d.status === 'loading' ? (d.src.ad ? '' : yt ? 'กำลังโหลดจาก YouTube…' : 'กำลังเปิดเพลง…') : d.status === 'error' ? d.error : d.status === 'empty' ? 'จอเด็ค' + NAME[d.id] : '';
  u.play.setAttribute('aria-label', d.playing ? 'หยุด' : 'เล่น'); on(u.play, d.playing); on(u.sync, d.synced); on(u.q, d.quantize); on(u.auto, ear?.force === d); on(u.lock, d.file.keyLock);
  const key = t && meta.get(t.key).key; u.key.textContent = key ?? ''; u.key.title = key ? `คีย์ ${keyName(key)}` : ''; u.key.hidden = !key;
  const st = d.status === 'ready' ? `${d.stems} ${d.part}` : ''; // แยกเสียงร้อง: ปุ่ม -> ความคืบหน้า -> เลือกฟังส่วนไหน
  if (u._st !== st) {
    u._st = st; u.stems.replaceChildren(...(!st || !YT ? [] : typeof d.stems === 'string' ? [h('span', {}, d.stems)] : d.stems ? [['all', 'ครบ'], ['music', 'ดนตรีล้วน'], ['voice', 'เสียงร้องล้วน']].map(([k, l]) => { const b = h('button', { type: 'button', onclick: () => d.setPart(k) }, l); on(b, d.part === k); return b; })
      : [h('button', { type: 'button', title: 'แยกในเครื่องคุณ เพลงไม่ถูกส่งไปไหน ครั้งแรกต้องโหลดตัวแยก 54 MB ครั้งต่อไปใช้ได้ทันที', onclick: () => d.separate() }, 'แยกเสียงร้อง')]));
  }
  if (d.loop.on && !d.slip) u.size = d.loop.beats;
  u.loop.textContent = `LOOP ${LOOPS.find(([v]) => v === u.size)?.[1] ?? u.size}`; on(u.loop, d.loop.on);
  [...u.modes.children].forEach((b) => on(b, b.value === u.mode));
  [...u.pads.children].forEach((b, i) => {
    const m = u.mode, c = d.cues[i], [x, y, lit, name] = m === 'cue' ? [i + 1, c == null ? '' : mmss(c), c != null, `ฮอตคิว ${i + 1}${c == null ? ' ว่าง' : ''}`] : m === 'smp' ? [pads[i].name, '', true, pads[i].name] : m === 'slice' ? [i + 1, '', false, `ชิ้นที่ ${i + 1}`]
      : [(m === 'loop' ? LOOPS : ROLLS)[i][1], '', d.loop.on && d.loop.beats === (m === 'loop' ? LOOPS : ROLLS)[i][0], `${m === 'loop' ? 'ลูป' : 'กดค้างเพื่อรัว'} ${(m === 'loop' ? LOOPS : ROLLS)[i][1]} บีต`];
    b.firstChild.textContent = x; b.lastChild.textContent = y; b.classList.toggle('lit', lit); b.classList.toggle('word', m === 'smp'); b.setAttribute('aria-label', name); b.title = m === 'cue' ? 'ว่าง: ตั้งจุด / ตั้งแล้ว: กระโดดไป / Shift+คลิก: ลบ' : name;
  });
  [...u.fx.children].forEach((b) => { on(b, d.fx.on && b.value === d.fx.name); b.disabled = yt && b.value !== 'gate'; b.title = b.disabled ? 'YouTube ไม่เปิดเสียงให้แต่ง ใช้ได้กับไฟล์เพลง' : ''; });
  on(u.start, d.start); u.start.title = d.start ? `เริ่มที่ ${mmss(d.start)} กดเพื่อลบ` : 'ให้เพลงนี้เริ่มจากตรงนี้ทุกครั้ง เช่น ท่อนฮุค (Auto DJ ก็เข้าตรงนี้)';
  on(u.paddle, d.fx.on); u.spin.disabled = yt; u.range.textContent = `TEMPO ±${d.range * 100}`;
  u.tempo.value = Math.max(-1000, Math.min(1000, (d.tempo - 1) / d.range * 1000));
  ui.strip?.[d.id]?.classList.toggle('noeq', yt); ui.strip?.[d.id]?.querySelectorAll('.knob:not(:first-child) .dial').forEach((k) => { k.tabIndex = yt ? -1 : 0; k.setAttribute('aria-disabled', yt); });
  oled();
}

/* ---------- มิกเซอร์ ---------- */
const NOEQ = 'EQ และฟิลเตอร์ใช้กับ YouTube ไม่ได้ เพราะ YouTube ไม่เปิดเสียงให้แต่ง';
const strip = (id) => {
  const d = decks[id], c = d.channel, k = (label, f, o = {}) => { const el = knob({ label, on: f, id: `${label}${id}`, ...o }); el.classList.add(label.toLowerCase()); return el; };
  const el = h('div', { class: `eq ${id.toLowerCase()}`, onpointerdown: (e) => { if (e.target === el && el.classList.contains('noeq')) toast(NOEQ); } }, k('TRIM', (v) => { d.trim = v; }, { min: 0, max: 2, value: 1, fmt: (v) => `${Math.round(v * 100)}%` }),
    k('HI', (v) => c.setEq('high', v)), k('MID', (v) => c.setEq('mid', v)), k('LOW', (v) => c.setEq('low', v)), k('FILTER', (v) => c.setFilter(v)));
  return el;
};
const vu = () => h('div', { class: 'vu' }, h('i'));
let beat = 1;
function oled() {
  if (!ui.oled) return; const { A, B } = decks, f = (d) => (d.fx.on ? FX.find(([k]) => k === d.fx.name)[1] : 'ปิด'), s = [auto.status() || `FX ${BEATS[beat][1]} บีต`, f(A), f(B)];
  if (ui.said === s.join()) return; ui.said = s.join();
  ui.oled.replaceChildren(h('b', {}, s[0]), h('span', {}, `ซ้าย ${f(A)}`), h('span', {}, `ขวา ${f(B)}`));
}
function fxBeat(k) { beat = Math.max(0, Math.min(BEATS.length - 1, beat + k)); for (const d of [decks.A, decks.B]) { d.fx.beats = BEATS[beat][0]; d.applyFx(); } oled(); }
function setX(v, fromAuto) { xfade = Math.max(-1, Math.min(1, v)); if (!fromAuto && auto.job) auto.cancel(); ui.x.value = xfade * 1000; applyX(); }
function applyX() {
  const k = (xfade + 1) / 2;
  if (sharp) { decks.A.xf = Math.min(1, (1 - k) / 0.08); decks.B.xf = Math.min(1, k / 0.08); }
  else { decks.A.xf = Math.cos(k * Math.PI / 2); decks.B.xf = Math.sin(k * Math.PI / 2); }
}
function buildMixer() {
  const { A, B } = ui, small = (l, f, cls, title) => h('button', { type: 'button', class: cls, onclick: f, title }, l);
  ui.strip = { A: strip('A'), B: strip('B') }; ui.oled = h('div', { class: 'oled' });
  const master = knob({ label: 'MASTER', min: 0, max: 1, value: masterVol, id: 'master', on: (v) => { masterVol = v; setMaster(v); decks.A.masterVol = decks.B.masterVol = v; } });
  const smp = knob({ label: 'SAMPLER', min: 0, max: 1, value: sampleBus.gain.value, id: 'smpVol', on: (v) => { sampleBus.gain.value = v; } });
  const depth = knob({ label: 'DEPTH', min: 0, max: 1, value: 0.5, id: 'depth', on: (v) => { for (const d of [decks.A, decks.B]) { d.fx.wet = v; d.applyFx(); } } });
  const fader = (id) => h('input', { type: 'range', class: 'v cap', min: 0, max: 100, value: 100, id: `fader${id}`, 'aria-label': `ความดังเด็ค${NAME[id]}`, oninput: (e) => { decks[id].level = (e.target.value / 100) ** 1.5; } });
  const vuA = vu(), vuM = vu(), vuB = vu(); A.meter = vuA.firstChild; ui.mm = vuM.firstChild; B.meter = vuB.firstChild;
  ui.x = h('input', { type: 'range', class: 'hz cap x', id: 'xfader', min: -1000, max: 1000, value: 0, 'aria-label': 'ครอสเฟดเดอร์', oninput: () => setX(ui.x.value / 1000), ondblclick: () => setX(0) });
  const curve = small(sharp ? 'คัท' : 'นุ่ม', () => { sharp = !sharp; save('sharp', sharp); curve.textContent = sharp ? 'คัท' : 'นุ่ม'; applyX(); }, 'flat', 'นุ่ม: ไล่เสียงเข้าหากัน / คัท: ตัดฉับ');
  ui.mix = small('MIX', () => auto.mix(), 'bl', 'มิกซ์ไปอีกฝั่ง');
  $('#mixer').append(
    h('div', { class: 'eqs' }, ui.strip.A, h('div', { class: 'mid' }, h('div', { class: 'duo' }, smp, master), ui.oled, h('div', { class: 'keys' }, small('◂', () => fxBeat(-1), 'flat', 'เอฟเฟกต์สั้นลง'), h('span', { class: 'lab' }, 'FX BEAT'), small('▸', () => fxBeat(1), 'flat', 'เอฟเฟกต์ยาวขึ้น'))), ui.strip.B),
    h('div', { class: 'fxbar' }, A.fx, A.paddle, depth, B.paddle, B.fx),
    h('div', { class: 'banks' }, h('div', {}, A.modes, A.pads), h('div', {}, B.modes, B.pads)),
    h('div', { class: 'faders' }, h('div', { class: 'cell' }, h('span', { class: 'lab' }, 'AUTO MIX'), ui.mix), fader('A'), h('div', { class: 'vus' }, h('b', { class: 'brand' }, 'ศึกตื๊ด'), vuA, vuM, vuB), fader('B'), h('div', { class: 'cell' }, h('span', { class: 'lab' }, 'CURVE'), curve)),
    h('div', { class: 'cross' }, h('b', {}, NAME.A), ui.x, h('b', {}, NAME.B)));
  decks.A.masterVol = decks.B.masterVol = masterVol; oled();
}

/* ---------- คลังเพลง ---------- */
function put(track, d) {
  if (!track) return; if (d.playing && d.level * d.xf > 0.3 && !confirmSwap(d, track)) return;
  if (track.id && !lib.tracks.includes(track)) lib.add([track]); d.picked = track.key; d.load(track);
}
// กันพลาด: เด็คที่กำลังออกเสียงต้องสั่งโหลดซ้ำอีกครั้งภายใน 3 วิ
let swap = {};
function confirmSwap(d, t) { if (swap.d === d && swap.t === t && Date.now() - swap.at < 3000) return true; swap = { d, t, at: Date.now() }; toast(`เด็ค${NAME[d.id]}กำลังออกเสียงอยู่ กดอีกครั้งเพื่อเปลี่ยนเพลงเลย`); return false; }
const row = (t, found) => h('li', { class: `track${t.error ? ' bad' : ''}`, 'data-key': meta.get(t.key).key, draggable: true, ondragstart: (e) => { e.dataTransfer.setData('text/x-tued', t.key); e.dataTransfer.effectAllowed = 'copyMove'; },
  ondragover: found ? null : (e) => e.preventDefault(), ondrop: found ? null : (e) => { const k = e.dataTransfer.getData('text/x-tued'); if (k) { e.preventDefault(); e.stopPropagation(); lib.move(k, t.key); } } },
h('span', { class: 'thumb', style: t.thumb ? `background-image:url("${t.thumb}")` : '' }),
h('span', { class: 'what' }, h('b', {}, t.title), h('small', {}, t.error ?? t.author)),
h('span', { class: 'num' }, bpmOf(t)), h('span', { class: 'num key', title: keyName(meta.get(t.key).key) }, meta.get(t.key).key ?? ''), h('span', { class: 'num' }, t.dur ? mmss(t.dur) : ''),
h('button', { type: 'button', class: 'to a', onclick: () => put(t, decks.A), 'aria-label': `ใส่เด็คซ้าย: ${t.title}` }, 'ซ้าย'), h('button', { type: 'button', class: 'to b', onclick: () => put(t, decks.B), 'aria-label': `ใส่เด็คขวา: ${t.title}` }, 'ขวา'),
found ? h('button', { type: 'button', class: 'rm', title: 'เก็บเข้าคลัง', 'aria-label': 'เก็บเข้าคลัง', onclick: () => { lib.add([t]); toast('เก็บเข้าคลังแล้ว'); } }, '+') : h('button', { type: 'button', class: 'rm', title: 'เอาออกจากคลัง', 'aria-label': `เอาออก: ${t.title}`, onclick: () => lib.remove(t.key) }, icon('x')));
const bpmOf = (t) => { const b = meta.get(t.key).bpm; return b ? String(Math.round(b * 10) / 10) : ''; };
function drawLib() {
  const q = $('#q').value.trim().toLowerCase(), link = parseYouTube(q) || /^https?:/.test(q);
  const show = q && !link ? lib.tracks.filter((t) => `${t.title} ${t.author}`.toLowerCase().includes(q)) : lib.tracks;
  const old = $('#crate .list')?.scrollTop ?? 0, list = h('ul', { class: 'list' }, show.map((t) => row(t)));
  $('#crate').replaceChildren(list, ...(show.length ? [] : [h('p', { class: 'hint' }, !YT ? 'ไม่มีเพลงนี้ในคลัง กด "เปิดไฟล์เพลง" เพื่อเพิ่ม' : q ? 'ไม่มีเพลงนี้ในคลัง กด "เพิ่ม / ค้นหา" เพื่อหาบน YouTube' : 'คลังว่างอยู่ วางลิงก์ YouTube หรือเปิดไฟล์เพลงเพื่อเริ่ม')])); list.scrollTop = old;
  ui.fit = null; // ให้ทาสีคีย์ที่เข้ากันใหม่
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
const auto = new AutoMix({ decks, library: lib, getX: () => xfade, setX, say: toast, bpm: (t) => meta.get(t.key).bpm, lift: (wait, beat, beats) => lift(ctx.currentTime + Math.max(0.01, wait - outLatency()), beat, beats) });
buildMixer(); buildDrums(); applyX(); drawLib(); paint(decks.A); paint(decks.B);
const bulbs = Array.from({ length: 16 }, () => h('i')); $('#bulbs').append(...bulbs);
$('#mix').addEventListener('click', () => auto.mix());
$('#mixStyle').append(h('option', { value: 'auto' }, 'ให้เว็บเลือก'), ...Object.entries(STYLES).map(([k, l]) => h('option', { value: k }, k === 'echo' ? `${l} (ไฟล์เพลง)` : l)));
const setting = load('mix', {});
for (const [id, use] of [['each', (v) => { auto.each = +v || Infinity; }], ['mixSecs', (v) => { auto.secs = +v; }], ['mixStyle', (v) => { auto.style = v; }], ['mixLift', (v) => { auto.lift = !!v; }], ['mixFlow', (v) => { auto.flow = !!v; }]]) {
  const el = $(`#${id}`); if (id in setting) el.value = setting[id]; use(el.value);
  el.addEventListener('change', () => { setting[id] = el.value; save('mix', setting); use(el.value); });
}
$('#autoDj').addEventListener('click', (e) => {
  auto.toggle(!auto.on); on(e.currentTarget, auto.on);
  if (auto.on && !ear.live && lib.tracks.some((t) => t.id && !meta.get(t.key).bpm)) toast('อยากให้มิกซ์ตรงจังหวะ: กด AUTO ที่เด็ค YouTube หนึ่งครั้งแล้วอนุญาต เว็บจะฟังหา BPM ให้ทุกเพลงเอง');
});
let rec = null; if (!YT) globalThis.claude?.use('downloads').then((d) => { $('#rec').hidden = !d; }); // บน claude.ai บางคนเก็บไฟล์ไม่ได้
$('#rec').addEventListener('click', async () => {
  const b = $('#rec');
  if (rec) { const r = rec; rec = null; on(b, false); b.textContent = 'อัดมิกซ์'; const name = `ศึกตื๊ด ${new Date(r.at).toLocaleString('sv').replaceAll(':', '.')}.${r.ext}`; if (await saveFile(name, await r.stop())) toast(`บันทึก "${name}" แล้ว`); return; }
  await ctx.resume(); rec = record(); if (!rec) return toast('เบราว์เซอร์นี้อัดเสียงไม่ได้ ลองใช้ Chrome, Edge หรือ Safari รุ่นใหม่');
  rec.at = Date.now(); on(b, true); toast([decks.A, decks.B].some((d) => d.kind === 'yt') ? 'กำลังอัด แต่เสียงจาก YouTube จะไม่ติดในไฟล์ เพราะ YouTube ไม่เปิดเสียงให้' : 'กำลังอัดเสียงมิกซ์ กดอีกครั้งเพื่อหยุดและเก็บไฟล์');
});
addEventListener('beforeunload', (e) => { if (rec) e.preventDefault(); }); // กันเผลอปิดหน้าแล้วที่อัดไว้หาย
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
    digits(u.bpm, d.bpm ? (d.bpm * d.tempo).toFixed(1) : '--.-'); digits(u.el, mmss(pos)); digits(u.rem, `-${mmss((dur - pos) / d.tempo)}`); digits(u.pct, `${d.tempo >= 1 ? '+' : '−'}${Math.abs((d.tempo - 1) * 100).toFixed(1)}%`); digits(u.jbpm, d.bpm ? (d.bpm * d.tempo).toFixed(1) : '--.-'); digits(u.jrem, `-${mmss((dur - pos) / d.tempo)}`);
    if (u._t !== d.tempo) { u._t = d.tempo; u.tempo.value = Math.max(-1000, Math.min(1000, (d.tempo - 1) / d.range * 1000)); }
    u.plate.style.transform = u.hand.style.transform = `rotate(${(pos / 1.8 * 360) % 360}deg)`;
    zoom($(`#zoom${d.id}`), d, d.id === 'A'); overview(u.over, d); if (d.kind === 'file') spectrum(u.spec, d);
    u.meter.style.transform = `scaleY(${1 - (d.kind === 'yt' ? (d.playing ? Math.min(1, d.trim * d.level * d.xf) * 0.8 : 0) : db(d.channel.level()))})`;
  }
  ui.mm.style.transform = `scaleY(${1 - db(rms(masterMeter, buf))})`;
  const l = leader(), n = l?.bpm ? ((Math.floor(l.beatAt()) % 16) + 16) % 16 : drums.on ? drums.step : -1;
  bulbs.forEach((b, i) => { b.className = i === n ? 'now' : n >= 0 && i < n ? 'lit' : ''; });
  const st = drums.on ? drums.step : -1; if (st !== lastStep) { cells.forEach((r) => { r[lastStep]?.classList.remove('now'); r[st]?.classList.add('now'); }); lastStep = st; }
  if (rec) { const s = `หยุดอัด ${mmss((Date.now() - rec.at) / 1000)}`; if ($('#rec').textContent !== s) $('#rec').textContent = s; }
  // สีเขียว = คีย์ที่มิกซ์เข้ากับเพลงที่กำลังเล่น
  const k = (d) => (d?.track && meta.get(d.track.key).key) || '', lit = k(l), fit = [lit, k(decks.A), k(decks.B)].join();
  if (ui.fit !== fit) {
    ui.fit = fit; for (const el of document.querySelectorAll('.track')) el.classList.toggle('fit', mixable(el.dataset.key, lit));
    for (const d of ['A', 'B']) ui[d].key.classList.toggle('fit', mixable(k(decks.A), k(decks.B)));
    $('#count').textContent = `${lib.tracks.length} เพลง${lit ? ` · คีย์สีเขียวเข้ากับเพลงที่เล่นอยู่ (${lit})` : ''}`;
  }
  for (const d of [decks.A, decks.B]) if (ui[d.id].mode === 'slice' && d.bpm) { const now = ((Math.floor(d.beatAt()) % 8) + 8) % 8; [...ui[d.id].pads.children].forEach((b, i) => b.classList.toggle('lit', i === now && d.playing)); }
  $('#drumSrc').textContent = l?.bpm ? `เกาะจังหวะเด็ค${NAME[l.id]}` : 'ใช้ BPM ของตัวเอง'; $('#mix').classList.toggle('busy', !!auto.job); ui.mix.classList.toggle('on', !!auto.job); oled();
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
  if (a === 'cue') d.cueDown(); else if (typeof a === 'number') d.hot(a, e.shiftKey); else if (a === 'auto') { if (d.kind === 'yt') ear.auto(d); } else if (a === 'loop') loop(d, ui[d.id].size); else if (a === 'fx') fxOn(d, !d.fx.on); else press(d, a);
});
addEventListener('keyup', (e) => { const k = K[e.code]; if (k?.[1] === 'cue') decks[k[0]].cueUp(); });
$('#keyTable').append(h('tr', {}, h('th', {}, ''), h('th', {}, 'ซ้าย'), h('th', {}, 'ขวา')), ...[['เล่น / หยุด', 'W', 'O'], ['CUE', 'Q', 'I'], ['SYNC', 'E', 'P'], ['TAP', 'R', 'U'], ...(YT ? [['AUTO (ฟังหา BPM จาก YouTube)', 'T', 'Y']] : []), ['ดึง / ดันจังหวะ', 'A S', 'K L'], ['เปิดปิดลูป', 'D', 'J'], ['เปิดปิด FX', 'F', 'H'], ['ฮอตคิว 1–4 (Shift = ลบ)', '1 2 3 4', '7 8 9 0']].map((r) => h('tr', {}, h('td', {}, r[0]), h('td', {}, h('kbd', {}, r[1])), h('td', {}, h('kbd', {}, r[2])))),
  ...[['ครอสเฟดเดอร์', '← →'], ['มิกซ์ไปอีกฝั่ง', 'Space'], ['แซมเปลอร์', 'Z X C V B N M ,']].map((r) => h('tr', {}, h('td', {}, r[0]), h('td', { colSpan: 2 }, h('kbd', {}, r[1])))));

window.tued = { ear, decks, drums, auto, lib, ctx, leader, setX }; // ไว้ส่องค่าใน console
