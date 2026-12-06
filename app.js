/* Newspaper: a morning paper for the Eleph-label / ToPrint "P1" pocket printer.
   Fetches the news in the browser, lays it out on a canvas, splits it into labels
   and prints over Web Bluetooth (TSPL commands on characteristic 0x2AF1).
   Printer protocol follows the open-source TiMini Print project (Apache-2.0). */
{
const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ------------------------------------------------------------------ settings
const DEF = {
  city: { name: 'Kathmandu', lat: 27.7172, lon: 85.324 }, units: 'metric',
  mode: 'labels', lw: 55, lh: 45, gap: 2, margin: 1.5, thr: 150, chunk: 20, delay: 30,
  sections: { weather: true, quote: true, todos: true, news: true, tech: true, dyk: false, onthisday: true },
  todos: ['Call the bank about the card', 'Buy milk, bread and eggs', '30 min walk after lunch'],
};
const SECTION_NAMES = { weather: 'Weather', quote: 'Quote', todos: 'To-do list', news: 'World news',
  tech: 'Tech news', dyk: 'Did you know', onthisday: 'On this day' };
let S;
try {
  const saved = JSON.parse(localStorage.getItem('newspaper') || '{}');
  S = { ...DEF, ...saved, sections: { ...DEF.sections, ...(saved.sections || {}) } };
} catch { S = structuredClone(DEF); }
const save = () => { try { localStorage.setItem('newspaper', JSON.stringify(S)); } catch {} };

// ---------------------------------------------------------------------- data
const today = () => new Date();
const pad = n => String(n).padStart(2, '0');
const parser = new DOMParser();
const clean = h => parser.parseFromString((h || '').replace(/<!--[\s\S]*?-->/g, ''), 'text/html')
  .body.textContent.replace(/\s+/g, ' ').trim();
async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
  return r.json();
}
const WMO = { 0: ['Clear sky', 'sun'], 1: ['Mostly clear', 'sun'], 2: ['Partly cloudy', 'partly'], 3: ['Overcast', 'cloud'],
  45: ['Fog', 'fog'], 48: ['Freezing fog', 'fog'], 51: ['Light drizzle', 'rain'], 53: ['Drizzle', 'rain'], 55: ['Heavy drizzle', 'rain'],
  61: ['Light rain', 'rain'], 63: ['Rain', 'rain'], 65: ['Heavy rain', 'rain'], 71: ['Light snow', 'snow'], 73: ['Snow', 'snow'],
  75: ['Heavy snow', 'snow'], 80: ['Rain showers', 'rain'], 81: ['Rain showers', 'rain'], 82: ['Violent showers', 'rain'],
  85: ['Snow showers', 'snow'], 86: ['Snow showers', 'snow'], 95: ['Thunderstorm', 'storm'], 96: ['Thunderstorm, hail', 'storm'], 99: ['Thunderstorm, hail', 'storm'] };
const QUOTES = [
  ['The secret of getting ahead is getting started.', 'Mark Twain'], ['Well begun is half done.', 'Aristotle'],
  ['It does not matter how slowly you go as long as you do not stop.', 'Confucius'], ['Nothing will work unless you do.', 'Maya Angelou'],
  ['Simplicity is the ultimate sophistication.', 'Leonardo da Vinci'], ['The best way out is always through.', 'Robert Frost'],
  ['Do what you can, with what you have, where you are.', 'Theodore Roosevelt'], ['Little by little, one travels far.', 'J.R.R. Tolkien'],
  ['What we think, we become.', 'The Buddha'], ['Act as if what you do makes a difference. It does.', 'William James'],
  ['The journey of a thousand miles begins with one step.', 'Lao Tzu'], ['Done is better than perfect.', 'Proverb'],
  ['Whatever you are, be a good one.', 'Abraham Lincoln'], ['Energy and persistence conquer all things.', 'Benjamin Franklin'],
  ['Knowing is not enough; we must apply.', 'Goethe'], ['Slow and steady wins the race.', 'Aesop'], ['Begin anywhere.', 'John Cage'],
];

async function fetchAll() {
  const d = today(), out = {}, errs = [];
  const unit = S.units === 'imperial' ? 'fahrenheit' : 'celsius';
  const jobs = {
    weather: getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${S.city.lat}&longitude=${S.city.lon}` +
      `&current=temperature_2m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset` +
      `&temperature_unit=${unit}&timezone=auto&forecast_days=1`).then(j => {
      const y = j.daily, [desc, icon] = WMO[y.weather_code[0]] || ['Weather', 'cloud'];
      return { now: Math.round(j.current.temperature_2m), hi: Math.round(y.temperature_2m_max[0]), lo: Math.round(y.temperature_2m_min[0]),
        rain: y.precipitation_probability_max[0] ?? 0, sunrise: y.sunrise[0].slice(-5), sunset: y.sunset[0].slice(-5), desc, icon,
        unit: S.units === 'imperial' ? '°F' : '°C', place: S.city.name };
    }),
    wiki: getJSON(`https://en.wikipedia.org/api/rest_v1/feed/featured/${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`),
    tech: getJSON('https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=4')
      .then(j => j.hits.map(h => h.title)),
  };
  for (const [k, p] of Object.entries(jobs)) {
    try { out[k] = await p; } catch (e) { errs.push(k); console.warn(k, e); }
  }
  if (out.wiki) {
    const w = out.wiki;
    out.news = (w.news || []).slice(0, 4).map(n => clean(n.story));
    let otd = (w.onthisday || []).filter(e => e.year).sort((a, b) => a.year - b.year);
    if (otd.length > 3) { const st = otd.length / 3; otd = [0, 1, 2].map(i => otd[Math.floor(i * st)]); }
    out.onthisday = otd.map(e => [e.year, clean(e.text)]);
    out.dyk = (w.dyk || []).slice(0, 3).map(x => clean(x.html).replace(/^\.\.\.\s*that\s+/i, '…that '));
  }
  out.quote = QUOTES[Math.floor(d.getTime() / 864e5) % QUOTES.length];
  return { data: out, errs };
}

