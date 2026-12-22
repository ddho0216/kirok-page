// 사이트 자체 계정으로 로그인하고, 기록을 서버(/api)와 동기화한다.
// 서버가 준비되지 않았으면(데이터베이스 미연결) 아무것도 하지 않고, 기록은 브라우저에만 저장된다.
const K = window.kirokApp;
const META_KEYS = ['goal', 'ddays', 'foods', 'events'];
const POLL_MS = 45000;
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- 서버 요청 ----------
class ApiError extends Error { constructor(status, body) { super(body?.message || body?.error || 'error'); this.status = status; this.code = body?.error; } }
async function api(path, { method = 'GET', body, keepalive = false } = {}) {
  const r = await fetch('/api/' + path, {
    method,
    credentials: 'same-origin',
    headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-Kirok': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
    keepalive,
  });
  let data = null;
  try { data = await r.json(); } catch { /* 빈 응답 */ }
  if (!r.ok) throw new ApiError(r.status, data);
  return data;
}

// ---------- 비밀번호 규칙 (서버와 같은 규칙. 서버에서도 다시 검사한다) ----------
const COMMON = ['password', 'qwerty', '12345678', '123456789', '1234567890', 'iloveyou', 'abcd1234', 'qwer1234', 'asdf1234', '1q2w3e4r', '1q2w3e4r5t'];
function passwordProblem(pw, username = '') {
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


// ---------- 첫 화면(로그인 전) ----------
// html에 gate-wait가 붙은 채로 시작해서 기록 화면을 숨겨 두고, 로그인 상태를 확인한 뒤에 연다.
const root = document.documentElement;
const landing = document.getElementById('landing');
function gate(on, note = '') {
  root.classList.remove('gate-wait');
  root.classList.toggle('gated', on);
  if (landing) { landing.hidden = !on; const n = landing.querySelector('.landing-note'); if (n) { n.textContent = note; n.hidden = !note; } }
}
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function start() {
  let me, meKeep = false;
  try {
    ({ user: me, keep: meKeep } = await withTimeout(api('auth?a=me'), 10000));
  } catch (e) {
    // 404: 서버 함수 없음(로컬 등), 503: 데이터베이스 미연결 → 로그인 없이 그대로 쓴다
    if (e.status === 404 || e.status === 503 || e.status === 405) return gate(false);
    me = undefined; // 인터넷이 끊겼거나 서버가 답이 없음
  }
  K.setAccount({ configured: true, loading: false, user: null });

  let user = null;
  let ready = false;
  let rev = 0; // 서버에서 마지막으로 받은 번호
  let sent = { meta: '', days: {} }; // 서버와 같다고 알고 있는 내용
  let pushTimer = null;
  let pushing = null;
  let pollTimer = null;

  const metaOf = (S) => JSON.stringify(Object.fromEntries(META_KEYS.map((k) => [k, S[k]])));
  const status = (s) => K.setAccount({ status: navigator.onLine ? s : 'offline' });
  const wantEphemeral = () => sessionStorage.getItem('kirok:want-eph') === '1' || K.isEphemeral();

  // ---------- 로그인 화면 ----------
  const keepBox = `<label class="check small keep"><input type="checkbox" name="keep" /><span class="box" aria-hidden="true"></span>
      <span class="check-text">이 기기에서 로그인 유지 <em>(내 폰, 내 컴퓨터에서만 켜세요)</em></span></label>`;
  const idField = (v = '') => `<label class="field"><span class="field-label">아이디</span><input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" required value="${esc(v)}" /></label>`;
  const sheets = {
    login: (name = '') => `<h2 class="sheet-title">로그인</h2>
      <form class="auth" data-auth-form="login" novalidate>
        ${idField(name)}
        <label class="field"><span class="field-label">비밀번호</span><input name="password" type="password" autocomplete="current-password" maxlength="128" required /></label>
        ${keepBox}
        <p class="err" role="alert" hidden></p>
        <button class="btn" type="submit">로그인</button>
      </form>
      <div class="auth-links"><button type="button" data-auth="signup">처음이에요, 가입할게요</button><button type="button" data-auth="forgot">비밀번호를 잊었어요</button></div>`,
    forgot: (name = '') => `<h2 class="sheet-title">비밀번호를 잊었어요</h2>
      <p>회원이면 관리자에게 말해 주세요. 관리자가 임시 비밀번호를 만들어 줘요. 로그인한 뒤 설정에서 바로 바꾸세요.</p>
      <p class="minor">관리자라면 Vercel에 넣어 둔 설정 코드(SETUP_CODE)로 새 비밀번호를 정할 수 있어요.</p>
      <div class="auth-links"><button type="button" data-auth="login">로그인 화면으로</button><button type="button" data-auth="recover">관리자 비밀번호 되찾기</button></div>`,
    recover: (name = '') => `<h2 class="sheet-title">관리자 비밀번호 되찾기</h2>
      <form class="auth" data-auth-form="recover" novalidate>
        ${idField(name)}
        <label class="field"><span class="field-label">설정 코드</span><input name="code" type="password" autocomplete="off" spellcheck="false" maxlength="200" required />
          <small class="minor">Vercel 프로젝트 환경 변수의 SETUP_CODE 값</small></label>
        <label class="field"><span class="field-label">새 비밀번호</span><input name="next" type="password" autocomplete="new-password" maxlength="128" required />
          <small class="minor">10자 이상, 영문·숫자·기호 중 두 가지 이상</small></label>
        <label class="field"><span class="field-label">새 비밀번호 확인</span><input name="next2" type="password" autocomplete="new-password" maxlength="128" required /></label>
        ${keepBox}
        <p class="err" role="alert" hidden></p>
        <button class="btn" type="submit">새 비밀번호로 로그인</button>
      </form>
      <div class="auth-links"><button type="button" data-auth="login">로그인 화면으로</button></div>`,
    signup: (name = '') => `<h2 class="sheet-title">가입하기</h2>
      <form class="auth" data-auth-form="signup" novalidate>
        ${idField(name)}
        <small class="minor field-hint">영문 소문자, 숫자, _ 로 3~20자</small>
        <label class="field"><span class="field-label">비밀번호</span><input name="password" type="password" autocomplete="new-password" maxlength="128" required />
          <small class="minor">10자 이상, 영문·숫자·기호 중 두 가지 이상</small></label>
        <label class="field"><span class="field-label">비밀번호 확인</span><input name="password2" type="password" autocomplete="new-password" maxlength="128" required /></label>
        <label class="field"><span class="field-label">가입 코드 <em class="opt">있으면</em></span><input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="80" />
          <small class="minor">코드가 있으면 바로 쓸 수 있어요. 없으면 관리자가 승인한 뒤에 쓸 수 있어요.</small></label>
        ${keepBox}
        <p class="err" role="alert" hidden></p>
        <button class="btn" type="submit">가입하기</button>
      </form>
      <div class="auth-links"><button type="button" data-auth="login">이미 계정이 있어요</button></div>`,
    pending: (name) => `<h2 class="sheet-title">가입 신청 완료</h2>
      <p><b>${esc(name)}</b> 아이디로 가입 신청했어요. 관리자가 승인하면 로그인할 수 있어요.</p>
      <div class="auth-links"><button type="button" data-auth="login">로그인 화면으로</button></div>`,
    password: () => `<h2 class="sheet-title">비밀번호 바꾸기</h2>
      <form class="auth" data-auth-form="password" novalidate>
        <label class="field"><span class="field-label">지금 비밀번호</span><input name="current" type="password" autocomplete="current-password" maxlength="128" required /></label>
        <label class="field"><span class="field-label">새 비밀번호</span><input name="next" type="password" autocomplete="new-password" maxlength="128" required />
          <small class="minor">10자 이상, 영문·숫자·기호 중 두 가지 이상</small></label>
        <label class="field"><span class="field-label">새 비밀번호 확인</span><input name="next2" type="password" autocomplete="new-password" maxlength="128" required /></label>
        <p class="minor">바꾸면 다른 기기의 로그인은 모두 풀려요.</p>
        <p class="err" role="alert" hidden></p>
        <button class="btn" type="submit">바꾸기</button>
      </form>`,
  };
  const modal = document.getElementById('modal');
  const show = (name, arg) => { K.openSheet(sheets[name](arg)); modal.querySelector('input')?.focus(); };
  const sheetErr = (msg) => { const el = modal.querySelector('.err'); if (el) { el.textContent = msg; el.hidden = !msg; } };
  const busy = (form, on) => form?.querySelectorAll('button, input').forEach((el) => { el.disabled = on; });
  const errText = (e) => (e instanceof ApiError ? (e.status >= 500 ? '서버에 문제가 있어요. 잠시 뒤에 다시 해 주세요.' : e.message) : '인터넷 연결을 확인해 주세요.');

  K.hooks.login = () => show('login');
  landing?.addEventListener('click', (e) => {
    if (e.target.closest('.landing-logo')) return K.burst?.(e.clientX, e.clientY, { n: 18, spread: 90, size: 13 });
    const b = e.target.closest('[data-land]');
    if (b) show(b.dataset.land);
  });
  K.hooks.password = () => show('password');

  modal.addEventListener('click', (e) => {
    const b = e.target.closest('[data-auth]');
    if (!b) return;
    const name = modal.querySelector('input[name=username]')?.value.trim() || '';
    show(b.dataset.auth, name);
  });

  modal.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-auth-form]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    const kind = form.dataset.authForm;
    const keep = fd.get('keep') === 'on';
    sheetErr('');

    if (kind === 'password') {
      const next = String(fd.get('next') || '');
      const p = passwordProblem(next, user?.name || '');
      if (p) return sheetErr(p);
      if (next !== fd.get('next2')) return sheetErr('새 비밀번호 확인이 달라요.');
      busy(form, true);
      try {
        await api('auth?a=password', { method: 'POST', body: { current: String(fd.get('current') || ''), next, keep: !wantEphemeral() } });
        K.openSheet('<h2 class="sheet-title">바꿨어요</h2><p>새 비밀번호로 바꿨어요. 다른 기기에서는 다시 로그인해야 해요.</p>');
      } catch (err) { busy(form, false); sheetErr(errText(err)); }
      return;
    }

    if (kind === 'recover') {
      const rname = String(fd.get('username') || '').trim().toLowerCase();
      const next = String(fd.get('next') || '');
      if (!/^[a-z0-9_]{3,20}$/.test(rname)) return sheetErr('아이디는 영문 소문자, 숫자, _ 로 3~20자예요.');
      const p = passwordProblem(next, rname);
      if (p) return sheetErr(p);
      if (next !== fd.get('next2')) return sheetErr('새 비밀번호 확인이 달라요.');
      busy(form, true);
      try {
        const out = await api('auth?a=recover', { method: 'POST', body: { username: rname, code: String(fd.get('code') || '').trim(), next, keep } });
        K.closeSheet();
        signedIn(out.user, out.keep);
      } catch (err) { busy(form, false); sheetErr(errText(err)); }
      return;
    }

    const name = String(fd.get('username') || '').trim().toLowerCase();
    const pw = String(fd.get('password') || '');
    if (!/^[a-z0-9_]{3,20}$/.test(name)) return sheetErr('아이디는 영문 소문자, 숫자, _ 로 3~20자예요.');
    if (kind === 'signup') {
      const p = passwordProblem(pw, name);
      if (p) return sheetErr(p);
      if (pw !== fd.get('password2')) return sheetErr('비밀번호 확인이 달라요.');
    }
    if (kind === 'login' && !pw) return sheetErr('비밀번호를 입력해 주세요.');

    busy(form, true);
    try {
      const out = kind === 'signup'
        ? await api('auth?a=signup', { method: 'POST', body: { username: name, password: pw, code: String(fd.get('code') || '').trim(), keep } })
        : await api('auth?a=login', { method: 'POST', body: { username: name, password: pw, keep } });
      if (out.pending) return show('pending', name);
      K.closeSheet();
      signedIn(out.user, out.keep);
    } catch (err) {
      busy(form, false);
      sheetErr(errText(err));
    }
  });

  // ---------- 로그아웃: 이 브라우저에 남은 기록까지 지운다 ----------
  K.hooks.logout = async () => {
    if (!confirm('로그아웃할까요? 이 브라우저에 남은 기록은 지워지고, 계정에는 그대로 남아요.')) return;
    K.setAccount({ status: 'saving' });
    clearTimeout(pushTimer);
    try { await push(); } catch { /* 못 올린 것이 있으면 아래에서 물어본다 */ }
    if (hasUnsent() && !confirm('아직 서버에 못 올린 기록이 있어요. 그래도 로그아웃할까요? (못 올린 기록은 사라져요)')) { status('error'); return; }
    try { await api('auth?a=logout', { method: 'POST', body: {} }); } catch { /* 이미 끊긴 세션 */ }
    signedOut(true);
  };

  function signedOut(wipe) {
    user = null;
    ready = false;
    clearInterval(pollTimer);
    if (wipe) {
      sessionStorage.removeItem('kirok:want-eph');
      K.forgetLocal();
      location.hash = '#/';
      location.reload();
      return;
    }
    K.setAccount({ user: null });
  }

  // ---------- 바뀐 것만 서버에 올리기 ----------
  function diff() {
    const S = K.getState();
    const days = {};
    let meta;
    const m = metaOf(S);
    if (m !== sent.meta) meta = m;
    for (const [k, d] of Object.entries(S.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
      const j = JSON.stringify(d);
      if (j !== sent.days[k]) days[k] = j;
    }
    return { days, meta };
  }
  const hasUnsent = () => { const d = diff(); return d.meta !== undefined || Object.keys(d.days).length > 0; };

  async function push(keepalive = false) {
    if (!user || !ready) return;
    if (pushing) { await pushing; return push(keepalive); }
    const { days, meta } = diff();
    const keys = Object.keys(days);
    if (!keys.length && meta === undefined) return;
    status('saving');
    pushing = (async () => {
      // 한 번에 너무 크지 않게 나눠 올린다
      for (let i = 0; i < Math.max(1, keys.length); i += 200) {
        const part = Object.fromEntries(keys.slice(i, i + 200).map((k) => [k, days[k]]));
        const body = { days: part };
        if (i === 0 && meta !== undefined) body.meta = meta;
        const out = await api('data', { method: 'PUT', body, keepalive });
        for (const [k, j] of Object.entries(part)) sent.days[k] = j;
        if (body.meta !== undefined) sent.meta = body.meta;
        if (out.rev === rev + 1) rev = out.rev; // 그사이 다른 기기가 안 올렸으면 번호를 따라간다
      }
    })();
    try {
      await pushing;
      status('saved');
    } catch (e) {
      if (e.status === 401) { K.setAccount({ status: 'error' }); return expired(); }
      K.setAccount({ status: navigator.onLine ? 'error' : 'offline' });
      throw e;
    } finally {
      pushing = null;
    }
  }
  K.hooks.afterSave = () => {
    if (!user || !ready) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => push().catch(() => setTimeout(() => K.hooks.afterSave(), 15000)), 700);
  };

  // ---------- 다른 기기에서 바뀐 것 받아오기 ----------
  async function pull() {
    if (!user || !ready || document.hidden) return;
    let out;
    try { out = await api('data?since=' + rev); } catch (e) { if (e.status === 401) expired(); return; }
    if (out.rev === rev) return;
    const S = K.getState();
    let changed = false;
    for (const [k, j] of Object.entries(out.days || {})) {
      if (j !== sent.days[k] && j !== JSON.stringify(S.days[k])) { S.days[k] = JSON.parse(j); changed = true; }
      sent.days[k] = j;
    }
    if (out.meta != null && out.meta !== sent.meta && out.meta !== metaOf(S)) {
      const cm = JSON.parse(out.meta);
      for (const key of META_KEYS) if (cm[key] !== undefined) S[key] = cm[key];
      changed = true;
    }
    if (out.meta != null) sent.meta = out.meta;
    rev = out.rev;
    if (changed) { K.persistLocal(); K.refresh(); }
  }
  addEventListener('focus', () => pull());
  // 앱을 닫거나 다른 앱으로 넘어갈 때: 기다리던 저장을 바로 올린다 (체크하자마자 닫아도 안 사라지게)
  const flush = () => {
    if (!user || !ready) return;
    clearTimeout(pushTimer);
    K.persistLocal();
    push(true).catch(() => {});
  };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else pull(); });
  addEventListener('online', () => { if (ready) { push().catch(() => {}); pull(); } });
  addEventListener('offline', () => { if (ready) K.setAccount({ status: 'offline' }); });

  function expired() {
    signedOut(false);
    K.setAccount({ user: null });
    gate(true);
    show('login');
    sheetErr('로그인이 끝났어요. 다시 로그인해 주세요.');
  }

  // ---------- 로그인 직후: 서버 기록과 이 기기 기록 합치기 ----------
  async function signedIn(u, keep) {
    // 로그인 유지 여부는 서버 세션 기준: 유지가 아니면 어느 탭에서든 기록을 브라우저 닫으면 사라지는 곳에만 둔다
    // 이 기기에 다른 사람이 쓰던 기록이 남아 있으면 내 계정에 섞지 않는다
    const prevUid = localStorage.getItem('kirok:uid') || sessionStorage.getItem('kirok:uid');
    if (prevUid && prevUid !== u.name) K.forgetLocal();
    gate(false);
    if (keep) { sessionStorage.removeItem('kirok:want-eph'); if (K.isEphemeral()) K.useEphemeral(false); } else sessionStorage.setItem('kirok:want-eph', '1');
    user = u;
    ready = false;
    K.setAccount({ user: u, status: 'syncing', ephemeral: wantEphemeral() });
    K.refresh();
    try {
      const out = await api('data?since=0');
      const local = structuredClone(K.getState());
      const merged = { ...local, days: {} };
      const firstTime = localStorage.getItem('kirok:uid') !== u.name && sessionStorage.getItem('kirok:uid') !== u.name;
      sent = { meta: out.meta ?? '', days: { ...(out.days || {}) } };
      rev = out.rev || 0;
      for (const [k, j] of Object.entries(out.days || {})) merged.days[k] = JSON.parse(j);
      for (const [k, d] of Object.entries(local.days || {})) {
        if (!(k in merged.days)) merged.days[k] = d; // 이 기기에만 있는 날 → 올린다
        else if (firstTime && JSON.stringify(d).length > sent.days[k].length) merged.days[k] = d; // 처음 연결할 때만: 더 많이 쓴 쪽
      }
      if (out.meta) {
        const cm = JSON.parse(out.meta);
        for (const key of META_KEYS) merged[key] = cm[key] ?? local[key];
        if (firstTime) {
          const ids = new Set((cm.ddays || []).map((x) => x.id));
          merged.ddays = [...(cm.ddays || []), ...(local.ddays || []).filter((x) => !ids.has(x.id))];
          merged.events = { ...(cm.events || {}) };
          for (const [k, list] of Object.entries(local.events || {})) {
            const have = new Set((merged.events[k] || []).map((x) => x.id));
            merged.events[k] = [...(merged.events[k] || []), ...list.filter((x) => !have.has(x.id))];
          }
          if (!cm.goal?.title && local.goal?.title) merged.goal = local.goal;
        }
      }
      K.setState(merged);
      ready = true;
      await push();
      (K.isEphemeral() ? sessionStorage : localStorage).setItem('kirok:uid', u.name);
      status('saved');
      // 로그인 유지를 끈 경우: 다 올라간 뒤에만 이 기기 사본을 브라우저 닫으면 사라지는 저장소로 옮긴다
      if (wantEphemeral() && !K.isEphemeral() && !hasUnsent()) { K.useEphemeral(true); K.setAccount({ ephemeral: true }); }
      K.refresh();
      clearInterval(pollTimer);
      pollTimer = setInterval(pull, POLL_MS);
    } catch (e) {
      console.error(e);
      if (e.status === 401) return expired();
      K.setAccount({ status: navigator.onLine ? 'error' : 'offline' });
      addEventListener('online', () => signedIn(u, keep), { once: true });
    }
  }

  // ---------- 관리자 화면 (설정 > 회원 관리) ----------
  let lastCode = '';
  let lastTemp = null;
  K.hooks.paintAdmin = async (el) => {
    if (user?.role !== 'admin') { el.innerHTML = ''; return; }
    el.innerHTML = '<p class="empty">불러오는 중…</p>';
    let d;
    try { d = await api('admin'); } catch (e) { el.innerHTML = `<p class="err">${esc(errText(e))}</p>`; return; }
    const day = (t) => { const x = new Date(t); return `${x.getFullYear()}.${x.getMonth() + 1}.${x.getDate()}`; };
    el.innerHTML = `
      <div class="admin">
        <div class="admin-block">
          <h4>가입 코드</h4>
          <p class="minor">코드를 받은 사람은 승인 없이 바로 가입돼요. 한 번 쓰면 없어지고, 7일 뒤 만료돼요.</p>
          ${lastCode ? `<p class="code" aria-live="polite"><b>${esc(lastCode)}</b><button class="link-btn" data-admin="copy">복사</button></p>` : ''}
          <button class="btn" data-admin="invite">새 가입 코드 만들기</button>
        </div>
        <div class="admin-block">
          <h4>승인 대기 <span class="hint">${d.pending.length}명</span></h4>
          ${d.pending.length ? `<ul class="admin-list">${d.pending.map((n) => `<li><span>${esc(n)}</span>
            <button class="btn" data-admin="approve" data-name="${esc(n)}">승인</button>
            <button class="btn ghost" data-admin="reject" data-name="${esc(n)}">거절</button></li>`).join('')}</ul>` : '<p class="empty">기다리는 사람이 없어요.</p>'}
        </div>
        <div class="admin-block">
          <h4>회원 <span class="hint">${d.users.filter((x) => x.status === 'active').length}명</span></h4>
          <ul class="admin-list">${d.users.filter((x) => x.status === 'active').map((x) => `<li><span>${esc(x.name)}${x.role === 'admin' ? ' <em class="mark on">관리자</em>' : ''} <small class="minor">${day(x.at)} 가입</small></span>
            ${x.role !== 'admin' ? `<button class="btn ghost" data-admin="resetpw" data-name="${esc(x.name)}">비밀번호 초기화</button><button class="btn ghost" data-admin="remove" data-name="${esc(x.name)}">내보내기</button>` : ''}</li>`).join('')}</ul>
          ${lastTemp ? `<p class="code" aria-live="polite"><span class="minor">${esc(lastTemp.name)} 임시 비밀번호</span><b>${esc(lastTemp.temp)}</b><button class="link-btn" data-admin="copytemp">복사</button></p><p class="minor">이 화면을 벗어나면 다시 볼 수 없어요. 본인에게만 알려 주고, 로그인하면 바로 바꾸라고 해 주세요.</p>` : ''}
        </div>
      </div>`;
  };
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-admin]');
    if (!b) return;
    const act = b.dataset.admin;
    const name = b.dataset.name;
    const el = document.querySelector('.admin-slot');
    if (act === 'copy') { try { await navigator.clipboard.writeText(lastCode); b.textContent = '복사됨'; } catch { /* 직접 복사 */ } return; }
    if (act === 'copytemp') { try { await navigator.clipboard.writeText(lastTemp?.temp || ''); b.textContent = '복사됨'; } catch { /* 직접 복사 */ } return; }
    if (act === 'resetpw' && !confirm(`${name}의 비밀번호를 임시 비밀번호로 바꿀까요? 그 사람의 모든 기기에서 로그인이 풀려요.`)) return;
    if (act === 'reject' && !confirm(`${name}의 가입 신청을 거절할까요?`)) return;
    if (act === 'remove' && !confirm(`${name}을(를) 내보낼까요? 그 사람의 기록도 모두 지워져요. 되돌릴 수 없어요.`)) return;
    b.disabled = true;
    try {
      const out = await api('admin?a=' + act, { method: 'POST', body: name ? { name } : {} });
      if (act === 'invite') lastCode = out.code;
      if (act === 'resetpw') lastTemp = { name, temp: out.temp };
    } catch (err) { alert(errText(err)); }
    if (el) K.hooks.paintAdmin(el);
  });

  // ---------- 시작 ----------
  if (me) signedIn(me, meKeep);
  else if (me === undefined && localStorage.getItem('kirok:uid')) {
    // 오프라인: 이 기기에서 로그인 유지 중이던 사람이면 써 둔 기록으로 계속 쓰고, 연결되면 다시 확인한다
    gate(false);
    K.setAccount({ status: 'offline' });
    addEventListener('online', () => location.reload(), { once: true });
  } else {
    // 세션이 끝났는데 이 기기에 지난 계정 기록이 남아 있으면 지운다 (남의 기기 보호)
    if (sessionStorage.getItem('kirok:want-eph') || K.isEphemeral()) { sessionStorage.removeItem('kirok:want-eph'); K.forgetLocal(); K.refresh(); }
    K.setAccount({ user: null });
    gate(true, me === undefined ? '인터넷 연결을 확인해 주세요. 연결되면 로그인할 수 있어요.' : '');
    if (me === undefined) addEventListener('online', () => location.reload(), { once: true });
  }
}

if (K) start();
