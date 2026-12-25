// เด็คฝั่ง YouTube: ใช้ IFrame Player ทางการ + นาฬิกาเสมือนที่คอยคุมความเร็วให้ตรงเป้า
let api;
export const ytApi = () => (api ??= new Promise((ok, no) => {
  window.onYouTubeIframeAPIReady = () => ok(window.YT);
  const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api';
  s.onerror = () => { api = null; no(new Error('ต่อ YouTube ไม่ได้ เช็กอินเทอร์เน็ตหรือตัวบล็อกโฆษณา')); };
  document.head.append(s);
}));

const ERR = {
  2: 'ลิงก์นี้ใช้ไม่ได้', 5: 'เบราว์เซอร์เล่นคลิปนี้ไม่ได้', 100: 'คลิปถูกลบหรือตั้งเป็นส่วนตัว',
  101: 'เจ้าของคลิปไม่ให้เล่นนอก YouTube', 150: 'เจ้าของคลิปไม่ให้เล่นนอก YouTube', 153: 'YouTube ไม่รับหน้านี้ ต้องเปิดผ่านลิงก์เว็บ ไม่ใช่เปิดไฟล์ตรงๆ',
};
const STEP = 0.05; // ขั้นความเร็วที่ YouTube รับจริง
const now = () => performance.now() / 1000;

export class YouTubeSource {
  kind = 'yt';
  constructor(host, on) {
    this.host = host; this.on = on; this.playing = false; this.want = false; this.prime = false;
    this.rate = 1; this.sent = 1; this.vol = -1; this.lag = 0.16; this.settle = 0; this.clock = { p: 0, t: now() }; this.err = 0; this.hold = null;
  }
  async load(id) {
    const YT = await ytApi();
    this.id = id; this.playing = false; this.want = false; this.prime = true; this.hold = null; this.duration = 0;
    this.player ??= await new Promise((ok) => {
      const el = document.createElement('div'); this.host.append(el);
      const p = new YT.Player(el, {
        width: '100%', height: '100%',
        playerVars: { controls: 0, disablekb: 1, fs: 0, playsinline: 1, rel: 0, origin: location.origin },
        events: { onReady: () => ok(p), onStateChange: (e) => this.state(e.data), onError: (e) => this.fail(e.data) },
      });
    });
    if (this.id !== id) return;
    // เล่นแบบปิดเสียงแวบเดียวเพื่อโหลดบัฟเฟอร์ กดเพลย์แล้วเสียงจะมาทันที
    this.player.mute(); this.player.loadVideoById(id);
  }
  unload() { this.id = null; this.want = this.playing = false; this.player?.stopVideo(); }
  fail(code) { this.prime = false; this.playing = this.want = false; this.on.error(ERR[code] ?? `YouTube แจ้งข้อผิดพลาด ${code}`); }
  state(s) {
    if (!this.id) return;
    if (s === 1) {
      this.duration = this.player.getDuration();
      if (this.prime) {
        this.prime = false;
        const d = this.player.getVideoData?.() ?? {};
        if (!this.want) { this.player.pauseVideo(); this.player.seekTo(0, true); this.hold = { p: 0, until: now() + 1 }; }
        this.player.unMute();
        this.on.ready({ title: d.title, author: d.author, dur: this.duration });
        if (!this.want) return;
      }
      this.want = true;
      if (!this.playing) { this.playing = true; this.anchor(this.player.getCurrentTime()); this.settle = now() + 0.25; }
      else this.settle = now() + 0.2;
    } else if (s === 2) {
      if (this.want && this.prime) return;
      if (this.playing) this.hold = { p: this.player.getCurrentTime(), until: now() + 0.3 };
      this.playing = this.want = false;
    } else if (s === 0) { this.playing = this.want = false; this.on.ended(); }
    this.on.change();
  }
  anchor(p) { this.clock = { p, t: now() }; }
  pos() {
    if (this.prime) return 0; // ยังไม่เริ่มเพลง (เวลาที่เดินอยู่อาจเป็นของโฆษณา)
    if (this.playing) return Math.max(0, this.clock.p + this.rate * (now() - this.clock.t));
    if (this.hold && now() < this.hold.until) return this.hold.p;
    return this.player?.getCurrentTime?.() ?? 0;
  }
  raw() { return this.pos(); }
  play(on) {
    this.want = on; if (!this.player) return;
    if (on) this.player.playVideo();
    else if (!this.prime) { this.hold = { p: this.pos(), until: now() + 0.3 }; this.playing = false; this.player.pauseVideo(); }
  }
  seek(t) {
    if (!this.player) return;
    if (this.playing) { this.player.seekTo(t + this.lag * this.rate, true); this.anchor(t); this.settle = now() + 0.7; this.learn = true; }
    else { this.player.seekTo(t, true); this.hold = { p: t, until: now() + 1 }; }
  }
  shift(d) { this.clock.p += d; }
  setRate(r) { if (Math.abs(r - this.rate) < 1e-5) return; this.anchor(this.pos()); this.rate = r; }
  setVolume(v) { const n = Math.round(v * 100); if (n !== this.vol && this.player?.setVolume) { this.vol = n; this.player.setVolume(n); } }
  send(r) { r = Math.max(0.25, Math.min(2, Math.round(r / STEP) * STEP)); r = +r.toFixed(2); if (r !== this.sent) { this.sent = r; this.player.setPlaybackRate(r); } }
  // โฆษณาก่อนเพลง: ตัวเล่นบอกว่ายังไม่เริ่ม (-1) แต่เวลาเดิน ต้องเปิดจอให้เห็นและกดข้ามได้
  watchAd() {
    const on = this.prime && this.player?.getPlayerState?.() === -1 && this.player.getCurrentTime() > 0.2;
    this.adAt = on ? this.adAt || now() : 0;
    const ad = on && now() - this.adAt > 0.5; if (ad !== !!this.ad) { this.ad = ad; this.on.change(); }
  }
  // เรียกทุก ~40ms: เทียบตำแหน่งจริงกับนาฬิกา แล้วสลับความเร็วสองขั้นที่ติดกันให้ค่าเฉลี่ยตรงเป้า
  tick() {
    this.watchAd();
    if (!this.playing || this.braking || now() < this.settle) return;
    const e = this.err = this.pos() - this.player.getCurrentTime();
    if (this.learn) { this.learn = false; if (Math.abs(e) < 0.4) this.lag = Math.max(0, Math.min(0.6, this.lag + e * 0.5)); }
    if (Math.abs(e) > 0.4) { this.anchor(this.player.getCurrentTime()); return; } // โฆษณาหรือบัฟเฟอร์: เริ่มนับใหม่จากของจริง
    const near = Math.round(this.rate / STEP) * STEP, boost = Math.floor(Math.abs(e) / 0.08) * STEP;
    if (Math.abs(this.rate - near) < 0.0008) {
      if (Math.abs(e) > 0.02) this.fix = Math.sign(e); else if (Math.abs(e) < 0.006) this.fix = 0;
      this.send(near + (this.fix ?? 0) * (STEP + boost));
      if (!this.fix) this.clock.p -= e * 0.02;
    } else {
      const lo = Math.floor(this.rate / STEP) * STEP;
      if (e > 0.012) this.send(lo + STEP + boost); else if (e < -0.012) this.send(lo - boost);
      else if (this.sent < lo - 0.001 || this.sent > lo + STEP + 0.001) this.send(e > 0 ? lo + STEP : lo);
    }
  }
}

