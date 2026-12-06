/* 기록 — 아침·저녁 리추얼 일기. 데이터는 이 브라우저의 localStorage에 저장됩니다. */
(() => {
  'use strict';

  const KEY = 'kirok:v1';
  const THEMES = [
    { id: 'glass', name: '글래스' },
    { id: 'ios', name: '아이폰' },
    { id: 'vintage', name: '빈티지' },
    { id: 'nextgen', name: '차세대' },
    { id: 'princess', name: '프린세스' },
  ];
  const THEME_COLOR = { glass: '#f7dfe5', ios: '#f6f1f2', vintage: '#efe4da', nextgen: '#140e11', princess: '#fff6f3' };

  // ---------- 상태 ----------
  const uid = () => Math.random().toString(36).slice(2, 9);
  const defaults = () => ({
    theme: 'glass',
    goal: { year: new Date().getFullYear(), title: '', detail: '' },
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
  try { S = Object.assign(defaults(), JSON.parse(localStorage.getItem(KEY) || '{}')); }
  catch { S = defaults(); }

  let saveTimer;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(S)), 150);
  };

  // ---------- 날짜 ----------
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const todayKey = () => keyOf(new Date());
  const addDays = (k, n) => { const d = parseKey(k); d.setDate(d.getDate() + n); return keyOf(d); };
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const fmtLong = (k) => { const d = parseKey(k); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${WD[d.getDay()]}요일`; };
  const diffDays = (a, b) => Math.round((parseKey(a) - parseKey(b)) / 86400000);

  const blankDay = () => ({
    morning: { medMin: 0, medDone: false, memory: '', why: '', tasks: [], foods: {}, reminded: false, doneAt: null },
    evening: { good: '', bad: '', tomorrow: '', doneAt: null },
    praises: [''],
  });
  const day = (k) => {
    if (!S.days[k]) S.days[k] = blankDay();
    const d = S.days[k];
    // 예전 데이터 호환
    const b = blankDay();
    d.morning = Object.assign(b.morning, d.morning);
    d.evening = Object.assign(b.evening, d.evening);
    if (!Array.isArray(d.praises) || !d.praises.length) d.praises = [''];
    return d;
  };
  const peek = (k) => S.days[k];
  const hasText = (s) => typeof s === 'string' && s.trim().length > 0;
  const status = (k) => {
    const d = peek(k);
    if (!d) return { m: false, e: false, any: false };
    const m = !!d.morning?.doneAt;
    const e = !!d.evening?.doneAt;
    const any = m || e || hasText(d.morning?.memory) || hasText(d.evening?.good) || (d.praises || []).some(hasText);
    return { m, e, any };
  };

  // ---------- 유틸 ----------
  const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nl = (s) => esc(s).replace(/\n/g, '<br>');
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
  const app = $('#app');

  // 경로 문자열(예: "days.2026-12-06.morning.memory")로 값 읽기/쓰기
  const getPath = (p) => p.split('.').reduce((o, k) => (o == null ? o : o[k]), S);
  const setPath = (p, v) => {
    const ks = p.split('.');
    const last = ks.pop();
    const o = ks.reduce((o, k) => (o[k] ??= {}), S);
    o[last] = v;
    save();
  };

  const field = (path, label, { rows = 3, ph = '', hint = '' } = {}) => `
    <label class="field">
      <span class="field-label">${label}</span>
      ${hint ? `<span class="field-hint">${hint}</span>` : ''}
      <textarea data-bind="${path}" rows="${rows}" placeholder="${esc(ph)}">${esc(getPath(path) || '')}</textarea>
    </label>`;

  const check = (path, label, extraClass = '') => `
    <label class="check ${extraClass}">
      <input type="checkbox" data-bind="${path}" ${getPath(path) ? 'checked' : ''} />
      <span class="box" aria-hidden="true"></span>
      <span class="check-text">${label}</span>
    </label>`;

  // ---------- 테마 ----------
  const applyTheme = () => {
    document.documentElement.dataset.theme = S.theme;
    $('meta[name="theme-color"]').content = THEME_COLOR[S.theme] || '#f7dfe5';
    $('.theme-switch').innerHTML = THEMES.map(
      (t) => `<button role="radio" aria-checked="${t.id === S.theme}" data-theme-id="${t.id}">${t.name}</button>`
    ).join('');
  };
  $('.theme-switch').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-id]');
    if (!b) return;
    S.theme = b.dataset.themeId;
    save();
    applyTheme();
  });

  // ---------- 화면: 홈 ----------
  let calCursor = (() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; })();

  function viewHome() {
    const t = todayKey();
    const st = status(t);
    const hour = new Date().getHours();
    const isMorning = hour < 15;
    const yesterday = peek(addDays(t, -1));
    const note = yesterday?.evening?.tomorrow;

    const cta = isMorning
      ? { href: '#/morning', label: st.m ? '아침 기록 다시 보기' : '아침 기록 시작', sub: '명상 · 즐거운 기억 · 오늘의 일' }
      : { href: '#/evening', label: st.e ? '저녁 기록 다시 보기' : '저녁 기록 시작', sub: '좋았던 것 · 버릴 것 · 돌아보기' };

    return `
    <section class="hero">
      <p class="eyebrow">${fmtLong(t)}</p>
      <h1 class="display">${isMorning ? '좋은 아침이에요.' : '오늘도 수고했어요.'}</h1>
      <div class="pills">
        <span class="pill ${st.m ? 'on' : ''}">아침 ${st.m ? '완료' : '전'}</span>
        <span class="pill ${st.e ? 'on' : ''}">저녁 ${st.e ? '완료' : '전'}</span>
      </div>
      <a class="cta" href="${cta.href}"><strong>${cta.label}</strong><span>${cta.sub}</span></a>
      ${note ? `<div class="note card"><span class="eyebrow">어젯밤의 내가 남긴 말</span><p>${nl(note)}</p></div>` : ''}
    </section>

    ${goalCard()}
    ${ddayCard()}
    ${praiseCard(t, '오늘의 칭찬')}
    ${calendarCard()}
    ${yearCard()}
    `;
  }

  function goalCard() {
    const g = S.goal;
    const y = new Date().getFullYear();
    const start = keyOf(new Date(y, 0, 1));
    const end = keyOf(new Date(y, 11, 31));
    const passed = diffDays(todayKey(), start) + 1;
    const total = diffDays(end, start) + 1;
    const pct = Math.round((passed / total) * 100);
    return `
    <section class="card goal">
      <div class="card-head">
        <h2>${y}년의 목표</h2>
        <span class="mono muted">${pct}% 지나는 중</span>
      </div>
      <textarea class="goal-title" data-bind="goal.title" rows="2" placeholder="올해 꼭 이루고 싶은 한 가지">${esc(g.title)}</textarea>
      <textarea class="goal-detail" data-bind="goal.detail" rows="2" placeholder="왜 이루고 싶은지, 어떤 모습이면 이룬 건지">${esc(g.detail)}</textarea>
      <div class="bar"><span style="width:${pct}%"></span></div>
    </section>`;
  }

  function ddayLabel(date) {
    const n = diffDays(date, todayKey());
    if (n === 0) return 'D-DAY';
    return n > 0 ? `D-${n}` : `D+${-n}`;
  }

  function ddayCard() {
    const list = [...S.ddays].sort((a, b) => a.date.localeCompare(b.date));
    return `
    <section class="card">
      <div class="card-head"><h2>디데이</h2></div>
      <ul class="dday-list">
        ${list.length ? list.map((d) => `
          <li>
            <span class="dday-num mono ${diffDays(d.date, todayKey()) === 0 ? 'today' : ''}">${ddayLabel(d.date)}</span>
            <span class="dday-title">${esc(d.title)}<small>${d.date.replace(/-/g, '.')}</small></span>
            <button class="ghost sm" data-act="dday-del" data-id="${d.id}" aria-label="삭제">삭제</button>
          </li>`).join('') : '<li class="empty">아직 박아둔 날이 없어요.</li>'}
      </ul>
      <form class="dday-form" data-act="dday-add">
        <input name="title" placeholder="무슨 날인가요" required maxlength="40" />
        <input name="date" type="date" required />
        <button class="primary sm" type="submit">추가</button>
      </form>
    </section>`;
  }

  function praiseCard(k, title) {
    const d = day(k);
    return `
    <section class="card praise">
      <div class="card-head">
        <h2>${title}</h2>
        <span class="muted small">하루 최소 하나</span>
      </div>
      <ol class="praise-list">
        ${d.praises.map((p, i) => `
          <li>
            <span class="praise-no mono">${pad(i + 1)}</span>
            <input data-bind="days.${k}.praises.${i}" value="${esc(p)}" placeholder="${i === 0 ? '오늘 나를 칭찬한다면?' : '하나 더'}" />
            ${d.praises.length > 1 ? `<button class="ghost sm" data-act="praise-del" data-day="${k}" data-i="${i}" aria-label="삭제">×</button>` : ''}
          </li>`).join('')}
      </ol>
      <button class="add" data-act="praise-add" data-day="${k}">+ 칭찬 더 하기</button>
    </section>`;
  }

  function calendarCard() {
    const { y, m } = calCursor;
    const first = new Date(y, m, 1);
    const daysIn = new Date(y, m + 1, 0).getDate();
    const t = todayKey();
    let cells = '';
    for (let i = 0; i < first.getDay(); i++) cells += '<span class="cal-cell blank"></span>';
    let filled = 0;
    for (let d = 1; d <= daysIn; d++) {
      const k = keyOf(new Date(y, m, d));
      const st = status(k);
      const cls = st.m && st.e ? 'full' : st.m ? 'am' : st.e ? 'pm' : st.any ? 'some' : '';
      if (st.any) filled++;
      cells += `<button class="cal-cell ${cls} ${k === t ? 'is-today' : ''} ${k > t ? 'future' : ''}" data-act="open-day" data-day="${k}">
        <span>${d}</span></button>`;
    }
    return `
    <section class="card cal">
      <div class="card-head">
        <button class="ghost sm" data-act="cal-prev" aria-label="이전 달">‹</button>
        <h2>${y}년 ${m + 1}월</h2>
        <button class="ghost sm" data-act="cal-next" aria-label="다음 달">›</button>
      </div>
      <div class="cal-grid">
        ${WD.map((w) => `<span class="cal-wd">${w}</span>`).join('')}
        ${cells}
      </div>
      <div class="cal-legend small muted">
        <span><i class="lg am"></i>아침</span><span><i class="lg pm"></i>저녁</span><span><i class="lg full"></i>둘 다</span>
        <span class="mono">${filled}/${daysIn}일 채움</span>
      </div>
    </section>`;
  }

  function yearCard() {
    const y = new Date().getFullYear();
    const t = todayKey();
    let dots = '';
    let count = 0;
    const d = new Date(y, 0, 1);
    while (d.getFullYear() === y) {
      const k = keyOf(d);
      const st = status(k);
      if (st.any) count++;
      const cls = st.m && st.e ? 'full' : st.any ? 'half' : '';
      dots += `<i class="${cls} ${k === t ? 'is-today' : ''} ${k > t ? 'future' : ''}" title="${k}"></i>`;
      d.setDate(d.getDate() + 1);
    }
    return `
    <section class="card year">
      <div class="card-head"><h2>${y}년 채움</h2><span class="mono">${count}일</span></div>
      <div class="dots">${dots}</div>
    </section>`;
  }

  // ---------- 화면: 아침 ----------
  let page = 0;
  let lastRoute = '';
  let med = { total: 300, left: 300, running: false, timer: null };

  const pager = (n, total, finishLabel) => `
    <div class="pager">
      <button class="ghost" data-act="prev" ${n === 0 ? 'disabled' : ''}>이전</button>
      <span class="steps">${Array.from({ length: total }, (_, i) => `<i class="${i === n ? 'on' : i < n ? 'done' : ''}"></i>`).join('')}</span>
      ${n < total - 1 ? '<button class="primary" data-act="next">다음</button>' : `<button class="primary" data-act="finish">${finishLabel}</button>`}
    </div>`;

  const dateBar = (k, kind) => `
    <div class="datebar">
      <a class="ghost sm" href="#/${kind}/${addDays(k, -1)}">‹</a>
      <div><p class="eyebrow">${kind === 'morning' ? '아침 기록' : '저녁 기록'}</p><h1 class="display sm">${fmtLong(k)}</h1></div>
      ${k < todayKey() ? `<a class="ghost sm" href="#/${kind}/${addDays(k, 1)}">›</a>` : '<span class="ghost sm hidden">›</span>'}
    </div>`;

  function taskEditor(k) {
    const d = day(k).morning;
    return `
      <ul class="tasks">
        ${d.tasks.map((t, i) => `
          <li class="task">
            <div class="task-row">
              <span class="task-no mono">${i + 1}</span>
              <input data-bind="days.${k}.morning.tasks.${i}.text" value="${esc(t.text)}" placeholder="오늘 해야 되는 일" />
              <button class="ghost sm" data-act="task-del" data-day="${k}" data-i="${i}" aria-label="삭제">×</button>
            </div>
            <div class="steps-edit">
              <span class="field-hint">이 일을 하기 위해 할 일</span>
              ${t.steps.map((s, j) => `
                <div class="step-row">
                  <span class="dash">—</span>
                  <input data-bind="days.${k}.morning.tasks.${i}.steps.${j}.text" value="${esc(s.text)}" placeholder="예: 9시까지 노트북 켜기" />
                  <button class="ghost sm" data-act="step-del" data-day="${k}" data-i="${i}" data-j="${j}" aria-label="삭제">×</button>
                </div>`).join('')}
              <button class="add sm" data-act="step-add" data-day="${k}" data-i="${i}">+ 준비할 일</button>
            </div>
          </li>`).join('')}
      </ul>
      <button class="add" data-act="task-add" data-day="${k}">+ 해야 되는 일 추가</button>`;
  }

  function foodChecks(k) {
    if (!S.foods.length) return '<p class="muted small">설정에서 챙겨 먹을 항목을 추가해 주세요.</p>';
    return `<div class="food-grid">${S.foods.map((f) => check(`days.${k}.morning.foods.${f.id}`, esc(f.name), 'chip')).join('')}</div>`;
  }

  function viewMorning(k) {
    const d = day(k).morning;
    const prev = peek(addDays(k, -1));
    let body = '';
    if (page === 0) {
      const mm = Math.floor(med.left / 60), ss = med.left % 60;
      body = `
        <section class="card">
          <div class="card-head"><h2>1. 명상</h2>${d.medDone ? `<span class="pill on">${d.medMin}분 완료</span>` : ''}</div>
          <div class="timer">
            <div class="timer-face mono" id="timer-face">${pad(mm)}:${pad(ss)}</div>
            <div class="timer-presets">
              ${[3, 5, 10, 15].map((n) => `<button class="ghost sm ${med.total === n * 60 ? 'on' : ''}" data-act="med-set" data-min="${n}">${n}분</button>`).join('')}
            </div>
            <div class="timer-actions">
              <button class="primary" data-act="med-toggle">${med.running ? '잠시 멈춤' : med.left < med.total ? '이어서' : '시작'}</button>
              <button class="ghost" data-act="med-reset">처음으로</button>
            </div>
          </div>
          ${check(`days.${k}.morning.medDone`, '명상 했어요')}
        </section>
        <section class="card">
          ${field(`days.${k}.morning.memory`, '2. 즐거운 기억', { rows: 4, ph: '떠올리면 웃음이 나는 장면 하나' })}
          ${field(`days.${k}.morning.why`, '3. 그 기억이 좋은 이유', { rows: 3, ph: '왜 그 순간이 좋았을까' })}
        </section>`;
    } else if (page === 1) {
      body = `
        <section class="card">
          <div class="card-head"><h2>4·5. 오늘 해야 되는 일</h2></div>
          ${taskEditor(k)}
        </section>
        <section class="card">
          <div class="card-head"><h2>6. 오늘 챙겨 먹을 것</h2><a class="small link" href="#/settings">항목 편집</a></div>
          ${foodChecks(k)}
        </section>`;
    } else {
      const pe = prev?.evening;
      const undone = (prev?.morning?.tasks || []).filter((t) => hasText(t.text) && !t.done);
      body = `
        <section class="card remind">
          <div class="card-head"><h2>7. 어제의 마무리</h2><span class="muted small">${fmtLong(addDays(k, -1))}</span></div>
          ${pe && (hasText(pe.tomorrow) || hasText(pe.good) || hasText(pe.bad)) ? `
            ${hasText(pe.tomorrow) ? `<blockquote class="quote">${nl(pe.tomorrow)}</blockquote>` : ''}
            ${hasText(pe.good) ? `<div class="read"><span class="field-label">좋았던 것</span><p>${nl(pe.good)}</p></div>` : ''}
            ${hasText(pe.bad) ? `<div class="read"><span class="field-label">버리기로 한 것</span><p>${nl(pe.bad)}</p></div>` : ''}
            ${undone.length ? `<div class="read"><span class="field-label">어제 못 한 일</span><ul class="plain">${undone.map((t) => `<li>${esc(t.text)}${hasText(t.reason) ? ` <span class="muted">— ${esc(t.reason)}</span>` : ''}</li>`).join('')}</ul></div>` : ''}
          ` : '<p class="muted">어제 저녁 기록이 없어요. 오늘 저녁엔 내일의 나에게 한마디 남겨볼까요?</p>'}
          ${check(`days.${k}.morning.reminded`, '다시 읽고 마음에 새겼어요')}
        </section>`;
    }
    return `${dateBar(k, 'morning')}${body}${pager(page, 3, '아침 마무리')}`;
  }

  // ---------- 화면: 저녁 ----------
  function viewEvening(k) {
    const dd = day(k);
    const d = dd.evening;
    let body = '';
    if (page === 0) {
      body = `
        <section class="card">
          ${field(`days.${k}.evening.good`, '1. 오늘 좋았던 것', { rows: 4, ph: '작아도 괜찮아요' })}
          ${field(`days.${k}.evening.bad`, '2. 오늘 싫었던 것 — 버릴 것', { rows: 4, ph: '적고 나면 여기 두고 가요' })}
        </section>`;
    } else if (page === 1) {
      const tasks = dd.morning.tasks.filter((t) => hasText(t.text));
      const foodsDone = S.foods.filter((f) => dd.morning.foods[f.id]).length;
      body = `
        <section class="card">
          <div class="card-head"><h2>3. 아침에 정한 일, 했나요?</h2></div>
          ${tasks.length ? `<ul class="review">${dd.morning.tasks.map((t, i) => !hasText(t.text) ? '' : `
            <li class="review-item ${t.done ? 'is-done' : ''}">
              ${check(`days.${k}.morning.tasks.${i}.done`, esc(t.text), 'big')}
              ${t.steps.filter((s) => hasText(s.text)).length ? `<div class="substeps">${t.steps.map((s, j) => hasText(s.text) ? check(`days.${k}.morning.tasks.${i}.steps.${j}.done`, esc(s.text), 'sub') : '').join('')}</div>` : ''}
              <div class="review-fields">
                ${field(`days.${k}.morning.tasks.${i}.good`, '4. 하고 느낀 좋은 점', { rows: 2 })}
                ${field(`days.${k}.morning.tasks.${i}.bad`, '하고 느낀 싫은 점', { rows: 2 })}
                <div class="reason" ${t.done ? 'hidden' : ''}>${field(`days.${k}.morning.tasks.${i}.reason`, '5. 못 했다면, 그 이유', { rows: 2 })}</div>
              </div>
            </li>`).join('')}</ul>` : `<p class="muted">아침에 적어둔 일이 없어요. <a class="link" href="#/morning/${k}">아침 기록으로</a></p>`}
        </section>
        <section class="card">
          <div class="card-head"><h2>챙겨 먹은 것</h2><span class="mono muted">${foodsDone}/${S.foods.length}</span></div>
          ${foodChecks(k)}
        </section>`;
    } else {
      body = `
        <section class="card">
          ${field(`days.${k}.evening.tomorrow`, '6. 내일 아침의 나에게', { rows: 5, ph: '내일 아침에 꼭 다시 봤으면 하는 말' })}
        </section>
        ${praiseCard(k, '오늘의 칭찬')}
        <p class="err small" id="finish-err" hidden>칭찬을 하나 이상 적어야 마무리할 수 있어요.</p>`;
    }
    return `${dateBar(k, 'evening')}${body}${pager(page, 3, '하루 마무리')}`;
  }

  // ---------- 화면: 설정 ----------
  function viewSettings() {
    return `
      <div class="datebar"><div><p class="eyebrow">설정</p><h1 class="display sm">나에게 맞추기</h1></div></div>
      <section class="card">
        <div class="card-head"><h2>매일 챙겨 먹을 것</h2></div>
        <ul class="food-edit">
          ${S.foods.map((f, i) => `<li><input data-bind="foods.${i}.name" value="${esc(f.name)}" /><button class="ghost sm" data-act="food-del" data-i="${i}">×</button></li>`).join('')}
        </ul>
        <button class="add" data-act="food-add">+ 항목 추가</button>
      </section>
      <section class="card">
        <div class="card-head"><h2>디자인</h2></div>
        <div class="theme-list">
          ${THEMES.map((t) => `<button class="theme-opt ${S.theme === t.id ? 'on' : ''}" data-theme-id="${t.id}" data-act="theme"><span class="sw sw-${t.id}"></span>${t.name}</button>`).join('')}
        </div>
      </section>
      <section class="card">
        <div class="card-head"><h2>백업</h2></div>
        <p class="muted small">기록은 지금 쓰는 이 브라우저에만 저장돼요. 기기를 바꾸거나 방문 기록을 지우기 전에 꼭 내려받아 두세요.</p>
        <div class="row">
          <button class="primary sm" data-act="export">백업 파일 내려받기</button>
          <label class="ghost sm file-btn">불러오기<input type="file" accept="application/json" data-act="import" hidden /></label>
        </div>
      </section>`;
  }

  // ---------- 날짜 상세(달력 클릭) ----------
  function dayDetail(k) {
    const d = peek(k);
    const actions = `<div class="row">
        <a class="primary sm" href="#/morning/${k}">아침 기록 ${d?.morning?.doneAt ? '고치기' : '쓰기'}</a>
        <a class="ghost sm" href="#/evening/${k}">저녁 기록 ${d?.evening?.doneAt ? '고치기' : '쓰기'}</a>
      </div>`;
    if (!d) return `<p class="eyebrow">${fmtLong(k)}</p><p class="muted">이 날은 비어 있어요.</p>${k <= todayKey() ? actions : ''}`;
    const m = d.morning, e = d.evening;
    const blk = (label, v) => hasText(v) ? `<div class="read"><span class="field-label">${label}</span><p>${nl(v)}</p></div>` : '';
    const tasks = m.tasks.filter((t) => hasText(t.text));
    const foods = S.foods.filter((f) => m.foods?.[f.id]).map((f) => f.name);
    const praises = (d.praises || []).filter(hasText);
    return `
      <p class="eyebrow">${k.replace(/-/g, '.')}</p>
      <h2 class="display sm">${fmtLong(k)}</h2>
      <h3 class="sec">아침</h3>
      ${m.medDone ? `<p class="small">명상 ${m.medMin ? m.medMin + '분' : ''} 완료</p>` : ''}
      ${blk('즐거운 기억', m.memory)}${blk('그 기억이 좋은 이유', m.why)}
      ${tasks.length ? `<div class="read"><span class="field-label">해야 되는 일</span><ul class="plain">${tasks.map((t) => `
        <li><span class="mark ${t.done ? 'on' : ''}">${t.done ? '완료' : '미완'}</span> ${esc(t.text)}
        ${t.steps.filter((s) => hasText(s.text)).length ? `<ul class="plain sub">${t.steps.filter((s) => hasText(s.text)).map((s) => `<li>${s.done ? '✓' : '·'} ${esc(s.text)}</li>`).join('')}</ul>` : ''}
        ${hasText(t.good) ? `<p class="small">좋은 점 — ${esc(t.good)}</p>` : ''}
        ${hasText(t.bad) ? `<p class="small">싫은 점 — ${esc(t.bad)}</p>` : ''}
        ${hasText(t.reason) && !t.done ? `<p class="small muted">못 한 이유 — ${esc(t.reason)}</p>` : ''}
        </li>`).join('')}</ul></div>` : ''}
      ${foods.length ? `<div class="read"><span class="field-label">챙겨 먹은 것</span><p>${foods.map(esc).join(' · ')}</p></div>` : ''}
      <h3 class="sec">저녁</h3>
      ${blk('좋았던 것', e.good)}${blk('버릴 것', e.bad)}${blk('내일 아침의 나에게', e.tomorrow)}
      ${praises.length ? `<div class="read"><span class="field-label">칭찬</span><ol class="plain">${praises.map((p) => `<li>${esc(p)}</li>`).join('')}</ol></div>` : ''}
      ${actions}`;
  }

  const modal = $('#modal');
  const openModal = (html) => { $('.modal-body', modal).innerHTML = html; modal.hidden = false; document.body.classList.add('lock'); };
  const closeModal = () => { modal.hidden = true; document.body.classList.remove('lock'); };
  modal.addEventListener('click', (e) => { if (e.target === modal || e.target.closest('.modal-close') || e.target.closest('a')) closeModal(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  // ---------- 라우팅 ----------
  function route() {
    const [, name = '', arg] = location.hash.split('/');
    const tab = name || 'home';
    const k = arg && /^\d{4}-\d{2}-\d{2}$/.test(arg) ? arg : todayKey();
    const r = `${tab}/${k}`;
    if (r !== lastRoute) { page = 0; lastRoute = r; }
    $$('.tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
    if (tab === 'morning') app.innerHTML = viewMorning(k);
    else if (tab === 'evening') app.innerHTML = viewEvening(k);
    else if (tab === 'settings') app.innerHTML = viewSettings();
    else app.innerHTML = viewHome();
    app.dataset.view = tab;
    app.dataset.day = k;
  }
  const rerender = (keepScroll = true) => { const y = scrollY; route(); if (keepScroll) scrollTo(0, y); };
  window.addEventListener('hashchange', () => { route(); scrollTo(0, 0); });

  // ---------- 입력 ----------
  app.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset.bind) return;
    if (el.type === 'checkbox') return;
    setPath(el.dataset.bind, el.value);
  });
  app.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.act === 'import') return importFile(el.files[0]);
    if (el.type !== 'checkbox' || !el.dataset.bind) return;
    setPath(el.dataset.bind, el.checked);
    // 할 일 완료 여부가 바뀌면 '못 한 이유' 칸 표시 전환
    if (/\.tasks\.\d+\.done$/.test(el.dataset.bind)) {
      const li = el.closest('.review-item');
      li.classList.toggle('is-done', el.checked);
      const r = $('.reason', li); if (r) r.hidden = el.checked;
    }
    if (/\.medDone$/.test(el.dataset.bind) && el.checked) {
      const k = el.dataset.bind.split('.')[1];
      const m = day(k).morning;
      if (!m.medMin) m.medMin = Math.max(1, Math.round((med.total - med.left) / 60)) || med.total / 60;
      save();
    }
  });

  app.addEventListener('submit', (e) => {
    const f = e.target;
    if (f.dataset.act !== 'dday-add') return;
    e.preventDefault();
    const fd = new FormData(f);
    S.ddays.push({ id: uid(), title: fd.get('title').trim(), date: fd.get('date') });
    save();
    rerender();
  });

  app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const k = b.dataset.day || app.dataset.day;
    const i = +b.dataset.i;
    const tasks = () => day(k).morning.tasks;
    const handlers = {
      'dday-del': () => { S.ddays = S.ddays.filter((d) => d.id !== b.dataset.id); },
      'praise-add': () => { day(k).praises.push(''); return 'focus-praise'; },
      'praise-del': () => { day(k).praises.splice(i, 1); },
      'cal-prev': () => { calCursor.m--; if (calCursor.m < 0) { calCursor.m = 11; calCursor.y--; } },
      'cal-next': () => { calCursor.m++; if (calCursor.m > 11) { calCursor.m = 0; calCursor.y++; } },
      'open-day': () => { openModal(dayDetail(k)); return 'skip'; },
      'task-add': () => { tasks().push({ id: uid(), text: '', steps: [{ text: '', done: false }], done: false, good: '', bad: '', reason: '' }); return 'focus-task'; },
      'task-del': () => { tasks().splice(i, 1); },
      'step-add': () => { tasks()[i].steps.push({ text: '', done: false }); },
      'step-del': () => { tasks()[i].steps.splice(+b.dataset.j, 1); },
      'food-add': () => { S.foods.push({ id: uid(), name: '' }); return 'focus-food'; },
      'food-del': () => { S.foods.splice(i, 1); },
      theme: () => { S.theme = b.dataset.themeId; applyTheme(); },
      prev: () => { page = Math.max(0, page - 1); return 'top'; },
      next: () => { page++; return 'top'; },
      finish: () => finish(k),
      'med-set': () => { stopMed(); med.total = med.left = +b.dataset.min * 60; },
      'med-toggle': () => { med.running ? stopMed() : startMed(k); },
      'med-reset': () => { stopMed(); med.left = med.total; },
      export: () => { exportFile(); return 'skip'; },
    };
    const h = handlers[act];
    if (!h) return;
    e.preventDefault();
    const res = h();
    if (res === 'skip') return;
    save();
    if (res === 'top') { rerender(false); scrollTo(0, 0); return; }
    rerender();
    if (res === 'focus-praise') $$('.praise-list input').at(-1)?.focus();
    if (res === 'focus-task') $$('.tasks .task-row input').at(-1)?.focus();
    if (res === 'focus-food') $$('.food-edit input').at(-1)?.focus();
  });

  function finish(k) {
    const view = app.dataset.view;
    const d = day(k);
    if (view === 'evening') {
      if (!d.praises.some(hasText)) {
        const err = $('#finish-err'); if (err) err.hidden = false;
        $('.praise-list input')?.focus();
        return 'skip';
      }
      d.evening.doneAt = new Date().toISOString();
    } else {
      d.morning.doneAt = new Date().toISOString();
      stopMed();
    }
    save();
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
      if (!data || typeof data.days !== 'object') throw new Error('형식이 달라요');
      if (!confirm('지금 기록을 백업 파일 내용으로 바꿀까요?')) return;
      S = Object.assign(defaults(), data);
      localStorage.setItem(KEY, JSON.stringify(S));
      applyTheme();
      rerender();
      alert('불러왔어요.');
    }).catch((err) => alert('불러오지 못했어요: ' + err.message));
  }

  applyTheme();
  route();
})();
