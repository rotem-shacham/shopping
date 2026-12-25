import { html, render, useState, useEffect, useRef, useMemo } from './vendor/preact.js';
import { DEPTS } from './dict.js';
import { parse, vocabulary, norm, byDept, fmtQty, UNITS, isDue, lateness, usage, rhythm, spanText } from './core.js';
import { snap, subscribe, start, dispatch, newId, photoUrl, shrink, upload } from './store.js';

const COLOR = Object.fromEntries(DEPTS.map(([id, , c]) => [id, c]));
const NO_NAME = 'לפי התמונה';
const label = (i) => i.name || NO_NAME;

const Icon = ({ d, size = 24, w = 2 }) => html`<svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=${w} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${d} /></svg>`;
const I = {
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18',
  mic: 'M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  cam: 'M4 8h3.2L9 5.5h6L16.8 8H20a1 1 0 0 1 1 1v9.500a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 16.500a3.3 3.3 0 1 0 0-6.6 3.3 3.3 0 0 0 0 6.600z',
  trash: 'M4.5 7h15M9.5 7V4.500h5V7M6.5 7l.8 12.500h9.400L17.5 7M10.3 11v5M13.7 11v5',
  basket: 'M3.5 10h17l-1.7 9.500H5.200L3.5 10zM8 10l3-6M16 10l-3-6', down: 'M6 9.500l6 6 6-6',
};

/* ---------- small parts ---------- */
let say = () => {};
function Toast() {
  const [t, set] = useState(null);
  say = (text, undo) => set({ text, undo, k: newId() });
  useEffect(() => { if (!t) return; const id = setTimeout(() => set(null), t.undo ? 5000 : 3500); return () => clearTimeout(id); }, [t]);
  return html`<div class="toast-wrap" role="status">${t && html`<div class="toast" key=${t.k}><span>${t.text}</span>
    ${t.undo && html`<button onClick=${() => { t.undo(); set(null); }}>ביטול</button>`}</div>`}</div>`;
}

function Sheet({ title, onClose, children }) {
  const ref = useRef();
  useEffect(() => { ref.current.showModal(); }, []);
  return html`<dialog ref=${ref} class="sheet" aria-label=${title} onCancel=${(e) => { e.preventDefault(); onClose(); }} onClick=${(e) => e.target === ref.current && onClose()}>
    <div class="sheet-in"><header><h2>${title}</h2><button class="round" aria-label="סגירה" onClick=${onClose}><${Icon} d=${I.x} /></button></header>${children}</div></dialog>`;
}

const Thumb = ({ item, products, onOpen }) => {
  const id = item.photo || products[item.key]?.photo;
  return id ? html`<button class="thumb" aria-label=${`תמונה: ${label(item)}`} onClick=${(e) => { e.stopPropagation(); onOpen({ id, name: label(item) }); }}><img src=${photoUrl(id)} alt="" loading="lazy" /></button>` : null;
};

const nextQty = (i, dir) => {
  const step = UNITS[i.unit]?.step || 1;
  const q = Math.round((i.qty + dir * step) * 100) / 100;
  return dir < 0 && i.qty > step && q < step ? step : q;
};
function Stepper({ item, onSet, onZero }) {
  const last = nextQty(item, -1) <= 0;
  const text = fmtQty(item) || '1';
  return html`<div class="stepper">
    <button aria-label=${`עוד ${label(item)}`} onClick=${() => onSet(nextQty(item, 1))}><${Icon} d=${I.plus} size=${20} /></button>
    <span class=${text.length > 4 ? 'long' : ''}>${text}</span>
    ${last && !onZero ? html`<button disabled aria-label="פחות"><${Icon} d=${I.minus} size=${20} /></button>`
      : html`<button class=${last ? 'del' : ''} aria-label=${last ? `הסרת ${label(item)}` : `פחות ${label(item)}`} onClick=${() => (last ? onZero() : onSet(nextQty(item, -1)))}><${Icon} d=${last ? I.trash : I.minus} size=${20} /></button>`}
  </div>`;
}

