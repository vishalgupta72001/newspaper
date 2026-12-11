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
  sections: { weather: true, gold: true, quote: true, todos: true, nepal: true, news: true, tech: true, dyk: false, onthisday: true },
  nepalLang: 'roman',   // roman = Nepali in English letters, ne = Devanagari, en = English
  nepalDetail: true,     // true = 3 stories with what happened, false = 4 headlines
  todos: ['Call the bank about the card', 'Buy milk, bread and eggs', '30 min walk after lunch'],
};
const SECTION_NAMES = { weather: 'Weather', gold: 'Gold & silver', quote: 'Quote', todos: 'To-do list', nepal: 'Nepal news', news: 'World news',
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

// Roman Nepali: spells Devanagari headlines the way people type Nepali in chat ("sarkar", "chha", "bishwa").
// Rules for when the silent "a" is kept or dropped, plus a short list of words the rules get wrong.
const romanNepali = (() => {
  const C = { क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'ng', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n', ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n',
    त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n', प: 'p', फ: 'f', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'w', श: 'sh', ष: 'sh', स: 's', ह: 'h', ळ: 'l' };
  const M = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'a' };
  const V = { अ: 'a', आ: 'a', इ: 'i', ई: 'i', उ: 'u', ऊ: 'u', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ॐ: 'om' };
  const WORDS = { काठमाडौं: 'Kathmandu', काठमाडौँ: 'Kathmandu', काठमाण्डौ: 'Kathmandu', नेपाल: 'Nepal', नेपाली: 'Nepali', देउवा: 'Deuba', ओली: 'Oli',
    भारत: 'Bharat', चीन: 'Chin', पोखरा: 'Pokhara', एनसेल: 'Ncell', तर: 'tara', अब: 'aba', आज: 'aaja', किन: 'kina', सब: 'saba', जब: 'jaba', तब: 'taba',
    ऐन: 'ain', जनता: 'janata', एमाले: 'UML', कांग्रेस: 'Congress', काङ्ग्रेस: 'Congress', रास्वपा: 'RSP', राप्रपा: 'RPP', माओवादी: 'Maobadi',
    शाह: 'Shah', तानसेन: 'Tansen', फलफूल: 'falful', अनलाइन: 'online', बैंक: 'bank', बैङ्क: 'bank', रिपोर्ट: 'report', लाइसेन्स: 'license', ट्याक्टर: 'tractor', ट्र्याक्टर: 'tractor', धनकुटा: 'Dhankuta', चितवन: 'Chitwan', ललितपुर: 'Lalitpur', भक्तपुर: 'Bhaktapur', सप्तरी: 'Saptari', राजविराज: 'Rajbiraj',
    विराटनगर: 'Biratnagar', वीरगञ्ज: 'Birgunj', वीरगन्ज: 'Birgunj', जनकपुर: 'Janakpur', बुटवल: 'Butwal', रामचन्द्र: 'Ramchandra', पौडेल: 'Paudel', रवि: 'Rabi', लामिछाने: 'Lamichhane',
    स्वर्णिम: 'Swarnim', वाग्ले: 'Wagle', बालेन: 'Balen', वालेन्द्र: 'Balendra', गगन: 'Gagan', थापा: 'Thapa', प्रचण्ड: 'Prachanda', दाहाल: 'Dahal', कोइराला: 'Koirala' };
  // spelled-out English letters: एमसीसी is MCC, केपी is KP
  const ABC = { क्यू: 'Q', एक्स: 'X', वाई: 'Y', एफ: 'F', एच: 'H', एल: 'L', एम: 'M', एन: 'N', एस: 'S', आई: 'I', आर: 'R', यू: 'U', यु: 'U', बी: 'B', सी: 'C', डी: 'D', जी: 'G',
    जे: 'J', के: 'K', पी: 'P', टी: 'T', भी: 'V', ए: 'A', ई: 'E', ओ: 'O' };
  const ONE = new RegExp(Object.keys(ABC).join('|'), 'gu'), ALL = new RegExp(`^(${Object.keys(ABC).join('|')}){2,}$`, 'u');
  const ENDS = /^(.{2,}?)(हरू|हरु|लाई|द्वारा|बाट|सँग|सहित|मार्फत|अनुसार|सम्बन्धी|अन्तर्गत|लगायत|मध्ये|सँगै|भित्र|देखि|पछि|बारे|सभा|सम्म|भन्दा|मन्त्री|पालिका|को|का|की|कै|ले|मा)$/u;
  const END = { अनुसार: ' anusar', सम्बन्धी: ' sambandhi', अन्तर्गत: ' antargat', लगायत: ' lagayat', मध्ये: 'madhye', भित्र: 'bhitra', सँग: 'sanga', मार्फत: 'marfat', बाट: 'bata', सहित: 'sahit', सम्म: 'samma', मन्त्री: 'mantri' };
  function spell(w) {
    const u = [];                                   // one entry per letter: c consonant, v vowel ('' = virama, null = silent-or-not "a")
    for (const ch of w) {
      const p = u[u.length - 1];
      if (C[ch]) u.push({ ch, c: C[ch], v: null, n: '' });
      else if (V[ch]) u.push({ ch, c: '', v: ch === 'आ' && !u.length ? 'aa' : V[ch], n: '' });
      else if (ch === '्') { if (p) p.v = ''; }
      else if (M[ch]) { if (p) p.v = M[ch]; }
      else if (ch === 'ं' || ch === 'ँ') { if (p) p.n = 'n'; }
      else if (ch === 'ः') { if (p) p.n = 'h'; }
    }
    const L = u.length - 1;
    u.forEach((x, i) => {
      const p = u[i - 1], q = u[i + 1];
      if (x.ch === 'व' && (w[0] === 'व' && !i && q?.ch === 'र' || x.v === 'i' || x.v === '' && q?.ch === 'य' || i === L && i && x.v === null && p.v)) x.c = 'b';
      if (x.ch === 'ज' && x.v === '' && q?.ch === 'ञ') { x.c = 'g'; q.c = 'y'; }
      if (x.v !== null) return;
      x.v = 'a';
      if (x.n || !p) return;
      if (i === L) {                                // end of the word
        const joined = p.c && p.v === '';
        if (joined) { if (/^(र्[टडक]|न्[टडस]|स्ट|क्स|ल्म)$/u.test(p.ch + '्' + x.ch)) x.v = ''; }
        else if (!(x.ch === 'छ' || x.ch === 'ह' || x.ch === 'य' || x.ch === 'न' && (!p.c && i > 1 || p.v === 'ai' && p.c))) x.v = '';
      } else if (i > 0 && p.v && (p.c || i > 1 || p.v === 'aa' || p.v === 'e') && q.c && /^(a|o)$/.test(q.v || '') && !/[वहय]/u.test(x.ch) && q.ch !== x.ch && !/[नमय]/u.test(q.ch)) x.v = '';
    });
    return u.map((x, i) => x.c + x.v + (x.n === 'n' && /^(b|p|m|f)/.test(u[i + 1]?.c || '') ? 'm' : x.n)).join('');
  }
  function word(w) {
    if (WORDS[w]) return WORDS[w];
    if (ALL.test(w)) return w.replace(ONE, x => ABC[x]);
    const m = w.match(ENDS);
    if (m && !/^[ा-्ँ-ः]/u.test(m[2]) && !m[1].endsWith('्')) { const a = word(m[1]); return a + (/^[A-Z]{2}|^Ncell/.test(a) ? '-' : '') + (END[m[2]] || spell(m[2])); }
    if (/^राज[क-ह]/u.test(w) && w.length > 4) return 'raj' + spell(w.slice(3));
    return spell(w);
  }
  return t => {                                     // headline in, Roman headline out
    const s = t.normalize('NFD').replace(/[​-‍़]/g, '').replace(/[०-९]/g, d => d.charCodeAt(0) - 0x966).replace(/।/g, '.')
      .replace(/[ऀ-ॣ॰-ॿ]+/g, word).replace(/\s+([:?!,.;])/g, '$1');
    return s.replace(/[a-z]/i, c => c.toUpperCase());
  };
})();

// Nepal headlines from Onlinekhabar's public WordPress API (it allows web apps); Nepal News is the Nepali backup.
// The category ids keep national, political and economic news and leave out opinion, sport and foreign news.
const NEPAL = {
  ne: ['https://www.onlinekhabar.com/wp-json/wp/v2/posts?categories=78,79,6576&categories_exclude=110,118,72,152',
    'https://www.nepalnews.com/wp-json/wp/v2/posts?'],
  en: ['https://english.onlinekhabar.com/wp-json/wp/v2/posts?categories=2,3,6&categories_exclude=4431,40401'],
};
// The point of a story: where it happened and its first sentence (a second one only if both are short).
function storyLead(html) {
  let t = clean(html).replace(/\s+([।,])/g, '$1').replace(/\s*\([^)]{1,40}\)/g, ''), place = '';   // asides in brackets go
  const open = /\[…\]\s*$/.test(t); t = t.replace(/\s*\[…\]\s*$/, '');
  const m = t.match(/^[०-९]{1,2}\s+[^\s,।]+,\s*([^।,]{2,25})।\s*/) || t.match(/^([^\s।,]{2,20})।\s*/) || t.match(/^([A-Z][A-Za-z ]{2,20}), [A-Z][a-z]+ \d{1,2}[.:]?\s+/);
  if (m) { place = m[1].trim(); t = t.slice(m[0].length); }
  const parts = t.split(/(?<=।)\s*|(?<=[.?!][’”]?)\s+(?=[A-Z‘“])/).filter(Boolean);
  if (open && parts.length > 1 && !/[।.?!][’”]?$/.test(parts[parts.length - 1])) parts.pop();
  let out = '';
  for (const x of parts) { if (out && (out + x).length > 120) break; out += (out ? ' ' : '') + x; }   // a second sentence only if both are short
  const n = c => out.split(c).length;
  if (n('‘') > n('’')) out = out.slice(0, out.lastIndexOf('‘')).replace(/[^।.]*$/, '') || out;   // no half-finished quotation
  if (out.length > 170) { const c = out.lastIndexOf(',', 170); out = (c > 90 ? out.slice(0, c) : out.slice(0, 170).replace(/\s+\S*$/, '')) + ' …'; }
  return { place, text: out.trim() };
}
async function fetchNepal(lang) {
  let err;
  for (const u of NEPAL[lang === 'en' ? 'en' : 'ne']) {
    try {
      const r = await fetch(`${u}&per_page=4&_fields=title,excerpt`, { signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error(`${r.status} from ${new URL(u).host}`);
      const items = (await r.json()).map(p => {
        const ro = t => lang === 'roman' ? t.split(/(?<=।)\s*/).map(romanNepali).join(' ') : t;
        const { place, text } = storyLead(p.excerpt?.rendered);
        return { title: ro(clean(p.title.rendered)), place: ro(place), text: ro(text) };
      }).filter(x => x.title);
      if (items.length) return { lang, items };
      throw new Error('no headlines');
    } catch (e) { err = e; }
  }
  throw err;
}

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
    // daily FENEGOSIDA rates, saved to this site each morning by .github/workflows/prices.yml
    prices: getJSON(`prices.json?d=${d.toDateString()}`),
    nepal: S.sections.nepal ? fetchNepal(S.nepalLang) : Promise.resolve(null),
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
  italic: ['italic 400', 'Libre Baskerville'], sans: ['700', 'Archivo'], sansReg: ['400', 'Archivo'], nepali: ['700', 'Mukta'], nepaliText: ['500', 'Mukta'] };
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
  section(title, nepali = false) {
    this.after = false; this.mark();
    const f = this.f(nepali ? 'nepali' : 'sans', nepali ? 20 : 16), h = Math.round(this.px(16) * 1.7);
    this.space(10); this.ensure(h);
    this.rect(this.m, this.y, this.w - this.m, this.y + h);
    const room = this.w - 2 * this.m - this.px(16), up = title.toUpperCase();
    let label = up;
    if (!nepali /* spacing would split Devanagari letters */) for (const sep of ['  ', ' ', '']) { label = sep ? [...up].join(sep) : up; if (this.tw(label, f) <= room) break; }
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
  prices(pr, lang) {                               // gold and silver in a bold double box, so they stand out
    const rs = n => 'Rs ' + n.toLocaleString('en-IN'), rows = [['GOLD', 'Hallmark, 1 tola', pr.gold], ['SILVER', '1 tola', pr.silver]];
    const top = this.y, pad = this.px(10), rowH = this.px(54), h = 2 * pad + rows.length * rowH + this.px(20);
    this.ensure(h + 10);
    const L = this.m, R = this.w - this.m, t = this.px(3);
    this.rect(L, top, R, top + t - 1); this.rect(L, top + h - t, R, top + h - 1); this.rect(L, top, L + t - 1, top + h); this.rect(R - t + 1, top, R, top + h);
    const i = this.px(6);
    this.g.lineWidth = 1; this.g.strokeStyle = '#000'; this.g.strokeRect(L + i + .5, top + i + .5, R - L - 2 * i, h - 2 * i);
    let y = top + pad + this.px(2);
    rows.forEach(([name, unit, x], k) => {
      if (k) this.rect(L + this.px(14), y - this.px(6), R - this.px(14), y - this.px(6));
      const big = this.f('headline', 25), small = this.f('sansReg', 12), lab = this.f('sans', 15);
      this.draw(name, L + this.px(16), y + this.px(4), lab);
      this.draw(unit, L + this.px(16), y + this.px(24), small);
      const price = rs(x.tola), pw = this.tw(price, big), right = R - this.px(16);
      this.draw(price, right - pw, y, big);
      if (x.change) {
        const up = x.change > 0, ch = `${Math.abs(x.change).toLocaleString('en-IN')}`, cf = this.f('sans', 12), cw = this.tw(ch, cf);
        const ty = y + big.size + this.px(4), a = this.px(5), ax = right - cw - this.px(8);
        this.draw(ch, right - cw, ty, cf);
        this.g.beginPath(); this.g.moveTo(ax - a, up ? ty + 2 * a : ty); this.g.lineTo(ax + a, up ? ty + 2 * a : ty); this.g.lineTo(ax, up ? ty : ty + 2 * a); this.g.fill();
      }
      y += rowH;
    });
    const when = new Date(pr.date + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    const note = { ne: `${when} को दर`, roman: `${when} ko rate` }[lang] || `Rate of ${when}`;
    this.draw(note, (this.w - this.tw(note, this.f(lang === 'ne' ? 'nepaliText' : 'italic', 12))) / 2, top + h - pad - this.px(14), this.f(lang === 'ne' ? 'nepaliText' : 'italic', 12));
    this.y = top + h + this.px(4);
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
  if (on.gold && data.prices?.gold) {
    const lang = S.nepalLang;
    p.section({ ne: 'सुन–चाँदी', roman: 'Sun-chandi' }[lang] || 'Gold & silver', lang === 'ne'); p.prices(data.prices, lang);
  }
  if (on.quote && data.quote) { p.section('Thought for the day'); p.quote(data.quote); }
  const todos = S.todos.filter(Boolean);
  if (on.todos && todos.length) { p.section("Today's list"); p.checklist(todos); }
  if (on.nepal && data.nepal?.items.length) {
    const ne = data.nepal.lang === 'ne';
    p.section(ne ? 'नेपाल' : data.nepal.lang === 'roman' ? 'Nepal khabar' : 'Nepal', ne);
    data.nepal.items.slice(0, S.nepalDetail ? 3 : 4).forEach((x, i) => {
      if (i) { p.rule(1, { dotted: true }); p.space(6); }
      const more = S.nepalDetail && x.text ? (x.place ? x.place + ' – ' : '') + x.text : '';
      if (!ne) { p.item(x.title, 'headline', more ? 16 : 14); if (more) { p.text(more, p.f('body', 14), { lead: 1.4 }); p.space(8); } return; }
      p.mark(); p.space(6); p.text(x.title, p.f('nepali', more ? 21 : 19), { lead: 1.35 }); p.space(4);   // room for the vowel signs above the line
      if (more) { p.space(4); p.text(more, p.f('nepaliText', 18), { lead: 1.4 }); p.space(6); }
    });
  }
  if (on.news && data.news?.length) { p.section('World'); data.news.forEach((t, i) => { if (i) { p.rule(1, { dotted: true }); p.space(6); } p.item(t, 'headline', 14); }); }
  if (on.tech && data.tech?.length) { p.section('Tech'); data.tech.forEach((t, i) => { if (i) { p.rule(1, { dotted: true }); p.space(6); } p.item(t, 'headline', 15); }); }
  if (on.dyk && data.dyk?.length) { p.section('Did you know'); data.dyk.forEach(t => p.item(t, 'body', 13)); }
  if (on.onthisday && data.onthisday?.length) { p.section('On this day'); data.onthisday.forEach(([y, t]) => p.dated(y, t)); }
  const foot = p.y - p.px(4);
  p.footer(`Printed ${pad(d.getHours())}:${pad(d.getMinutes())} · Have a good day`);
  return { bm: toBW(p.c, p.y, S.thr), foot, breaks: p.breaks.filter(b => b > 0 && b < p.y) };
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
function paginate({ bm, breaks, foot }) {
  if (S.mode !== 'labels') return [bm];
  const lw = Math.min(Math.round(S.lw * 8), 384), lh = Math.round(S.lh * 8), m = Math.round(S.margin * 8), room = lh - 2 * m;
  const pages = []; let y = 0;
  while (y < bm.h) {
    while (y < bm.h && blankRow(bm, y)) y++;
    if (y >= bm.h || (pages.length && y >= foot)) break;      // never spend a label on the footer alone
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
  auto: true, sharp: 50, detail: 35, edges: 0, style: 'stucki', kind: 'auto', art: 'none', guess: 'photo', labels: 1, pages: [] };
// Each kind of picture wants different handling; Auto picks one by looking at the picture.
const KINDS = {
  photo: { label: 'a photo', style: 'stucki', sharp: 50, detail: 35, edges: 0, bright: -10, contrast: 20, color: .15 },
  portrait: { label: 'a portrait', style: 'stucki', sharp: 30, detail: 15, edges: 0, bright: 0, contrast: 10, color: .3 },
  art: { label: 'artwork', style: 'stucki', sharp: 55, detail: 40, edges: 30, bright: 0, contrast: 10, color: .5 },
  line: { label: 'a drawing or text', style: 'lineart', sharp: 0, detail: 0, edges: 0, bright: 0, contrast: 20, color: 0 },
};
function guessKind(im) {                // line art is nearly all paper and ink; artwork has big flat areas
  const s = Math.min(1, 160 / Math.max(im.width, im.height)), w = Math.max(8, Math.round(im.width * s)), h = Math.max(8, Math.round(im.height * s));
  const g = mkCanvas(w, h).getContext('2d'); g.drawImage(im, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h); let sat = 0;
  for (let j = 0; j < L.length; j++) {
    const r = d[j * 4], gg = d[j * 4 + 1], b = d[j * 4 + 2];
    L[j] = r * .2126 + gg * .7152 + b * .0722; sat += (Math.max(r, gg, b) - Math.min(r, gg, b)) / 255;
  }
  let ext = 0, flat = 0, n = 0;
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const j = y * w + x; n++;
    if (L[j] < 60 || L[j] > 200) ext++;
    if (Math.abs(L[j] - L[j + 1]) < 2.5 && Math.abs(L[j] - L[j + w]) < 2.5) flat++;
  }
  sat /= L.length;
  const srt = Float32Array.from(L).sort(), p90 = srt[Math.floor(srt.length * .9)];
  let paper = 0; for (const v of L) if (Math.abs(v - p90) < 30) paper++;
  paper /= L.length;                    // share of the picture that is bare paper (even old, yellowed paper)
  if (sat < .15 && (paper > .38 || ext / n > .82)) return 'line';
  if (flat / n > .42 || (flat / n < .04 && sat > .3)) return 'art';   // flat cartoon colour, or a busy painted surface
  return 'photo';
}
// Art effects turn any picture into a hand-made print. They override the picture-type settings.
const ARTS = {
  ink: { label: 'Pen and ink drawing', style: 'hatch', sharp: 20, detail: 45, edges: 70, bright: 5, contrast: 15 },
  woodcut: { label: 'Woodcut', style: 'woodcut', sharp: 30, detail: 50, edges: 60, bright: 0, contrast: 30 },
  engrave: { label: 'Banknote engraving', style: 'engrave', sharp: 40, detail: 40, edges: 30, bright: 0, contrast: 20 },
  pop: { label: 'Pop art', style: 'pop', sharp: 30, detail: 30, edges: 50, bright: 5, contrast: 35 },
};
function applyArt() {
  if (PHOTO.art === 'none') return applyKind();
  const p = ARTS[PHOTO.art];
  for (const key of ['style', 'sharp', 'detail', 'edges', 'bright', 'contrast']) PHOTO[key] = p[key];
  $('#pStyle').value = p.style;
  for (const [id, key] of [['Sharp', 'sharp'], ['Detail', 'detail'], ['Edges', 'edges'], ['Bright', 'bright'], ['Contrast', 'contrast']]) {
    $('#p' + id).value = PHOTO[key]; $('#o' + id).textContent = String(PHOTO[key]);
  }
}
function applyKind() {
  const k = PHOTO.kind === 'auto' ? PHOTO.guess : PHOTO.kind, p = KINDS[k];
  for (const key of ['style', 'sharp', 'detail', 'edges', 'bright', 'contrast']) PHOTO[key] = p[key];
  $('#pStyle').value = p.style;
  for (const [id, key] of [['Sharp', 'sharp'], ['Detail', 'detail'], ['Edges', 'edges'], ['Bright', 'bright'], ['Contrast', 'contrast']]) {
    $('#p' + id).value = PHOTO[key]; $('#o' + id).textContent = String(PHOTO[key]);
  }
  $('#kindNote').textContent = PHOTO.kind === 'auto' && PHOTO.img ? `Auto: this looks like ${p.label}.` : '';
}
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
  const cm = KINDS[PHOTO.kind === 'auto' ? PHOTO.guess : PHOTO.kind]?.color ?? .15;
  for (let i = 0, j = 0; j < N; i += 4, j++) {
    A[j] = d[i + 3] / 255;                                       // where the photo is (transparent = bare paper)
    // colour-aware grey: blend in the brightest channel so reds and blues don't sink into black
    L[j] = A[j] ? (d[i] * .2126 + d[i + 1] * .7152 + d[i + 2] * .0722) * (1 - cm) + Math.max(d[i], d[i + 1], d[i + 2]) * cm : 255;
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
  if (PHOTO.detail > 0) {               // local contrast: pull out texture hidden in shadows and bright skies
    const r = Math.max(4, Math.round(Math.min(W, H) / 40)), B = boxBlur(boxBlur(L, W, H, r), W, H, r);
    const amt = PHOTO.detail / 100 * 1.2;
    for (let j = 0; j < N; j++) if (A[j]) L[j] += amt * (L[j] - B[j]);
  }
  let E = null;
  if (PHOTO.edges > 0) {                // outlines: edges found in the picture, drawn as thin ink lines
    const Q = boxBlur(L, W, H, 1), amt = PHOTO.edges / 100 * 2.2; E = new Float32Array(N);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const j = y * W + x;
      const gx = Q[j - W + 1] + 2 * Q[j + 1] + Q[j + W + 1] - Q[j - W - 1] - 2 * Q[j - 1] - Q[j + W - 1];
      const gy = Q[j + W - 1] + 2 * Q[j + W] + Q[j + W + 1] - Q[j - W - 1] - 2 * Q[j - W] - Q[j - W + 1];
      E[j] = A[j] > .5 ? Math.max(0, Math.hypot(gx, gy) / 4 - 14) * amt : 0;
    }
  }
  const k = (100 + PHOTO.contrast) / 100, b = PHOTO.bright * 2.55 - (S.thr - 150) * 0.6;
  const inked = PHOTO.style === 'hatch' || PHOTO.style === 'woodcut';   // drawn styles get solid outlines
  for (let j = 0; j < N; j++) {
    let v = Math.max(0, Math.min(255, (L[j] - 128) * k + 128 + b - (E && !inked ? E[j] : 0)));
    if (inked) {                                                 // drawn styles: lighter tones, crisp outlines
      if (PHOTO.style === 'hatch') v = 255 - (255 - v) * .85;
      if (E && E[j] > 16) v = 0;
    } else v = 255 * Math.pow(v / 255, 1.35);                    // dots print small on label stock: deepen mids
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
function dither(gray, W, H, style, ox = 0, oy = 0) {
  const px = new Uint8Array(W * H), e = gray;
  const KERNELS = {
    fs: [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]],
    atk: [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]],
    stucki: [[1, 0, 8], [2, 0, 4], [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2],
      [-2, 2, 1], [-1, 2, 2], [0, 2, 4], [1, 2, 2], [2, 2, 1]].map(([x, y, f]) => [x, y, f / 42]),
  };
  if (style === 'lineart') {            // ink lines: compare each dot with its neighbourhood, no grain at all
    const M = boxBlur(e, W, H, 7);
    for (let i = 0; i < W * H; i++) px[i] = e[i] < M[i] - 12 || e[i] < 70 ? 1 : 0;
    return px;
  }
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
  // screens use poster-wide coordinates (ox, oy) so dots and lines run on across neighbouring labels
  for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
    const i = yy * W + xx, v = e[i], x = xx + ox, y = yy + oy, dark = (255 - v) / 255;
    if (style === 'bayer') px[i] = v < (BAYER[(y & 7) * 8 + (x & 7)] + .5) * 4 ? 1 : 0;
    else if (style === 'halftone' || style === 'pop') {   // round dots on a 45° screen; pop art = big dots
      const c = style === 'pop' ? 13 : 6, u = (x + y) / Math.SQRT2, w = (x - y) / Math.SQRT2;
      const fx = ((u % c) + c) % c / c - .5, fy = ((w % c) + c) % c / c - .5;
      px[i] = Math.hypot(fx, fy) < Math.sqrt(dark / Math.PI) ? 1 : 0;
    } else if (style === 'hatch') {           // pen and ink: more crossing strokes the darker it gets
      const w1 = 1.3 * Math.sin(y / 19), w2 = 1.3 * Math.sin(x / 23), P = 7;
      const a = ((x + y + w1) % P + P) % P < 1.4, b = ((x - y + w2) % P + P) % P < 1.4;
      const c = ((y + w2) % 5 + 5) % 5 < 1.1, d = ((x + w1) % 5 + 5) % 5 < 1.1;
      px[i] = dark > .97 || (dark > .14 && a) || (dark > .36 && b) || (dark > .58 && c) || (dark > .8 && d) ? 1 : 0;
    } else if (style === 'woodcut') {         // carved block: solid black, bare paper, and gouged lines between
      const P = 8, ph = ((y + 2.6 * Math.sin(x / 29) + 1.8 * Math.sin((x - y) / 61)) % P + P) % P;
      px[i] = dark > .62 ? 1 : dark < .18 ? 0 : Math.abs(ph - P / 2) < (dark - .18) / .44 * P / 2 + .5 ? 1 : 0;
    } else if (style === 'engrave') {         // banknote engraving: wavy lines that swell in the shadows
      const P = 6, ph = ((y + 2.2 * Math.sin(x / 23) + 1.4 * Math.sin((x + y) / 51)) % P + P) % P;
      px[i] = Math.abs(ph - P / 2) < dark * P / 2 + (dark > .04 ? .35 : 0) ? 1 : 0;
    } else px[i] = v < 128 ? 1 : 0;
  }
  return px;
}
// ------------------------------------------------------------ wall poster
// One picture spread over many labels. Each label is a window onto the big picture, so the
// strips of bare paper between labels on the wall line up like window frames.
const POSTER = { on: false, cols: 4, rows: 0, layout: 'grid', mix: 'same', frame: 'none', title: '', place: '',
  nums: true, map: true, from: 1, tiles: [] };
const PATCH = ['stucki', 'halftone', 'engrave', 'bayer', 'pop', 'fs'];
const tileId = (r, c) => String.fromCharCode(65 + r) + (c + 1);
function posterGeom() {
  const Lw = Math.round(S.lw * 8), Lh = Math.round(S.lh * 8), m = Math.round(S.margin * 8);
  const pageW = Math.min(Lw, 384), pw = pageW - 2 * m, ph = Lh - 2 * m;
  const im = PHOTO.img, r = PHOTO.rot % 2, aspect = r ? im.height / im.width : im.width / im.height;
  const brick = POSTER.layout === 'brick', cols = POSTER.cols;
  const Wt = cols * Lw + (brick ? Lw / 2 : 0);
  const rows = POSTER.rows || Math.max(1, Math.min(8, Math.round(Wt / aspect / Lh)));
  return { Lw, Lh, m, pageW, pw, ph, cols, rows, brick, Wt: Math.round(Wt), Ht: rows * Lh, ox: (Lw - pw) / 2 };
}
function textStrip(t, w, h, px) {                    // tiny label number, drawn into the top margin
  const c = mkCanvas(w, h), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#000'; g.font = `700 ${px}px Archivo, sans-serif`;
  g.textBaseline = 'top'; g.fillText(t, 12, 1);
  return toBW(c, h, 140);
}
function posterMap(gray, G) {                        // the instruction label: thumbnail + grid + ids
  const W = G.pageW, H = G.Lh, c = mkCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#000';
  g.font = '400 28px UnifrakturMaguntia, serif'; g.textAlign = 'center'; g.fillText('Wall map', W / 2, 34);
  const boxW = W - 24, boxH = H - 100, s = Math.min(boxW / G.Wt, boxH / G.Ht), tw = Math.round(G.Wt * s), th = Math.round(G.Ht * s);
  const x0 = Math.round((W - tw) / 2), y0 = 48, t = g.createImageData(tw, th);
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) {
    const v = gray[Math.min(G.Ht - 1, Math.floor(y / s)) * G.Wt + Math.min(G.Wt - 1, Math.floor(x / s))] * .6 + 90;
    t.data.set([v, v, v, 255], (y * tw + x) * 4);
  }
  g.putImageData(t, x0, y0);
  g.lineWidth = 2; g.font = `700 ${Math.max(11, Math.min(22, G.Lh * s * .38))}px Archivo, sans-serif`; g.textBaseline = 'middle';
  for (const T of POSTER.tiles) {
    const X = x0 + T.x * s, Y = y0 + T.y * s;
    const cx = X + G.Lw * s / 2, cy = Y + G.Lh * s / 2, tw2 = g.measureText(T.id).width / 2 + 3, fh = parseInt(g.font.split(' ')[1]) / 2 + 2;
    g.strokeRect(X + 1, Y + 1, G.Lw * s - 2, G.Lh * s - 2);
    g.fillStyle = '#fff'; g.fillRect(cx - tw2, cy - fh, tw2 * 2, fh * 2); g.fillStyle = '#000'; g.fillText(T.id, cx, cy + 1);
  }
  g.font = '400 13px "Libre Baskerville", serif'; g.textBaseline = 'alphabetic';
  g.fillText(`${POSTER.tiles.length} labels · ${Math.round(G.Wt / 8 / 10)} × ${Math.round(G.Ht / 8 / 10)} cm`, W / 2, H - 34);
  g.fillText('Row A at the top, numbers left to right.', W / 2, H - 14);
  const L = new Float32Array(W * H), d = g.getImageData(0, 0, W, H).data;
  for (let j = 0; j < L.length; j++) L[j] = d[j * 4];
  return { w: W, h: H, px: dither(L, W, H, 'bayer') };            // ordered dots keep the tiny thumbnail tidy
}
function posterPlaque(G) {                           // a museum-style caption card to hang beside the poster
  const W = G.pageW, H = G.Lh, c = mkCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.fillStyle = '#000'; g.strokeStyle = '#000';
  g.lineWidth = 3; g.strokeRect(14, 14, W - 28, H - 28); g.lineWidth = 1; g.strokeRect(22, 22, W - 44, H - 44);
  const fit = (t, font, max) => { let s = max; do g.font = font.replace('#', s--); while (g.measureText(t).width > W - 70 && s > 12); };
  g.textAlign = 'left'; const x = 40;
  fit(POSTER.title.trim(), '700 #px "Libre Baskerville", serif', 32); g.fillText(POSTER.title.trim(), x, 84);
  g.font = 'italic 400 17px "Libre Baskerville", serif';
  if (POSTER.place.trim()) g.fillText(POSTER.place.trim(), x, 116);
  g.fillText(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), x, 142);
  g.fillRect(x, 166, 60, 3);
  const n = POSTER.tiles.length, styles = { stucki: 'fine grain', fs: 'smooth grain', atk: 'crisp grain', bayer: 'pattern',
    halftone: 'newspaper dots', pop: 'pop art dots', engrave: 'engraved lines', thr: 'line art', lineart: 'ink lines', hatch: 'pen-and-ink hatching', woodcut: 'woodcut' };
  const how = POSTER.mix === 'patch' ? 'a patchwork of dot styles' : styles[PHOTO.style] || 'dots';
  g.font = '400 15px "Libre Baskerville", serif';
  const lines = [`Thermal print in ${how}`, `on ${n} label${n > 1 ? 's' : ''} of ${S.lw} × ${S.lh} mm.`,
    `${Math.round(G.Wt / 80)} × ${Math.round(G.Ht / 80)} cm, about ${(n * G.pw * G.ph / 1e6).toFixed(1)} million dots.`];
  lines.forEach((t, i) => g.fillText(t, x, 200 + i * 24));
  g.font = '700 12px Archivo, sans-serif'; g.fillText('NEWSPAPER PRESS · KATHMANDU', x, H - 40);
  return toBW(c, H, 200);                                           // keep thin serif strokes
}
function renderPoster() {
  if (PHOTO.autoRot) PHOTO.rot = 0;                                 // posters stay upright unless you press Rotate
  const G = posterGeom(), keep = { fit: PHOTO.fit, autoRot: PHOTO.autoRot };
  Object.assign(PHOTO, { fit: 'fill', autoRot: false });            // a poster always fills its wall
  const gray = photoGray(G.Wt, G.Ht);
  Object.assign(PHOTO, keep);
  if (POSTER.frame !== 'none') {                                    // a frame drawn around the whole wall
    const F = POSTER.frame === 'black' ? 52 : Math.min(G.Wt, G.Ht) * .22;
    for (let y = 0; y < G.Ht; y++) for (let x = 0; x < G.Wt; x++) {
      const ix = G.brick ? G.ox + G.Lw / 2 : G.ox, i = y * G.Wt + x;  // measured from where ink can actually land
      const d = Math.max(0, Math.min(x - ix, y - G.m, G.Wt - 1 - ix - x, G.Ht - 1 - G.m - y));
      if (POSTER.frame === 'black') { if (d < F) gray[i] = d < 22 || d > F - 8 ? 0 : 255; }  // double rule
      else if (d < F) { const t = d / F, k = t * t * (3 - 2 * t); gray[i] = 255 - (255 - gray[i]) * k; }   // soft fade
    }
  }
  POSTER.tiles = [];
  for (let r = 0; r < G.rows; r++) for (let c = 0; c < G.cols; c++) {
    if (POSTER.layout === 'checker' && (r + c) % 2) continue;      // every other label left as bare wall
    const x = c * G.Lw + (G.brick && r % 2 ? G.Lw / 2 : 0), y = r * G.Lh;
    const win = new Float32Array(G.pw * G.ph), wx = Math.round(x + G.ox), wy = y + G.m;
    for (let j = 0; j < G.ph; j++) win.set(gray.subarray((wy + j) * G.Wt + wx, (wy + j) * G.Wt + wx + G.pw), j * G.pw);
    const style = POSTER.mix === 'patch' ? PATCH[(r * 3 + c * (G.brick ? 1 : 2) + r * c) % PATCH.length] : PHOTO.style;
    const pg = { w: G.pageW, h: G.Lh, px: new Uint8Array(G.pageW * G.Lh) };
    blit({ w: G.pw, h: G.ph, px: dither(win, G.pw, G.ph, style, wx, wy) }, 0, G.ph, pg, (G.pageW - G.pw) / 2, G.m);
    if (POSTER.nums) { const n = textStrip(tileId(r, c), G.pageW, G.m, 10); for (let j = 0; j < n.px.length; j++) pg.px[j] |= n.px[j]; }
    POSTER.tiles.push({ id: tileId(r, c), x, y, pg });
  }
  const map = POSTER.map ? posterMap(gray, G) : null;
  const plaque = POSTER.title.trim() ? posterPlaque(G) : null;
  const from = Math.max(1, Math.min(POSTER.tiles.length, POSTER.from));
  PHOTO.pages = [...(map && from === 1 ? [map] : []), ...POSTER.tiles.slice(from - 1).map(t => t.pg), ...(plaque ? [plaque] : [])];
  // wall preview: each label where it will hang, bare paper where the head can't reach
  const wall = mkCanvas(G.Wt, G.Ht), w = wall.getContext('2d');
  w.fillStyle = '#d9d4ca'; w.fillRect(0, 0, G.Wt, G.Ht);
  for (const T of POSTER.tiles) {
    w.fillStyle = '#fff'; w.fillRect(T.x + 2, T.y + 2, G.Lw - 4, G.Lh - 4);
    w.drawImage(toCanvas(T.pg), T.x + (G.Lw - G.pageW) / 2, T.y);
  }
  let view = wall;                                                  // seen from across the room, dots blend into grey:
  while (view.width > 800) {                                        // shrink in halves so every dot is averaged in
    const h = mkCanvas(Math.round(view.width / 2), Math.round(view.height / 2)), hg = h.getContext('2d');
    hg.imageSmoothingQuality = 'high'; hg.drawImage(view, 0, 0, h.width, h.height); view = h;
  }
  view.dataset.dots = G.Wt; view.style.imageRendering = 'auto'; view.setAttribute('aria-label', 'Preview of the poster on the wall');
  const kids = [view]; if (plaque) kids.push(toCanvas(plaque)); if (map) kids.push(toCanvas(map));
  $('#pproofs').replaceChildren(...kids);
  const n = PHOTO.pages.length, bytes = PHOTO.pages.reduce((a, p) => a + Math.ceil(p.w / 8) * p.h, 0);
  const mins = Math.max(1, Math.round((bytes / S.chunk * S.delay + n * 1500) / 60000));
  $('#pcount').textContent = `${G.cols} × ${G.rows} labels · ${Math.round(G.Wt / 80)} × ${Math.round(G.Ht / 80)} cm · ~${mins} min`;
  $('#print').textContent = `Print poster (${n} label${n > 1 ? 's' : ''})`;
}
function renderPhoto() {
  if (!PHOTO.img) return;
  if (POSTER.on && S.mode === 'labels') return renderPoster();
  if (VIEW === 'photo') $('#print').textContent = 'Print photo';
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
    try { PHOTO.guess = guessKind(img); } catch { PHOTO.guess = 'photo'; }
    if (PHOTO.art !== 'none') applyArt(); else if (PHOTO.kind === 'auto') applyKind();
    renderPhoto(); status('Drag to move the picture, then print.');
  } catch { status('That file could not be opened as a picture.', true); }
}
function bindPhoto() {
  $('#pFile').onchange = e => loadPhoto(e.target.files[0]);
  $('#pCam').onchange = e => loadPhoto(e.target.files[0]);
  for (const [id, key, out, fmt] of [['#pZoom', 'zoom', '#oZoom', v => `${v.toFixed(1)}×`],
    ['#pBright', 'bright', '#oBright', String], ['#pContrast', 'contrast', '#oContrast', String],
    ['#pSharp', 'sharp', '#oSharp', String], ['#pDetail', 'detail', '#oDetail', String], ['#pEdges', 'edges', '#oEdges', String]]) {
    $(id).oninput = e => { PHOTO[key] = parseFloat(e.target.value); $(out).textContent = fmt(PHOTO[key]); photoRedraw(); };
  }
  $('#pStyle').onchange = e => { PHOTO.style = e.target.value; photoRedraw(); };
  $('#pKind').onchange = e => { PHOTO.kind = e.target.value; applyArt(); photoRedraw(); };
  $('#pArt').onchange = e => { PHOTO.art = e.target.value; applyArt(); photoRedraw(); };
  $('#pFit').onchange = e => { PHOTO.fit = e.target.value; PHOTO.dx = PHOTO.dy = 0; photoRedraw(); };
  $('#pAuto').onchange = e => { PHOTO.auto = e.target.checked; photoRedraw(); };
  $('#pLabels').onchange = e => { PHOTO.labels = +e.target.value; photoRedraw(); };
  $('#pLayout').onchange = e => {
    POSTER.on = e.target.value === 'poster'; $('#posterCard').hidden = !POSTER.on; $('#pLabelsBox').hidden = POSTER.on;
    if (POSTER.on && S.mode !== 'labels') status('Wall posters need label paper. Switch Roll type to labels below.', true);
    PHOTO.dx = PHOTO.dy = 0; photoRedraw();
  };
  for (const [id, key, num] of [['#wCols', 'cols', 1], ['#wRows', 'rows', 1], ['#wLay', 'layout'], ['#wMix', 'mix'], ['#wFrame', 'frame'], ['#wTitle', 'title'], ['#wPlace', 'place'], ['#wFrom', 'from', 1]])
    $(id).onchange = e => { POSTER[key] = num ? +e.target.value || 0 : e.target.value; photoRedraw(); };
  $('#wNums').onchange = e => { POSTER.nums = e.target.checked; photoRedraw(); };
  $('#wMap').onchange = e => { POSTER.map = e.target.checked; photoRedraw(); };
  $('#pRotate').onclick = () => { PHOTO.autoRot = false; PHOTO.rot = (PHOTO.rot + 1) % 4; PHOTO.dx = PHOTO.dy = 0; photoRedraw(); };
  $('#pReset').onclick = () => {
    Object.assign(PHOTO, { rot: 0, autoRot: true, zoom: 1, dx: 0, dy: 0, auto: true });
    $('#pZoom').value = 1; $('#oZoom').textContent = '1.0×';
    $('#pAuto').checked = true; applyArt(); photoRedraw();      // back to the settings for this kind of picture
  };
  let drag = null;                                   // drag to pan, in printer dots
  const box = $('#pproofs');
  box.onpointerdown = e => { if (!PHOTO.img) return; drag = { x: e.clientX, y: e.clientY }; box.setPointerCapture(e.pointerId); };
  box.onpointermove = e => {
    if (!drag) return;
    const c = box.querySelector('canvas'), k = c ? (+c.dataset.dots || c.width) / c.getBoundingClientRect().width : 1;
    PHOTO.dx += (e.clientX - drag.x) * k; PHOTO.dy += (e.clientY - drag.y) * k;
    drag = { x: e.clientX, y: e.clientY }; photoRedraw();
  };
  box.onpointerup = box.onpointercancel = () => { drag = null; };
}