// -------------------------------------------------------------------- layout
const FONT = { masthead: ['400', 'UnifrakturMaguntia'], headline: ['700', 'Libre Baskerville'], body: ['400', 'Libre Baskerville'],
  italic: ['italic 400', 'Libre Baskerville'], sans: ['700', 'Archivo'], sansReg: ['400', 'Archivo'] };
const mkCanvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });

class Paper {
  constructor(W) {
    this.w = W; this.s = W / 384; this.m = Math.round(10 * this.s);
    this.c = mkCanvas(W, 2400); this.g = this.c.getContext('2d');
    this.g.fillStyle = '#fff'; this.g.fillRect(0, 0, W, 2400);
    this.y = Math.round(6 * this.s); this.breaks = []; this.after = false;
  }
  px(n) { return Math.max(1, Math.round(n * this.s)); }
  f(role, size) { const [w, fam] = FONT[role], px = this.px(size); return { css: `${w} ${px}px "${fam}"`, size: px }; }
  ensure(h) {
    if (this.y + h + 50 <= this.c.height) return;
    const n = mkCanvas(this.w, Math.max(this.c.height * 2, this.y + h + 500)), g = n.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, n.width, n.height); g.drawImage(this.c, 0, 0);
    this.c = n; this.g = g;
  }
  tw(t, f) { this.g.font = f.css; return this.g.measureText(t).width; }
  draw(t, x, y, f, color = '#000', base = 'top') {
    const g = this.g; g.font = f.css; g.fillStyle = color; g.textBaseline = base; g.fillText(t, Math.round(x), Math.round(y));
  }
  rect(x0, y0, x1, y1, c = '#000') { this.g.fillStyle = c; this.g.fillRect(x0, y0, x1 - x0 + 1, y1 - y0 + 1); }
  wrap(text, f, max) {
    const lines = []; let cur = '';
    for (let word of text.split(/\s+/).filter(Boolean)) {
      const trial = cur ? cur + ' ' + word : word;
      if (this.tw(trial, f) <= max) { cur = trial; continue; }
      if (cur) lines.push(cur);
      while (this.tw(word, f) > max) {
        let i = word.length; while (i > 1 && this.tw(word.slice(0, i), f) > max) i--;
        lines.push(word.slice(0, i)); word = word.slice(i);
      }
      cur = word;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  // glyphs can poke a few px above the 'top' baseline, so a page may start a little higher
  mark() { if (!this.after) this.breaks.push(this.y - this.px(4)); this.after = false; }
  space(n) { this.y += this.px(n); }
  text(t, f, { align = 'left', indent = 0, lead = 1.25 } = {}) {
    const left = this.m + indent, max = this.w - left - this.m, lh = Math.round(f.size * lead);
    for (const line of this.wrap(t, f, max)) {
      this.ensure(lh);
      const x = align === 'center' ? (this.w - this.tw(line, f)) / 2 : align === 'right' ? this.w - this.m - this.tw(line, f) : left;
      this.draw(line, x, this.y, f); this.y += lh;
    }
  }
  rule(thick = 1.5, { double = false, dotted = false } = {}) {
    this.ensure(20); const t = this.px(thick);
    if (dotted) { for (let x = this.m; x < this.w - this.m; x += this.px(6)) this.rect(x, this.y, x + this.px(2), this.y + t); }
    else {
      this.rect(this.m, this.y, this.w - this.m, this.y + t - 1);
      if (double) { const gp = this.px(3); this.rect(this.m, this.y + t + gp, this.w - this.m, this.y + 2 * t + gp - 1); this.y += t + gp; }
    }
    this.y += t;
  }
  section(title) {
    this.after = false; this.mark();
    const f = this.f('sans', 16), h = Math.round(f.size * 1.7);
    this.space(10); this.ensure(h);
    this.rect(this.m, this.y, this.w - this.m, this.y + h);
    const room = this.w - 2 * this.m - this.px(16), up = title.toUpperCase();
    let label = up;
    for (const sep of ['  ', ' ', '']) { label = sep ? [...up].join(sep) : up; if (this.tw(label, f) <= room) break; }
    this.draw(label, (this.w - this.tw(label, f)) / 2, this.y + h / 2 + this.px(1), f, '#fff', 'middle');
    this.y += h + this.px(8); this.after = true;
  }
  masthead(dateline, edition) {
    this.rule(3, { double: true }); this.space(8);
    let size = 46, f = this.f('masthead', size);
    while (this.tw('Newspaper', f) > this.w - 2 * this.m && size > 20) f = this.f('masthead', size -= 2);
    this.text('Newspaper', f, { align: 'center', lead: 1.15 });
    this.text('All the news that fits on a label', this.f('italic', 12), { align: 'center' });
    this.space(4); this.rule(1); this.space(5);
    const sm = this.f('sansReg', 13); this.ensure(sm.size + 10);
    this.draw(edition, this.m, this.y, sm); this.draw(dateline, this.w - this.m - this.tw(dateline, sm), this.y, sm);
    this.y += Math.round(sm.size * 1.45); this.rule(3, { double: true });
  }
  weather(w) {
    const size = this.px(64), top = this.y; this.ensure(size + 20);
    weatherIcon(this.g, w.icon, this.m, top, size);
    const x = this.m + size + this.px(12), big = this.f('headline', 30);
    this.draw(`${w.now}${w.unit}`, x, top + this.px(2), big);
    this.draw(w.desc, x, top + big.size + this.px(10), this.f('body', 14));
    this.y = top + size + this.px(8);
    const s = this.f('sansReg', 14);
    this.text(`High ${w.hi}°  ·  Low ${w.lo}°  ·  Rain ${w.rain}%`, s, { align: 'center', lead: 1.3 });
    this.text(`Sunrise ${w.sunrise}  ·  Sunset ${w.sunset}`, s, { align: 'center', lead: 1.3 });
    if (w.place) this.text(w.place.toUpperCase(), this.f('sans', 12), { align: 'center' });
  }
  quote([t, who]) {
    const q = this.f('headline', 38); this.ensure(q.size);
    this.draw('“', this.m, this.y - this.px(4), q); this.space(6);
    this.text(t, this.f('italic', 16), { indent: this.px(26), lead: 1.35 });
    this.text(`— ${who}`, this.f('sansReg', 13), { align: 'right' });
  }
  checklist(items) {
    const f = this.f('body', 15), box = this.px(13), lw = this.px(2);
    for (const it of items) {
      this.mark(); this.ensure(f.size * 2);
      const by = this.y + Math.round((f.size - box) / 2) + this.px(2);
      this.g.lineWidth = lw; this.g.strokeStyle = '#000';
      this.g.strokeRect(this.m + lw / 2, by + lw / 2, box, box);
      this.text(it, f, { indent: box + this.px(12) }); this.space(4);
    }
  }
  item(t, role = 'headline', size = 15) { this.mark(); this.text(t, this.f(role, size), { lead: 1.3 }); this.space(6); }
  dated(year, t) {
    this.mark(); const yf = this.f('headline', 14); this.ensure(yf.size);
    this.draw(String(year), this.m, this.y, yf);
    this.text(t, this.f('body', 13), { indent: this.px(52), lead: 1.3 }); this.space(6);
  }
  footer(line) {
    this.mark(); this.space(8); this.rule(1, { dotted: true }); this.space(12);
    const cx = this.w / 2, r = this.px(5), y = this.y + r;
    for (const dx of [-3 * r, 0, 3 * r]) {
      this.g.fillStyle = '#000'; this.g.beginPath();
      this.g.moveTo(cx + dx, y - r); this.g.lineTo(cx + dx + r, y); this.g.lineTo(cx + dx, y + r); this.g.lineTo(cx + dx - r, y); this.g.fill();
    }
    this.y += 2 * r + this.px(10);
    this.text(line, this.f('italic', 12), { align: 'center' }); this.space(14);
  }
}

function weatherIcon(g, kind, ox, oy, size) {
  const s = size / 64, lw = Math.max(2, Math.round(3 * s));
  g.save(); g.translate(ox, oy); g.lineWidth = lw; g.strokeStyle = '#000'; g.fillStyle = '#000'; g.lineCap = 'round';
  const sun = (cx, cy, r) => {
    g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.beginPath();
      g.moveTo(cx + Math.cos(a) * r * 1.45, cy + Math.sin(a) * r * 1.45); g.lineTo(cx + Math.cos(a) * r * 1.9, cy + Math.sin(a) * r * 1.9); g.stroke(); }
  };
  const cloud = (dx, dy, k, fill) => {
    for (const [x0, y0, x1, y1] of [[8, 26, 30, 46], [18, 14, 44, 40], [32, 20, 56, 46], [10, 32, 54, 48]]) {
      g.beginPath(); g.ellipse(dx + (x0 + x1) / 2 * s * k, dy + (y0 + y1) / 2 * s * k, (x1 - x0) / 2 * s * k, (y1 - y0) / 2 * s * k, 0, 0, 7);
      g.fillStyle = fill; g.fill(); g.stroke();
    }
    g.fillStyle = '#000';
  };
  if (kind === 'sun') sun(32 * s, 32 * s, 13 * s);
  else if (kind === 'partly') { sun(22 * s, 22 * s, 10 * s); cloud(6 * s, 14 * s, .9, '#fff'); }
  else if (kind === 'fog') { [18, 28, 38, 48].forEach((y, i) => { const o = i % 2 ? 6 : 0; g.beginPath(); g.moveTo((8 + o) * s, y * s); g.lineTo((50 + o) * s, y * s); g.stroke(); }); }
  else {
    cloud(0, -4 * s, 1, '#000');
    if (kind === 'rain') for (const x of [18, 30, 42]) { g.beginPath(); g.moveTo(x * s, 50 * s); g.lineTo((x - 4) * s, 60 * s); g.stroke(); }
    if (kind === 'snow') for (const x of [18, 30, 42]) { g.beginPath(); g.arc(x * s, 55 * s, 3 * s, 0, 7); g.fill(); }
    if (kind === 'storm') { g.beginPath(); [[34, 44], [24, 56], [31, 56], [26, 64], [40, 51], [33, 51], [38, 44]].forEach(([x, y], i) => i ? g.lineTo(x * s, y * s) : g.moveTo(x * s, y * s)); g.fill(); }
  }
  g.restore();
}

