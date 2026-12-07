// 구글 로그인 + 클라우드 동기화 (Firebase). 설정값이 비어 있으면 아무것도 하지 않고, 기록은 브라우저에만 저장됩니다.
// 아래 값은 Firebase 콘솔 > 프로젝트 설정 > 내 앱 에서 복사한 웹 앱 설정입니다. 공개되어도 되는 값입니다.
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

if (K && FIREBASE_CONFIG.apiKey) start().catch((e) => {
  console.error(e);
  K.setAccount({ configured: false });
});

async function start() {
  K.setAccount({ configured: true, loading: true, user: null });
  const fb = await import('./vendor/firebase-13.4.0.js');
  const app = fb.initializeApp(FIREBASE_CONFIG);
  const auth = fb.getAuth(app);
  const db = fb.initializeFirestore(app, { localCache: fb.persistentLocalCache({ tabManager: fb.persistentMultipleTabManager() }) });

  let user = null;
  let unsubs = [];
  let sent = { meta: '', days: {} }; // 마지막으로 클라우드와 같았던 내용
  let ready = false;
  let pending = 0;

  const userDoc = () => fb.doc(db, 'users', user.uid);
  const daysCol = () => fb.collection(db, 'users', user.uid, 'days');
  const metaOf = (S) => JSON.stringify(Object.fromEntries(META_KEYS.map((k) => [k, S[k]])));
  const status = (s) => K.setAccount({ status: navigator.onLine ? s : 'offline' });

  // ---------- 로그인 / 로그아웃 ----------
  K.hooks.login = async () => {
    try {
      const provider = new fb.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await fb.signInWithPopup(auth, provider);
    } catch (e) {
      const msg = {
        'auth/popup-blocked': '팝업이 막혔어요. 브라우저에서 팝업을 허용하고 다시 눌러 주세요.',
        'auth/popup-closed-by-user': '',
        'auth/cancelled-popup-request': '',
        'auth/unauthorized-domain': '이 주소가 Firebase 승인된 도메인에 없어요.',
        'auth/network-request-failed': '인터넷 연결을 확인해 주세요.',
      }[e.code];
      K.setAccount({ err: msg ?? '로그인하지 못했어요. 카카오톡 같은 앱 안 브라우저라면 크롬이나 사파리로 열어 주세요.' });
    }
  };

  K.hooks.logout = async () => {
    if (!confirm('로그아웃할까요? 이 브라우저에 남은 기록은 지워지고, 계정에는 그대로 남아요.')) return;
    K.setAccount({ status: 'saving' });
    await Promise.race([fb.waitForPendingWrites(db), new Promise((r) => setTimeout(r, 4000))]);
    unsubs.forEach((u) => u());
    unsubs = [];
    await fb.signOut(auth);
    K.forgetLocal();
    try { await fb.terminate(db); await fb.clearIndexedDbPersistence(db); } catch (e) { console.warn(e); }
    location.hash = '#/';
    location.reload();
  };

  // ---------- 저장할 때마다 바뀐 것만 올리기 ----------
  K.hooks.afterSave = () => {
    if (!user || !ready) return;
    const S = K.getState();
    const writes = [];
    const m = metaOf(S);
    if (m !== sent.meta) { sent.meta = m; writes.push(fb.setDoc(userDoc(), { json: m, at: Date.now() })); }
    for (const [k, d] of Object.entries(S.days)) {
      const j = JSON.stringify(d);
      if (j !== sent.days[k]) { sent.days[k] = j; writes.push(fb.setDoc(fb.doc(daysCol(), k), { json: j, at: Date.now() })); }
    }
    if (!writes.length) return;
    pending++;
    status('saving');
    Promise.all(writes)
      .then(() => { if (--pending === 0) status('saved'); })
      .catch((e) => { pending--; console.error(e); K.setAccount({ status: 'error' }); });
  };
  addEventListener('online', () => status(pending ? 'saving' : 'saved'));
  addEventListener('offline', () => K.setAccount({ status: 'offline' }));

  // ---------- 로그인 상태가 바뀔 때 ----------
  fb.onAuthStateChanged(auth, async (u) => {
    unsubs.forEach((x) => x());
    unsubs = [];
    ready = false;
    if (!u) { user = null; K.setAccount({ loading: false, user: null }); return; }
    user = u;
    K.setAccount({ loading: false, err: '', user: { name: u.displayName, email: u.email }, status: 'syncing' });
    connect(u);
  });

  async function connect(u) {
    if (user !== u) return;
    try {
      await firstMerge();
      ready = true;
      listen();
      K.hooks.afterSave(); // 이 기기에만 있던 기록 올리기
      if (!pending) status('saved');
    } catch (e) {
      console.error(e);
      K.setAccount({ status: navigator.onLine ? 'error' : 'offline' });
      addEventListener('online', () => connect(u), { once: true }); // 연결되면 다시 시도
    }
  }

  // 처음 로그인했을 때: 클라우드 기록과 이 기기 기록을 합친다
  async function firstMerge() {
    const [metaSnap, daysSnap] = await Promise.all([fb.getDocFromServer(userDoc()), fb.getDocsFromServer(daysCol())]);
    const local = structuredClone(K.getState());
    const merged = { ...local, days: {} };
    sent = { meta: '', days: {} };

    // 하루 기록: 클라우드에 있으면 클라우드, 이 기기에만 있으면 이 기기 것(나중에 올라감).
    // 같은 날짜가 양쪽에 다르게 있으면, 처음 연결하는 기기에서만 내용이 더 많은 쪽을 고른다.
    const firstTime = localStorage.getItem('kirok:uid') !== user.uid;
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
    localStorage.setItem('kirok:uid', user.uid);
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
    }, (e) => { console.error(e); K.setAccount({ status: 'error' }); }));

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