// ------------------------------------------------------------------- doodle
// Draw straight onto a canvas the size of the printable label, in printer dots, so what you see is what prints.
const DOODLE = { tool: 'pen', size: 4, sym: 'off', labels: 1, undo: [], cv: null, g: null, last: null };
function doodleArea(n) {
  const lw = Math.min(Math.round(S.lw * 8), 384), m = Math.round(S.margin * 8);
  if (S.mode !== 'labels') return { w: 384, h: Math.round(384 * 1.25 * n), lw: 384, lh: 0, m: 0 };
  const lh = Math.round(S.lh * 8);
  return { w: lw - 2 * m, h: lh * n - 2 * m, lw, lh, m };
}
function doodleSetup(keep = true) {                     // (re)size the page; keep what is drawn when we can
  const a = doodleArea(DOODLE.labels), old = DOODLE.cv;
  const cv = mkCanvas(a.w, a.h), g = cv.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, a.w, a.h);
  if (keep && old) g.drawImage(old, 0, 0);
  else try { const src = localStorage.getItem('doodle'); if (keep && src) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0); im.src = src; } } catch {}
  cv.id = 'dcanvas'; cv.setAttribute('aria-label', 'Drawing area. Draw with your finger.');
  Object.assign(DOODLE, { cv, g }); $('#dbox').replaceChildren(cv); bindCanvas(cv);
  $('#dcount').textContent = S.mode === 'labels' ? `${DOODLE.labels} label${DOODLE.labels > 1 ? 's' : ''} · ${S.lw}×${S.lh} mm` : 'Receipt roll';
}
const doodleSave = () => { try { localStorage.setItem('doodle', DOODLE.cv.toDataURL('image/png')); } catch {} };
function symPoints(x, y) {                              // mirror and mandala: every stroke is repeated around the centre
  const W = DOODLE.cv.width, H = DOODLE.cv.height, cx = W / 2, cy = H / 2;
  if (DOODLE.sym === 'off') return [[x, y]];
  if (DOODLE.sym === 'mirror') return [[x, y], [W - x, y]];
  const n = +DOODLE.sym.slice(1), dx = x - cx, dy = y - cy, out = [];
  for (let k = 0; k < n; k++) {
    const t = k * 2 * Math.PI / n, c = Math.cos(t), s = Math.sin(t);
    out.push([cx + dx * c - dy * s, cy + dx * s + dy * c], [cx - dx * c - dy * s, cy - dx * s + dy * c]);
  }
  return out;
}
function stamp(g, kind, x, y, r) {
  g.save(); g.translate(x, y); g.lineWidth = Math.max(2, r / 10); g.strokeStyle = g.fillStyle = '#000'; g.beginPath();
  if (kind === 'heart') { g.moveTo(0, r * .9); g.bezierCurveTo(-r * 1.3, -r * .1, -r * .6, -r * 1.1, 0, -r * .45);
    g.bezierCurveTo(r * .6, -r * 1.1, r * 1.3, -r * .1, 0, r * .9); g.fill(); }
  else if (kind === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .42 : r;
    g.lineTo(Math.cos(a) * q, Math.sin(a) * q); } g.closePath(); g.fill(); }
  else if (kind === 'sun') { g.arc(0, 0, r * .45, 0, 7); g.stroke();
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.moveTo(Math.cos(a) * r * .62, Math.sin(a) * r * .62); g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); }
  else if (kind === 'flower') { for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.moveTo(0, 0);
    g.ellipse(Math.cos(a) * r * .5, Math.sin(a) * r * .5, r * .42, r * .22, a, 0, 7); } g.stroke(); g.beginPath(); g.arc(0, 0, r * .2, 0, 7); g.fill(); }
  else if (kind === 'smile') { g.arc(0, 0, r, 0, 7); g.stroke(); g.beginPath(); g.arc(0, r * .1, r * .55, .15 * Math.PI, .85 * Math.PI); g.stroke();
    g.beginPath(); g.arc(-r * .35, -r * .3, r * .1, 0, 7); g.arc(r * .35, -r * .3, r * .1, 0, 7); g.fill(); }
  else if (kind === 'om') { g.font = `${r * 1.8}px serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ॐ', 0, r * .1); }
  g.restore();
}
function bindCanvas(cv) {
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
  const line = (a, b) => {
    const g = DOODLE.g, er = DOODLE.tool === 'eraser';
    g.strokeStyle = er ? '#fff' : '#000'; g.lineWidth = er ? DOODLE.size * 4 : DOODLE.size; g.lineCap = g.lineJoin = 'round';
    const A = symPoints(...a), B = symPoints(...b);
    g.beginPath(); A.forEach((p, i) => { g.moveTo(...p); g.lineTo(...B[i]); }); g.stroke();
  };
  cv.onpointerdown = e => {
    e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch {}
    DOODLE.undo.push(DOODLE.g.getImageData(0, 0, cv.width, cv.height)); if (DOODLE.undo.length > 25) DOODLE.undo.shift();
    const p = pos(e);
    if (DOODLE.tool === 'text') {
      const t = $('#dText').value.trim(); if (!t) { status('Type some words first, then tap where they go.', true); DOODLE.undo.pop(); return; }
      const g = DOODLE.g; g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `700 ${Math.max(16, DOODLE.size * 6)}px "Libre Baskerville", serif`;
      for (const q of symPoints(...p)) g.fillText(t, ...q);
      doodleSave(); return;
    }
    if (DOODLE.tool === 'stamp') { for (const q of symPoints(...p)) stamp(DOODLE.g, $('#dStamp').value, ...q, 14 + DOODLE.size * 4); doodleSave(); return; }
    DOODLE.last = p; line(p, [p[0] + .01, p[1]]);
  };
  cv.onpointermove = e => { if (!DOODLE.last) return; const p = pos(e); line(DOODLE.last, p); DOODLE.last = p; };
  cv.onpointerup = cv.onpointercancel = () => { if (DOODLE.last) doodleSave(); DOODLE.last = null; };
}
function doodlePages() {                                // ink → 1-bit pages, split across labels with their margins
  const a = doodleArea(DOODLE.labels), bm = toBW(DOODLE.cv, DOODLE.cv.height, 128);
  if (S.mode !== 'labels') return [bm];
  return Array.from({ length: DOODLE.labels }, (_, n) => {
    const pg = { w: a.lw, h: a.lh, px: new Uint8Array(a.lw * a.lh) };
    const y0 = Math.max(0, n * a.lh - a.m), y1 = Math.min(a.h, (n + 1) * a.lh - a.m);
    blit(bm, y0, y1, pg, Math.floor((a.lw - a.w) / 2), n ? 0 : a.m);
    return pg;
  });
}
function bindDoodle() {
  document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => {
    DOODLE.tool = b.dataset.tool;
    document.querySelectorAll('[data-tool]').forEach(o => o.setAttribute('aria-pressed', o === b));
    $('#dTextRow').hidden = DOODLE.tool !== 'text'; $('#dStampRow').hidden = DOODLE.tool !== 'stamp';
  });
  $('#dSize').oninput = e => { DOODLE.size = +e.target.value; $('#oSize').textContent = e.target.value; };
  $('#dSym').onchange = e => { DOODLE.sym = e.target.value; };
  $('#dLabels').onchange = e => { DOODLE.labels = +e.target.value; doodleSetup(); doodleSave(); };
  $('#dUndo').onclick = () => { const s = DOODLE.undo.pop(); if (s) { DOODLE.g.putImageData(s, 0, 0); doodleSave(); } };
  $('#dClear').onclick = () => {
    DOODLE.undo.push(DOODLE.g.getImageData(0, 0, DOODLE.cv.width, DOODLE.cv.height));
    DOODLE.g.fillStyle = '#fff'; DOODLE.g.fillRect(0, 0, DOODLE.cv.width, DOODLE.cv.height); doodleSave();
    status('Cleared. Undo brings it back.');
  };
  $('#dTrace').onchange = e => {                       // a faint photo underneath to trace over; it never prints
    const f = e.target.files[0]; if (!f) return;
    $('#dbox').style.backgroundImage = `url("${URL.createObjectURL(f)}")`; $('#dbox').classList.add('tracing');
    $('#dUntrace').hidden = false; status('Trace over the faint photo. Only your lines will print.');
  };
  $('#dUntrace').onclick = () => { $('#dbox').style.backgroundImage = ''; $('#dbox').classList.remove('tracing'); $('#dUntrace').hidden = true; };
}

// ----------------------------------------------------------------------- UI
let DATA = null, PAGES = [], VIEW = 'paper';
function setView(v) {
  VIEW = v;
  for (const k of ['paper', 'photo', 'doodle']) {
    $('#view' + k[0].toUpperCase() + k.slice(1)).hidden = v !== k;
    $('#tab' + k[0].toUpperCase() + k.slice(1)).setAttribute('aria-pressed', v === k);
  }
  $('#weatherCard').hidden = v !== 'paper';
  $('#print').textContent = { paper: 'Print today’s paper', photo: 'Print photo', doodle: 'Print doodle' }[v];
  $('#refresh').hidden = v !== 'paper';
  if (v === 'photo') photoRedraw();
  if (v === 'doodle' && !DOODLE.cv) doodleSetup();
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
    await Promise.all([500, 700].map(w => document.fonts.load(`${w} 20px "Mukta"`, 'नेपाल'))).catch(() => {});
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
    const pages = VIEW === 'photo' ? PHOTO.pages : VIEW === 'doodle' ? doodlePages() : PAGES;
    const jobs = pages.map(pg => tspl(pg, S.mode === 'labels' ? S.gap : null, VIEW !== 'paper' ? 15 : null));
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
    c.onchange = () => { S.sections[k] = c.checked; save(); if (k === 'nepal' && c.checked && !DATA?.nepal) refresh(); else redraw(); };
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
$('#nepalLang').value = S.nepalLang;
$('#nepalLang').onchange = e => { S.nepalLang = e.target.value; save(); refresh(); };
$('#nepalDetail').value = S.nepalDetail ? 'story' : 'short';
$('#nepalDetail').onchange = e => { S.nepalDetail = e.target.value === 'story'; save(); redraw(); };
$('#refresh').onclick = refresh;
$('#print').onclick = doPrint;
$('#today').textContent = today().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

$('#tabPaper').onclick = () => setView('paper');
$('#tabPhoto').onclick = () => setView('photo');
$('#tabDoodle').onclick = () => setView('doodle');

drawTodos(); drawSections(); bindPaper(); bindPhoto(); bindDoodle(); refresh();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
