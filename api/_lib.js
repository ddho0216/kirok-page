// 서버 공통 도구: 데이터베이스(Upstash Redis REST), 비밀번호 해시, 로그인 세션, 시도 횟수 제한, 요청 검사
// 이름이 _로 시작하는 파일은 Vercel이 서버 함수로 만들지 않는다.
import { scrypt as scryptCb, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

// ---------- 데이터베이스 ----------
const DB_URL = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const DB_TOKEN = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
export const configured = () => !!(DB_URL() && DB_TOKEN());

// 여러 명령을 한 번에 보낸다. 결과는 명령 순서대로.
export async function db(...cmds) {
  const r = await fetch(DB_URL().replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: `Bearer ${DB_TOKEN()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds.map((c) => c.map(String))),
  });
  if (!r.ok) throw new Error('db ' + r.status);
  const out = await r.json();
  return out.map((x) => { if (x.error) throw new Error('db: ' + x.error); return x.result; });
}
export const db1 = async (...cmd) => (await db(cmd))[0];
export const pairs = (flat) => { const o = {}; for (let i = 0; i < (flat || []).length; i += 2) o[flat[i]] = flat[i + 1]; return o; };

// ---------- 응답 ----------
export function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}
export class Fail extends Error {
  constructor(status, code, msg) { super(msg || code); this.status = status; this.code = code; }
}
export const fail = (status, code, msg) => { throw new Fail(status, code, msg); };

// 모든 함수가 이 틀로 감싼다: 설정 확인, 요청 검사, 오류 처리
export function handler(fn) {
  return async (req, res) => {
    try {
      if (!configured()) return send(res, 503, { error: 'not-configured' });
      const url = new URL(req.url, 'http://x');
      const write = req.method !== 'GET' && req.method !== 'HEAD';
      if (write) checkWriteRequest(req);
      const body = write ? await readBody(req) : {};
      const out = await fn({ req, res, url, body, action: url.searchParams.get('a') || '' });
      if (!res.writableEnded) send(res, 200, out ?? { ok: true });
    } catch (e) {
      if (e instanceof Fail) return send(res, e.status, { error: e.code, message: e.message });
      console.error(e);
      send(res, 500, { error: 'server' });
    }
  };
}

// 다른 사이트가 몰래 요청을 보내지 못하게: 같은 주소에서 온 요청 + 우리 앱만 붙이는 헤더
function checkWriteRequest(req) {
  if (req.headers['x-kirok'] !== '1') fail(403, 'bad-request');
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin) {
    let oh = '';
    try { oh = new URL(origin).host; } catch { /* 잘못된 값 */ }
    if (oh !== host) fail(403, 'bad-origin');
  }
  if (!/^application\/json/.test(req.headers['content-type'] || '')) fail(415, 'json-only');
}

const MAX_BODY = 3 * 1024 * 1024;
async function readBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    if (JSON.stringify(req.body).length > MAX_BODY) fail(413, 'too-large');
    return req.body;
  }
  let raw = typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!raw && req.readable !== false) {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > MAX_BODY) fail(413, 'too-large'); chunks.push(c); }
    raw = Buffer.concat(chunks).toString('utf8');
  }
  if (raw.length > MAX_BODY) fail(413, 'too-large');
  try { const v = raw ? JSON.parse(raw) : {}; if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; return v; }
  catch { fail(400, 'bad-json'); }
}

// ---------- 입력 검사 ----------
export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
export function cleanUsername(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!USERNAME_RE.test(s)) fail(400, 'bad-username', '아이디는 영문 소문자, 숫자, _ 로 3~20자예요.');
  return s;
}
const COMMON = ['password', 'qwerty', '12345678', '123456789', '1234567890', 'iloveyou', 'abcd1234', 'qwer1234', 'asdf1234', '1q2w3e4r', '1q2w3e4r5t'];
export function passwordProblem(pw, username = '') {
  if (typeof pw !== 'string') return '비밀번호를 입력해 주세요.';
  if (pw.length < 10) return '비밀번호는 10자 이상이어야 해요.';
  if (pw.length > 128) return '비밀번호가 너무 길어요.';
  const kinds = [/[a-zA-Z]/, /\d/, /[^a-zA-Z\d]/].filter((r) => r.test(pw)).length;
  if (kinds < 2) return '영문, 숫자, 기호 중 두 가지 이상을 섞어 주세요.';
  if (/^(.)\1+$/.test(pw)) return '같은 글자만 반복하면 안 돼요.';
  const low = pw.toLowerCase();
  if (COMMON.some((c) => low.includes(c))) return '너무 흔한 비밀번호예요.';
  if (username.length >= 3 && low.includes(username)) return '비밀번호에 아이디를 넣지 마세요.';
  return '';
}

// ---------- 비밀번호 해시 (scrypt) ----------
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 96 * 1024 * 1024 };
const scrypt = (pw, salt) => new Promise((ok, no) => scryptCb(pw.normalize('NFKC'), salt, 64, SCRYPT, (e, k) => (e ? no(e) : ok(k))));
export async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt);
  return `s1$${salt.toString('base64')}$${key.toString('base64')}`;
}
const DUMMY = 's1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');
// 아이디가 없어도 같은 시간이 걸리게 가짜 해시로도 계산한다
export async function checkPassword(pw, stored) {
  const [, salt, key] = (stored || DUMMY).split('$');
  const got = await scrypt(String(pw), Buffer.from(salt, 'base64'));
  const want = Buffer.from(key, 'base64');
  return !!stored && got.length === want.length && timingSafeEqual(got, want);
}
export function sameSecret(a, b) {
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
}

// ---------- 시도 횟수 제한 ----------
export async function limit(key, max, windowSec) {
  const [, n] = await db(['SET', `rl:${key}`, 0, 'EX', windowSec, 'NX'], ['INCR', `rl:${key}`]);
  if (n > max) fail(429, 'too-many', '시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.');
}
export const clientIp = (req) => String(req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket?.remoteAddress || 'unknown').trim();

// ---------- 사용자 ----------
export const getUser = async (name) => { const v = await db1('GET', `user:${name}`); return v ? JSON.parse(v) : null; };
export const putUser = (u) => db1('SET', `user:${u.name}`, JSON.stringify(u));
export const publicUser = (u) => ({ name: u.name, role: u.role, status: u.status });

// ---------- 로그인 세션 ----------
const COOKIE = 'kirok_sess';
const sha = (s) => createHash('sha256').update(s).digest('hex');
const LONG = 60 * 60 * 24 * 30; // 로그인 유지: 30일
const SHORT = 60 * 60 * 12; // 유지 안 함: 브라우저를 닫거나 12시간

export function readCookie(req, name = COOKIE) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}
const cookieStr = (value, maxAge) => [`${COOKIE}=${value}`, 'Path=/api', 'HttpOnly', 'Secure', 'SameSite=Strict', maxAge != null ? `Max-Age=${maxAge}` : ''].filter(Boolean).join('; ');

export async function startSession(res, user, keep) {
  const token = randomBytes(32).toString('base64url');
  const ttl = keep ? LONG : SHORT;
  const h = sha(token);
  await db(['SET', `sess:${h}`, JSON.stringify({ name: user.name, keep: !!keep }), 'EX', ttl], ['SADD', `sessions:${user.name}`, h]);
  res.setHeader('Set-Cookie', cookieStr(token, keep ? ttl : null));
}
export async function endSession(req, res) {
  const token = readCookie(req);
  if (token) {
    const h = sha(token);
    const v = await db1('GET', `sess:${h}`);
    const name = v ? JSON.parse(v).name : '';
    await db(['DEL', `sess:${h}`], ...(name ? [['SREM', `sessions:${name}`, h]] : []));
  }
  res.setHeader('Set-Cookie', cookieStr('', 0));
}
export async function endAllSessions(name) {
  const hs = (await db1('SMEMBERS', `sessions:${name}`)) || [];
  await db(...hs.map((h) => ['DEL', `sess:${h}`]), ['DEL', `sessions:${name}`]);
}
// 로그인한 사용자 (없으면 null). 승인된 계정만.
export async function sessionUser(req) {
  const token = readCookie(req);
  if (!token || token.length > 100) return null;
  const v = await db1('GET', `sess:${sha(token)}`);
  if (!v) return null;
  const sess = JSON.parse(v);
  const u = await getUser(sess.name);
  return u && u.status === 'active' ? { ...u, keep: !!sess.keep } : null;
}
export async function requireUser(req) {
  const u = await sessionUser(req);
  if (!u) fail(401, 'signed-out', '다시 로그인해 주세요.');
  return u;
}
export const randomId = (n = 12) => randomBytes(n).toString('base64url');
