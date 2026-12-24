/* 기록: 아침·저녁 리추얼 일기. 데이터는 이 브라우저에 저장되고, 로그인하면 계정(Firebase)과 동기화됩니다. */
(() => {
  'use strict';

  const KEY = 'kirok:v1';

  // ---------- 상태 ----------
  const uid = () => Math.random().toString(36).slice(2, 9);
  const defaults = () => ({
    goal: { title: '', detail: '', year: 2027 },
    events: {},
    ddays: [],
    foods: [
      { id: uid(), name: '물 2L' },
      { id: uid(), name: '영양제' },
      { id: uid(), name: '과일 한 번' },
      { id: uid(), name: '단백질 챙기기' },
    ],
    days: {},
  });

  let S;
  // '로그인 유지'를 끄고 로그인하면 기록을 탭을 닫으면 사라지는 sessionStorage에만 둔다
  let store = sessionStorage.getItem('kirok:ephemeral') ? sessionStorage : localStorage;
  try { S = Object.assign(defaults(), JSON.parse(store.getItem(KEY) || '{}')); }
  catch { S = defaults(); }
  S.goal.year ??= 2027;
  S.events ??= {};

  let saveTimer;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { store.setItem(KEY, JSON.stringify(S)); hooks.afterSave?.(); }, 150);
  };
  // 클라우드 동기화(sync.js)와 주고받는 연결부
  const hooks = { afterSave: null, login: null, logout: null, password: null, paintAdmin: null };
  let account = { configured: false };
  window.addEventListener('pagehide', () => store.setItem(KEY, JSON.stringify(S)));

  // ---------- 날짜 ----------
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const todayKey = () => keyOf(new Date());
  const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); };
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const WD_MON = ['월', '화', '수', '목', '금', '토', '일'];
  const md = (k) => { const d = parseKey(k); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };
  const wdName = (k) => `${WD[parseKey(k).getDay()]}요일`;
  const diffDays = (a, b) => Math.round((parseKey(a) - parseKey(b)) / 86400000);

  const blankDay = () => ({
    morning: { medMin: 0, medDone: false, memory: '', why: '', tasks: [], foods: {}, reminded: false, cheers: [{ name: '', why: '' }], doneAt: null },
    evening: { good: '', bad: '', tomorrow: '', doneAt: null },
    praises: [''],
    study: { done: false, note: '' },
  });
  const day = (k) => {
    if (!S.days[k]) S.days[k] = blankDay();
    const d = S.days[k];
    const b = blankDay();
    d.morning = Object.assign(b.morning, d.morning);
    d.evening = Object.assign(b.evening, d.evening);
    if (!Array.isArray(d.praises) || !d.praises.length) d.praises = [''];
    d.study = Object.assign(b.study, d.study);
    if (!Array.isArray(d.morning.cheers) || !d.morning.cheers.length) d.morning.cheers = [{ name: '', why: '' }];
    return d;
  };
  const peek = (k) => S.days[k];
  const hasText = (s) => typeof s === 'string' && s.trim().length > 0;
  const fillOf = (k) => {
    const d = peek(k);
    if (!d) return '';
    const m = !!d.morning?.doneAt, e = !!d.evening?.doneAt;
    if (m && e) return 'full';
    if (m) return 'am';
    if (e) return 'pm';
    const any = hasText(d.morning?.memory) || hasText(d.evening?.good) || (d.praises || []).some(hasText);
    return any ? 'some' : '';
  };

  // ---------- 유틸 ----------
  const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nl = (s) => esc(s).replace(/\n/g, '<br>');
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const app = $('#app');

  const getPath = (p) => p.split('.').reduce((o, k) => (o == null ? o : o[k]), S);
  const setPath = (p, v) => {
    const ks = p.split('.');
    if (ks.some((k) => k === '__proto__' || k === 'constructor' || k === 'prototype')) return;
    if (ks[0] === 'days' && /^\d{4}-\d{2}-\d{2}$/.test(ks[1] || '')) day(ks[1]);
    const last = ks.pop();
    const o = ks.reduce((o, k) => (o[k] ??= {}), S);
    o[last] = v;
    save();
  };

  const field = (path, label, { rows = 3, ph = '' } = {}) => `
    <label class="field">
      <span class="field-label">${label}</span>
      <textarea data-bind="${path}" rows="${rows}" placeholder="${esc(ph)}">${esc(getPath(path) || '')}</textarea>
    </label>`;

  const check = (path, label, cls = '') => `
    <label class="check ${cls}">
      <input type="checkbox" data-bind="${path}" ${getPath(path) ? 'checked' : ''} />
      <span class="box" aria-hidden="true"></span>
      <span class="check-text">${label}</span>
    </label>`;

  // ---------- 홈 ----------
  let selDay = todayKey();
  let calSlide = '';
  let calCursor = (() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; })();

  function weekStrip(t) {
    const d = parseKey(t);
    const offset = (d.getDay() + 6) % 7; // 월요일 시작
    const mon = addDays(t, -offset);
    return `<div class="week">${WD_MON.map((w, i) => {
      const k = addDays(mon, i);
      const cls = [fillOf(k), k === t ? 'today' : '', k > t ? 'future' : ''].join(' ');
      return `<button class="w ${cls}" data-act="open-day" data-day="${k}"><small>${w}</small><b>${parseKey(k).getDate()}</b></button>`;
    }).join('')}</div>`;
  }

  // 반짝이(네 갈래 별): 로고의 별과 같은 모양
  const SPARK = 'M12 0C12.9 7.4 16.6 11.1 24 12 16.6 12.9 12.9 16.6 12 24 11.1 16.6 7.4 12.9 0 12 7.4 11.1 11.1 7.4 12 0Z';
  const sparkSvg = (cls) => `<svg class="sp ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${SPARK}"/></svg>`;
  function trailSection(t) {
    const offset = (parseKey(t).getDay() + 6) % 7;
    const start = addDays(t, -offset - 21); // 4주 전 월요일
    let total = 0;
    for (const d of Object.values(S.days)) total += (d.morning?.doneAt ? 1 : 0) + (d.evening?.doneAt ? 1 : 0);
    let cells = '';
    for (let i = 0; i < 28; i++) {
      const k = addDays(start, i);
      const f = fillOf(k);
      const lv = f === 'full' ? 'lv2' : f === 'am' || f === 'pm' ? 'lv1' : '';
      const label = `${md(k)} ${lv === 'lv2' ? '아침+마무리' : lv ? '1회' : '기록 없음'}`;
      cells += `<button class="t ${lv} ${k === t ? 'today' : ''} ${k > t ? 'future' : ''}" style="--i:${i}" data-act="open-day" data-day="${k}" title="${label}" aria-label="${label}">${sparkSvg('')}</button>`;
    }
    return `<section class="trail">
      <div class="trail-h">
        <div><small>최근 4주 기록</small><h3>내가 이어 온 흔적</h3></div>
        <p>리추얼 누적 <b>${total}</b>회</p>
      </div>
      <div class="trail-box glass">
        <div class="trail-grid">${WD_MON.map((w) => `<span class="wd">${w}</span>`).join('')}${cells}</div>
        <div class="trail-legend"><span>${sparkSvg('')} 기록 없음</span><span>${sparkSvg('lv1')} 하루 1회</span><span>${sparkSvg('lv2')} 아침+마무리</span></div>
      </div>
    </section>`;
  }

  function viewHome() {
    const t = todayKey();
    const d = peek(t);
    const mDone = !!d?.morning?.doneAt, eDone = !!d?.evening?.doneAt;
    const isEvening = new Date().getHours() >= 15 || mDone;
    const note = peek(addDays(t, -1))?.evening?.tomorrow;
    const y = new Date().getFullYear();
    const gy = S.goal.year;
    const left = diffDays(keyOf(new Date(gy, 11, 31)), t);

    return `
    <div class="home">
    <div class="col-main">
    <div class="m-top"><img class="m-logo" src="brand/logo-web.png" alt="kirok page" width="140" height="43" /><div class="acct-slot" data-place="home"></div></div>
    <header class="head">
      <h1>${md(t)}<span>${wdName(t)}</span></h1>
      <span class="yr">${y}</span>
    </header>
    ${weekStrip(t)}
    <div class="dday-m">${ddaySection()}</div>

    <div class="today glass">
      <a class="slot am ${!isEvening ? 'on' : ''}" href="#/morning">
        <h2>아침 기록</h2><p>${mDone ? '오늘 아침 기록 완료' : '명상부터 시작해요'}</p>
        <span class="go">${mDone ? '다시 보기' : '쓰기'}</span>
      </a>
      <a class="slot pm ${isEvening ? 'on' : ''}" href="#/evening">
        <h2>마무리 기록</h2><p>${eDone ? '오늘 하루 마무리 완료' : '하루를 닫는 시간'}</p>
        <span class="go">${eDone ? '다시 보기' : '쓰기'}</span>
      </a>
    </div>

    ${todoSection(t)}

    ${note ? `<div class="note"><small>어젯밤의 내가</small><p>${nl(note)}</p></div>` : ''}

    ${trailSection(t)}

    <section class="goal">
      <h3>${gy}년 목표</h3>
      <textarea class="goal-title" data-bind="goal.title" rows="2" placeholder="${gy}년에 꼭 이루고 싶은 한 가지">${esc(S.goal.title)}</textarea>
      <textarea class="goal-detail" data-bind="goal.detail" rows="1" placeholder="이루면 어떤 모습일까요">${esc(S.goal.detail)}</textarea>
      <p class="goal-left">${gy}년이 끝날 때까지 ${left}일 남았어요.</p>
    </section>

    ${studySection(t)}

    </div>
    <aside class="col-side">
    <div class="dday-d">${ddaySection()}</div>
    <section class="cal-sec">
      <h3>달력 <span class="hint">날짜를 누르면 일정을 넣을 수 있어요</span></h3>
      ${calendar()}
    </section>
    ${yearSection()}
    </aside>
    </div>
    `;
  }

  // 오늘 공부: 했는지 체크 + 무엇을 했는지, 최근 2주 흔적
  function studySection(t) {
    const st = peek(t)?.study || {};
    let dots = '', streak = 0;
    for (let i = 13; i >= 0; i--) {
      const k = addDays(t, -i), on = !!peek(k)?.study?.done;
      dots += `<i class="${on ? 'on' : ''} ${i === 0 ? 'today' : ''}" title="${md(k)} ${on ? '공부함' : ''}"></i>`;
    }
    for (let k = st.done ? t : addDays(t, -1); peek(k)?.study?.done; k = addDays(k, -1)) streak++;
    return `
    <section class="study">
      <h3>오늘 공부 <span class="hint study-streak">${streak ? `${streak}일 연속` : ''}</span></h3>
      <div class="study-box glass">
        ${check(`days.${t}.study.done`, '오늘 공부했어요', 'big')}
        <input data-bind="days.${t}.study.note" value="${esc(st.note || '')}" placeholder="무엇을 공부했나요 (예: 서브넷팅 30분)" maxlength="80" aria-label="공부한 내용" />
        <div class="study-dots" aria-label="최근 2주 공부한 날">${dots}</div>
        <a class="link study-go" href="https://claude.ai/artifact/YcTtPeGfWjdaP241Vb2vBH" target="_blank" rel="noopener noreferrer">공부하러 가기</a>
      </div>
    </section>`;
  }

  // 오늘 할 일: 아침에 적은 일을 홈에서 바로 체크
  function todoSection(t) {
    const list = (peek(t)?.morning?.tasks || []).map((x, i) => ({ x, i })).filter(({ x }) => hasText(x.text));
    const done = list.filter(({ x }) => x.done).length;
    return `
    <section class="todo">
      <h3>오늘 할 일 ${list.length ? `<span class="hint todo-count">${done}/${list.length}</span>` : ''}</h3>
      ${list.length ? `<ul class="todo-list">${list.map(({ x, i }) => `
        <li class="todo-item ${x.done ? 'is-done' : ''}">
          ${check(`days.${t}.morning.tasks.${i}.done`, esc(x.text), 'big')}
          ${x.steps.some((s) => hasText(s.text)) ? `<div class="sub-checks">${x.steps.map((s, j) => hasText(s.text) ? check(`days.${t}.morning.tasks.${i}.steps.${j}.done`, esc(s.text), 'small') : '').join('')}</div>` : ''}
        </li>`).join('')}</ul>` : `<p class="empty">아침 기록에서 할 일을 적으면 여기 떠요. <a class="link" href="#/morning">할 일 적으러 가기</a></p>`}
    </section>`;
  }

  const ddayLabel = (date) => {
    const n = diffDays(date, todayKey());
    return n === 0 ? 'D-DAY' : n > 0 ? `D-${n}` : `D+${-n}`;
  };

  function ddaySection() {
    const list = [...S.ddays].sort((a, b) => a.date.localeCompare(b.date));
    const fmt = (k) => { const d = parseKey(k); return `${d.getFullYear() !== new Date().getFullYear() ? d.getFullYear() + '년 ' : ''}${d.getMonth() + 1}월 ${d.getDate()}일`; };
    return `
    <section class="dday-sec">
      <h3>디데이 <button class="mini-add" type="button" data-act="dday-new" aria-label="디데이 추가">+</button></h3>
      ${list.length ? `<div class="ddays">${list.map((d) => `
        <div class="dd glass">
          <b>${ddayLabel(d.date)}</b><span>${esc(d.title)}</span><small>${fmt(d.date)}</small>
          <button class="x" data-act="dday-del" data-id="${esc(d.id)}" aria-label="${esc(d.title)} 삭제">삭제</button>
        </div>`).join('')}</div>` : '<p class="empty">시험, 생일, 여행처럼 기다리는 날을 박아두세요.</p>'}
    </section>`;
  }

  // 디데이 추가: 작은 + 버튼 → 시트
  const ddayForm = () => `
    <h2 class="sheet-title">디데이 추가</h2>
    <form class="dday-form" data-act="dday-add">
      <label class="field"><span class="field-label">무슨 날인가요</span><input name="title" placeholder="예: 자격증 시험" required maxlength="30" /></label>
      <label class="field"><span class="field-label">날짜</span><input name="date" type="date" required /></label>
      <button class="btn" type="submit">추가</button>
    </form>`;

  function praiseSection(k) {
    const d = day(k);
    return `
    <section class="praise">
      <h3>오늘의 칭찬 <span class="hint">하루에 하나는 꼭</span></h3>
      <ol>
        ${d.praises.map((p, i) => `
          <li>
            <i>${i + 1}</i>
            <input data-bind="days.${k}.praises.${i}" value="${esc(p)}" placeholder="${i === 0 ? '오늘 나를 칭찬한다면?' : '하나 더'}" aria-label="칭찬 ${i + 1}" />
            ${d.praises.length > 1 ? `<button class="x" data-act="praise-del" data-day="${k}" data-i="${i}" aria-label="칭찬 ${i + 1} 삭제">×</button>` : ''}
          </li>`).join('')}
      </ol>
      <button class="add" data-act="praise-add" data-day="${k}">+ 칭찬 추가</button>
    </section>`;
  }

  function calendar() {
    const { y, m } = calCursor;
    const first = new Date(y, m, 1);
    const daysIn = new Date(y, m + 1, 0).getDate();
    const t = todayKey();
    let cells = WD_MON.map((w) => `<span class="wd">${w}</span>`).join('');
    for (let i = 0; i < (first.getDay() + 6) % 7; i++) cells += '<span></span>';
    for (let dd = 1; dd <= daysIn; dd++) {
      const k = keyOf(new Date(y, m, dd));
      const f = fillOf(k);
      const ev = (S.events[k] || []).length;
      cells += `<button class="d ${f} ${k === t ? 'today' : ''} ${k > t ? 'future' : ''} ${k === selDay ? 'sel' : ''} ${ev ? 'has-ev' : ''}" data-act="cal-pick" data-day="${k}" aria-label="${md(k)}${ev ? `, 일정 ${ev}개` : ''}"><b>${dd}</b></button>`;
    }
    const evs = S.events[selDay] || [];
    const slideNow = calSlide; calSlide = '';
    return `
    <div class="cal glass">
      <div class="cal-h">
        <button class="nav-btn" data-act="cal-prev" aria-label="이전 달">‹</button>
        <strong>${y}년 ${m + 1}월</strong>
        <button class="nav-btn" data-act="cal-next" aria-label="다음 달">›</button>
      </div>
      <div class="grid${slideNow ? ' slide-' + slideNow : ''}">${cells}</div>
      <div class="legend"><span><i class="am"></i>아침</span><span><i class="pm"></i>저녁</span><span><i class="full"></i>둘 다</span><span><i class="ev"></i>일정</span></div>
      <div class="cal-day">
        <div class="cal-day-h">
          <strong>${md(selDay)} <span>${wdName(selDay)}</span></strong>
          ${selDay <= t ? `<button class="link-btn" data-act="open-day" data-day="${selDay}">이날 기록 보기</button>` : ''}
        </div>
        ${evs.length ? `<ul class="evs">${evs.map((e, i) => `
          <li><i></i><span>${esc(e.text)}</span><button class="x" data-act="ev-del" data-day="${selDay}" data-i="${i}" aria-label="${esc(e.text)} 삭제">×</button></li>`).join('')}</ul>` : '<p class="empty">아직 일정이 없어요.</p>'}
        <form class="ev-form" data-act="ev-add" data-day="${selDay}">
          <input name="text" placeholder="일정 추가" required maxlength="60" aria-label="${md(selDay)} 일정" />
          <button class="btn" type="submit">추가</button>
        </form>
      </div>
    </div>`;
  }

  function yearSection() {
    const y = new Date().getFullYear();
    const t = todayKey();
    let dots = '', count = 0, n = 0;
    const d = new Date(y, 0, 1);
    while (d.getFullYear() === y) {
      const k = keyOf(d);
      const f = fillOf(k);
      if (f) count++;
      dots += `<i class="${f === 'full' ? 'full' : f ? 'half' : ''} ${k === t ? 'today' : ''} ${k > t ? 'future' : ''}" style="--i:${n++}"></i>`;
      d.setDate(d.getDate() + 1);
    }
    return `<section><h3>${y}년 채움 <span class="hint">${count}일</span></h3><div class="dots">${dots}</div></section>`;
  }

  // ---------- 기록 화면 공통 ----------
  let page = 0;
  let lastRoute = '';
  const med = { total: 300, left: 300, running: false, timer: null };

  const pageHead = (k, kind) => `
    <header class="head sub">
      <a class="nav-btn" href="#/${kind}/${addDays(k, -1)}" aria-label="전날">‹</a>
      <div><h1>${kind === 'morning' ? '아침' : '마무리'}<span>${md(k)} ${wdName(k)}</span></h1></div>
      ${k < todayKey() ? `<a class="nav-btn" href="#/${kind}/${addDays(k, 1)}" aria-label="다음날">›</a>` : '<span class="nav-btn ghost"></span>'}
    </header>`;

  const progress = (total) => `<div class="progress" aria-label="${total}단계 중 ${page + 1}단계"><span style="width:${((page + 1) / total) * 100}%"></span></div><span class="progress-n">${page + 1}/${total}</span>`;
  const steps = (labels) => `<div class="steps-wrap">${progress(labels.length)}</div><div class="steps">${labels.map((l, i) => `<button class="${i === page ? 'on' : i < page ? 'done' : ''}" data-act="goto" data-p="${i}">${l}</button>`).join('')}</div>`;

  const pager = (total, finishLabel) => `
    <div class="pager glass">
      <button class="btn ghost" data-act="prev" ${page === 0 ? 'disabled' : ''}>이전</button>
      ${page < total - 1 ? '<button class="btn" data-act="next">기록하고 다음</button>' : `<button class="btn" data-act="finish">${finishLabel}</button>`}
    </div>
    <p class="autosave">쓰는 내용은 이 브라우저에 바로 저장돼요. 중간에 나갔다 와도 그대로 있어요.</p>`;

  // ---------- 아침 ----------
  function taskEditor(k) {
    const d = day(k).morning;
    return `
      <ul class="tasks">
        ${d.tasks.map((t, i) => `
          <li class="task glass">
            <div class="task-row">
              <i>${i + 1}</i>
              <input data-bind="days.${k}.morning.tasks.${i}.text" value="${esc(t.text)}" placeholder="오늘 해야 되는 일" aria-label="해야 되는 일 ${i + 1}" />
              <button class="x" data-act="task-del" data-day="${k}" data-i="${i}" aria-label="삭제">×</button>
            </div>
          </li>`).join('')}
      </ul>
      <button class="add" data-act="task-add" data-day="${k}">+ 해야 되는 일 추가</button>`;
  }

  const foodChecks = (k) => S.foods.length
    ? `<div class="foods">${S.foods.map((f) => check(`days.${k}.morning.foods.${esc(f.id)}`, esc(f.name), 'chip')).join('')}</div>`
    : '<p class="empty">설정에서 챙겨 먹을 것을 추가해 주세요.</p>';

  function viewMorning(k) {
    const d = day(k).morning;
    const prev = peek(addDays(k, -1));
    let body = '';
    if (page === 0) {
      const mm = Math.floor(med.left / 60), ss = med.left % 60;
      body = `
        <section>
          <h3>명상</h3>
          <div class="timer glass">
            <div class="face" id="timer-face">${pad(mm)}:${pad(ss)}</div>
            <div class="presets">${[3, 5, 10, 15].map((n) => `<button class="chip-btn ${med.total === n * 60 ? 'on' : ''}" data-act="med-set" data-min="${n}">${n}분</button>`).join('')}</div>
            <div class="row center">
              <button class="btn" data-act="med-toggle">${med.running ? '잠시 멈춤' : med.left < med.total ? '이어서' : '시작'}</button>
              <button class="btn ghost" data-act="med-reset">처음으로</button>
            </div>
            ${check(`days.${k}.morning.medDone`, d.medDone && d.medMin ? `명상 했어요 (${+d.medMin || 0}분)` : '명상 했어요')}
          </div>
        </section>
        <section class="pair">
          ${field(`days.${k}.morning.memory`, '즐거운 기억', { rows: 4, ph: '떠올리면 웃음이 나는 장면 하나' })}
          ${field(`days.${k}.morning.why`, '그 기억이 좋은 이유', { rows: 3, ph: '왜 그 순간이 좋았을까요' })}
        </section>`;
    } else if (page === 1) {
      body = `
        <section><h3>오늘 해야 되는 일</h3>${taskEditor(k)}</section>
        <section><h3>오늘 챙겨 먹을 것 <a class="hint link" href="#/settings">항목 편집</a></h3>${foodChecks(k)}</section>`;
    } else if (page === 2) {
      body = `
        <section class="cheer">
          <h3>오늘 칭찬하고 싶은 사람 <span class="hint">하루에 최소 한 명</span></h3>
          <ol class="cheer-list">
            ${d.cheers.map((c, i) => `
              <li class="cheer-item glass">
                <div class="cheer-head">
                  <i>${i + 1}</i>
                  <input data-bind="days.${k}.morning.cheers.${i}.name" value="${esc(c.name)}" placeholder="이름" maxlength="30" aria-label="칭찬할 사람 ${i + 1} 이름" />
                  ${d.cheers.length > 1 ? `<button class="x" data-act="cheer-del" data-day="${k}" data-i="${i}" aria-label="칭찬할 사람 ${i + 1} 삭제">×</button>` : ''}
                </div>
                <textarea data-bind="days.${k}.morning.cheers.${i}.why" rows="2" placeholder="칭찬하고 싶은 이유" aria-label="칭찬할 사람 ${i + 1} 이유">${esc(c.why)}</textarea>
              </li>`).join('')}
          </ol>
          <button class="add" data-act="cheer-add" data-day="${k}">+ 한 명 더</button>
        </section>`;
    } else {
      const pe = prev?.evening;
      const undone = (prev?.morning?.tasks || []).filter((t) => hasText(t.text) && !t.done);
      const has = pe && (hasText(pe.tomorrow) || hasText(pe.good) || hasText(pe.bad));
      body = `
        <section>
          <h3>어제의 마무리 <span class="hint">${md(addDays(k, -1))}</span></h3>
          ${has ? `
            ${hasText(pe.tomorrow) ? `<blockquote class="quote">${nl(pe.tomorrow)}</blockquote>` : ''}
            ${hasText(pe.good) ? `<div class="read"><span>좋았던 것</span><p>${nl(pe.good)}</p></div>` : ''}
            ${hasText(pe.bad) ? `<div class="read"><span>버리기로 한 것</span><p>${nl(pe.bad)}</p></div>` : ''}
            ${undone.length ? `<div class="read"><span>어제 못 한 일</span><ul>${undone.map((t) => `<li>${esc(t.text)}${hasText(t.reason) ? `<em> (${esc(t.reason)})</em>` : ''}</li>`).join('')}</ul></div>` : ''}
          ` : '<p class="empty">어제 저녁 기록이 없어요. 오늘 저녁엔 내일의 나에게 한마디 남겨볼까요?</p>'}
          ${check(`days.${k}.morning.reminded`, '다시 읽고 마음에 새겼어요')}
        </section>
        <p class="err" id="finish-err" hidden>칭찬하기에서 한 명 이상 이름과 이유를 적어야 마무리할 수 있어요.</p>`;
    }
    return `<div class="record is-am">${pageHead(k, 'morning')}${steps(['명상과 기억', '오늘의 일', '칭찬하기', '어제 다시 보기'])}${body}${pager(4, '아침 마무리')}</div>`;
  }

  // ---------- 저녁 ----------
  function viewEvening(k) {
    const dd = day(k);
    let body = '';
    if (page === 0) {
      body = `
        <section class="pair">
          ${field(`days.${k}.evening.good`, '오늘 좋았던 것', { rows: 4, ph: '작아도 괜찮아요' })}
          ${field(`days.${k}.evening.bad`, '오늘 싫었던 것, 버릴 것', { rows: 4, ph: '적고 나면 여기 두고 가요' })}
        </section>`;
    } else if (page === 1) {
      const tasks = dd.morning.tasks.filter((t) => hasText(t.text));
      const foodsDone = S.foods.filter((f) => dd.morning.foods[f.id]).length;
      body = `
        <section>
          <h3>아침에 정한 일, 했나요?</h3>
          ${tasks.length ? `<ul class="review">${dd.morning.tasks.map((t, i) => !hasText(t.text) ? '' : `
            <li class="review-item glass ${t.done ? 'is-done' : ''}">
              ${check(`days.${k}.morning.tasks.${i}.done`, esc(t.text), 'big')}
              ${t.steps.some((s) => hasText(s.text)) ? `<div class="sub-checks">${t.steps.map((s, j) => hasText(s.text) ? check(`days.${k}.morning.tasks.${i}.steps.${j}.done`, esc(s.text), 'small') : '').join('')}</div>` : ''}
              <div class="pair">
              ${field(`days.${k}.morning.tasks.${i}.good`, '하고 느낀 좋은 점', { rows: 2 })}
              ${field(`days.${k}.morning.tasks.${i}.bad`, '하고 느낀 싫은 점', { rows: 2 })}
              </div>
              <div class="reason" ${t.done ? 'hidden' : ''}>${field(`days.${k}.morning.tasks.${i}.reason`, '못 했다면, 그 이유', { rows: 2 })}</div>
            </li>`).join('')}</ul>` : `<p class="empty">아침에 적어둔 일이 없어요. <a class="link" href="#/morning/${k}">아침 기록으로 가기</a></p>`}
        </section>
        <section><h3>챙겨 먹은 것 <span class="hint">${foodsDone}/${S.foods.length}</span></h3>${foodChecks(k)}</section>`;
    } else if (page === 2) {
      const th = dd.evening.thanks?.length ? dd.evening.thanks : (dd.evening.thanks = ['', '', '']);
      body = `
        <section class="praise thanks">
          <h3>오늘 감사한 것 <span class="hint">작은 것도 좋아요</span></h3>
          <ol>
            ${th.map((x, i) => `
              <li>
                <i>${i + 1}</i>
                <input data-bind="days.${k}.evening.thanks.${i}" value="${esc(x)}" placeholder="${['오늘 고마웠던 사람', '오늘 고마웠던 순간', '오늘 고마운 나의 모습'][i] || '하나 더'}" aria-label="감사 ${i + 1}" />
                ${th.length > 1 ? `<button class="x" data-act="thanks-del" data-day="${k}" data-i="${i}" aria-label="감사 ${i + 1} 삭제">×</button>` : ''}
              </li>`).join('')}
          </ol>
          <button class="add" data-act="thanks-add" data-day="${k}">+ 감사 추가</button>
        </section>
        <section>${field(`days.${k}.evening.thanksNote`, '감사일기', { rows: 5, ph: '왜 고마웠는지, 그때 어떤 기분이었는지 자유롭게' })}</section>`;
    } else {
      body = `
        <section>${field(`days.${k}.evening.tomorrow`, '내일 아침의 나에게', { rows: 5, ph: '내일 아침에 꼭 다시 봤으면 하는 말' })}</section>
        ${praiseSection(k)}
        <p class="err" id="finish-err" hidden>칭찬을 하나 이상 적어야 마무리할 수 있어요.</p>`;
    }
    return `<div class="record is-pm">${pageHead(k, 'evening')}${steps(['좋았던 것', '돌아보기', '감사일기', '내일에게'])}${body}${pager(4, '하루 마무리')}</div>`;
  }

  // ---------- 설정 ----------
  function viewSettings() {
    return `
      <div class="record">
      <header class="head"><h1>설정</h1></header>
      ${account.configured ? '<section><h3>계정과 동기화</h3><div class="acct-slot" data-place="settings"></div></section>' : ''}
      ${account.user?.role === 'admin' ? '<section><h3>회원 관리</h3><div class="admin-slot"></div></section>' : ''}
      <section>
        <h3>매일 챙겨 먹을 것</h3>
        <ul class="food-edit">
          ${S.foods.map((f, i) => `<li><input data-bind="foods.${i}.name" value="${esc(f.name)}" aria-label="항목 ${i + 1}" /><button class="x" data-act="food-del" data-i="${i}" aria-label="삭제">×</button></li>`).join('')}
        </ul>
        <button class="add" data-act="food-add">+ 항목 추가</button>
      </section>
      <section>
        <h3>백업</h3>
        <p class="empty">${account.user ? '기록은 계정에 저장돼요. 따로 한 부 보관하고 싶을 때 내려받으세요.' : '로그인하지 않으면 기록은 지금 쓰는 이 브라우저에만 저장돼요. 기기를 바꾸거나 방문 기록을 지우기 전에 내려받아 두세요.'}</p>
        <div class="row">
          <button class="btn" data-act="export">백업 내려받기</button>
          <label class="btn ghost">불러오기<input type="file" accept="application/json" data-act="import" hidden /></label>
        </div>
      </section>
      </div>`;
  }

  // ---------- 날짜 상세 ----------
  const blk = (label, v) => hasText(v) ? `<div class="read"><span>${label}</span><p>${nl(v)}</p></div>` : '';
  const timeOf = (iso, k) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d)) return '';
    const h = d.getHours(), t = `${h < 12 ? '오전' : '오후'} ${h % 12 || 12}:${pad(d.getMinutes())}`;
    return keyOf(d) === k ? t : `${d.getMonth() + 1}/${d.getDate()} ${t}`;
  };
  function morningHtml(d) {
    const m = d.morning;
    const tasks = (m.tasks || []).filter((t) => hasText(t.text));
    const foods = S.foods.filter((f) => m.foods?.[f.id]).map((f) => esc(f.name));
    const cheers = (m.cheers || []).filter((c) => hasText(c?.name));
    return [
      m.medDone ? `<div class="read"><span>명상</span><p>${+m.medMin ? +m.medMin + '분 ' : ''}했어요</p></div>` : '',
      blk('즐거운 기억', m.memory), blk('그 기억이 좋은 이유', m.why),
      cheers.length ? `<div class="read"><span>칭찬한 사람</span><ul class="cheer-read">${cheers.map((c) => `<li><b>${esc(c.name)}</b>${hasText(c.why) ? `<p>${nl(c.why)}</p>` : ''}</li>`).join('')}</ul></div>` : '',
      tasks.length ? `<div class="read"><span>해야 되는 일</span><ul>${tasks.map((t) => `
        <li><b class="mark ${t.done ? 'on' : ''}">${t.done ? '했음' : '못 함'}</b> ${esc(t.text)}
          ${(t.steps || []).filter((x) => hasText(x.text)).map((x) => `<div class="minor">${x.done ? '✓' : '○'} ${esc(x.text)}</div>`).join('')}
          ${hasText(t.good) ? `<div class="minor">좋은 점: ${esc(t.good)}</div>` : ''}
          ${hasText(t.bad) ? `<div class="minor">싫은 점: ${esc(t.bad)}</div>` : ''}
          ${hasText(t.reason) && !t.done ? `<div class="minor">못 한 이유: ${esc(t.reason)}</div>` : ''}
        </li>`).join('')}</ul></div>` : '',
      foods.length ? `<div class="read"><span>챙겨 먹은 것</span><p>${foods.join(', ')}</p></div>` : '',
    ].join('');
  }
  function eveningHtml(d) {
    const e = d.evening;
    const praises = (d.praises || []).filter(hasText);
    return [
      blk('좋았던 것', e.good), blk('버릴 것', e.bad),
      (e.thanks || []).some(hasText) ? `<div class="read"><span>감사한 것</span><ol>${e.thanks.filter(hasText).map((x) => `<li>${esc(x)}</li>`).join('')}</ol></div>` : '',
      blk('감사일기', e.thanksNote), blk('내일 아침의 나에게', e.tomorrow),
      praises.length ? `<div class="read"><span>나를 칭찬</span><ol>${praises.map((p) => `<li>${esc(p)}</li>`).join('')}</ol></div>` : '',
    ].join('');
  }
  const studyHtml = (d) => d.study?.done ? `<div class="read"><span>공부</span><p>했어요${hasText(d.study.note) ? ` · ${esc(d.study.note)}` : ''}</p></div>` : '';

  function dayDetail(k) {
    const t = todayKey();
    const d = peek(k) ? day(k) : null;
    const actions = k <= t ? `<div class="row">
        <a class="btn" href="#/morning/${k}">아침 ${d?.morning?.doneAt ? '고치기' : '쓰기'}</a>
        <a class="btn ghost" href="#/evening/${k}">마무리 ${d?.evening?.doneAt ? '고치기' : '쓰기'}</a>
      </div>` : '';
    const evs = S.events[k] || [];
    const title = `<h2 class="sheet-title">${md(k)}<span>${wdName(k)}</span></h2>${evs.length ? `<div class="read"><span>일정</span><ul>${evs.map((e) => `<li>${esc(e.text)}</li>`).join('')}</ul></div>` : ''}`;
    if (!d) return `${title}<p class="empty">${k > t ? '아직 오지 않은 날이에요.' : '이 날은 비어 있어요.'}</p>${actions}`;
    const at = (iso) => iso ? ` <span class="hint">${timeOf(iso, k)}</span>` : '';
    return `${title}${studyHtml(d)}
      <h3 class="sec">아침${at(d.morning.doneAt)}</h3>${morningHtml(d) || '<p class="empty">아침 기록이 없어요.</p>'}
      <h3 class="sec">마무리${at(d.evening.doneAt)}</h3>${eveningHtml(d) || '<p class="empty">마무리 기록이 없어요.</p>'}
      ${actions}`;
  }

  // ---------- 지난 기록 모아보기 (아침 / 마무리) ----------
  const doneOf = (kind, k) => peek(k)?.[kind]?.doneAt || null;
  function logDetail(kind, k) {
    const d = day(k);
    const am = kind === 'morning';
    return `<h2 class="sheet-title">${md(k)}<span>${wdName(k)}</span></h2>
      <p class="log-when">${am ? '아침 리추얼' : '하루 마무리'} · ${doneOf(kind, k) ? timeOf(doneOf(kind, k), k) + '에 마침' : '아직 마치지 않음'}</p>
      ${(am ? morningHtml(d) : eveningHtml(d)) || '<p class="empty">적은 내용이 없어요.</p>'}
      <div class="row"><a class="btn ghost" href="#/${kind}/${k}">이날 ${am ? '아침' : '마무리'} 고치기</a></div>`;
  }
  function viewLog(kind) {
    const am = kind === 'morning';
    const t = todayKey();
    const { y, m } = logCursor;
    const all = Object.keys(S.days).filter((k) => doneOf(kind, k) && k <= t).sort();
    let streak = 0;
    for (let k = doneOf(kind, t) ? t : addDays(t, -1); doneOf(kind, k); k = addDays(k, -1)) streak++;
    const pre = `${y}-${pad(m + 1)}-`;
    const month = all.filter((k) => k.startsWith(pre)).reverse();
    const first = new Date(y, m, 1), daysIn = new Date(y, m + 1, 0).getDate();
    const passed = y === new Date().getFullYear() && m === new Date().getMonth() ? new Date().getDate() : daysIn;
    let cells = WD_MON.map((w) => `<span class="wd">${w}</span>`).join('');
    for (let i = 0; i < (first.getDay() + 6) % 7; i++) cells += '<span></span>';
    for (let dd = 1; dd <= daysIn; dd++) {
      const k = keyOf(new Date(y, m, dd)), on = !!doneOf(kind, k), fut = k > t;
      cells += fut ? `<span class="d future"><b>${dd}</b></span>`
        : `<button class="d ${on ? 'full' : ''} ${k === t ? 'today' : ''}" data-act="log-open" data-kind="${kind}" data-day="${k}" aria-label="${md(k)} ${on ? '했음' : '안 함'}"><b>${dd}</b></button>`;
    }
    const slideNow = calSlide; calSlide = '';
    const preview = (k) => {
      const d = peek(k);
      if (am) {
        const c = (d.morning.cheers || []).filter((x) => hasText(x?.name)).map((x) => esc(x.name));
        return c.length ? `칭찬: ${c.join(', ')}` : hasText(d.morning.memory) ? esc(d.morning.memory.slice(0, 40)) : '';
      }
      return hasText(d.evening.good) ? esc(d.evening.good.slice(0, 40)) : hasText(d.evening.tomorrow) ? esc(d.evening.tomorrow.slice(0, 40)) : '';
    };
    const todayDone = !!doneOf(kind, t);
    return `
    <div class="record log">
      <header class="head"><h1>${am ? '아침 기록' : '마무리 기록'}</h1>
        <a class="btn sm-btn ${todayDone ? 'ghost' : ''}" href="#/${kind}">${todayDone ? '오늘 다시 보기' : '오늘 쓰기'}</a></header>
      <div class="log-stats">
        <div><b>${streak}</b><span>연속</span></div>
        <div><b>${month.length}<small>/${passed}</small></b><span>${m + 1}월</span></div>
        <div><b>${all.length}</b><span>전체</span></div>
      </div>
      <section>
        <div class="cal glass log-cal">
          <div class="cal-h">
            <button class="nav-btn" data-act="log-prev" aria-label="이전 달">‹</button>
            <strong>${y}년 ${m + 1}월</strong>
            <button class="nav-btn" data-act="log-next" aria-label="다음 달">›</button>
          </div>
          <div class="grid${slideNow ? ' slide-' + slideNow : ''}">${cells}</div>
          <div class="legend"><span><i class="full"></i>${am ? '아침 리추얼' : '하루 마무리'} 한 날</span></div>
        </div>
      </section>
      <section>
        <h3>${m + 1}월의 기록 <span class="hint">날짜를 누르면 자세히 볼 수 있어요</span></h3>
        ${month.length ? `<ul class="log-list">${month.map((k) => `
          <li><button class="log-row glass" data-act="log-open" data-kind="${kind}" data-day="${k}">
            <span class="log-date"><b>${parseKey(k).getDate()}</b><small>${WD[parseKey(k).getDay()]}</small></span>
            <span class="log-body"><span class="log-time">${timeOf(doneOf(kind, k), k)}</span><span class="log-pre">${preview(k)}</span></span>
          </button></li>`).join('')}</ul>` : `<p class="empty">${m + 1}월에는 아직 마친 ${am ? '아침 리추얼' : '마무리'}이 없어요.</p>`}
      </section>
    </div>`;
  }


  const modal = $('#modal');
  const openModal = (html) => { $('.sheet-body', modal).innerHTML = html; modal.hidden = false; document.body.classList.add('lock'); };
  const closeModal = () => { modal.hidden = true; document.body.classList.remove('lock'); };
  modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('.sheet-close') || e.target.closest('a')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  // ---------- 계정 ----------
  const initial = (u) => esc((u.name || '?').trim().charAt(0).toUpperCase());
  const STATUS = { syncing: '동기화 중', saved: '저장됨', saving: '저장 중', offline: '오프라인: 연결되면 올라가요', error: '저장 실패: 잠시 후 다시 시도해요' };
  function acctHtml(place) {
    const a = account;
    if (!a.configured) return '';
    if (a.loading) return place === 'settings' ? '<p class="empty">로그인 상태를 확인하는 중이에요.</p>' : '';
    if (!a.user) {
      if (place === 'top') return '<button class="acct-btn" data-act="login">로그인</button>';
      return `<div class="acct-card"><p>로그인하면 폰, 컴퓨터, 어디서 열어도 같은 기록이 이어져요.</p>
        <button class="btn" data-act="login">로그인</button></div>`;
    }
    const st = STATUS[a.status] || '';
    if (place === 'top' || place === 'home') return `<span class="acct" title="${esc(a.user.name)}"><i>${initial(a.user)}</i><small>${st}</small></span>`;
    return `<div class="acct-card"><div class="acct"><i>${initial(a.user)}</i><span><b>${esc(a.user.name)}${a.user.role === 'admin' ? ' <em class="mark on">관리자</em>' : ''}</b><small>${st}</small></span></div>
      <p class="minor">이 아이디로 로그인한 모든 기기에 같은 기록이 보여요.${a.ephemeral ? ' 이 기기에서는 로그인 유지를 끈 상태라 브라우저를 닫으면 로그아웃돼요.' : ''}</p>
      <div class="row"><button class="btn ghost" data-act="password">비밀번호 바꾸기</button><button class="btn ghost" data-act="logout">로그아웃</button></div>
      <p class="minor">로그아웃하면 이 브라우저에 남은 기록은 지워져요. 기록은 계정에 그대로 있어요. 남의 컴퓨터에서는 다 쓰고 꼭 로그아웃하세요.</p></div>`;
  }
  const paintAccount = () => {
    $$('.acct-slot').forEach((el) => { el.innerHTML = acctHtml(el.dataset.place); });
    const ad = $('.admin-slot');
    if (ad) hooks.paintAdmin?.(ad);
  };
  const isEditing = () => { const a = document.activeElement; return !!a && app.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName); };
  let refreshWaiting = false;
  const refresh = () => {
    if (!isEditing()) return rerender();
    if (refreshWaiting) return;
    refreshWaiting = true;
    app.addEventListener('focusout', () => setTimeout(() => { refreshWaiting = false; refresh(); }, 200), { once: true });
  };
  window.kirokApp = {
    hooks,
    getState: () => S,
    setState: (next) => { S = Object.assign(defaults(), next); S.goal.year ??= 2027; S.events ??= {}; store.setItem(KEY, JSON.stringify(S)); },
    persistLocal: () => store.setItem(KEY, JSON.stringify(S)),
    // 남의 기기: 기록을 sessionStorage로 옮기고 localStorage에는 남기지 않는다
    useEphemeral: (on) => {
      if (on) { sessionStorage.setItem('kirok:ephemeral', '1'); store = sessionStorage; localStorage.removeItem(KEY); }
      else { sessionStorage.removeItem('kirok:ephemeral'); store = localStorage; }
      store.setItem(KEY, JSON.stringify(S));
    },
    isEphemeral: () => store === sessionStorage,
    openSheet: (html) => openModal(html),
    burst: (x, y, o) => fx.burst(x, y, o),
    closeSheet: () => closeModal(),
    refresh,
    setAccount: (a) => { account = { ...account, ...a }; paintAccount(); },
    getAccount: () => account,
    forgetLocal: () => {
      clearTimeout(saveTimer);
      S = defaults();
      for (const st of [localStorage, sessionStorage]) { st.removeItem(KEY); st.removeItem('kirok:uid'); }
      sessionStorage.removeItem('kirok:ephemeral');
      store = localStorage;
      store.setItem(KEY, '{}');
    },
  };

  // ---------- 움직임 ----------
  // 화면이 바뀔 때만 등장 효과(#app.enter), 체크·마무리 때 반짝이가 터진다. 움직임 줄이기 설정이면 모두 끈다.
  let lastEnter = '';
  const logCursor = { y: new Date().getFullYear(), m: new Date().getMonth() };
  const fx = (() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    let enterTimer = 0;
    function burst(x, y, { n = 10, spread = 46, size = 10 } = {}) {
      if (still.matches) return;
      for (let i = 0; i < n; i++) {
        const s = document.createElement('i');
        s.className = 'spark-fx';
        const a = (Math.PI * 2 * i) / n + Math.random() * 0.6;
        const d = spread * (0.6 + Math.random() * 0.7);
        const z = size * (0.5 + Math.random() * 0.9);
        s.style.left = x + 'px'; s.style.top = y + 'px'; s.style.width = s.style.height = z + 'px';
        if (Math.random() < 0.35) s.classList.add('ink');
        document.body.appendChild(s);
        const dx = Math.cos(a) * d, dy = Math.sin(a) * d, r = 90 + Math.random() * 180;
        s.animate([
          { transform: 'translate(-50%,-50%) scale(0) rotate(0deg)', opacity: 1 },
          { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${r / 2}deg)`, opacity: 1, offset: 0.55 },
          { transform: `translate(calc(-50% + ${dx * 1.25}px), calc(-50% + ${dy * 1.25 + 14}px)) scale(0) rotate(${r}deg)`, opacity: 0 },
        ], { duration: 750 + Math.random() * 450, easing: 'cubic-bezier(.15,.8,.3,1)' }).onfinish = () => s.remove();
      }
    }
    const center = (el) => { const b = el.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
    function countUp(el) {
      const to = +el.textContent;
      if (!to || still.matches) return;
      const t0 = performance.now();
      const tick = (t) => { const p = Math.min(1, (t - t0) / 1100); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(tick); };
      el.textContent = '0';
      requestAnimationFrame(tick);
    }
    return {
      burst,
      enter() {
        app.classList.remove('enter');
        void app.offsetWidth; // 다시 시작
        app.classList.add('enter');
        clearTimeout(enterTimer);
        enterTimer = setTimeout(() => app.classList.remove('enter'), 2200);
        const total = $('.trail-h p b');
        if (total) countUp(total);
        const cheer = sessionStorage.getItem('kirok:cheer');
        if (cheer && app.dataset.view === 'home') {
          sessionStorage.removeItem('kirok:cheer');
          const slot = $(`.slot.${cheer}`);
          if (slot) setTimeout(() => {
            slot.classList.add('cheer');
            const [x, y] = center(slot);
            burst(x, y, { n: 26, spread: 150, size: 16 });
            setTimeout(() => burst(x, y, { n: 14, spread: 90, size: 11 }), 180);
          }, 450);
        }
      },
      check(box) {
        if (!box) return;
        const [x, y] = center(box);
        burst(x, y, { n: 9, spread: 34, size: 8 });
        if (!still.matches) box.animate([{ transform: 'scale(.6)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 420, easing: 'cubic-bezier(.3,1.6,.5,1)' });
      },
    };
  })();
  // 버튼 누를 때 물결
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.btn, .slot, .acct-btn, .chip-btn, .mini-add');
    if (!b || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const r = b.getBoundingClientRect();
    const w = document.createElement('i');
    w.className = 'ripple';
    const z = Math.max(r.width, r.height) * 2.2;
    w.style.width = w.style.height = z + 'px';
    w.style.left = e.clientX - r.left + 'px'; w.style.top = e.clientY - r.top + 'px';
    b.appendChild(w);
    w.animate([{ transform: 'translate(-50%,-50%) scale(0)', opacity: 0.35 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }], { duration: 650, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => w.remove();
  });

  // ---------- 라우팅 ----------
  function route() {
    const [, name = '', arg] = location.hash.split('/');
    const tab = ['morning', 'evening', 'settings', 'amlog', 'pmlog'].includes(name) ? name : 'home';
    const k = arg && /^\d{4}-\d{2}-\d{2}$/.test(arg) && arg <= todayKey() ? arg : todayKey();
    const r = `${tab}/${k}`;
    if (r !== lastRoute) { page = 0; lastRoute = r; }
    const navTab = { morning: 'amlog', evening: 'pmlog' }[tab] || tab;
    $$('[data-tab]').forEach((a) => a.classList.toggle('on', a.dataset.tab === navTab));
    app.dataset.view = tab;
    app.dataset.day = k;
    app.innerHTML = tab === 'morning' ? viewMorning(k) : tab === 'evening' ? viewEvening(k) : tab === 'settings' ? viewSettings() : tab === 'amlog' ? viewLog('morning') : tab === 'pmlog' ? viewLog('evening') : viewHome();
    paintAccount();
    const ek = `${r}#${page}`;
    if (ek !== lastEnter) { lastEnter = ek; fx.enter(); }
  }
  const rerender = () => { const y = scrollY; route(); scrollTo(0, y); };
  window.addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

  // ---------- 입력 ----------
  app.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.bind && el.type !== 'checkbox') setPath(el.dataset.bind, el.value);
  });
  app.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.act === 'import') return importFile(el.files[0]);
    if (el.type !== 'checkbox' || !el.dataset.bind) return;
    setPath(el.dataset.bind, el.checked);
    if (el.checked) fx.check(el.nextElementSibling);
    if (/\.tasks\.\d+\.done$/.test(el.dataset.bind)) {
      const li = el.closest('.review-item');
      if (li) { li.classList.toggle('is-done', el.checked); const r = $('.reason', li); if (r) r.hidden = el.checked; }
      const ti = el.closest('.todo-item');
      if (ti) {
        ti.classList.toggle('is-done', el.checked);
        const all = $$('.todo-item'), n = all.filter((x) => x.classList.contains('is-done')).length;
        const c = $('.todo-count'); if (c) c.textContent = `${n}/${all.length}`;
        if (el.checked && n === all.length) { const r = (c || el).getBoundingClientRect(); fx.burst(r.left + r.width / 2, r.top + r.height / 2, { n: 22, spread: 110, size: 13 }); }
      }
    }
    if (/\.study\.done$/.test(el.dataset.bind)) {
      $('.study-dots i.today')?.classList.toggle('on', el.checked);
      let n = 0;
      for (let k = el.checked ? todayKey() : addDays(todayKey(), -1); peek(k)?.study?.done; k = addDays(k, -1)) n++;
      const st = $('.study-streak'); if (st) st.textContent = n ? `${n}일 연속` : '';
    }
    if (/\.medDone$/.test(el.dataset.bind) && el.checked) {
      const m = day(el.dataset.bind.split('.')[1]).morning;
      if (!m.medMin) m.medMin = Math.max(1, Math.round((med.total - med.left) / 60));
      save();
    }
  });

  app.addEventListener('submit', (e) => {
    const f = e.target;
    if (f.dataset.act === 'ev-add') {
      e.preventDefault();
      const text = String(new FormData(f).get('text')).trim();
      if (!text) return;
      (S.events[f.dataset.day] ??= []).push({ id: uid(), text });
      save();
      rerender();
      $('.ev-form input')?.focus({ preventScroll: true });
      return;
    }
  });

  modal.addEventListener('submit', (e) => {
    const f = e.target;
    if (f.dataset.act !== 'dday-add') return;
    e.preventDefault();
    const fd = new FormData(f);
    const title = String(fd.get('title')).trim(), date = String(fd.get('date'));
    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    S.ddays.push({ id: uid(), title, date });
    save();
    closeModal();
    rerender();
  });

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || b.tagName === 'FORM' || b.tagName === 'INPUT') return;
    const act = b.dataset.act;
    const k = b.dataset.day || app.dataset.day;
    const i = +b.dataset.i;
    const tasks = () => day(k).morning.tasks;
    const handlers = {
      'dday-new': () => { openModal(ddayForm()); $('.dday-form input', modal)?.focus(); return 'skip'; },
      'dday-del': () => { S.ddays = S.ddays.filter((d) => d.id !== b.dataset.id); },
      'praise-add': () => { day(k).praises.push(''); return 'focus-praise'; },
      'thanks-add': () => { (day(k).evening.thanks ??= []).push(''); return 'focus-praise'; },
      'thanks-del': () => { day(k).evening.thanks.splice(i, 1); },
      'praise-del': () => { day(k).praises.splice(i, 1); },
      'cheer-add': () => { day(k).morning.cheers.push({ name: '', why: '' }); return 'focus-cheer'; },
      'cheer-del': () => { day(k).morning.cheers.splice(i, 1); },
      'cal-prev': () => { calSlide = 'prev'; if (--calCursor.m < 0) { calCursor.m = 11; calCursor.y--; } },
      'cal-next': () => { calSlide = 'next'; if (++calCursor.m > 11) { calCursor.m = 0; calCursor.y++; } },
      'cal-pick': () => { selDay = k; },
      'ev-del': () => { S.events[k].splice(i, 1); if (!S.events[k].length) delete S.events[k]; },
      'open-day': () => { openModal(dayDetail(k)); return 'skip'; },
      'log-open': () => { openModal(logDetail(b.dataset.kind, k)); return 'skip'; },
      'log-prev': () => { calSlide = 'prev'; if (--logCursor.m < 0) { logCursor.m = 11; logCursor.y--; } },
      'log-next': () => { calSlide = 'next'; if (++logCursor.m > 11) { logCursor.m = 0; logCursor.y++; } },
      'task-add': () => { tasks().push({ id: uid(), text: '', steps: [], done: false, good: '', bad: '', reason: '' }); return 'focus-task'; },
      'task-del': () => { tasks().splice(i, 1); },
      'food-add': () => { S.foods.push({ id: uid(), name: '' }); return 'focus-food'; },
      'food-del': () => { S.foods.splice(i, 1); },
      prev: () => { page = Math.max(0, page - 1); return 'top'; },
      next: () => { page++; return 'top'; },
      goto: () => { page = +b.dataset.p; return 'top'; },
      finish: () => finish(k),
      'med-set': () => { stopMed(); med.total = med.left = +b.dataset.min * 60; },
      'med-toggle': () => { med.running ? stopMed() : startMed(k); },
      'med-reset': () => { stopMed(); med.left = med.total; },
      export: () => { exportFile(); return 'skip'; },
      login: () => { hooks.login?.(); return 'skip'; },
      logout: () => { hooks.logout?.(); return 'skip'; },
      password: () => { hooks.password?.(); return 'skip'; },
    };
    const h = handlers[act];
    if (!h) return;
    e.preventDefault();
    const res = h();
    if (res === 'skip') return;
    save();
    if (res === 'top') { route(); scrollTo(0, 0); return; }
    rerender();
    if (res === 'focus-praise') $$('.praise input').at(-1)?.focus();
    if (res === 'focus-cheer') $$('.cheer-head input').at(-1)?.focus();
    if (res === 'focus-task') $$('.task-row input').at(-1)?.focus();
    if (res === 'focus-food') $$('.food-edit input').at(-1)?.focus();
  });

  function finish(k) {
    const d = day(k);
    if (app.dataset.view === 'evening') {
      if (!d.praises.some(hasText)) {
        const err = $('#finish-err'); if (err) err.hidden = false;
        $('.praise input')?.focus();
        return 'skip';
      }
      d.evening.doneAt ||= new Date().toISOString();
    } else {
      if (!d.morning.cheers.some((c) => hasText(c.name) && hasText(c.why))) {
        const err = $('#finish-err'); if (err) err.hidden = false;
        return 'skip';
      }
      d.morning.doneAt ||= new Date().toISOString();
      stopMed();
    }
    save();
    sessionStorage.setItem('kirok:cheer', app.dataset.view === 'evening' ? 'pm' : 'am');
    location.hash = '#/';
    return 'skip';
  }

  // ---------- 명상 타이머 ----------
  function startMed(k) {
    if (med.left <= 0) med.left = med.total;
    med.running = true;
    med.timer = setInterval(() => {
      med.left--;
      const face = $('#timer-face');
      if (face) face.textContent = `${pad(Math.floor(med.left / 60))}:${pad(med.left % 60)}`;
      if (med.left <= 0) {
        stopMed();
        const m = day(k).morning;
        m.medDone = true;
        m.medMin = med.total / 60;
        save();
        try { navigator.vibrate?.(200); } catch {}
        if (app.dataset.view === 'morning') rerender();
      }
    }, 1000);
  }
  function stopMed() { clearInterval(med.timer); med.running = false; }

  // ---------- 백업 ----------
  function exportFile() {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `kirok-backup-${todayKey()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function importFile(file) {
    if (!file) return;
    file.text().then((txt) => {
      const data = JSON.parse(txt);
      if (!data || typeof data.days !== 'object' || Array.isArray(data.days)) throw new Error('기록 파일 형식이 아니에요');
      if (Object.keys(data.days).some((k) => !/^\d{4}-\d{2}-\d{2}$/.test(k))) throw new Error('날짜 형식이 맞지 않는 기록이 있어요');
      if (!confirm('지금 기록을 백업 파일 내용으로 바꿀까요?')) return;
      S = Object.assign(defaults(), data);
      store.setItem(KEY, JSON.stringify(S));
      hooks.afterSave?.();
      rerender();
      alert('불러왔어요.');
    }).catch((err) => alert('불러오지 못했어요: ' + err.message));
  }

  route();
})();