function render(data) {
  const d = today();
  const lw = Math.min(Math.round(S.lw * 8), 384), m = Math.round(S.margin * 8);
  const W = S.mode === 'labels' ? lw - 2 * m : 384;
  const p = new Paper(W);
  const day = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5);
  p.masthead(d.toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }), `No. ${day}`);
  const on = S.sections;
  if (on.weather && data.weather) { p.section('Weather'); p.weather(data.weather); }
  if (on.quote && data.quote) { p.section('Thought for the day'); p.quote(data.quote); }
  const todos = S.todos.filter(Boolean);
  if (on.todos && todos.length) { p.section("Today's list"); p.checklist(todos); }
  if (on.news && data.news?.length) { p.section('World'); data.news.forEach((t, i) => { if (i) { p.rule(1, { dotted: true }); p.space(6); } p.item(t, 'headline', 14); }); }
  if (on.tech && data.tech?.length) { p.section('Tech'); data.tech.forEach((t, i) => { if (i) { p.rule(1, { dotted: true }); p.space(6); } p.item(t, 'headline', 15); }); }
  if (on.dyk && data.dyk?.length) { p.section('Did you know'); data.dyk.forEach(t => p.item(t, 'body', 13)); }
  if (on.onthisday && data.onthisday?.length) { p.section('On this day'); data.onthisday.forEach(([y, t]) => p.dated(y, t)); }
  p.footer(`Printed ${pad(d.getHours())}:${pad(d.getMinutes())} · Have a good day`);
  return { bm: toBW(p.c, p.y, S.thr), breaks: p.breaks.filter(b => b > 0 && b < p.y) };
}

