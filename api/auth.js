// 로그인, 가입, 로그아웃, 비밀번호 변경
//   GET  /api/auth?a=me
//   POST /api/auth?a=login     { username, password, keep }
//   POST /api/auth?a=signup    { username, password, code, keep }
//   POST /api/auth?a=logout
//   POST /api/auth?a=password  { current, next }
//   POST /api/auth?a=recover   { username, code, next }   관리자 비밀번호 되찾기 (Vercel의 SETUP_CODE로)
import {
  handler, fail, db, db1, cleanUsername, passwordProblem, hashPassword, checkPassword, sameSecret,
  limit, clientIp, getUser, putUser, publicUser, startSession, endSession, endAllSessions, sessionUser, requireUser, randomId,
} from './_lib.js';

export default handler(async ({ req, res, body, action }) => {
  const ip = clientIp(req);

  if (action === 'me' && req.method === 'GET') {
    const u = await sessionUser(req);
    return { user: u ? publicUser(u) : null, keep: !!u?.keep };
  }
  if (req.method !== 'POST') fail(405, 'method');

  if (action === 'login') {
    await limit(`login-ip:${ip}`, 30, 15 * 60);
    const name = String(body.username ?? '').trim().toLowerCase().slice(0, 40);
    await limit(`login-user:${name}`, 8, 15 * 60);
    const u = /^[a-z0-9_]{3,20}$/.test(name) ? await getUser(name) : null;
    const ok = await checkPassword(String(body.password ?? '').slice(0, 200), u?.pw);
    if (!u || !ok) fail(401, 'bad-login', '아이디나 비밀번호가 맞지 않아요.');
    if (u.status !== 'active') fail(403, 'pending', '아직 승인 대기 중이에요. 승인되면 로그인할 수 있어요.');
    await startSession(res, u, body.keep === true);
    return { user: publicUser(u), keep: body.keep === true };
  }

  if (action === 'signup') {
    await limit(`signup-ip:${ip}`, 6, 60 * 60);
    const name = cleanUsername(body.username);
    const pw = String(body.password ?? '');
    const p = passwordProblem(pw, name);
    if (p) fail(400, 'weak-password', p);
    const code = String(body.code ?? '').trim();

    let role = 'user';
    let status = 'pending';
    if (code) {
      await limit(`code-ip:${ip}`, 10, 60 * 60); // 코드 마구 넣어보기 막기
      const setup = process.env.SETUP_CODE || '';
      if (setup.length >= 12 && sameSecret(code, setup) && !(await db1('EXISTS', 'admin'))) {
        role = 'admin'; // 처음 관리자 만들기: Vercel에 넣어 둔 설정 코드로, 관리자가 아직 없을 때 한 번만
        status = 'active';
      } else if (/^[A-Z0-9]{10}$/.test(code.toUpperCase()) && (await db1('GETDEL', `invite:${code.toUpperCase()}`))) {
        status = 'active'; // 일회용 가입 코드
      } else {
        fail(400, 'bad-code', '가입 코드가 맞지 않거나 이미 쓴 코드예요.');
      }
    }

    const user = { name, id: randomId(), pw: await hashPassword(pw), role, status, at: Date.now() };
    const created = await db1('SET', `user:${name}`, JSON.stringify(user), 'NX');
    if (!created) fail(409, 'taken', '이미 쓰는 아이디예요.');
    await db(['SADD', 'users', name], ...(status === 'pending' ? [['SADD', 'pending', name]] : []), ...(role === 'admin' ? [['SET', 'admin', name]] : []));
    if (status !== 'active') return { pending: true };
    await startSession(res, user, body.keep === true);
    return { user: publicUser(user), keep: body.keep === true };
  }

  if (action === 'logout') {
    await endSession(req, res);
    return { ok: true };
  }

  if (action === 'password') {
    const { keep, ...u } = await requireUser(req);
    await limit(`pw-user:${u.name}`, 8, 15 * 60);
    if (!(await checkPassword(String(body.current ?? '').slice(0, 200), u.pw))) fail(401, 'bad-login', '지금 비밀번호가 맞지 않아요.');
    const next = String(body.next ?? '');
    const p = passwordProblem(next, u.name);
    if (p) fail(400, 'weak-password', p);
    u.pw = await hashPassword(next);
    await putUser(u);
    await endAllSessions(u.name); // 다른 기기 로그인은 모두 끊는다
    await startSession(res, u, body.keep === true);
    return { ok: true };
  }

  if (action === 'recover') {
    // 관리자가 비밀번호를 잊었을 때: Vercel에 넣어 둔 SETUP_CODE를 아는 사람만 관리자 비밀번호를 새로 정할 수 있다.
    // 무엇이 틀렸는지(아이디/코드/관리자 여부) 알려주지 않고, 시도 횟수를 아주 적게 허락한다.
    await limit(`recover-ip:${ip}`, 5, 60 * 60);
    await limit('recover-all', 20, 60 * 60);
    const name = String(body.username ?? '').trim().toLowerCase().slice(0, 40);
    const setup = process.env.SETUP_CODE || '';
    const codeOk = setup.length >= 12 && sameSecret(String(body.code ?? '').trim(), setup);
    const u = /^[a-z0-9_]{3,20}$/.test(name) ? await getUser(name) : null;
    if (!codeOk || !u || u.role !== 'admin') fail(400, 'bad-recover', '아이디나 설정 코드가 맞지 않아요.');
    const next = String(body.next ?? '');
    const p = passwordProblem(next, u.name);
    if (p) fail(400, 'weak-password', p);
    u.pw = await hashPassword(next);
    u.status = 'active';
    await putUser(u);
    await endAllSessions(u.name);
    await startSession(res, u, body.keep === true);
    return { user: publicUser(u), keep: body.keep === true };
  }

  fail(404, 'unknown');
});