/* ---------- actions ---------- */
function addItems(list) {
  const before = snap.state, ops = [], undo = [];
  for (const i of list) {
    const iid = newId();
    const there = i.name && Object.values(before.items).find((x) => !x.bought && x.key === norm(i.name));
    ops.push({ t: 'add', iid, name: i.name, qty: i.qty ?? null, unit: i.unit || '', note: i.note || '', photo: i.photo || null });
    if (there) undo.push({ t: 'edit', iid: there.id, patch: { qty: there.qty, unit: there.unit, photo: there.photo } });
    else undo.push({ t: 'remove', iid });
  }
  dispatch(...ops);
  const names = list.map((i) => { const q = i.qty ? fmtQty(i) : ''; return (i.name || NO_NAME) + (q ? ` (${q})` : ''); });
  const known = list.length === 1 && undo[0].t === 'edit';
  say(known ? (list[0].qty ? `הכמות עודכנה: ${names[0]}` : `${names[0]} כבר ברשימה`) : `נוסף לרשימה: ${names.join(', ')}`,
    known && !list[0].qty ? null : () => dispatch(...undo));
}
function removeItem(i) {
  dispatch({ t: 'remove', iid: i.id });
  say(`הוסר: ${label(i)}`, () => dispatch({ t: 'add', iid: newId(), name: i.name, qty: i.qty, unit: i.unit, note: i.note, photo: i.photo }));
}
const edit = (i, patch) => dispatch({ t: 'edit', iid: i.id, patch });

/* ---------- dictation ---------- */
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
function useMic(onText, focusInput) {
  const [on, setOn] = useState(false);
  const rec = useRef(null);
  const toggle = () => {
    const keyboard = () => { focusInput(); say('ההקלטה לא זמינה כאן. אפשר להכתיב מהמיקרופון שבמקלדת.'); };
    if (rec.current) { rec.current.stop(); return; }
    if (!Speech) return keyboard();
    const r = rec.current = new Speech();
    r.lang = 'he-IL'; r.interimResults = true; r.continuous = false;
    r.onresult = (e) => onText(Array.from(e.results, (x) => x[0].transcript).join(' ').trim());
    r.onerror = (e) => {
      if (e.error === 'no-speech') say('לא נשמע דיבור. נסו שוב.');
      else if (e.error === 'network') say('ההקלטה צריכה חיבור לאינטרנט.');
      else if (e.error !== 'aborted') keyboard();
    };
    r.onend = () => { rec.current = null; setOn(false); };
    try { r.start(); setOn(true); } catch { rec.current = null; keyboard(); }
  };
  useEffect(() => () => rec.current?.abort(), []);
  return [on, toggle];
}

