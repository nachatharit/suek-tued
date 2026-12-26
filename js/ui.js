export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.className = v; else if (k in el && k !== 'list') el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...kids.flat().filter((x) => x != null)); return el;
}
export const mmss = (s) => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };

// ตัวเลขกว้างเท่ากันทุกหลัก จะได้ไม่สั่นตอนวิ่ง
export function digits(el, str) {
  if (el._s === str) return; el._s = str; el.setAttribute('aria-label', str);
  while (el.childElementCount < str.length) el.append(h('i', { 'aria-hidden': 'true' }));
  while (el.childElementCount > str.length) el.lastChild.remove();
  [...str].forEach((c, i) => { const s = el.children[i]; if (s.textContent !== c) { s.textContent = c; s.className = /\d/.test(c) ? '' : 'p'; } });
}

export function knob({ label, min = -1, max = 1, value = 0, reset = value, fmt = (v) => `${Math.round(v * 100)}`, on, id }) {
  const dial = h('div', { class: 'dial', role: 'slider', tabIndex: 0, id, 'aria-label': label, 'aria-valuemin': min, 'aria-valuemax': max });
  const el = h('div', { class: 'knob' }, dial, h('span', {}, label));
  const set = (v, quiet) => {
    value = Math.max(min, Math.min(max, v)); if (min < 0 && Math.abs(value) < 0.025) value = 0;
    const k = (value - min) / (max - min);
    dial.style.setProperty('--a', `${-135 + k * 270}deg`); dial.style.setProperty('--from', min < 0 ? '0deg' : '-135deg');
    dial.style.setProperty('--lo', `${min < 0 ? Math.min(0, -135 + k * 270) : -135}deg`); dial.style.setProperty('--span', `${min < 0 ? Math.abs(-135 + k * 270) : k * 270}deg`);
    dial.setAttribute('aria-valuenow', value.toFixed(2)); dial.setAttribute('aria-valuetext', fmt(value));
    if (!quiet) on(value);
  };
  let y0, v0;
  dial.addEventListener('pointerdown', (e) => { dial.setPointerCapture(e.pointerId); y0 = e.clientY; v0 = value; e.preventDefault(); dial.focus(); });
  dial.addEventListener('pointermove', (e) => { if (y0 != null) set(v0 + (y0 - e.clientY) / (e.shiftKey ? 600 : 150) * (max - min)); });
  for (const t of ['pointerup', 'pointercancel']) dial.addEventListener(t, () => { y0 = null; });
  dial.addEventListener('dblclick', () => set(reset));
  dial.addEventListener('wheel', (e) => { e.preventDefault(); set(value - Math.sign(e.deltaY) * (max - min) / 50); }, { passive: false });
  dial.addEventListener('keydown', (e) => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { set(value + d * (max - min) / 40); e.preventDefault(); e.stopPropagation(); } else if (e.key === 'Home') set(reset); });
  set(value, true); el.set = set; el.dial = dial; return el;
}

let timer;
export function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('show'), 4200); }

export const icon = (name) => {
  const d = { play: 'M6 4l14 8-14 8z', pause: 'M6 4h4v16H6zM14 4h4v16h-4z', x: 'M6 6l12 12M18 6L6 18' }[name];
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.classList.add('ic', name);
  const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); s.append(p); return s;
};

// เก็บไฟล์ลงเครื่อง ในหน้า artifact ของ claude.ai ต้องขอผ่านแพลตฟอร์ม
export async function saveFile(filename, data) {
  if (globalThis.claude?.use) { try { await (await claude.use('downloads')).save({ filename, data }); return true; } catch { return false; } }
  const a = h('a', { href: URL.createObjectURL(data), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