// --------------------------------------------------------- bitmaps & labels
function toBW(c, h, thr) {
  const px = c.getContext('2d').getImageData(0, 0, c.width, h).data, out = new Uint8Array(c.width * h);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (px[i] * .299 + px[i + 1] * .587 + px[i + 2] * .114) < thr ? 1 : 0;
  return { w: c.width, h, px: out };
}
const blankRow = (bm, y) => { for (let x = 0, o = y * bm.w; x < bm.w; x++) if (bm.px[o + x]) return false; return true; };
function blit(src, y0, y1, dst, dx, dy) {
  for (let y = y0; y < y1; y++) dst.px.set(src.px.subarray(y * src.w, (y + 1) * src.w), (dy + y - y0) * dst.w + dx);
}
function paginate({ bm, breaks }) {
  if (S.mode !== 'labels') return [bm];
  const lw = Math.min(Math.round(S.lw * 8), 384), lh = Math.round(S.lh * 8), m = Math.round(S.margin * 8), room = lh - 2 * m;
  const pages = []; let y = 0;
  while (y < bm.h) {
    while (y < bm.h && blankRow(bm, y)) y++;
    if (y >= bm.h) break;
    let end = Math.min(y + room, bm.h);
    if (end < bm.h) {
      const fits = breaks.filter(b => b > y + room * .3 && b <= end);
      if (fits.length) end = fits[fits.length - 1];
      else { let c = end; while (c > y + room * .5 && !blankRow(bm, c)) c--; if (c > y + room * .5) end = c; }
    }
    const pg = { w: lw, h: lh, px: new Uint8Array(lw * lh) };
    blit(bm, y, end, pg, Math.floor((lw - bm.w) / 2), m);
    pages.push(pg); y = end;
  }
  return pages;
}
function toCanvas(bm) {
  const c = mkCanvas(bm.w, bm.h), g = c.getContext('2d'), id = g.createImageData(bm.w, bm.h);
  for (let j = 0; j < bm.px.length; j++) { const v = bm.px[j] ? 17 : 255; id.data.set([v, v, v, 255], j * 4); }
  g.putImageData(id, 0, 0); return c;
}
function tspl(bm, gapMm, density = null) {
  const W = Math.ceil(bm.w / 8) * 8, H = Math.ceil(bm.h / 8) * 8, bpr = W / 8;
  const data = new Uint8Array(bpr * H).fill(0xff);            // P1 wants 0 bits = black
  for (let y = 0; y < bm.h; y++) for (let x = 0; x < bm.w; x++)
    if (bm.px[y * bm.w + x]) data[y * bpr + (x >> 3)] &= ~(0x80 >> (x & 7));
  const enc = new TextEncoder();
  const head = enc.encode(`SIZE ${W / 8} mm,${H / 8} mm\n` + (gapMm != null ? `GAP ${gapMm} mm,0 mm\n` : '') +
    (density != null ? `DENSITY ${density}\n` : '') + `CLS\nDIRECTION 0\nBITMAP 0,0,${bpr},${H},0,`);
  const tail = enc.encode('\nPRINT 1,1\n'), out = new Uint8Array(head.length + data.length + tail.length);
  out.set(head); out.set(data, head.length); out.set(tail, head.length + data.length);
  return out;
}

