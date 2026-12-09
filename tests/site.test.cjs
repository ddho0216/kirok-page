const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS; // 화면 사진을 남기려면 폴더 경로를 넣는다
const U = 'http://localhost:8124/';
const SETUP = 'my-very-secret-setup';
const k = (d) => { const x = new Date(); x.setDate(x.getDate() + d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const T = k(0), Y2 = k(-2);
let fail = 0;
const ok = (c, m) => { if (!c) fail++; console.log(c ? 'PASS' : 'FAIL', m); };
const dbDump = async () => (await fetch(U + '__db')).json();
const post = (p, body, headers = { 'X-Real-IP': '10.0.0.' + Math.floor(Math.random() * 250) }) => fetch(U + 'api/' + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Kirok': '1', ...headers }, body: JSON.stringify(body) });

async function login(p, name, pw, keep) {
  await p.click('[data-land=login]');
  await p.fill('[name=username]', name);
  await p.fill('[name=password]', pw);
  if (keep) await p.check('[name=keep]');
  await p.click('.auth .btn');
}
const waitSaved = (p) => p.waitForFunction(() => document.querySelector('.acct-slot[data-place=top]')?.textContent.includes('저장됨'), null, { timeout: 15000 });

(async () => {
  // ---------- 서버에 직접 공격해 보기 ----------
  ok((await fetch(U + 'api/auth?a=login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status === 403, 'api: request without app header is refused');
  ok((await post('auth?a=login', {}, { Origin: 'https://evil.example' })).status === 403, 'api: request from another site is refused');
  ok((await fetch(U + 'api/data')).status === 401, 'api: data without login is refused');
  ok((await fetch(U + 'api/admin')).status === 401, 'api: admin without login is refused');
  ok((await post('auth?a=signup', { username: 'aa', password: 'Good-Pass-2027' })).status === 400, 'api: too-short username refused');
  ok((await post('auth?a=signup', { username: 'weakling', password: 'abc' })).status === 400, 'api: weak password refused by server');
  const badCode = await post('auth?a=signup', { username: 'guesser', password: 'Good-Pass-2027', code: 'ABCDEFGHJK' });
  ok(badCode.status === 400 && !(await dbDump())['user:guesser'], 'api: wrong signup code refused, no account made');
  const fakeCookie = await fetch(U + 'api/data', { headers: { Cookie: 'kirok_sess=forged-token-value' } });
  ok(fakeCookie.status === 401, 'api: forged session cookie refused');

  const b = await chromium.launch();
  const errs = [];
  const mk = async (seed) => {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
    if (seed) await ctx.addInitScript(([Y2]) => {
      if (localStorage.getItem('seed')) return;
      localStorage.setItem('seed', '1');
      localStorage.setItem('kirok:v1', JSON.stringify({ goal: { title: '내 목표', detail: '' }, ddays: [], days: { [Y2]: { morning: { memory: '로그인 전에 쓴 기억', tasks: [], foods: {}, doneAt: 'x' }, evening: {}, praises: [''] } } }));
    }, [Y2]);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/status of 4\d\d/.test(m.text())) errs.push(m.text()); });
    p.on('dialog', (d) => d.accept());
    return { ctx, p };
  };

  // ---------- 관리자: 설정 코드로 첫 계정 ----------
  const A = await mk(true);
  await A.p.goto(U);
  await A.p.waitForSelector('[data-land=login]');
  await A.p.click('[data-land=login]');
  await A.p.click('[data-auth=signup]');
  await A.p.fill('[name=username]', 'hailey');
  await A.p.fill('[name=password]', 'Pink-Heart-2027');
  await A.p.fill('[name=password2]', 'Pink-Heart-2027');
  await A.p.fill('[name=code]', SETUP);
  await A.p.check('[name=keep]');
  await A.p.click('.auth .btn');
  await waitSaved(A.p);
  let db = await dbDump();
  const admin = JSON.parse(db['user:hailey']);
  ok(admin.role === 'admin' && admin.status === 'active', 'setup code makes the first admin');
  ok(!admin.pw.includes('Pink-Heart'), 'password is stored only as a hash');
  ok(!!db[`d:${admin.id}:days`]?.[Y2], 'first login: pre-login record uploaded to server');
  ok((await post('auth?a=signup', { username: 'second_admin', password: 'Good-Pass-2027', code: SETUP })).status === 400, 'setup code cannot make a second admin');

  // 쿠키 속성
  const ck = (await A.ctx.cookies()).find((c) => c.name === 'kirok_sess');
  ok(ck && ck.httpOnly && ck.secure && ck.sameSite === 'Strict' && ck.path === '/api', 'session cookie: HttpOnly, Secure, SameSite=Strict, /api only');
  ok(await A.p.evaluate(() => !document.cookie.includes('kirok_sess')), 'session cookie unreadable from page scripts');

  // 가입 코드 만들기
  await A.p.goto(U + '#/settings');
  await A.p.waitForSelector('[data-admin=invite]');
  await A.p.click('[data-admin=invite]');
  await A.p.waitForSelector('.admin-block .code b');
  const code = (await A.p.textContent('.admin-block .code b')).trim();
  ok(/^[A-Z2-9]{10}$/.test(code), 'admin: invite code created');

  // ---------- 친구: 코드 없이 가입 → 승인 대기 ----------
  const B = await mk(false);
  await B.p.goto(U);
  await B.p.waitForSelector('[data-land=login]');
  await B.p.click('[data-land=login]');
  await B.p.click('[data-auth=signup]');
  await B.p.fill('[name=username]', 'friend');
  await B.p.fill('[name=password]', 'Sky-Blue-Whale9');
  await B.p.fill('[name=password2]', 'Sky-Blue-Whale9');
  await B.p.click('.auth .btn');
  await B.p.waitForSelector('text=가입 신청 완료');
  ok(true, 'no code: signup goes to pending');
  await B.p.click('[data-auth=login]');
  await B.p.fill('[name=username]', 'friend');
  await B.p.fill('[name=password]', 'Sky-Blue-Whale9');
  await B.p.click('.auth .btn');
  await B.p.waitForFunction(() => !document.querySelector('.sheet .err').hidden);
  ok((await B.p.textContent('.sheet .err')).includes('승인 대기'), 'pending user cannot log in');

  // 관리자 승인
  await A.p.goto(U + '#/');
  await A.p.goto(U + '#/settings');
  await A.p.waitForSelector('[data-admin=approve][data-name=friend]');
  await A.p.click('[data-admin=approve][data-name=friend]');
  await A.p.waitForFunction(() => !document.querySelector('[data-admin=approve][data-name=friend]'));
  ok(true, 'admin approves friend');
  await B.p.click('.auth .btn');
  await waitSaved(B.p);
  ok(true, 'approved friend can log in');
  const friendData = await B.p.evaluate(() => fetch('/api/data?since=0').then((r) => r.json()));
  ok(!JSON.stringify(friendData).includes('내 목표') && !JSON.stringify(friendData).includes('로그인 전에 쓴 기억'), "friend cannot see the admin's records");
  ok((await B.p.evaluate(() => fetch('/api/admin').then((r) => r.status))) === 403, 'non-admin cannot open admin API');

  // 가입 코드로 바로 가입 + 같은 코드 재사용 불가
  const r1 = await post('auth?a=signup', { username: 'friend2', password: 'Green-Tea-4567', code: code.toLowerCase() });
  ok(r1.status === 200 && (await r1.json()).user?.name === 'friend2', 'invite code: immediate signup (case-insensitive)');
  const r2 = await post('auth?a=signup', { username: 'friend3', password: 'Green-Tea-4567', code });
  ok(r2.status === 400, 'invite code is one-time only');
  ok((await post('auth?a=signup', { username: 'friend', password: 'Green-Tea-4567' })).status === 409, 'duplicate username refused');
  let st7 = 0;
  for (let i = 0; i < 7; i++) st7 = (await post('auth?a=signup', { username: 'spam' + i, password: 'x' }, { 'X-Real-IP': '10.9.9.9' })).status;
  ok(st7 === 429, 'signup spam from one address is blocked (429)');

  // ---------- 관리자 두 번째 기기: 로그인 유지 끔 ----------
  const C = await mk(false);
  await C.p.goto(U);
  await C.p.waitForSelector('[data-land=login]');
  await login(C.p, 'hailey', 'Pink-Heart-2027', false);
  await waitSaved(C.p);
  await C.p.waitForTimeout(300);
  const st = await C.p.evaluate(() => ({ ls: localStorage.getItem('kirok:v1'), ss: sessionStorage.getItem('kirok:v1') }));
  ok(!st.ls && st.ss && JSON.parse(st.ss).goal.title === '내 목표', 'device 2 (no keep): records pulled, only in tab storage');
  const ck2 = (await C.ctx.cookies()).find((c) => c.name === 'kirok_sess');
  ok(ck2 && ck2.expires === -1, 'device 2 (no keep): session cookie ends with the browser');
  // 같은 브라우저 새 탭도 유지 안 함 규칙을 따른다
  const C2 = await C.ctx.newPage();
  await C2.goto(U);
  await waitSaved(C2);
  ok(!(await C2.evaluate(() => localStorage.getItem('kirok:v1'))), 'device 2 new tab: still nothing in permanent storage');
  await C2.close();

  // 기기 2에서 쓰기 → 기기 1에 반영
  await C.p.goto(U + '#/morning');
  await C.p.fill('textarea[data-bind$="morning.memory"]', '두 번째 기기에서 쓴 기억');
  await C.p.waitForTimeout(1500);
  await A.p.goto(U + '#/morning');
  await A.p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await A.p.waitForFunction(() => document.querySelector('textarea[data-bind$="morning.memory"]')?.value === '두 번째 기기에서 쓴 기억', null, { timeout: 8000 });
  ok(true, 'sync: edit on device 2 shows up on device 1');
  // 기기 1에서 목표 바꾸기 → 기기 2
  await A.p.goto(U);
  await A.p.fill('.goal-title', '어디서나 같은 목표');
  await A.p.waitForTimeout(1500);
  await C.p.goto(U);
  await C.p.evaluate(() => window.dispatchEvent(new Event('focus')));
  await C.p.waitForFunction(() => document.querySelector('.goal-title')?.value === '어디서나 같은 목표', null, { timeout: 8000 });
  ok(true, 'sync: goal change on device 1 shows up on device 2');

  // ---------- 비밀번호 마구 넣기 → 잠김 ----------
  let last = 0;
  for (let i = 0; i < 9; i++) last = (await post('auth?a=login', { username: 'friend2', password: 'wrong-guess-' + i })).status; // 주소를 바꿔 가며 시도해도 아이디 기준으로 막힘
  ok(last === 429, 'brute force: 9th wrong try is blocked (429)');

  // ---------- 비밀번호 변경 → 다른 기기 로그아웃 ----------
  await A.p.goto(U + '#/settings');
  await A.p.click('.acct-card [data-act=password]');
  await A.p.fill('[name=current]', 'Pink-Heart-2027');
  await A.p.fill('[name=next]', 'Rose-Garden-2028');
  await A.p.fill('[name=next2]', 'Rose-Garden-2028');
  await A.p.click('.auth .btn');
  await A.p.waitForSelector('text=바꿨어요');
  ok((await A.p.evaluate(() => fetch('/api/data?since=0').then((r) => r.status))) === 200, 'password change: this device stays signed in');
  ok((await C.p.evaluate(() => fetch('/api/data?since=0').then((r) => r.status))) === 401, 'password change: other devices signed out');

  // ---------- 관리자가 회원 내보내기 ----------
  await A.p.keyboard.press('Escape');
  await A.p.goto(U + '#/');
  await A.p.goto(U + '#/settings');
  await A.p.waitForSelector('[data-admin=remove][data-name=friend]');
  if (SHOTS) await A.p.screenshot({ path: SHOTS + '/site-admin.png', fullPage: true });
  await A.p.click('[data-admin=remove][data-name=friend]');
  await A.p.waitForFunction(() => !document.querySelector('[data-admin=remove][data-name=friend]'));
  ok((await B.p.evaluate(() => fetch('/api/data?since=0').then((r) => r.status))) === 401, 'removed member is signed out everywhere');
  db = await dbDump();
  ok(!db['user:friend'], 'removed member account deleted');

  // ---------- 로그아웃 ----------
  await A.p.click('.acct-card [data-act=logout]');
  await A.p.waitForSelector('[data-land=login]');
  const after = await A.p.evaluate(() => JSON.parse(localStorage.getItem('kirok:v1') || '{}'));
  ok(!after.goal?.title && !Object.keys(after.days || {}).length, 'logout: this browser\'s copy wiped');
  ok((await A.p.evaluate(() => fetch('/api/data').then((r) => r.status))) === 401, 'logout: session ended on server');

  // 화면: 가입 창
  await A.p.click('[data-land=login]');
  await A.p.click('[data-auth=signup]');
  await A.p.waitForTimeout(300);
  if (SHOTS) await A.p.screenshot({ path: SHOTS + '/site-signup.png' });

  const stats = await (await fetch(U + '__stats')).json();
  console.log('db commands used in this whole test:', stats.commandCount);
  console.log('errors:', errs);
  console.log(fail ? `${fail} FAILED` : 'ALL PASS');
  process.exitCode = fail ? 1 : 0;
  await b.close();
})();