/* ---------- adding ---------- */
function AddTab({ state, open, onEdit, onPhoto, onShoot }) {
  const { products } = state;
  const [text, setText] = useState(''), [whole, setWhole] = useState(false), [literal, setLiteral] = useState([]);
  const [all, setAll] = useState(false), [manage, setManage] = useState(false);
  const input = useRef();
  const vocab = useMemo(() => vocabulary(products), [products]);
  const type = (s) => { setText(s); if (!s) { setWhole(false); setLiteral([]); } };
  const [mic, toggleMic] = useMic(type, () => input.current.focus());

  const { items, guessed } = useMemo(() => parse(text, vocab, { whole }), [text, vocab, whole]);
  const preview = items.map((i) => (i.fixed && literal.includes(i.typed) ? { ...i, name: i.typed, fixed: false } : i));
  const onList = new Set(open.map((i) => i.key));

  const submit = (list = preview) => { if (!list.length) return; addItems(list); type(''); };

  // Completions for the last word being typed
  const last = preview[preview.length - 1];
  const matches = useMemo(() => {
    if (!last) return [];
    const q = norm(last.typed);
    if (q.length < 2) return [];
    const mine = new Set(Object.keys(products));
    const rank = (e) => (e.key.startsWith(q) ? 0 : e.key.split(' ').some((w) => w.startsWith(q)) ? 1 : 9) - (mine.has(e.key) ? 2 : 0);
    return vocab.all.filter((e) => e.key.includes(q) && e.key !== norm(last.name)).map((e) => [rank(e), e]).filter(([r]) => r < 7)
      .sort((a, b) => a[0] - b[0] || a[1].key.length - b[1].key.length).slice(0, 6).map(([, e]) => e);
  }, [last?.typed, last?.name, vocab]);

  const now = Date.now();
  const free = Object.values(products).filter((p) => !onList.has(p.key));
  const due = free.filter((p) => isDue(p, now)).sort((a, b) => lateness(b, now) - lateness(a, now)).slice(0, 8);
  const rest = free.filter((p) => !due.includes(p)).sort((a, b) => usage(b, now) - usage(a, now) || b.at - a.at);
  const shown = all ? rest : rest.slice(0, 12);
  const pick = (p) => addItems([{ name: p.name }]);

  return html`<main class="add">
    <form class="composer" onSubmit=${(e) => { e.preventDefault(); submit(); }}>
      <div class="field">
        <input ref=${input} value=${text} onInput=${(e) => type(e.target.value)} placeholder=${mic ? 'מקשיבים…' : 'מה צריך לקנות?'} aria-label="מה צריך לקנות?" enterkeyhint="done" autocomplete="off" autocapitalize="off" />
        ${text && html`<button type="button" class="clear" aria-label="ניקוי" onClick=${() => { type(''); input.current.focus(); }}><${Icon} d=${I.x} size=${18} /></button>`}
        <button class="go" aria-label="הוספה לרשימה" disabled=${!preview.length}><${Icon} d=${I.plus} w=${2.6} /></button>
      </div>
      ${(!text || mic) && html`<div class="ways">
        <button type="button" class=${mic ? 'live' : ''} onClick=${toggleMic}><${Icon} d=${I.mic} />${mic ? 'סיום הקלטה' : 'הקלטה'}</button>
        <button type="button" onClick=${() => onShoot({})}><${Icon} d=${I.cam} />צילום</button>
      </div>`}
    </form>

    ${text ? html`<section class="understood" aria-live="polite">
      ${preview.length > 0 && html`<h2>${preview.length === 1 ? 'יתווסף לרשימה' : `יתווספו ${preview.length} מוצרים`}</h2>`}
      <ul>${preview.map((i, n) => html`<li key=${n}><b>${i.name}</b>${i.qty ? html`<span class="qty">${fmtQty(i) || '1'}</span>` : null}
        ${i.fixed && html`<button class="link" onClick=${() => setLiteral([...literal, i.typed])}>להשאיר „${i.typed}”</button>`}</li>`)}</ul>
      ${(guessed || whole) && html`<button class="link" onClick=${() => setWhole(!whole)}>${whole ? 'לחלק למוצרים נפרדים' : 'זה מוצר אחד'}</button>`}
      ${matches.length > 0 && html`<h2>או אולי</h2><div class="chips">${matches.map((m) => html`<button class="chip" key=${m.key} onClick=${() => submit([...preview.slice(0, -1), { ...last, name: m.name }])}>${m.name}</button>`)}</div>`}
    </section>` : html`
      ${due.length > 0 && html`<section><h2>הגיע הזמן לקנות?</h2><div class="tags">${due.map((p) => { const r = rhythm(p); return html`<div class="tag" key=${p.key}>
        <button class="tag-add" onClick=${() => pick(p)}><b>${p.name}</b><small>בדרך כלל כל ${spanText(r.every)}, נקנה לפני ${spanText(now - r.last)}</small></button>
        <button class="tag-x" aria-label=${`לא עכשיו: ${p.name}`} onClick=${() => { dispatch({ t: 'snooze', key: p.key, until: now + Math.max(3 * 864e5, r.every / 2) }); say(`${p.name}: נזכיר בהמשך`, () => dispatch({ t: 'snooze', key: p.key, until: 0 })); }}><${Icon} d=${I.x} size=${16} /></button></div>`; })}</div></section>`}
      ${rest.length > 0 && html`<section><div class="h-row"><h2>המוצרים שלנו</h2>
          <button class="link" onClick=${() => { setManage(!manage); if (!manage) setAll(true); }}>${manage ? 'סיום' : 'עריכה'}</button></div>
        <div class="chips">${shown.map((p) => html`<button class=${`chip${manage ? ' off' : ''}`} key=${p.key} aria-label=${manage ? `מחיקת ${p.name} מהמוצרים שלנו` : `הוספת ${p.name}`}
          onClick=${() => (manage ? dispatch({ t: 'forget', key: p.key }) : pick(p))}>${p.photo ? html`<img src=${photoUrl(p.photo)} alt="" loading="lazy" />` : null}${p.name}${manage ? html`<${Icon} d=${I.x} size=${16} />` : null}</button>`)}
          ${rest.length > 12 && !manage && html`<button class="chip more" onClick=${() => setAll(!all)}>${all ? 'פחות' : `עוד ${rest.length - 12}`}</button>`}</div></section>`}
      ${!Object.keys(products).length && html`<p class="hello">כתבו, הקליטו או צלמו מה חסר. כל מוצר שתוסיפו יישמר כאן, ובפעם הבאה תבחרו אותו בלחיצה אחת.</p>`}
      ${open.length > 0 && html`<section><h2>ברשימה עכשיו (${open.length})</h2><ul class="rows">${open.map((i) => html`<li key=${i.id}>
        <${Thumb} item=${i} products=${products} onOpen=${onPhoto} />
        <button class="name" onClick=${() => onEdit(i.id)}><span>${label(i)}</span>${i.note && html`<small>${i.note}</small>`}</button>
        <${Stepper} item=${i} onSet=${(q) => edit(i, { qty: q })} onZero=${() => removeItem(i)} /></li>`)}</ul></section>`}`}
  </main>`;
}

