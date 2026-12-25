// The list on this phone: shows changes at once, sends them when there is a connection.
import { apply, emptyState } from './core.js';

export const ROOT = (/^\/l\/[^/]+\//.exec(location.pathname) || ['/'])[0];
const KEY = 'shopping-1';
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join('');

let server = emptyState(), pending = [], loaded = false, online = false, sending = false, timer = 0, ws = null, wsTry = 0;
const listeners = new Set();
export const snap = { state: emptyState(), online: true, loaded: false, waiting: 0 };

try {
  const s = JSON.parse(localStorage.getItem(KEY));
  if (s) { server = s.server; pending = s.pending || []; loaded = true; }
} catch { /* first visit, or storage is blocked */ }

function publish() {
  const view = structuredClone(server);
  for (const op of pending) apply(view, op);
  Object.assign(snap, { state: view, online, loaded, waiting: pending.length });
  try { localStorage.setItem(KEY, JSON.stringify({ server, pending })); } catch { /* full or blocked */ }
  listeners.forEach((f) => f());
}
export const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f); };

function receive(s) { loaded = true; if (s.v >= server.v) server = s; }

export function dispatch(...ops) {
  const at = Date.now();
  ops.forEach((op) => pending.push({ id: newId(), at, ...op }));
  publish();
  flush();
}

async function flush() {
  if (sending || !pending.length) return;
  sending = true; clearTimeout(timer);
  const batch = pending.slice(0, 200);
  let again = 0;
  try {
    const r = await fetch(`${ROOT}ops`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ops: batch }), signal: AbortSignal.timeout?.(12000) });
    if (r.ok) {
      const s = await r.json();
      const sent = new Set(batch.map((o) => o.id));
      pending = pending.filter((o) => !sent.has(o.id));
      online = true; receive(s);
    } else again = 8000;
  } catch { online = false; again = 4000; }
  sending = false;
  publish();
  if (pending.length) timer = setTimeout(flush, again);
}

function connect() {
  if (ws && ws.readyState <= 1) return;
  const sock = ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}${ROOT}ws`);
  let beat;
  sock.onopen = () => {
    wsTry = 0; online = true; flush();
    let quiet = 0;
    sock.addEventListener('message', () => { quiet = 0; });
    beat = setInterval(() => { if (++quiet > 2) return sock.close(); sock.send('ping'); }, 20000);
  };
  sock.onmessage = (e) => { if (e.data === 'pong') return; online = true; receive(JSON.parse(e.data)); publish(); };
  sock.onclose = () => {
    clearInterval(beat);
    if (ws !== sock) return;
    ws = null; online = false; publish();
    if (document.visibilityState === 'visible') setTimeout(connect, Math.min(1000 * 2 ** wsTry++, 15000));
  };
}
async function refresh() {
  try { const r = await fetch(`${ROOT}state`, { signal: AbortSignal.timeout?.(8000) }); if (r.ok) { receive(await r.json()); online = true; publish(); } } catch { /* the socket keeps trying */ }
}
const wake = () => { if (document.visibilityState !== 'visible') return; wsTry = 0; connect(); refresh(); flush(); };
export function start() {
  publish(); connect(); flush();
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);
  addEventListener('offline', () => { online = false; publish(); });
}

/* ---------- photos ---------- */
export const photoUrl = (id) => `${ROOT}photo/${id}`;
export async function shrink(file, max = 1280) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    for (const q of [.75, .55, .35]) {
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', q));
      if (b && b.size < 1.4e6) return b;
    }
    throw new Error('too big');
  } finally { URL.revokeObjectURL(url); }
}
export async function upload(blob) {
  const r = await fetch(`${ROOT}photo`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob });
  if (!r.ok) throw new Error('upload');
  return (await r.json()).id;
}
