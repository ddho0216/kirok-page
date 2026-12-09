// 로컬 테스트용 (배포되지 않음): 가짜 Upstash Redis(REST) + 정적 파일과 /api 함수를 Vercel처럼 실행하는 서버
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'test-token';

// ---------- 가짜 Redis ----------
const store = new Map(); // key -> { v, exp }
const live = (k) => { const e = store.get(k); if (!e) return null; if (e.exp && e.exp < Date.now()) { store.delete(k); return null; } return e; };
const get = (k) => live(k)?.v ?? null;
const set = (k, v, exp) => store.set(k, { v, exp });
const hash = (k) => { let e = live(k); if (!e) { e = { v: new Map() }; store.set(k, e); } return e.v; };
const sset = (k) => { let e = live(k); if (!e) { e = { v: new Set() }; store.set(k, e); } return e.v; };
let commandCount = 0;
function run(cmd) {
  commandCount++;
  const [c, ...a] = cmd;
  switch (c.toUpperCase()) {
    case 'GET': return get(a[0]);
    case 'SET': {
      let exp, nx = false;
      for (let i = 2; i < a.length; i++) { if (a[i] === 'EX') exp = Date.now() + +a[++i] * 1000; if (a[i] === 'NX') nx = true; }
      if (nx && live(a[0])) return null;
      set(a[0], a[1], exp);
      return 'OK';
    }
    case 'DEL': { let n = 0; for (const k of a) if (store.delete(k)) n++; return n; }
    case 'GETDEL': { const v = get(a[0]); store.delete(a[0]); return v; }
    case 'EXISTS': return a.filter((k) => live(k)).length;
    case 'INCR': { const e = live(a[0]); const n = (e ? +e.v : 0) + 1; set(a[0], String(n), e?.exp); return n; }
    case 'SADD': { const s = sset(a[0]); let n = 0; for (const m of a.slice(1)) if (!s.has(m)) { s.add(m); n++; } return n; }
    case 'SREM': { const e = live(a[0]); if (!e) return 0; let n = 0; for (const m of a.slice(1)) if (e.v.delete(m)) n++; return n; }
    case 'SMEMBERS': return [...(live(a[0])?.v ?? [])];
    case 'HSET': { const h = hash(a[0]); for (let i = 1; i < a.length; i += 2) h.set(a[i], a[i + 1]); return (a.length - 1) / 2; }
    case 'HGETALL': return [...(live(a[0])?.v ?? new Map())].flat();
    case 'HMGET': { const h = live(a[0])?.v; return a.slice(1).map((f) => h?.get(f) ?? null); }
    case 'EVAL': { // data.js 의 저장 스크립트를 같은 의미로 실행
      const nk = +a[1];
      const K = a.slice(2, 2 + nk);
      const V = a.slice(2 + nk);
      const rev = run(['INCR', K[0]]);
      const n = +V[0];
      for (let i = 0; i < n; i++) { hash(K[1]).set(V[1 + i * 2], V[2 + i * 2]); hash(K[2]).set(V[1 + i * 2], String(rev)); }
      if (V[1 + n * 2] === '1') { set(K[3], V[2 + n * 2]); set(K[4], String(rev)); }
      return rev;
    }
    default: throw new Error('unknown command ' + c);
  }
}
const redis = http.createServer((req, res) => {
  let b = '';
  req.on('data', (c) => { b += c; });
  req.on('end', () => {
    if (req.headers.authorization !== `Bearer ${TOKEN}`) { res.statusCode = 401; return res.end('{}'); }
    const cmds = JSON.parse(b);
    const out = cmds.map((c) => { try { return { result: run(c) }; } catch (e) { return { error: e.message }; } });
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(out));
  });
});
await new Promise((r) => redis.listen(8125, r));

process.env.KV_REST_API_URL = 'http://localhost:8125';
process.env.KV_REST_API_TOKEN = TOKEN;
process.env.SETUP_CODE = 'my-very-secret-setup';

// ---------- Vercel 흉내 서버 ----------
const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const secHeaders = vercel.headers[0].headers.filter((h) => !(h.key === 'Strict-Transport-Security'));
const fns = {};
for (const n of ['auth', 'data', 'admin']) fns[n] = (await import(pathToFileURL(path.join(ROOT, 'api', n + '.js')).href + '?t=' + Date.now())).default;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.svg': 'image/svg+xml' };

const app = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  for (const h of secHeaders) res.setHeader(h.key, h.value.replace(' upgrade-insecure-requests', ''));
  if (u.pathname === '/__stats') { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ commandCount, keys: [...store.keys()] })); }
  if (u.pathname === '/__db') { res.setHeader('content-type', 'application/json'); const o = {}; for (const [k, e] of store) o[k] = e.v instanceof Map ? Object.fromEntries(e.v) : e.v instanceof Set ? [...e.v] : e.v; return res.end(JSON.stringify(o)); }
  const m = u.pathname.match(/^\/api\/([a-z]+)$/);
  if (m) {
    if (!fns[m[1]]) { res.statusCode = 404; return res.end('not found'); }
    return fns[m[1]](req, res);
  }
  if (u.pathname.startsWith('/api/')) { res.statusCode = 404; return res.end('not found'); }
  let p = path.join(ROOT, decodeURIComponent(u.pathname));
  if (!p.startsWith(ROOT)) { res.statusCode = 403; return res.end(); }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('content-type', types[path.extname(p)] || 'application/octet-stream');
  fs.createReadStream(p).pipe(res);
});
await new Promise((r) => app.listen(8124, r));
console.log('dev server on 8124, fake redis on 8125');