/* ---------- shopping ---------- */
function useAwake() {
  useEffect(() => {
    let lock = null, off = false;
    const get = async () => { if (document.visibilityState !== 'visible') return; try { const l = await navigator.wakeLock?.request('screen'); if (off) l?.release(); else lock = l; } catch { /* battery saver */ } };
    get(); document.addEventListener('visibilitychange', get);
    return () => { off = true; document.removeEventListener('visibilitychange', get); lock?.release?.(); };
  }, []);
}
function ShopTab({ state, open, onPhoto, goAdd }) {
  useAwake();
  const [going, setGoing] = useState([]), [showDone, setShowDone] = useState(false);
  const all = Object.values(state.items);
  const rows = [...open, ...all.filter((i) => i.bought && going.includes(i.id))].sort(byDept);
  const done = all.filter((i) => i.bought && !going.includes(i.id) && Date.now() - i.bought < 12 * 36e5).sort((a, b) => b.bought - a.bought);
  const buy = (i) => {
    if (i.bought) return dispatch({ t: 'unbuy', iid: i.id });
    dispatch({ t: 'buy', iid: i.id });
    navigator.vibrate?.(15);
    setGoing((g) => [...g, i.id]);
    setTimeout(() => setGoing((g) => g.filter((x) => x !== i.id)), 900);
  };
  return html`<main class="shop">
    <h1>${open.length ? (open.length === 1 ? 'נשאר מוצר אחד' : `נשארו ${open.length} מוצרים`) : done.length || rows.length ? 'הכול בעגלה' : 'הרשימה ריקה'}</h1>
    ${!open.length && !rows.length && !done.length && html`<button class="primary" onClick=${goAdd}>להוספת מוצרים</button>`}
    <ul class="rows big">${rows.map((i) => html`<li key=${i.id} class=${i.bought ? 'done' : ''} style=${`--c:${COLOR[i.dept] || COLOR.other}`}>
      <button class="tick" role="checkbox" aria-checked=${!!i.bought} onClick=${() => buy(i)}>
        <span class="box"><${Icon} d=${I.check} w=${3.2} size=${22} /></span>
        <span class="what"><span class="n">${label(i)}</span>${i.note && html`<small>${i.note}</small>`}</span>
        ${fmtQty(i) && html`<span class="qty">${fmtQty(i)}</span>`}</button>
      <${Thumb} item=${i} products=${state.products} onOpen=${onPhoto} /></li>`)}</ul>
    ${done.length > 0 && html`<section class="bought"><button class="fold" aria-expanded=${showDone} onClick=${() => setShowDone(!showDone)}>נקנו (${done.length})<${Icon} d=${I.down} size=${20} /></button>
      ${showDone && html`<p>לחיצה על מוצר מחזירה אותו לרשימה.</p><ul class="rows big">${done.map((i) => html`<li key=${i.id} class="done" style=${`--c:${COLOR[i.dept] || COLOR.other}`}><button class="tick" role="checkbox" aria-checked="true" onClick=${() => dispatch({ t: 'unbuy', iid: i.id })}>
        <span class="box"><${Icon} d=${I.check} w=${3.2} size=${22} /></span><span class="what"><span class="n">${label(i)}</span></span></button></li>`)}</ul>`}</section>`}
  </main>`;
}