// ------------------------------------------------------------------ printer
let dev = null, chr = null, errBuf = '';
function setChip() {
  const on = !!(dev && dev.gatt.connected && chr);
  $('#chip').classList.toggle('on', on);
  $('#chip span').textContent = on ? dev.name || 'Printer' : 'Printer off';
}
async function connect() {
  if (chr && dev?.gatt.connected) return;
  if (!navigator.bluetooth) throw new Error('No Bluetooth in this browser. Open this page in Chrome on Android.');
  if (!dev) {
    dev = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'P1' }, { services: [0x18f0] }], optionalServices: [0x18f0] });
    dev.addEventListener('gattserverdisconnected', () => { chr = null; setChip(); });
  }
  status('Connecting to the printer…');
  const srv = await (await dev.gatt.connect()).getPrimaryService(0x18f0);
  chr = await srv.getCharacteristic(0x2af1);
  try {
    const n = await srv.getCharacteristic(0x2af0); await n.startNotifications();
    n.addEventListener('characteristicvaluechanged', e => { errBuf += new TextDecoder('latin1').decode(e.target.value); });
  } catch {}
  setChip();
}
async function send(jobs, onProgress) {
  const total = jobs.reduce((a, j) => a + j.length, 0); let done = 0; errBuf = '';
  const write = chr.writeValueWithoutResponse ? v => chr.writeValueWithoutResponse(v) : v => chr.writeValue(v);
  for (const [n, job] of jobs.entries()) {
    for (let i = 0; i < job.length; i += S.chunk) {
      if (!dev.gatt.connected) throw new Error('Printer disconnected. Is it still on?');
      await write(job.slice(i, i + S.chunk)); await sleep(S.delay);
      done += Math.min(S.chunk, job.length - i);
      if ((i / S.chunk) % 20 === 0) onProgress(done / total, n + 1, jobs.length);
      if (errBuf.startsWith('err:')) throw new Error('Printer reported a problem: out of paper, cover open, or wrong paper mode.');
    }
    if (jobs.length > 1) await sleep(1000);   // let it print and find the next gap
  }
  onProgress(1, jobs.length, jobs.length);
}

// -------------------------------------------------------------------- photo
// A thermal head only makes black dots, so photos are dithered: grey becomes dot density.
const PHOTO = { img: null, rot: 0, autoRot: true, fit: 'whole', zoom: 1, dx: 0, dy: 0, bright: -10, contrast: 20,
  auto: true, sharp: 50, style: 'stucki', labels: 1, pages: [] };
const BAYER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];

