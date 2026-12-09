// 비밀번호 잊었을 때: 관리자 되찾기(SETUP_CODE), 관리자가 회원 비밀번호 초기화
const { chromium } = require('playwright');
const U = 'http://localhost:8124/';
const SETUP = 'my-very-secret-setup';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const ctx = async () => { const c = await b.newContext({ viewport: { width: 390, height: 844 } }); const p = await c.newPage(); p.on('pageerror', (e) => errs.push(e.message)); await p.goto(U); await p.waitForTimeout(500); return p; };
  // 브라우저 안에서 API 호출 (쿠키가 그대로 붙는다)
  const call = (p, path, body, ip = '10.1.0.' + Math.floor(Math.random() * 250)) => p.evaluate(async ([path, body, ip]) => {
    const r = await fetch('/api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kirok': '1', 'X-Real-IP': ip }, body: JSON.stringify(body) });
    let j = null; try { j = await r.json(); } catch {}
    return { s: r.status, j };
  }, [path, body, ip]);

  const A = await ctx();
  ok((await call(A, 'auth?a=signup', { username: 'boss', password: 'First-pass-2026', code: SETUP, keep: true })).s === 200, 'admin created');
  const inv = await call(A, 'admin?a=invite', {});
  const F = await ctx();
  ok((await call(F, 'auth?a=signup', { username: 'friend', password: 'Pal-pass-2026x', code: inv.j.code, keep: true })).s === 200, 'member created');

  // 관리자 되찾기
  const X = await ctx();
  ok((await call(X, 'auth?a=recover', { username: 'boss', code: 'wrong-setup-code-1', next: 'Fresh-key-2027!' })).j?.error === 'bad-recover', 'recover: wrong code refused');
  ok((await call(X, 'auth?a=recover', { username: 'friend', code: SETUP, next: 'New-friend-pass-99' })).j?.error === 'bad-recover', 'recover: cannot take over a member with the setup code');
  ok((await call(X, 'auth?a=recover', { username: 'nobody', code: SETUP, next: 'Fresh-key-2027!' })).j?.error === 'bad-recover', 'recover: same answer for unknown user');
  ok((await call(X, 'auth?a=recover', { username: 'boss', code: SETUP, next: 'short' })).j?.error === 'weak-password', 'recover: weak new password refused');
  const before = await call(A, 'auth?a=me');
  ok(before.j?.user?.name === 'boss', 'admin signed in on device A before recovery');

  // 화면에서 되찾기
  const R = await ctx();
  await R.click('[data-land=login]');
  await R.click('#modal [data-auth=forgot]');
  ok(/관리자에게 말해/.test(await R.locator('#modal').innerText()), 'forgot sheet explains what to do');
  await R.click('#modal [data-auth=recover]');
  await R.fill('#modal [name=username]', 'boss');
  await R.fill('#modal [name=code]', SETUP);
  await R.fill('#modal [name=next]', 'Fresh-key-2027!');
  await R.fill('#modal [name=next2]', 'Fresh-key-2027!');
  await R.click('#modal button[type=submit]');
  await R.waitForTimeout(1500);
  const rerr = await R.$eval('#modal .err', (e) => e.hidden ? '' : e.textContent).catch(() => '');
  if (rerr) console.log('  recover sheet says:', rerr);
  ok(await R.$eval('#app', (x) => !!x.offsetHeight), 'recover in UI: signed in, app open');
  ok((await call(A, 'auth?a=me')).j?.user === null, 'recover: old sessions on other devices ended');
  const L = await ctx();
  ok((await call(L, 'auth?a=login', { username: 'boss', password: 'First-pass-2026' })).s === 401, 'old admin password no longer works');
  ok((await call(L, 'auth?a=login', { username: 'boss', password: 'Fresh-key-2027!', keep: true })).s === 200, 'new admin password works');

  // 회원 비밀번호 초기화
  ok((await call(F, 'admin?a=resetpw', { name: 'boss' })).s === 403, 'member cannot use password reset');
  ok((await call(L, 'admin?a=resetpw', { name: 'boss' })).j?.error === 'admin', 'admin password cannot be reset from the panel');
  const rs = await call(L, 'admin?a=resetpw', { name: 'friend' });
  ok(rs.s === 200 && /^[a-z]{4}-[a-z]{4}-[a-z]{4}\d{2}$/.test(rs.j.temp), 'admin resets member: temp password issued');
  ok((await call(F, 'auth?a=me')).j?.user === null, 'member signed out everywhere after reset');
  const F2 = await ctx();
  ok((await call(F2, 'auth?a=login', { username: 'friend', password: 'Pal-pass-2026x' })).s === 401, 'member old password no longer works');
  ok((await call(F2, 'auth?a=login', { username: 'friend', password: rs.j.temp })).s === 200, 'member logs in with temp password');

  // 되찾기 마구 시도 막기
  const Z = await ctx();
  let last;
  for (let i = 0; i < 6; i++) last = await call(Z, 'auth?a=recover', { username: 'boss', code: 'guess-guess-' + i, next: 'Whatever-pass-1' }, '10.9.9.9');
  ok(last.s === 429, 'recover guessing from one address is blocked (429)');

  console.log('errors', errs);
  console.log(fails ? `${fails} FAILED` : 'ALL RECOVER TESTS PASS');
  await b.close();
  process.exitCode = fails ? 1 : 0;
})();
