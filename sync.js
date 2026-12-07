// 이메일 로그인 + 클라우드 동기화 (Firebase). 설정값이 비어 있으면 아무것도 하지 않고, 기록은 브라우저에만 저장됩니다.
// 아래 값은 Firebase 콘솔 > 프로젝트 설정 > 내 앱 에서 복사한 웹 앱 설정입니다. 공개되어도 되는 값이고,
// 실제 보호는 firestore.rules(허용된 이메일만, 자기 기록만)가 합니다.
const FIREBASE_CONFIG = {
  apiKey: '',
  authDomain: '',
  projectId: '',
  storageBucket: '',
  messagingSenderId: '',
  appId: '',
};

const K = window.kirokApp;
const META_KEYS = ['goal', 'ddays', 'foods', 'events'];
const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

if (K && FIREBASE_CONFIG.apiKey) start().catch((e) => {
  console.error(e);
  K.setAccount({ configured: false });
});

// ---------- 비밀번호 규칙 (서버 쪽 비밀번호 정책과 같게 맞춰 둘 것) ----------
const COMMON = ['password', 'qwerty', '12345678', '123456789', '1234567890', 'iloveyou', 'abcd1234', 'qwer1234', 'asdf1234', '1q2w3e4r', '1q2w3e4r5t'];
export function passwordProblem(pw, email = '') {
  if (pw.length < 10) return '비밀번호는 10자 이상이어야 해요.';
  if (pw.length > 128) return '비밀번호가 너무 길어요.';
  const kinds = [/[a-zA-Z]/, /\d/, /[^a-zA-Z\d]/].filter((r) => r.test(pw)).length;
  if (kinds < 2) return '영문, 숫자, 기호 중 두 가지 이상을 섞어 주세요.';
  if (/^(.)\1+$/.test(pw)) return '같은 글자만 반복하면 안 돼요.';
  const low = pw.toLowerCase();
  if (COMMON.some((c) => low.includes(c))) return '너무 흔한 비밀번호예요.';
  const id = email.split('@')[0].toLowerCase();
  if (id.length >= 4 && low.includes(id)) return '비밀번호에 이메일 아이디를 넣지 마세요.';
  return '';
}