/* ---------- sheets ---------- */
function EditSheet({ item, products, onClose, onShoot, onPhoto }) {
  const [name, setName] = useState(item.name), [note, setNote] = useState(item.note);
  const save = () => {
    const patch = {};
    if (name.trim() && name.trim() !== item.name) patch.name = name;
    if (note.trim() !== item.note) patch.note = note;
    if (Object.keys(patch).length) edit(item, patch);
    onClose();
  };
  const photo = item.photo || products[item.key]?.photo;
  return html`<${Sheet} title="עריכת מוצר" onClose=${save}>
    <form onSubmit=${(e) => { e.preventDefault(); save(); }}>
    <label>שם<input value=${name} onInput=${(e) => setName(e.target.value)} maxlength="80" /></label>
    <div class="qty-edit"><span>כמות</span><${Stepper} item=${item} onSet=${(q) => edit(item, { qty: q })} />
      <select aria-label="יחידה" value=${item.unit} onChange=${(e) => { const u = e.target.value; edit(item, { unit: u, qty: u === 'g' || u === 'ml' ? Math.max(item.qty, 100) : item.qty >= 50 ? 1 : item.qty }); }}>
        ${Object.entries(UNITS).map(([k, u]) => html`<option key=${k} value=${k} selected=${k === item.unit}>${u.many || 'יחידות'}</option>`)}</select></div>
    <label>הערה<input value=${note} onInput=${(e) => setNote(e.target.value)} maxlength="200" placeholder="למשל: בלי סוכר" /></label>
    <label>מחלקה<select value=${item.dept} onChange=${(e) => edit(item, { dept: e.target.value })}>${DEPTS.map(([id, n]) => html`<option key=${id} value=${id} selected=${id === item.dept}>${n}</option>`)}</select></label>
    <div class="photo-edit">${photo && html`<button type="button" class="thumb" aria-label="הגדלת התמונה" onClick=${() => onPhoto({ id: photo, name: label(item) })}><img src=${photoUrl(photo)} alt="" /></button>`}
      <button type="button" class="soft" onClick=${() => onShoot({ item })}><${Icon} d=${I.cam} size=${20} />${photo ? 'החלפת תמונה' : 'הוספת תמונה'}</button>
      ${photo && html`<button type="button" class="link" onClick=${() => edit(item, { photo: null })}>הסרת התמונה</button>`}</div>
    <div class="end"><button class="primary">שמירה</button><button type="button" class="soft danger" onClick=${() => { onClose(); removeItem(item); }}><${Icon} d=${I.trash} size=${20} />הסרה מהרשימה</button></div>
    </form></${Sheet}>`;
}