function photoArea() {   // printable area for the photo, in printer dots
  const lw = Math.min(Math.round(S.lw * 8), 384), m = Math.round(S.margin * 8);
  if (S.mode !== 'labels') return { w: 384, h: Math.round(384 * 1.25 * PHOTO.labels), lw: 384, lh: 0, m: 0 };
  const lh = Math.round(S.lh * 8);
  return { w: lw - 2 * m, h: lh * PHOTO.labels - 2 * m, lw, lh, m };
}
function photoGray(W, H) {
  const c = mkCanvas(W, H), g = c.getContext('2d'), im = PHOTO.img, N = W * H;
  const fit = PHOTO.fit === 'whole' ? Math.min : Math.max;     // whole: show all of it; fill: crop to the label
  // Auto-rotate: turn a sideways photo so it uses the label best (until the user presses Rotate).
  if (PHOTO.autoRot) PHOTO.rot = Math.min(W / im.height, H / im.width) > Math.min(W / im.width, H / im.height) * 1.05 ? 1 : 0;
  const r = PHOTO.rot % 2, iw = r ? im.height : im.width, ih = r ? im.width : im.height;
  const sc = fit(W / iw, H / ih) * PHOTO.zoom;
  const maxX = Math.abs(iw * sc - W) / 2, maxY = Math.abs(ih * sc - H) / 2;
  PHOTO.dx = Math.max(-maxX, Math.min(maxX, PHOTO.dx)); PHOTO.dy = Math.max(-maxY, Math.min(maxY, PHOTO.dy));
  g.clearRect(0, 0, W, H);
  g.translate(W / 2 + PHOTO.dx, H / 2 + PHOTO.dy); g.rotate(PHOTO.rot * Math.PI / 2); g.scale(sc, sc);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(im, -im.width / 2, -im.height / 2);
  const d = g.getImageData(0, 0, W, H).data, L = new Float32Array(N), A = new Float32Array(N);
  for (let i = 0, j = 0; j < N; i += 4, j++) {
    A[j] = d[i + 3] / 255;                                       // where the photo is (transparent = bare paper)
    L[j] = A[j] ? d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722 : 255;
  }
  if (PHOTO.auto) {                                              // auto-levels: darkest 1% to black, brightest 1% to white
    const hist = new Uint32Array(256); let n = 0;
    for (let j = 0; j < N; j++) if (A[j] > .5) { hist[L[j] | 0]++; n++; }
    let lo = 0, hi = 255, acc = 0;
    for (; lo < 255 && (acc += hist[lo]) < n * .01; lo++);
    acc = 0; for (; hi > 0 && (acc += hist[hi]) < n * .01; hi--);
    lo = Math.min(lo, 40); hi = Math.max(hi, 215);              // gentle: fix dull photos, never crush real mid-tones
    if (hi - lo > 20) { const s = 255 / (hi - lo); for (let j = 0; j < N; j++) if (A[j]) L[j] = (L[j] - lo) * s; }
  }
  if (PHOTO.sharp > 0) {                                         // unsharp mask: thermal dots soften edges, so restore them
    const B = boxBlur(boxBlur(L, W, H, 2), W, H, 2), amt = PHOTO.sharp / 100 * 1.6;
    for (let j = 0; j < N; j++) if (A[j]) L[j] += amt * (L[j] - B[j]);
  }
  const k = (100 + PHOTO.contrast) / 100, b = PHOTO.bright * 2.55 - (S.thr - 150) * 0.6;
  for (let j = 0; j < N; j++) {
    let v = Math.max(0, Math.min(255, (L[j] - 128) * k + 128 + b));
    v = 255 * Math.pow(v / 255, 1.35);                           // dots print small on label stock: deepen mids
    if (v > 247) v = 255; else if (v < 6) v = 0;                 // clean whites and solid blacks, no stray specks
    L[j] = v * A[j] + 255 * (1 - A[j]);
  }
  return L;
}
function boxBlur(src, W, H, rad) {                               // separable box blur; twice ≈ gaussian
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length), n = 2 * rad + 1;
  for (let y = 0; y < H; y++) {
    const o = y * W; let s = 0;
    for (let x = -rad; x <= rad; x++) s += src[o + Math.max(0, Math.min(W - 1, x))];
    for (let x = 0; x < W; x++) {
      tmp[o + x] = s / n;
      s += src[o + Math.min(W - 1, x + rad + 1)] - src[o + Math.max(0, x - rad)];
    }
  }
  for (let x = 0; x < W; x++) {
    let s = 0;
    for (let y = -rad; y <= rad; y++) s += tmp[Math.max(0, Math.min(H - 1, y)) * W + x];
    for (let y = 0; y < H; y++) {
      out[y * W + x] = s / n;
      s += tmp[Math.min(H - 1, y + rad + 1) * W + x] - tmp[Math.max(0, y - rad) * W + x];
    }
  }
  return out;
}
function dither(gray, W, H, style) {
  const px = new Uint8Array(W * H), e = gray;
  const KERNELS = {
    fs: [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]],
    atk: [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]],
    stucki: [[1, 0, 8], [2, 0, 4], [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2],
      [-2, 2, 1], [-1, 2, 2], [0, 2, 4], [1, 2, 2], [2, 2, 1]].map(([x, y, f]) => [x, y, f / 42]),
  };
  const taps = KERNELS[style];
  if (taps) {               // error diffusion, serpentine (alternate rows run backwards: no diagonal "worms")
    for (let y = 0; y < H; y++) {
      const dir = y & 1 ? -1 : 1;
      for (let n = 0; n < W; n++) {
        const x = dir > 0 ? n : W - 1 - n, i = y * W + x, v = e[i], black = v < 128, err = v - (black ? 0 : 255);
        px[i] = black ? 1 : 0;
        for (const [ox, oy, f] of taps) { const X = x + ox * dir, Y = y + oy;
          if (X >= 0 && X < W && Y < H) e[Y * W + X] += err * f; }
      }
    }
    return px;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, v = e[i];
    if (style === 'bayer') px[i] = v < (BAYER[(y & 7) * 8 + (x & 7)] + .5) * 4 ? 1 : 0;
    else if (style === 'halftone') {          // round dots on a 45° screen, 6-dot cells
      const c = 6, u = (x + y) / Math.SQRT2, w = (x - y) / Math.SQRT2;
      const fx = ((u % c) + c) % c / c - .5, fy = ((w % c) + c) % c / c - .5;
      px[i] = Math.hypot(fx, fy) < Math.sqrt((255 - v) / 255 / Math.PI) ? 1 : 0;
    } else px[i] = v < 128 ? 1 : 0;
  }
  return px;
}
function renderPhoto() {
  if (!PHOTO.img) return;
  const a = photoArea(), bm = { w: a.w, h: a.h, px: dither(photoGray(a.w, a.h), a.w, a.h, PHOTO.style) };
  if (S.mode !== 'labels') PHOTO.pages = [bm];
  else PHOTO.pages = Array.from({ length: PHOTO.labels }, (_, n) => {   // slice across labels, keeping margins
    const pg = { w: a.lw, h: a.lh, px: new Uint8Array(a.lw * a.lh) };
    const y0 = Math.max(0, n * a.lh - a.m), y1 = Math.min(a.h, (n + 1) * a.lh - a.m);
    blit(bm, y0, y1, pg, Math.floor((a.lw - a.w) / 2), n ? 0 : a.m);
    return pg;
  });
  $('#pproofs').replaceChildren(...PHOTO.pages.map(toCanvas));
  $('#pcount').textContent = S.mode === 'labels' ? `${PHOTO.labels} label${PHOTO.labels > 1 ? 's' : ''} · ${S.lw}×${S.lh} mm` : 'Receipt roll';
}
let photoRaf = 0;
const photoRedraw = () => { cancelAnimationFrame(photoRaf); photoRaf = requestAnimationFrame(renderPhoto); };
async function loadPhoto(file) {
  if (!file) return;
  status('Opening the photo…');
  try {
    let img;
    try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(file); }); }
    Object.assign(PHOTO, { img, rot: 0, autoRot: true, zoom: 1, dx: 0, dy: 0 }); $('#pZoom').value = 1; $('#oZoom').textContent = '1.0×';
    renderPhoto(); status('Drag to move the picture, then print.');
  } catch { status('That file could not be opened as a picture.', true); }
}
function bindPhoto() {
  $('#pFile').onchange = e => loadPhoto(e.target.files[0]);
  $('#pCam').onchange = e => loadPhoto(e.target.files[0]);
  for (const [id, key, out, fmt] of [['#pZoom', 'zoom', '#oZoom', v => `${v.toFixed(1)}×`],
    ['#pBright', 'bright', '#oBright', String], ['#pContrast', 'contrast', '#oContrast', String],
    ['#pSharp', 'sharp', '#oSharp', String]]) {
    $(id).oninput = e => { PHOTO[key] = parseFloat(e.target.value); $(out).textContent = fmt(PHOTO[key]); photoRedraw(); };
  }
  $('#pStyle').onchange = e => { PHOTO.style = e.target.value; photoRedraw(); };
  $('#pFit').onchange = e => { PHOTO.fit = e.target.value; PHOTO.dx = PHOTO.dy = 0; photoRedraw(); };
  $('#pAuto').onchange = e => { PHOTO.auto = e.target.checked; photoRedraw(); };
  $('#pLabels').onchange = e => { PHOTO.labels = +e.target.value; photoRedraw(); };
  $('#pRotate').onclick = () => { PHOTO.autoRot = false; PHOTO.rot = (PHOTO.rot + 1) % 4; PHOTO.dx = PHOTO.dy = 0; photoRedraw(); };
  $('#pReset').onclick = () => {
    Object.assign(PHOTO, { rot: 0, autoRot: true, zoom: 1, dx: 0, dy: 0, bright: -10, contrast: 20, sharp: 50, auto: true });
    for (const [id, v, o] of [['#pZoom', 1, '1.0×'], ['#pBright', -10], ['#pContrast', 20], ['#pSharp', 50]]) {
      $(id).value = v; $(id.replace('#p', '#o')).textContent = o || String(v);
    }
    $('#pAuto').checked = true; photoRedraw();
  };
  let drag = null;                                   // drag to pan, in printer dots
  const box = $('#pproofs');
  box.onpointerdown = e => { if (!PHOTO.img) return; drag = { x: e.clientX, y: e.clientY }; box.setPointerCapture(e.pointerId); };
  box.onpointermove = e => {
    if (!drag) return;
    const c = box.querySelector('canvas'), k = c ? c.width / c.getBoundingClientRect().width : 1;
    PHOTO.dx += (e.clientX - drag.x) * k; PHOTO.dy += (e.clientY - drag.y) * k;
    drag = { x: e.clientX, y: e.clientY }; photoRedraw();
  };
  box.onpointerup = box.onpointercancel = () => { drag = null; };
}