async function start() {
  K.setAccount({ configured: true, loading: true, user: null });
  const fb = await import('./vendor/firebase-13.4.0.js');
  const app = fb.initializeApp(FIREBASE_CONFIG);
  const auth = fb.getAuth(app);

  let db = null; // 로그인 후, 로그인 유지 여부에 맞춰 만든다
  let persistentCache = false;
  let user = null;
  let unsubs = [];
  let sent = { meta: '', days: {} }; // 마지막으로 클라우드와 같았던 내용
  let ready = false;
  let pending = 0;

  const userDoc = () => fb.doc(db, 'users', user.uid);
  const daysCol = () => fb.collection(db, 'users', user.uid, 'days');
  const metaOf = (S) => JSON.stringify(Object.fromEntries(META_KEYS.map((k) => [k, S[k]])));
  const status = (s) => K.setAccount({ status: navigator.onLine ? s : 'offline' });
  // 로그인 유지를 끈 경우: 기록이 계정에 다 올라간 뒤에야 이 기기 사본을 탭 전용 저장소로 옮긴다
  const wantEphemeral = () => sessionStorage.getItem('kirok:want-eph') === '1' || K.isEphemeral();
  const getDb = () => {
    if (db) return db;
    persistentCache = !wantEphemeral();
    db = fb.initializeFirestore(app, {
      localCache: persistentCache ? fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }) : fb.memoryLocalCache(),
    });
    return db;
  };

  // ---------- 로그인 화면 ----------
  const AUTH_ERR = {
    'auth/invalid-credential': '이메일이나 비밀번호가 맞지 않아요.',
    'auth/wrong-password': '이메일이나 비밀번호가 맞지 않아요.',
    'auth/user-not-found': '이메일이나 비밀번호가 맞지 않아요.',
    'auth/invalid-email': '이메일 형식을 확인해 주세요.',
    'auth/too-many-requests': '여러 번 시도해서 잠시 막혔어요. 조금 뒤에 다시 해 주세요.',
    'auth/email-already-in-use': '이미 가입된 이메일이에요. 로그인해 주세요.',
    'auth/weak-password': '비밀번호가 규칙에 맞지 않아요.',
    'auth/password-does-not-meet-requirements': '비밀번호가 규칙에 맞지 않아요. 10자 이상, 영문과 숫자를 섞어 주세요.',
    'auth/admin-restricted-operation': '지금은 새로 가입할 수 없어요.',
    'auth/operation-not-allowed': '지금은 이 방법으로 로그인할 수 없어요.',
    'auth/user-disabled': '사용이 중지된 계정이에요.',
    'auth/network-request-failed': '인터넷 연결을 확인해 주세요.',
  };
  const errText = (e) => AUTH_ERR[e?.code] || '잠시 후 다시 해 주세요.';

  const keepBox = `<label class="check small keep"><input type="checkbox" name="keep" /><span class="box" aria-hidden="true"></span>
      <span class="check-text">이 기기에서 로그인 유지 <em>(내 폰, 내 컴퓨터에서만 켜세요)</em></span></label>`;
  const sheets = {
    login: (email = '') => `<h2 class="sheet-title">로그인</h2>
      <form class="auth" data-auth-form="login" novalidate>
        <label class="field"><span class="field-label">이메일</span><input name="email" type="email" autocomplete="username" required value="${esc(email)}" /></label>
        <label class="field"><span class="field-label">비밀번호</span><input name="password" type="password" autocomplete="current-password" required /></label>
        ${keepBox}
        <p class="err" role="alert" hidden></p>
        <button class="btn" type="submit">로그인</button>
      </form>
      <div class="auth-links"><button type="button" data-auth="reset">비밀번호를 잊었어요</button><button type="button" data-auth="signup">처음이에요, 가입할게요</button></div>`,
    signup: (email = '') => `<h2 class="sheet-title">가입하기</h2>
      <form class="auth" data-auth-form="signup" novalidate>
        <label class="field"><span class="field-label">이메일</span><input name="email" type="email" autocomplete="username" required value="${esc(email)}" /></label>
        <label class="field"><span class="field-label">비밀번호</span><input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="128" required />
          <small class="minor">10자 이상, 영문·숫자·기호 중 두 가지 이상</small></label>
        <label class="field"><span class="field-label">비밀번호 확인</span><input name="password2" type="password" autocomplete="new-password" required /></label>
        ${keepBox}
        <p class="err" role="alert" hidden></p>
        <button class="btn" type="submit">가입하기</button>
      </form>
      <div class="auth-links"><button type="button" data-auth="login">이미 계정이 있어요</button></div>`,
    reset: (email = '') => `<h2 class="sheet-title">비밀번호 재설정</h2>
      <form class="auth" data-auth-form="reset" novalidate>
        <label class="field"><span class="field-label">가입한 이메일</span><input name="email" type="email" autocomplete="username" required value="${esc(email)}" /></label>
        <p class="err" role="alert" hidden></p>
        <button class="btn" type="submit">재설정 메일 보내기</button>
      </form>
      <div class="auth-links"><button type="button" data-auth="login">로그인으로 돌아가기</button></div>`,
    sent: (email) => `<h2 class="sheet-title">메일을 보냈어요</h2>
      <p>${esc(email)}로 가입되어 있다면 비밀번호 재설정 메일이 도착해요. 스팸함도 확인해 주세요.</p>
      <div class="auth-links"><button type="button" data-auth="login">로그인으로 돌아가기</button></div>`,
    verify: (email) => `<h2 class="sheet-title">메일 인증</h2>
      <p>${esc(email)}로 인증 메일을 보냈어요. 메일의 링크를 누른 다음 아래 버튼을 눌러 주세요.</p>
      <p class="err" role="alert" hidden></p>
      <div class="row"><button class="btn" type="button" data-auth="verified">인증했어요</button><button class="btn ghost" type="button" data-auth="resend">메일 다시 보내기</button></div>`,
  };
  const show = (name, arg) => K.openSheet(sheets[name](arg));
  const modal = document.getElementById('modal');
  const sheetErr = (msg) => { const el = modal.querySelector('.err'); if (el) { el.textContent = msg; el.hidden = !msg; } };
  const busy = (form, on) => form?.querySelectorAll('button, input').forEach((el) => { el.disabled = on; });

  K.hooks.login = () => show('login');
  K.hooks.verify = () => show('verify', user?.email || '');

  let resendAt = 0;
  modal.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-auth]');
    if (!b) return;
    const email = modal.querySelector('input[name=email]')?.value.trim() || '';
    const act = b.dataset.auth;
    if (act === 'login' || act === 'signup' || act === 'reset') return show(act, email);
    if (act === 'resend') {
      if (Date.now() < resendAt) return sheetErr('1분 뒤에 다시 보낼 수 있어요.');
      try { await fb.sendEmailVerification(user); resendAt = Date.now() + 60000; sheetErr('다시 보냈어요.'); } catch (err) { sheetErr(errText(err)); }
    }
    if (act === 'verified') {
      try {
        await fb.reload(user);
        if (!auth.currentUser?.emailVerified) return sheetErr('아직 인증되지 않았어요. 메일의 링크를 눌렀는지 확인해 주세요.');
        await auth.currentUser.getIdToken(true); // 인증 여부가 들어간 새 토큰으로 바꿔야 보안 규칙을 통과한다
        K.closeSheet();
        onUser(auth.currentUser);
      } catch (err) { sheetErr(errText(err)); }
    }
  });

  modal.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-auth-form]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    const email = String(fd.get('email') || '').trim();
    const pw = String(fd.get('password') || '');
    const kind = form.dataset.authForm;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sheetErr('이메일 형식을 확인해 주세요.');
    if (kind === 'signup') {
      const p = passwordProblem(pw, email);
      if (p) return sheetErr(p);
      if (pw !== fd.get('password2')) return sheetErr('비밀번호 확인이 달라요.');
    }
    if (kind === 'login' && !pw) return sheetErr('비밀번호를 입력해 주세요.');
    sheetErr('');
    busy(form, true);
    try {
      if (kind === 'reset') {
        try { await fb.sendPasswordResetEmail(auth, email); } catch (err) {
          // 가입 여부를 알려주지 않도록, 형식 오류나 차단 말고는 같은 안내를 보여준다
          if (['auth/invalid-email', 'auth/too-many-requests', 'auth/network-request-failed'].includes(err.code)) throw err;
        }
        return show('sent', email);
      }
      const keep = fd.get('keep') === 'on';
      if (keep) { sessionStorage.removeItem('kirok:want-eph'); K.useEphemeral(false); } else sessionStorage.setItem('kirok:want-eph', '1');
      await fb.setPersistence(auth, keep ? fb.browserLocalPersistence : fb.browserSessionPersistence);
      if (kind === 'signup') {
        const cred = await fb.createUserWithEmailAndPassword(auth, email, pw);
        await fb.sendEmailVerification(cred.user);
        resendAt = Date.now() + 60000;
        show('verify', email);
      } else {
        await fb.signInWithEmailAndPassword(auth, email, pw);
        K.closeSheet();
      }
    } catch (err) {
      busy(form, false);
      sheetErr(errText(err));
    }
  });

  // ---------- 로그아웃: 이 브라우저에 남은 기록과 캐시까지 지운다 ----------
  K.hooks.logout = async () => {
    if (!confirm('로그아웃할까요? 이 브라우저에 남은 기록은 지워지고, 계정에는 그대로 남아요.')) return;
    K.setAccount({ status: 'saving' });
    if (db) await Promise.race([fb.waitForPendingWrites(db), new Promise((r) => setTimeout(r, 4000))]);
    unsubs.forEach((u) => u());
    unsubs = [];
    await fb.signOut(auth);
    sessionStorage.removeItem('kirok:want-eph');
    K.forgetLocal();
    if (db) { try { await fb.terminate(db); if (persistentCache) await fb.clearIndexedDbPersistence(db); } catch (e) { console.warn(e); } }
    location.hash = '#/';
    location.reload();
  };

  // ---------- 저장할 때마다 바뀐 것만 올리기 ----------
  K.hooks.afterSave = () => {
    if (!user || !ready) return Promise.resolve();
    const S = K.getState();
    const writes = [];
    const m = metaOf(S);
    if (m !== sent.meta) { sent.meta = m; writes.push(fb.setDoc(userDoc(), { json: m, at: Date.now() })); }
    for (const [k, d] of Object.entries(S.days)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) continue;
      const j = JSON.stringify(d);
      if (j !== sent.days[k]) { sent.days[k] = j; writes.push(fb.setDoc(fb.doc(daysCol(), k), { json: j, at: Date.now() })); }
    }
    if (!writes.length) return Promise.resolve();
    pending++;
    status('saving');
    return Promise.all(writes)
      .then(() => { if (--pending === 0) status('saved'); })
      .catch((e) => { pending--; console.error(e); K.setAccount({ status: e.code === 'permission-denied' ? 'denied' : 'error' }); });
  };
  addEventListener('online', () => { if (ready) status(pending ? 'saving' : 'saved'); });
  addEventListener('offline', () => { if (ready) K.setAccount({ status: 'offline' }); });

  // ---------- 로그인 상태가 바뀔 때 ----------
  fb.onAuthStateChanged(auth, (u) => onUser(u));

  function onUser(u) {
    unsubs.forEach((x) => x());
    unsubs = [];
    ready = false;
    if (!u) { user = null; K.setAccount({ loading: false, user: null }); return; }
    user = u;
    const who = { name: '', email: u.email };
    if (!u.emailVerified) { K.setAccount({ loading: false, user: who, status: 'verify', ephemeral: wantEphemeral() }); return; }
    K.setAccount({ loading: false, user: who, status: 'syncing', ephemeral: wantEphemeral() });
    connect(u);
  }

  async function connect(u) {
    if (user !== u) return;
    getDb();
    try {
      await firstMerge();
      ready = true;
      listen();
      await K.hooks.afterSave(); // 이 기기에만 있던 기록 올리기
      if (!pending) status('saved');
      if (wantEphemeral() && !K.isEphemeral() && K.getAccount().status === 'saved') {
        K.useEphemeral(true);
        K.setAccount({ ephemeral: true });
      }
    } catch (e) {
      console.error(e);
      if (e.code === 'permission-denied') return K.setAccount({ status: 'denied' });
      K.setAccount({ status: navigator.onLine ? 'error' : 'offline' });
      addEventListener('online', () => connect(u), { once: true }); // 연결되면 다시 시도
    }
  }

  // 처음 연결할 때: 클라우드 기록과 이 기기 기록을 합친다
  async function firstMerge() {
    const [metaSnap, daysSnap] = await Promise.all([fb.getDocFromServer(userDoc()), fb.getDocsFromServer(daysCol())]);
    const local = structuredClone(K.getState());
    const merged = { ...local, days: {} };
    sent = { meta: '', days: {} };
    const firstTime = localStorage.getItem('kirok:uid') !== user.uid && sessionStorage.getItem('kirok:uid') !== user.uid;

    // 하루 기록: 클라우드에 있으면 클라우드, 이 기기에만 있으면 이 기기 것(나중에 올라감).
    // 같은 날짜가 양쪽에 다르게 있으면, 처음 연결하는 기기에서만 내용이 더 많은 쪽을 고른다.
    daysSnap.forEach((d) => {
      const j = d.data().json;
      sent.days[d.id] = j;
      merged.days[d.id] = JSON.parse(j);
    });
    for (const [k, d] of Object.entries(local.days || {})) {
      const lj = JSON.stringify(d);
      if (!(k in merged.days)) merged.days[k] = d;
      else if (firstTime && lj.length > sent.days[k].length) merged.days[k] = d;
    }

    if (metaSnap.exists()) {
      const cm = JSON.parse(metaSnap.data().json);
      sent.meta = metaSnap.data().json;
      for (const key of META_KEYS) merged[key] = cm[key] ?? local[key];
      if (firstTime) {
        // 디데이, 일정은 양쪽 것을 합치고, 목표는 비어 있는 쪽을 채운다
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
    (K.isEphemeral() ? sessionStorage : localStorage).setItem('kirok:uid', user.uid);
    K.setState(merged);
    K.refresh();
  }

  // 다른 기기에서 바뀐 내용을 바로 받아오기
  function listen() {
    unsubs.push(fb.onSnapshot(daysCol(), (snap) => {
      const S = K.getState();
      let changed = false;
      snap.docChanges().forEach((c) => {
        if (c.doc.metadata.hasPendingWrites) return;
        const k = c.doc.id;
        if (c.type === 'removed') {
          if (k in S.days) { delete S.days[k]; delete sent.days[k]; changed = true; }
          return;
        }
        const j = c.doc.data().json;
        if (j !== sent.days[k] && j !== JSON.stringify(S.days[k])) { S.days[k] = JSON.parse(j); changed = true; }
        sent.days[k] = j;
      });
      if (changed) { K.persistLocal(); K.refresh(); }
    }, (e) => { console.error(e); K.setAccount({ status: e.code === 'permission-denied' ? 'denied' : 'error' }); }));

    unsubs.push(fb.onSnapshot(userDoc(), (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      const j = snap.data().json;
      const S = K.getState();
      if (j === sent.meta || j === metaOf(S)) { sent.meta = j; return; }
      const cm = JSON.parse(j);
      for (const key of META_KEYS) if (cm[key] !== undefined) S[key] = cm[key];
      sent.meta = j;
      K.persistLocal();
      K.refresh();
    }, (e) => console.error(e)));
  }
}
