// ความจำในเครื่อง: กริดบีต/คิวของแต่ละเพลง รายการเพลง และการตั้งค่า
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
export const save = (k, v) => { try { localStorage.setItem(`tued:${k}`, JSON.stringify(v)); } catch { /* เบราว์เซอร์ไม่ให้จำ ก็ใช้ต่อได้ */ } };
export const load = (k, d) => read(`tued:${k}`, d);
// รุ่น artifact บน claude.ai ติด data-youtube="off" ไว้ที่ <html> เพราะที่นั่นฝัง YouTube ไม่ได้
export const YT = document.documentElement.dataset.youtube !== 'off';
const all = load('meta', {});
export const meta = { get: (key) => all[key] ?? {}, set: (key, v) => { all[key] = { ...all[key], ...v }; save('meta', all); } };
