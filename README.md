# קניות (Shopping)

A shared grocery list for two phones, in Hebrew. Installable web app for iPhone and Android.

- **מוסיפים**: type, dictate, photograph or pick from products bought before
- **קונים**: the whole list, sorted by department, tick to buy
- Live sync between phones; keeps working with no reception and sends the changes later
- Learns: usual products first, usual quantity, and a reminder when a product is overdue

## How it works

| File | What it does |
|---|---|
| `src/worker.js` | Cloudflare Worker and Durable Object: stores the list and photos, updates both phones |
| `public/core.js` | Understands Hebrew text and quantities, and holds the list rules (used by phones and server) |
| `public/dict.js` | Departments (their order is the list order) and known products |
| `public/store.js` | The copy on the phone, offline queue, photos |
| `public/app.js`, `style.css` | The interface |

No AI service is used.

## Access

The list opens only at `https://<host>/l/<LIST_KEY>/`. `LIST_KEY` is a Worker secret and is never stored in this repository.
To replace a leaked link: `npx wrangler secret put LIST_KEY` (the list itself is kept).

## Run and deploy

```
npm install
echo "LIST_KEY=localtest12345" > .dev.vars
npm run dev        # http://localhost:8787/l/localtest12345/
npm test
npm run deploy
```
