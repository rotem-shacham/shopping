// Shared by the server and the phones: understanding text, and the rules of the list.
import { DEPTS, KNOWN, HEADS } from './dict.js';

/* ---------- text ---------- */
const FINALS = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };
export const norm = (s) => String(s || '').toLowerCase()
  .replace(/[\u0591-\u05C7]/g, '')
  .replace(/['"`׳״’‘“”]/g, '')
  .replace(/[-־–_/]/g, ' ')
  .replace(/[.,!?;:()]/g, ' ')
  .replace(/\s+%/g, '%')
  .replace(/[ךםןףץ]/g, (c) => FINALS[c])
  .replace(/יי+/g, 'י').replace(/וו+/g, 'ו')
  .replace(/\s+/g, ' ').trim();

const stemWord = (w) => {
  for (const suf of ['יות', 'ימ', 'ות', 'יה', 'ה', 'ת']) {
    if (w.endsWith(suf) && w.length - suf.length >= 3) return w.slice(0, -suf.length);
  }
  return w;
};
const stem = (n) => n.split(' ').map(stemWord).join(' ');

const within = (a, b, max) => {           // edit distance <= max
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length] <= max;
};
const closeWord = (a, b) => {
  if (a === b) return true;
  if (/\d/.test(a + b)) return false;      // 1% is never a typo of 3%
  const len = Math.min(a.length, b.length);
  if (len < 4) return false;
  return within(a, b, len >= 7 ? 2 : 1);
};

/* ---------- vocabulary ---------- */
export function vocabulary(products = {}) {
  const exact = new Map(), stems = new Map(), all = [];
  const put = (name, dept) => {
    const k = norm(name);
    if (!k || exact.has(k)) return;
    const e = { name, dept, key: k };
    exact.set(k, e); all.push(e);
    const s = stem(k);
    if (!stems.has(s)) stems.set(s, e);
  };
  Object.values(products).forEach((p) => put(p.name, p.dept));   // your own names win
  KNOWN.forEach((p) => put(p.name, p.dept));
  return { exact, stems, all };
}
const base = vocabulary();

const find = (v, text) => { const n = norm(text); return v.exact.get(n) || v.stems.get(stem(n)) || null; };
const findTypo = (v, text) => {
  const w = norm(text).split(' ');
  return v.all.find((e) => {
    const x = e.key.split(' ');
    return x.length === w.length && x.every((t, i) => closeWord(t, w[i]));
  }) || null;
};

export function guessDept(name, v = base) {
  const hit = find(v, name);
  if (hit) return hit.dept;
  const w = norm(name).split(' ');
  for (let len = Math.min(3, w.length); len > 0; len--) {
    for (let i = 0; i + len <= w.length; i++) {
      const h = find(v, w.slice(i, i + len).join(' '));
      if (h && h.dept !== 'other') return h.dept;
    }
  }
  return 'other';
}

/* ---------- quantities ---------- */
export const UNITS = {
  '': { one: '', many: '', step: 1 },
  kg: { one: 'ק״ג', many: 'ק״ג', step: 0.5 },
  g: { one: 'גרם', many: 'גרם', step: 100 },
  l: { one: 'ליטר', many: 'ליטר', step: 0.5 },
  ml: { one: 'מ״ל', many: 'מ״ל', step: 100 },
  pack: { one: 'חבילה', many: 'חבילות', step: 1 },
  bag: { one: 'שקית', many: 'שקיות', step: 1 },
  box: { one: 'קופסה', many: 'קופסאות', step: 1 },
  bottle: { one: 'בקבוק', many: 'בקבוקים', step: 1 },
  can: { one: 'פחית', many: 'פחיות', step: 1 },
  jar: { one: 'צנצנת', many: 'צנצנות', step: 1 },
  tray: { one: 'תבנית', many: 'תבניות', step: 1 },
  carton: { one: 'קרטון', many: 'קרטונים', step: 1 },
  bunch: { one: 'צרור', many: 'צרורות', step: 1 },
  roll: { one: 'גליל', many: 'גלילים', step: 1 },
};
const words = (o) => new Map(Object.entries(o).flatMap(([k, s]) => s.split(' ').map((w) => [norm(w), k])));
const UNIT_WORDS = words({
  kg: 'קילו ק״ג קג קילוגרם קילוגרמים', g: 'גרם גר גרמים', l: 'ליטר ליטרים', ml: 'מ״ל מל מיליליטר',
  pack: 'חבילה חבילות חבילת חב מארז מארזים', bag: 'שקית שקיות', box: 'קופסה קופסא קופסת קופסאות קופסות',
  bottle: 'בקבוק בקבוקים בקבוקי', can: 'פחית פחיות', jar: 'צנצנת צנצנות', tray: 'תבנית תבניות',
  carton: 'קרטון קרטונים', bunch: 'צרור צרורות', roll: 'גליל גלילים גלילי',
  '': 'יחידה יחידות יח',
});
// Units that mean "one of" when no number is given: "קילו עגבניות"
const BARE = new Set('קילו ליטר חבילה חבילת בקבוק שקית צרור תבנית קופסת קרטון צנצנת פחית'.split(' ').map(norm));
const NUMS = new Map([['חצי', .5], ['רבע', .25], ...[
  'אחד אחת', 'שניים שתיים שני שתי', 'שלושה שלוש שלושת', 'ארבעה ארבע', 'חמישה חמש', 'שישה שש', 'שבעה שבע',
  'שמונה', 'תשעה תשע', 'עשרה עשר'].flatMap((s, i) => s.split(' ').map((w) => [w, i + 1])),
  ['תריסר', 12], ['עשרים', 20], ['שלושים', 30]].map(([w, n]) => [norm(w), n]));

const num = (t) => {
  const m = /^[x×*]?(\d+(?:[.,]\d+)?)[x×*]?$/i.exec(t);
  if (m) return parseFloat(m[1].replace(',', '.'));
  if (t === '½') return .5;
  if (t === '¼') return .25;
  const f = /^(\d)\/(\d)$/.exec(t);
  if (f && +f[2]) return f[1] / f[2];
  return NUMS.get(norm(t)) ?? null;
};
const isHalf = (t) => norm(t) === norm('וחצי');

// Reads a quantity starting at token i. Returns { qty, unit, next } or null.
function readQty(t, i) {
  let n = i < t.length ? num(t[i]) : null, j = i;
  if (n !== null) {
    j++;
    if (j < t.length && isHalf(t[j])) { n += .5; j++; }
    let unit = '';
    if (j < t.length && UNIT_WORDS.has(norm(t[j]))) { unit = UNIT_WORDS.get(norm(t[j])); j++; }
    if (unit && j < t.length && isHalf(t[j])) { n += .5; j++; }
    if (j < t.length && norm(t[j]) === norm('של')) j++;
    return { qty: n, unit, next: j };
  }
  if (i < t.length && BARE.has(norm(t[i]))) {
    j++; n = 1;
    if (j < t.length && isHalf(t[j])) { n = 1.5; j++; }
    if (j < t.length && norm(t[j]) === norm('של')) j++;
    return { qty: n, unit: UNIT_WORDS.get(norm(t[i])), next: j };
  }
  return null;
}

export const fmtNum = (n) => {
  const whole = Math.floor(n), f = Math.round((n - whole) * 100) / 100;
  const frac = f === .5 ? '½' : f === .25 ? '¼' : f === .75 ? '¾' : null;
  return frac ? (whole || '') + frac : String(Math.round(n * 100) / 100);
};
export function fmtQty({ qty, unit }) {
  const u = UNITS[unit] || UNITS[''];
  if (!unit) return qty === 1 ? '' : fmtNum(qty);
  return qty === 1 && !['g', 'ml', 'kg', 'l'].includes(unit) ? u.one : `${fmtNum(qty)} ${qty === 1 ? u.one : u.many}`;
}

/* ---------- understanding a typed or dictated line ---------- */
const FILLER = new Set('צריך צריכה צריכים לקנות תקנה תקני תוסיף תוסיפי תוסיפו להוסיף אנחנו גם בבקשה לי לנו אז עוד'.split(' ').map(norm));

const tokenize = (s) => s.replace(/(\d)\s*%/g, '$1%').replace(/(\d)(?=[א-ת])/g, '$1 ').trim().split(/\s+/).filter(Boolean);

function single(t, v) {
  const raw = t.join(' ');
  const make = (nameTokens, q) => {
    const typed = nameTokens.join(' ');
    const hit = find(v, typed) || null;
    const typo = hit ? null : findTypo(v, typed);
    // A very short word may be the start of something else ("שוק"), so offer to keep it as typed
    const short = !!hit && hit.key !== norm(typed) && norm(typed).length < 4;
    return { name: hit ? hit.name : typo ? typo.name : typed, typed, fixed: !!typo || short, qty: q ? q.qty : null, unit: q ? q.unit : '' };
  };
  if (find(v, raw)) return make(t, null);
  const pre = readQty(t, 0);
  if (pre && pre.next < t.length) {
    // "2 שקיות אשפה": the unit word is part of the product
    if (pre.next >= 2 && pre.unit && find(v, t.slice(pre.next - 1).join(' '))) {
      const n = num(t[0]);
      if (n !== null) return make(t.slice(pre.next - 1), { qty: n, unit: '' });
    }
    return make(t.slice(pre.next), pre);
  }
  for (let i = t.length - 1; i >= 1 && i >= t.length - 3; i--) {
    if (num(t[i]) === null) continue;
    if (i - 1 >= 1 && num(t[i - 1]) !== null) continue;
    const q = readQty(t, i);
    if (q && q.next === t.length) return make(t.slice(0, i), q);
  }
  return make(t, null);
}

// Longest known product starting at token i
function knownAt(t, i, v) {
  for (let len = Math.min(4, t.length - i); len > 0; len--) {
    if (find(v, t.slice(i, i + len).join(' '))) return len;
  }
  return 0;
}

// "חלב לחם שתי חבילות פסטה": split only if every word is accounted for
function cover(t, v) {
  const out = [];
  let i = 0;
  while (i < t.length) {
    const start = i;
    let len = knownAt(t, i, v);
    if (!len) {
      const q = readQty(t, i);
      if (!q) return null;
      i = q.next;
      len = knownAt(t, i, v);
      if (!len) return null;
    }
    const nameStart = i;
    i += len;
    while (i < t.length && HEADS.has(t[i - 1]) && num(t[i]) === null) { i += Math.max(1, knownAt(t, i, v)); }
    while (i < t.length && /%$/.test(t[i])) i++;
    if (nameStart === start) {                       // no number before, maybe one at the very end
      const q = readQty(t, i);
      if (q && q.next === t.length && num(t[i]) !== null) i = q.next;
    }
    out.push(t.slice(start, i));
  }
  return out;
}

export function parse(text, v = base, { whole = false } = {}) {
  const items = [];
  let guessed = false;
  const chunks = String(text || '').split(/[\n;+]|,(?!\d)|\s(?:וגם|ועוד|פלוס)\s|\.\s/).map((s) => s.replace(/^[\s\-•*]+|[\s.]+$/g, '')).filter(Boolean);
  for (const c of chunks) {
    let t = tokenize(c);
    while (t.length > 1 && FILLER.has(norm(t[0]))) t = t.slice(1);
    if (!t.length) continue;
    if (whole || find(v, t.join(' '))) { items.push(single(t, v)); continue; }
    // split on "ו" only when a known product or a quantity follows it
    const parts = [[t[0]]];
    for (let i = 1; i < t.length; i++) {
      const w = t[i], rest = w.slice(1);
      const split = w[0] === 'ו' && rest.length > 1 && !isHalf(w) && !find(v, w)
        && (knownAt([rest, ...t.slice(i + 1)], 0, v) || num(rest) !== null || BARE.has(norm(rest)));
      if (split) parts.push([rest]); else parts[parts.length - 1].push(w);
    }
    const segs = parts.flatMap((p) => { const s = cover(p, v); return s && s.length > 1 ? s : [p]; });
    if (segs.length > 1) guessed = true;
    segs.forEach((s) => items.push(single(s, v)));
  }
  return { items, guessed };
}

/* ---------- habits ---------- */
const DAY = 864e5;
export function rhythm(p) {
  const days = [];
  for (const t of p.hist) if (!days.length || t - days[days.length - 1] > DAY * .75) days.push(t);
  if (days.length < 2) return null;
  const gaps = days.slice(1).map((t, i) => t - days[i]).slice(-6).sort((a, b) => a - b);
  const m = gaps.length >> 1;
  return { every: gaps.length % 2 ? gaps[m] : (gaps[m - 1] + gaps[m]) / 2, last: days[days.length - 1], times: days.length };
}
export function isDue(p, now) {
  const r = rhythm(p);
  return !!r && now - r.last >= r.every && now >= (p.snooze || 0);
}
export const lateness = (p, now) => { const r = rhythm(p); return r ? (now - r.last) / r.every : 0; };
export const usage = (p, now) => p.hist.reduce((s, t) => s + Math.exp(-(now - t) / (90 * DAY)), 0);

export const spanText = (ms) => {
  const d = Math.max(1, Math.round(ms / DAY));
  if (d === 1) return 'יום';
  if (d === 2) return 'יומיים';
  if (d < 7) return `${d} ימים`;
  if (d < 11) return 'שבוע';
  if (d < 18) return 'שבועיים';
  if (d < 26) return '3 שבועות';
  if (d < 45) return 'חודש';
  if (d < 75) return 'חודשיים';
  return `${Math.round(d / 30)} חודשים`;
};

/* ---------- the list ---------- */
export const emptyState = () => ({ v: 0, items: {}, products: {} });
const order = new Map(DEPTS.map(([id], i) => [id, i]));
export const byDept = (a, b) => (order.get(a.dept) ?? 99) - (order.get(b.dept) ?? 99) || a.at - b.at || (a.id < b.id ? -1 : 1);

const str = (s, max) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const qtyOk = (q) => typeof q === 'number' && q > 0 && q < 100000;
const photoOk = (p) => typeof p === 'string' && /^[a-z0-9]{8,40}$/i.test(p);
const idOk = (p) => typeof p === 'string' && /^[a-z0-9]{6,40}$/i.test(p);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function ensureProduct(s, key, name, dept, at) {
  if (!own(s.products, key)) {
    s.products[key] = { key, name, dept: dept || guessDept(name), hist: [], qty: null, unit: '', photo: null, snooze: 0, at };
  }
  return s.products[key];
}
const openWithKey = (s, key, not) => Object.values(s.items).find((i) => i.key === key && !i.bought && i.id !== not);
const dropIfUnused = (s, key) => {
  const p = own(s.products, key) && s.products[key];
  if (p && !p.hist.length && !Object.values(s.items).some((i) => i.key === key)) delete s.products[key];
};

// Applies one change. Same code on the phones (instantly) and on the server (for real).
export function apply(s, op, now = Date.now()) {
  const at = Math.min(typeof op.at === 'number' ? op.at : now, now);
  const item = idOk(op.iid) && own(s.items, op.iid) ? s.items[op.iid] : null;
  switch (op.t) {
    case 'add': {
      if (!idOk(op.iid) || item) return;
      const name = str(op.name, 80), photo = photoOk(op.photo) ? op.photo : null, note = str(op.note, 200);
      if (!name && !photo) return;
      const key = norm(name) || `photo ${op.iid}`;
      const q = qtyOk(op.qty) ? op.qty : null, unit = own(UNITS, op.unit) ? op.unit : '';
      const there = name && openWithKey(s, key);
      if (there) {
        if (q) { there.qty = q; there.unit = unit; }
        if (note) there.note = note;
        if (photo) { there.photo = photo; ensureProduct(s, key, name, there.dept, at).photo = photo; }
        return;
      }
      const p = name ? ensureProduct(s, key, name, null, at) : null;
      if (p && photo) p.photo = photo;
      s.items[op.iid] = {
        id: op.iid, key, name, note, photo, dept: p ? p.dept : 'other', at, bought: 0,
        qty: q ?? p?.qty ?? 1, unit: q ? unit : p?.unit ?? '',
      };
      return;
    }
    case 'edit': {
      if (!item) return;
      const c = op.patch || {};
      if (qtyOk(c.qty)) item.qty = c.qty;
      if (own(c, 'unit') && own(UNITS, c.unit)) item.unit = c.unit;
      if (own(c, 'note')) item.note = str(c.note, 200);
      if (own(c, 'name') && str(c.name, 80)) {
        const name = str(c.name, 80), key = norm(name) || item.key;
        if (key !== item.key) {
          const old = item.key;
          item.key = key; item.name = name;
          item.dept = ensureProduct(s, key, name, null, at).dept;
          dropIfUnused(s, old);
        } else { item.name = name; if (own(s.products, key)) s.products[key].name = name; }
      }
      if (own(c, 'dept') && order.has(c.dept)) {
        item.dept = c.dept;
        if (own(s.products, item.key)) s.products[item.key].dept = c.dept;
      }
      if (own(c, 'photo') && (c.photo === null || photoOk(c.photo))) {
        item.photo = c.photo;
        if (own(s.products, item.key)) s.products[item.key].photo = c.photo;
      }
      return;
    }
    case 'buy': {
      if (!item || item.bought) return;
      item.bought = at;
      if (!item.name) return;
      const p = ensureProduct(s, item.key, item.name, item.dept, at);
      p.hist = [...p.hist, at].sort((a, b) => a - b).slice(-24);
      p.qty = item.qty; p.unit = item.unit; p.snooze = 0;
      return;
    }
    case 'unbuy': {
      if (!item || !item.bought) return;
      if (own(s.products, item.key)) {
        const p = s.products[item.key], i = p.hist.indexOf(item.bought);
        if (i >= 0) p.hist = p.hist.filter((_, j) => j !== i);
      }
      if (openWithKey(s, item.key, item.id)) delete s.items[item.id]; else item.bought = 0;
      return;
    }
    case 'remove':
      if (!item || item.bought) return;
      delete s.items[item.id];
      dropIfUnused(s, item.key);
      return;
    case 'snooze':
      if (own(s.products, op.key) && typeof op.until === 'number') s.products[op.key].snooze = Math.min(op.until, now + 180 * DAY);
      return;
    case 'forget':
      if (own(s.products, op.key)) delete s.products[op.key];
      return;
  }
}
