// 관리자 전용: 가입 승인, 거절, 가입 코드 만들기, 회원 내보내기
//   GET  /api/admin                      승인 대기 목록과 회원 목록
//   POST /api/admin?a=approve  { name }
//   POST /api/admin?a=reject   { name }
//   POST /api/admin?a=invite                 일회용 가입 코드 (7일)
//   POST /api/admin?a=remove   { name }      회원과 그 기록 삭제
//   POST /api/admin?a=resetpw  { name }      회원 비밀번호를 임시 비밀번호로 바꾸고 모든 로그인을 끊는다
import { randomInt } from 'node:crypto';
import { handler, fail, db, db1, requireUser, getUser, putUser, cleanUsername, endAllSessions, limit, hashPassword } from './_lib.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 헷갈리는 0, O, 1, I 빼기
const newCode = () => Array.from({ length: 10 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
// 임시 비밀번호: 4글자씩 끊은 12글자 + 숫자 하나 (규칙 통과, 읽어 주기 쉬움)
const TEMP_CHARS = 'abcdefghjkmnpqrstuvwxyz';
const tempPassword = () => [0, 1, 2].map(() => Array.from({ length: 4 }, () => TEMP_CHARS[randomInt(TEMP_CHARS.length)]).join('')).join('-') + randomInt(10, 100);

export default handler(async ({ req, body, action }) => {
  const me = await requireUser(req);
  if (me.role !== 'admin') fail(403, 'not-admin');

  if (req.method === 'GET') {
    const [names, pending] = await db(['SMEMBERS', 'users'], ['SMEMBERS', 'pending']);
    const list = names.length ? await db(...names.map((n) => ['GET', `user:${n}`])) : [];
    const users = list.filter(Boolean).map((s) => JSON.parse(s)).map((u) => ({ name: u.name, role: u.role, status: u.status, at: u.at }));
    users.sort((a, b) => a.at - b.at);
    return { users, pending: pending.sort() };
  }
  if (req.method !== 'POST') fail(405, 'method');
  await limit(`admin:${me.name}`, 120, 60 * 60);

  if (action === 'invite') {
    const code = newCode();
    await db1('SET', `invite:${code}`, me.name, 'EX', 7 * 24 * 60 * 60);
    return { code, days: 7 };
  }

  const name = cleanUsername(body.name);
  const u = await getUser(name);
  if (!u) fail(404, 'no-user', '그런 회원이 없어요.');

  if (action === 'approve') {
    u.status = 'active';
    await putUser(u);
    await db1('SREM', 'pending', name);
    return { ok: true };
  }
  if (action === 'reject' || action === 'remove') {
    if (name === me.name) fail(400, 'self', '자기 자신은 내보낼 수 없어요.');
    if (u.role === 'admin') fail(400, 'admin', '관리자는 내보낼 수 없어요.');
    await endAllSessions(name);
    const P = `d:${u.id}`;
    await db(['DEL', `user:${name}`], ['SREM', 'users', name], ['SREM', 'pending', name],
      ['DEL', `${P}:meta`, `${P}:metarev`, `${P}:days`, `${P}:dayrev`, `${P}:rev`]);
    return { ok: true };
  }
  if (action === 'resetpw') {
    if (u.role === 'admin') fail(400, 'admin', '관리자 비밀번호는 여기서 바꿀 수 없어요.');
    const temp = tempPassword();
    u.pw = await hashPassword(temp);
    await putUser(u);
    await endAllSessions(name);
    return { temp };
  }
  fail(404, 'unknown');
});