// ----------------------------------------------------------------------- UI
let DATA = null, PAGES = [], VIEW = 'paper';
function setView(v) {
  VIEW = v;
  $('#viewPaper').hidden = v !== 'paper'; $('#viewPhoto').hidden = v !== 'photo'; $('#weatherCard').hidden = v !== 'paper';
  $('#tabPaper').setAttribute('aria-pressed', v === 'paper'); $('#tabPhoto').setAttribute('aria-pressed', v === 'photo');
  $('#print').textContent = v === 'paper' ? 'Print today’s paper' : 'Print photo';
  $('#refresh').hidden = v !== 'paper';
  if (v === 'photo') photoRedraw();
}
function status(t, err = false) { $('#msg').textContent = t; $('#status').classList.toggle('err', err); }
function meter(f) { $('#meter').style.display = f == null ? 'none' : 'block'; $('#meter b').style.width = `${Math.round((f || 0) * 100)}%`; }

function redraw() {
  if (!DATA) return;
  PAGES = paginate(render(DATA));
  const box = $('#proofs'); box.replaceChildren(...PAGES.map(toCanvas));
  $('#count').textContent = S.mode === 'labels' ? `${PAGES.length} labels · ${S.lw}×${S.lh} mm` : `${Math.round(PAGES[0].h / 80)} cm of roll`;
}
async function refresh() {
  status('Fetching today’s news…'); $('#refresh').disabled = true;
  try {
    await Promise.all(['400 20px "UnifrakturMaguntia"', '400 20px "Libre Baskerville"', '700 20px "Libre Baskerville"',
      'italic 400 20px "Libre Baskerville"', '700 20px "Archivo"', '400 20px "Archivo"'].map(f => document.fonts.load(f)));
    const { data, errs } = await fetchAll();
    DATA = data; redraw();
    status(errs.length ? `Ready. Couldn't load: ${errs.join(', ')}.` : 'Ready to print.', !!errs.length);
  } catch (e) { status(`Couldn't build the paper: ${e.message}`, true); }
  $('#refresh').disabled = false;
}
async function doPrint() {
  const btn = $('#print');
  if (VIEW === 'photo' && !PHOTO.pages.length) { status('Choose a photo first.', true); return; }
  btn.disabled = true; let lock = null;
  try {
    await connect();                       // first await: keeps the tap's permission for the chooser
    if (VIEW === 'paper' && !PAGES.length) await refresh();
    try { lock = await navigator.wakeLock?.request('screen'); } catch {}
    const pages = VIEW === 'photo' ? PHOTO.pages : PAGES;
    const jobs = pages.map(pg => tspl(pg, S.mode === 'labels' ? S.gap : null, VIEW === 'photo' ? 15 : null));
    meter(0);
    await send(jobs, (f, n, of) => { meter(f); $('#pct').textContent = `${Math.round(f * 100)}%`;
      status(of > 1 ? `Printing label ${n} of ${of}…` : 'Printing…'); });
    status('Printed. Good morning!');
  } catch (e) {
    status(e.name === 'NotFoundError' ? 'No printer chosen. Turn the printer on and try again.' : e.message, true);
  } finally {
    btn.disabled = false; $('#pct').textContent = ''; setTimeout(() => meter(null), 1500);
    try { await lock?.release(); } catch {}
  }
}

