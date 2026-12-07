// 기록 저장과 불러오기 (로그인한 본인 것만)
//   GET /api/data?since=N   N번 이후 바뀐 것만. since=0 이면 전부.
//   PUT /api/data           { meta?: "<json>", days?: { "YYYY-MM-DD": "<json>" } }
// 저장 구조: d:{id}:meta, d:{id}:days(날짜별), d:{id}:dayrev(날짜별 바뀐 번호), d:{id}:rev(전체 번호)
import { handler, fail, db, db1, pairs, requireUser, limit } from './_lib.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAY = 200 * 1024;
const MAX_META = 300 * 1024;

const SAVE = `
local rev = redis.call('INCR', KEYS[1])
local n = tonumber(ARGV[1])
for i = 0, n - 1 do
  redis.call('HSET', KEYS[2], ARGV[2 + i * 2], ARGV[3 + i * 2])
  redis.call('HSET', KEYS[3], ARGV[2 + i * 2], rev)
end
if ARGV[2 + n * 2] == '1' then
  redis.call('SET', KEYS[4], ARGV[3 + n * 2])
  redis.call('SET', KEYS[5], rev)
end
return rev`;

const isJsonObject = (s) => { try { const v = JSON.parse(s); return !!v && typeof v === 'object' && !Array.isArray(v); } catch { return false; } };

export default handler(async ({ req, url, body }) => {
  const u = await requireUser(req);
  const P = `d:${u.id}`;

  if (req.method === 'GET') {
    const since = Math.max(0, parseInt(url.searchParams.get('since') || '0', 10) || 0);
    const [rev, metarev, dayrevFlat] = await db(['GET', `${P}:rev`], ['GET', `${P}:metarev`], ['HGETALL', `${P}:dayrev`]);
    const now = +rev || 0;
    if (since && since >= now) return { rev: now };
    const changed = Object.entries(pairs(dayrevFlat)).filter(([, r]) => +r > since).map(([k]) => k);
    const cmds = [];
    if (changed.length) cmds.push(['HMGET', `${P}:days`, ...changed]);
    const wantMeta = (+metarev || 0) > since;
    if (wantMeta) cmds.push(['GET', `${P}:meta`]);
    const out = cmds.length ? await db(...cmds) : [];
    const days = {};
    if (changed.length) out[0].forEach((v, i) => { if (v != null) days[changed[i]] = v; });
    return { rev: now, days, meta: wantMeta ? out[cmds.length - 1] : undefined };
  }

  if (req.method === 'PUT') {
    await limit(`put:${u.name}`, 600, 60 * 60);
    const days = body.days && typeof body.days === 'object' && !Array.isArray(body.days) ? body.days : {};
    const keys = Object.keys(days);
    if (keys.length > 500) fail(413, 'too-many-days');
    for (const k of keys) {
      if (!DATE_RE.test(k)) fail(400, 'bad-date');
      if (typeof days[k] !== 'string' || days[k].length > MAX_DAY || !isJsonObject(days[k])) fail(400, 'bad-day');
    }
    const meta = body.meta;
    if (meta !== undefined && (typeof meta !== 'string' || meta.length > MAX_META || !isJsonObject(meta))) fail(400, 'bad-meta');
    if (!keys.length && meta === undefined) return { ok: true };

    // 번호 올리기와 저장을 한 번에(원자적으로): 두 기기가 동시에 저장해도 바뀐 것을 놓치지 않게
    const args = [keys.length, ...keys.flatMap((k) => [k, days[k]]), meta === undefined ? 0 : 1, meta ?? ''];
    const rev = await db1('EVAL', SAVE, 5, `${P}:rev`, `${P}:days`, `${P}:dayrev`, `${P}:meta`, `${P}:metarev`, ...args);
    return { rev };
  }

  fail(405, 'method');
});