function PhotoSheet({ blob, onClose }) {
  const [name, setName] = useState(''), [qty, setQty] = useState(1), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const url = useMemo(() => URL.createObjectURL(blob), [blob]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  const add = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const photo = await upload(blob);
      const i = name.trim() ? parse(name, vocabulary(snap.state.products), { whole: true }).items[0] : { name: '', qty: null, unit: '' };
      addItems([{ ...i, name: i.fixed ? i.typed : i.name, qty: i.qty ?? (qty > 1 ? qty : null), photo }]);
      onClose();
    } catch { setErr('התמונה לא נשלחה. בדקו את החיבור ונסו שוב.'); setBusy(false); }
  };
  return html`<${Sheet} title="מוצר מתמונה" onClose=${onClose}><form onSubmit=${add}>
    <img class="shot" src=${url} alt="התמונה שצולמה" />
    <label>מה זה?<input value=${name} onInput=${(e) => setName(e.target.value)} maxlength="80" placeholder="אפשר גם להשאיר ריק" enterkeyhint="done" /></label>
    <div class="qty-edit"><span>כמות</span><${Stepper} item=${{ name, qty, unit: '' }} onSet=${setQty} /></div>
    ${err && html`<p class="err" role="alert">${err}</p>`}
    <div class="end"><button class="primary" disabled=${busy}>${busy ? 'שולחים…' : 'הוספה לרשימה'}</button></div></form></${Sheet}>`;
}

/* ---------- app ---------- */
function App() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); const un = subscribe(f); const t = setInterval(f, 60000); return () => { un(); clearInterval(t); }; }, []);
  const [tab, setTab] = useState(() => { try { return localStorage.getItem('shopping-tab') || 'add'; } catch { return 'add'; } });
  const [editing, setEditing] = useState(null), [view, setView] = useState(null), [blob, setBlob] = useState(null);
  const file = useRef(), target = useRef(null);
  const go = (t) => { setTab(t); scrollTo(0, 0); try { localStorage.setItem('shopping-tab', t); } catch { /* fine */ } };
  const { state, online, loaded, waiting } = snap;
  const open = Object.values(state.items).filter((i) => !i.bought).sort(byDept);
  const item = editing && state.items[editing];

  const shoot = ({ item: it }) => { target.current = it || null; file.current.value = ''; file.current.click(); };
  const picked = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    let b;
    try { b = await shrink(f); } catch { return say('אי אפשר לפתוח את התמונה הזאת.'); }
    if (!target.current) return setBlob(b);
    try { edit(target.current, { photo: await upload(b) }); } catch { say('התמונה לא נשלחה. בדקו את החיבור ונסו שוב.'); }
  };
  // Shown only after a few seconds, so opening the app does not flash a warning
  const [cut, setCut] = useState(false);
  useEffect(() => { if (online) return setCut(false); const t = setTimeout(() => setCut(true), 4000); return () => clearTimeout(t); }, [online]);

  return html`
    ${cut && html`<div class="offline" role="status">אין חיבור. ${waiting ? 'השינויים שמורים ויישלחו כשהחיבור יחזור.' : 'אפשר להמשיך כרגיל.'}</div>`}
    ${!loaded && !cut ? html`<main class="wait" aria-label="טוען" />` : tab === 'add'
      ? html`<${AddTab} state=${state} open=${open} onEdit=${setEditing} onPhoto=${setView} onShoot=${shoot} />`
      : html`<${ShopTab} state=${state} open=${open} onPhoto=${setView} goAdd=${() => go('add')} />`}
    <nav aria-label="מסכים">
      <button aria-current=${tab === 'add' ? 'page' : null} onClick=${() => go('add')}><${Icon} d=${I.plus} />מוסיפים</button>
      <button aria-current=${tab === 'shop' ? 'page' : null} onClick=${() => go('shop')}><${Icon} d=${I.basket} />קונים${open.length > 0 && html`<i>${open.length}</i>`}</button>
    </nav>
    <input ref=${file} type="file" accept="image/*" hidden onChange=${picked} />
    ${item && !item.bought && html`<${EditSheet} key=${item.id} item=${item} products=${state.products} onClose=${() => setEditing(null)} onShoot=${shoot} onPhoto=${setView} />`}
    ${blob && html`<${PhotoSheet} blob=${blob} onClose=${() => setBlob(null)} />`}
    ${view && html`<${Sheet} title=${view.name} onClose=${() => setView(null)}><img class="full" src=${photoUrl(view.id)} alt=${view.name} /></${Sheet}>`}
    <${Toast} />`;
}

start();
render(html`<${App} />`, document.getElementById('app'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
