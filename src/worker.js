import { DurableObject } from 'cloudflare:workers';
import { apply, emptyState } from '../public/core.js';

const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const DAY = 864e5;

// Slow, equal-time comparison, so the private link can't be guessed letter by letter
async function sameText(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))));
  return crypto.subtle.timingSafeEqual(x, y);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = /^\/l\/([A-Za-z0-9_-]{8,64})(\/.*)?$/.exec(url.pathname);
    if (!m || !env.LIST_KEY || !(await sameText(m[1], env.LIST_KEY))) return new Response('Not found', { status: 404 });
    const root = `/l/${m[1]}/`, path = m[2];
    if (!path) return Response.redirect(url.origin + root, 302);

    if (path === '/') {
      const page = await env.ASSETS.fetch(new Request(`${url.origin}/app`));
      const res = new Response(page.body, page);
      res.headers.set('cache-control', 'no-cache');
      res.headers.set('referrer-policy', 'no-referrer');
      res.headers.set('x-robots-tag', 'noindex, nofollow');
      res.headers.set('x-frame-options', 'DENY');
      res.headers.set('content-security-policy',
        `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' wss://${url.host} ws://${url.host}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`);
      return res;
    }
    if (path === '/manifest.webmanifest') {
      return new Response(JSON.stringify({
        id: '/shopping', name: 'קניות', short_name: 'קניות', lang: 'he', dir: 'rtl',
        start_url: root, scope: root, display: 'standalone', background_color: '#F4F1F6', theme_color: '#43204E',
        icons: [
          { src: '/icons/192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/mask.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      }), { headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'no-cache' } });
    }
    // Changes are accepted only from the app itself
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return new Response('Forbidden', { status: 403 });
    const inner = new Request(url.origin + path, request);
    return env.LIST.get(env.LIST.idFromName('home')).fetch(inner);
  },
};

export class ShoppingList extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, j TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, j TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, type TEXT NOT NULL, data BLOB NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS ops (id TEXT PRIMARY KEY, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL);
    `);
    this.load();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  load() {
    this.state = emptyState();
    for (const t of ['items', 'products']) {
      for (const r of this.sql.exec(`SELECT id, j FROM ${t}`)) this.state[t][r.id] = JSON.parse(r.j);
    }
    this.state.v = [...this.sql.exec(`SELECT v FROM meta WHERE k='v'`)][0]?.v ?? 0;
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/ws') {
      if (request.headers.get('upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      pair[1].send(JSON.stringify(this.state));
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (path === '/state' && request.method === 'GET') return json(this.state);
    if (path === '/ops' && request.method === 'POST') return this.ops(request);
    if (path === '/photo' && request.method === 'POST') return this.savePhoto(request);
    const p = /^\/photo\/([a-z0-9]+)$/i.exec(path);
    if (p && request.method === 'GET') {
      const row = [...this.sql.exec('SELECT type, data FROM photos WHERE id=?', p[1])][0];
      if (!row) return new Response('Not found', { status: 404 });
      return new Response(row.data, { headers: { 'content-type': row.type, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
    }
    return new Response('Not found', { status: 404 });
  }

  async ops(request) {
    let list;
    try { list = (await request.json()).ops; } catch { /* below */ }
    if (!Array.isArray(list) || list.length > 500) return json({ error: 'bad request' }, 400);
    const now = Date.now();
    const before = { items: this.snapshot('items'), products: this.snapshot('products') };
    let changed = false;
    try {
      this.ctx.storage.transactionSync(() => {
        for (const op of list) {
          if (!op || typeof op.id !== 'string' || !op.id || op.id.length > 40) continue;
          // A phone may resend after a lost connection: apply every change only once
          if ([...this.sql.exec('SELECT 1 FROM ops WHERE id=?', op.id)].length) continue;
          apply(this.state, op, now);
          this.sql.exec('INSERT INTO ops (id, at) VALUES (?, ?)', op.id, now);
          changed = true;
        }
        if (!changed) return;
        for (const [id, it] of Object.entries(this.state.items)) {
          if (it.bought && now - it.bought > 3 * DAY) delete this.state.items[id];
        }
        this.save('items', before.items);
        this.save('products', before.products);
        this.state.v++;
        this.sql.exec(`INSERT INTO meta (k, v) VALUES ('v', ?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`, this.state.v);
        this.sql.exec('DELETE FROM ops WHERE at < ?', now - 60 * DAY);
      });
    } catch (e) {
      this.load();
      throw e;
    }
    if (changed) this.broadcast();
    return json(this.state);
  }

  snapshot(t) { return new Map(Object.entries(this.state[t]).map(([k, v]) => [k, JSON.stringify(v)])); }

  save(t, before) {
    for (const [id, v] of Object.entries(this.state[t])) {
      const j = JSON.stringify(v);
      if (before.get(id) !== j) this.sql.exec(`INSERT INTO ${t} (id, j) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET j=excluded.j`, id, j);
      before.delete(id);
    }
    for (const id of before.keys()) this.sql.exec(`DELETE FROM ${t} WHERE id=?`, id);
  }

  broadcast() {
    const msg = JSON.stringify(this.state);
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch { /* closed */ } }
  }

  async savePhoto(request) {
    const type = request.headers.get('content-type') || '';
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return json({ error: 'type' }, 415);
    const data = await request.arrayBuffer();
    if (!data.byteLength || data.byteLength > 1.5e6) return json({ error: 'size' }, 413);
    const id = crypto.randomUUID().replaceAll('-', '');
    const now = Date.now();
    this.sql.exec('INSERT INTO photos (id, type, data, at) VALUES (?, ?, ?, ?)', id, type, data, now);
    // Remove photos nothing uses any more (kept two days, so "undo" still works)
    const used = new Set([...Object.values(this.state.items), ...Object.values(this.state.products)].map((x) => x.photo));
    for (const r of this.sql.exec('SELECT id FROM photos WHERE at < ?', now - 2 * DAY).toArray()) {
      if (!used.has(r.id)) this.sql.exec('DELETE FROM photos WHERE id=?', r.id);
    }
    return json({ id });
  }

  webSocketMessage() { /* phones send changes through /ops */ }
  webSocketClose(ws) { try { ws.close(); } catch { /* already closed */ } }
}