function drawTodos() {
  $('#todo').replaceChildren(...S.todos.map((t, i) => {
    const li = document.createElement('li'), sp = document.createElement('span'), b = document.createElement('button');
    sp.textContent = t; b.className = 'x'; b.textContent = '✕'; b.setAttribute('aria-label', `Remove ${t}`);
    b.onclick = () => { S.todos.splice(i, 1); save(); drawTodos(); redraw(); };
    li.append(sp, b); return li;
  }));
}
function drawSections() {
  $('#sections').replaceChildren(...Object.keys(SECTION_NAMES).map(k => {
    const l = document.createElement('label'), c = document.createElement('input');
    c.type = 'checkbox'; c.checked = !!S.sections[k];
    c.onchange = () => { S.sections[k] = c.checked; save(); redraw(); };
    l.append(c, SECTION_NAMES[k]); return l;
  }));
}
function bindPaper() {
  const sync = () => { $('#labelBox').style.display = S.mode === 'labels' ? '' : 'none'; $('#cityNow').textContent = `Now: ${S.city.name}`; };
  for (const [id, key, num] of [['#mode', 'mode'], ['#lw', 'lw', 1], ['#lh', 'lh', 1], ['#gap', 'gap', 1], ['#thr', 'thr', 1], ['#chunk', 'chunk', 1], ['#delay', 'delay', 1]]) {
    const el = $(id); el.value = S[key];
    el.onchange = () => { const v = num ? parseFloat(el.value) : el.value; if (num && !(v > 0)) { el.value = S[key]; return; }
      S[key] = v; save(); sync(); redraw(); photoRedraw(); };
  }
  sync();
}

$('#todoForm').onsubmit = e => { e.preventDefault(); const v = $('#todoIn').value.trim(); if (!v) return;
  S.todos.push(v); $('#todoIn').value = ''; save(); drawTodos(); redraw(); };
$('#cityForm').onsubmit = async e => {
  e.preventDefault(); const q = $('#cityIn').value.trim(); if (!q) return;
  const box = $('#cityHits'); box.textContent = 'Searching…';
  try {
    const j = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=5`);
    if (!j.results?.length) { box.textContent = 'No place found.'; return; }
    box.replaceChildren(...j.results.map(r => {
      const b = document.createElement('button'); b.style.cssText = 'width:100%;text-align:left;margin-top:6px';
      b.textContent = [r.name, r.admin1, r.country].filter(Boolean).join(', ');
      b.onclick = () => { S.city = { name: r.name, lat: r.latitude, lon: r.longitude }; save(); box.textContent = '';
        $('#cityIn').value = ''; bindPaper(); refresh(); };
      return b;
    }));
  } catch (err) { box.textContent = `Search failed: ${err.message}`; }
};
$('#refresh').onclick = refresh;
$('#print').onclick = doPrint;
$('#today').textContent = today().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

$('#tabPaper').onclick = () => setView('paper');
$('#tabPhoto').onclick = () => setView('photo');

drawTodos(); drawSections(); bindPaper(); bindPhoto(); refresh();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