export function parseYouTube(text) {
  const s = text.trim(); if (/^[\w-]{11}$/.test(s) && /[\d_-]|[a-z][A-Z]/.test(s)) return { video: s };
  const m = s.match(/https?:\/\/[^\s<>"']+/) ?? (/^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//.test(s) ? [`https://${s}`] : null);
  if (!m) return null;
  let u; try { u = new URL(m[0]); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, ''), ok = (v) => (/^[\w-]{11}$/.test(v ?? '') ? v : undefined);
  let video;
  if (host === 'youtu.be') video = ok(u.pathname.slice(1, 12));
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') video = ok(u.searchParams.get('v')) ?? ok(u.pathname.match(/^\/(?:shorts|embed|live|v)\/([\w-]{11})/)?.[1]);
  else return null;
  const list = u.searchParams.get('list') ?? undefined;
  return video || list ? { video, list } : null;
}

export async function videoInfo(id) {
  const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`);
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? ERR[101] : ERR[100]);
  const d = await r.json(); return { title: d.title, author: d.author_name };
}

// ดึงรายการคลิปในเพลย์ลิสต์ผ่านตัวเล่นที่ซ่อนไว้ ไม่ต้องใช้ API key
export async function playlistIds(list) {
  const YT = await ytApi(), box = document.createElement('div'); box.className = 'offscreen'; box.append(document.createElement('div')); document.body.append(box);
  return new Promise((ok, no) => {
    const done = (f, v) => { clearTimeout(timer); clearInterval(poll); p.destroy(); box.remove(); f(v); };
    const p = new YT.Player(box.firstChild, { width: 200, height: 200, events: { onReady: () => p.cuePlaylist({ listType: 'playlist', list }) } });
    const poll = setInterval(() => { const ids = p.getPlaylist?.(); if (ids?.length) done(ok, ids); }, 200);
    const timer = setTimeout(() => done(no, new Error('เปิดเพลย์ลิสต์นี้ไม่ได้ (อาจเป็นส่วนตัวหรือเป็น Mix อัตโนมัติ)')), 9000);
  });
}

export async function searchYouTube(q, key) {
  const get = async (path, params) => {
    const r = await fetch(`https://www.googleapis.com/youtube/v3/${path}?${new URLSearchParams({ ...params, key })}`), d = await r.json();
    if (!r.ok) {
      const why = d.error?.errors?.[0]?.reason;
      throw new Error(why === 'quotaExceeded' ? 'โควตาค้นหาของวันนี้หมดแล้ว' : `YouTube ไม่รับ API key นี้: ${d.error?.message ?? r.status}`);
    }
    return d;
  };
  const found = await get('search', { part: 'snippet', type: 'video', videoEmbeddable: 'true', maxResults: 25, q });
  const ids = found.items.map((i) => i.id.videoId); if (!ids.length) return [];
  const det = await get('videos', { part: 'snippet,contentDetails', id: ids.join(',') });
  return det.items.map((v) => {
    const [, d, h, m, s] = v.contentDetails.duration.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/).map((n) => +n || 0);
    return { id: v.id, title: v.snippet.title, author: v.snippet.channelTitle, dur: d * 86400 + h * 3600 + m * 60 + s };
  });
}
