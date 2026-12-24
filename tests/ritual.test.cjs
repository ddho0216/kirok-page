// 아침 칭찬하기 단계, 홈의 '오늘 할 일' 바로 체크, 공부 탭 링크
const {chromium}=require('playwright');const U='http://localhost:8124/';const out=process.env.SHOTS;
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++;};
const STUDY='https://claude.ai/artifact/YcTtPeGfWjdaP241Vb2vBH';
(async()=>{const b=await chromium.launch();const errs=[];
const vis=(p,sel)=>p.$eval(sel,e=>!!(e.offsetWidth||e.offsetHeight)).catch(()=>false);
const ctx=await b.newContext({viewport:{width:390,height:844}});const p=await ctx.newPage();p.on('pageerror',e=>errs.push(e.message));
await p.goto(U);await p.waitForTimeout(1000);
await p.click('[data-land=signup]');await p.fill('#modal [name=username]','hailey');await p.fill('#modal [name=password]','Kirok-test-2026!');await p.fill('#modal [name=password2]','Kirok-test-2026!');await p.fill('#modal [name=code]','my-very-secret-setup');
await p.click('#modal button[type=submit]');await p.waitForTimeout(1500);
ok(await vis(p,'#app'),'signed in');

// 1 홈: 할 일이 없으면 아침 기록으로 안내
ok(await vis(p,'.todo .empty'),'home: empty todo points to morning');

// 2 공부 탭: 설정 왼쪽, 새 창으로 아티팩트 열림
for(const nav of ['.topbar nav','nav.tab']){
  const links=await p.$$eval(nav+' a',x=>x.map(a=>({t:a.textContent.trim(),h:a.getAttribute('href'),tg:a.target,rel:a.rel})));
  const i=links.findIndex(l=>l.t==='공부'),j=links.findIndex(l=>l.t==='설정');
  ok(i>=0&&i===j-1,nav+': 공부 sits just left of 설정');
  ok(links[i]?.h===STUDY&&links[i]?.tg==='_blank'&&/noopener/.test(links[i]?.rel),nav+': 공부 opens the artifact in a new tab');
}
ok(await vis(p,'nav.tab a.ext'),'mobile: 공부 visible in tab bar');
const tabW=await p.$eval('nav.tab',n=>n.getBoundingClientRect().width);ok(tabW<=390-16,'mobile: 5 tabs fit the screen ('+Math.round(tabW)+'px)');

// 3 아침: 할 일 두 개 + 준비할 일
await p.goto(U+'#/morning');await p.waitForTimeout(400);
ok((await p.$$eval('.steps li, .steps button, .steps a',x=>x.map(e=>e.textContent))).join('|').includes('칭찬하기'),'morning: 칭찬하기 step in the ritual');
await p.click('[data-act=next]');await p.waitForTimeout(300);
await p.click('[data-act=task-add]');await p.fill('.task-row input >> nth=0','보고서 쓰기');ok(!(await p.$('.sub-steps, [data-act=step-add]')),'morning: no sub-step editor');
await p.click('[data-act=task-add]');await p.fill('.task-row input >> nth=1','운동 30분');
await p.click('[data-act=next]');await p.waitForTimeout(300);

// 4 칭찬하기: 이름 + 이유, + 로 사람 늘리기
ok(await vis(p,'.cheer'),'cheer page shown');
ok((await p.$$('.cheer-item')).length===1,'cheer: one person by default');
await p.click('[data-act=cheer-add]');ok((await p.$$('.cheer-item')).length===2,'cheer: + adds a person');
ok(await p.evaluate(()=>document.activeElement?.matches('.cheer-head input')),'cheer: new name field focused');
await p.click('[data-act=cheer-del] >> nth=1');ok((await p.$$('.cheer-item')).length===1,'cheer: × removes a person');
await p.click('[data-act=next]');await p.waitForTimeout(300);
// 이름 없이 마무리 → 막힘
await p.click('[data-act=finish]');await p.waitForTimeout(300);
ok(await vis(p,'#finish-err'),'finish blocked without a praised person');
await p.click('[data-act=prev]');await p.waitForTimeout(300);
await p.fill('.cheer-head input','민지');await p.click('[data-act=next]');await p.click('[data-act=finish]');await p.waitForTimeout(300);
ok(await vis(p,'#finish-err'),'finish blocked with a name but no reason');
await p.click('[data-act=prev]');await p.waitForTimeout(300);
await p.fill('.cheer-item textarea','발표 자료를 같이 봐줬어요');
await p.click('[data-act=cheer-add]');await p.fill('.cheer-head input >> nth=1','엄마');await p.fill('.cheer-item textarea >> nth=1','아침을 챙겨주셨어요');
if(out)await p.screenshot({path:out+'/cheer-mob.png',fullPage:true});
await p.click('[data-act=next]');await p.click('[data-act=finish]');await p.waitForTimeout(800);
ok(await p.evaluate(()=>location.hash==='#/'),'morning finished → home');

// 5 홈: 오늘 할 일이 따로 뜨고 바로 체크
const items=await p.$$eval('.todo-item .check.big .check-text',x=>x.map(e=>e.textContent.trim()));
ok(items.join('|')==='보고서 쓰기|운동 30분','home: today\'s tasks listed');
ok((await p.$eval('.todo-count',e=>e.textContent))==='0/2','home: count 0/2');
ok(!(await p.$('.todo-item .sub-checks')),'home: no sub-steps');
await p.click('.todo-item >> nth=1 >> .check.big');await p.waitForTimeout(300);
ok((await p.$eval('.todo-count',e=>e.textContent))==='1/2','home: check updates count');
ok(await p.$eval('.todo-item >> nth=1',e=>e.classList.contains('is-done')),'home: checked task marked done');
if(out)await p.screenshot({path:out+'/todo-mob.png'});
await p.reload();await p.waitForTimeout(1200);
ok((await p.$eval('.todo-count',e=>e.textContent))==='1/2','home: check kept after reload');
// 저녁 돌아보기에도 같은 체크가 반영
await p.goto(U+'#/evening');await p.click('[data-act=next]');await p.waitForTimeout(300);
ok(await p.$eval('.review-item >> nth=1',e=>e.classList.contains('is-done')),'evening review shows the same check');
await p.goto(U+'#/');await p.waitForTimeout(400);
await p.click('.todo-item >> nth=0 >> .check.big');await p.waitForTimeout(300);
ok((await p.$eval('.todo-count',e=>e.textContent))==='2/2','home: all done 2/2');

// 6 지난 기록 보기에 칭찬한 사람이 나옴
await p.click('.t.today');await p.waitForTimeout(300);
const detail=await p.$eval('#modal',m=>m.hidden?'':m.innerText).catch(()=>'');
ok(/칭찬한 사람[\s\S]*민지[\s\S]*엄마/.test(detail),'day detail lists praised people');

// 7 데스크톱
const d=await b.newContext({viewport:{width:1280,height:800}});const dp=await d.newPage();dp.on('pageerror',e=>errs.push(e.message));
await dp.goto(U);await dp.waitForTimeout(800);await dp.click('[data-land=login]');await dp.fill('#modal [name=username]','hailey');await dp.fill('#modal [name=password]','Kirok-test-2026!');await dp.click('#modal button[type=submit]');await dp.waitForTimeout(1500);
ok(await vis(dp,'.topbar nav a.ext'),'desktop: 공부 in top menu');
ok((await dp.$eval('.todo-count',e=>e.textContent))==='2/2','desktop: todo synced from account');
if(out)await dp.screenshot({path:out+'/todo-desk.png'});
console.log('errors',errs);ok(!errs.length,'no page errors');console.log(fails?fails+' FAILED':'ALL RITUAL TESTS PASS');await b.close();process.exitCode=fails?1:0;})();
