// 목업용 샘플 데이터: 2026년 12월, 오늘은 6일(일)
(() => {
  const fill = { 1: 'full', 2: 'am', 3: 'pm', 4: 'full', 5: 'full' };
  const today = 6;
  const wd = (document.documentElement.dataset.weekStart === 'mon')
    ? ['월', '화', '수', '목', '금', '토', '일'] : ['일', '월', '화', '수', '목', '금', '토'];
  const lead = document.documentElement.dataset.weekStart === 'mon' ? 1 : 2; // 12/1 = 화

  document.querySelectorAll('[data-cal]').forEach((el) => {
    let h = wd.map((w) => `<span class="wd">${w}</span>`).join('');
    for (let i = 0; i < lead; i++) h += '<span class="d blank"></span>';
    for (let d = 1; d <= 31; d++) {
      const c = [fill[d] || '', d === today ? 'today' : '', d > today ? 'future' : ''].join(' ');
      h += `<span class="d ${c}"><b>${d}</b></span>`;
    }
    el.innerHTML = h;
  });

  // 1년 채움: 340번째 날이 오늘. 지난 날 중 일부를 채운 샘플
  document.querySelectorAll('[data-year]').forEach((el) => {
    let h = '';
    for (let i = 1; i <= 365; i++) {
      let c = '';
      if (i < 340 && i > 300) c = i % 5 === 0 ? '' : i % 3 === 0 ? 'half' : 'full';
      if (i === 340) c = 'today';
      if (i > 340) c = 'future';
      h += `<i class="${c}"></i>`;
    }
    el.innerHTML = h;
  });

  // 이번 주(월 11/30 ~ 일 12/6)
  document.querySelectorAll('[data-week]').forEach((el) => {
    const days = [['월', 30, ''], ['화', 1, 'full'], ['수', 2, 'am'], ['목', 3, 'pm'], ['금', 4, 'full'], ['토', 5, 'full'], ['일', 6, 'today']];
    el.innerHTML = days.map(([w, n, c]) => `<span class="w ${c}"><small>${w}</small><b>${n}</b></span>`).join('');
  });
})();
