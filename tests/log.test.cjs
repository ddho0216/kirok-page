// 위쪽 탭: 아침 기록 / 마무리 기록 모아보기(달력 + 시간 + 자세히), 홈 이름, 홈 공부 체크
const {chromium}=require('playwright');const U='http://localhost:8124/';const out=process.env.SHOTS;
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++;};
const pad=n=>String(n).padStart(2,'0');const key=d=>`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const ago=n=>{const d=new Date();d.setDate(d.getDate()-n);return d;};
const at=(d,h,m)=>{const x=new Date(d);x.setHours(h,m,0,0);return x.toISOString();};
(async()=>{const b=await chromium.launch();const errs=[];
const vis=(p,sel)=>p.$eval(sel,e=>!!(e.offsetWidth||e.offsetHeight)).catch(()=>false);
const ctx=await b.newContext({viewport:{width:390,height:844}});const p=await ctx.newPage();p.on('pageerror',e=>errs.push(e.message));
await p.goto(U);await p.waitForTimeout(1000);
await p.click('[data-land=signup]');for(const [n,v] of [['username','hailey'],['password','Kirok-test-2026!'],['password2','Kirok-test-2026!'],['code','my-very-secret-setup']])await p.fill(`#modal [name=${n}]`,v);
await p.click('#modal button[type=submit]');await p.waitForTimeout(1500);

// 1 홈 이름
const slots=await p.$$eval('.today .slot h2',x=>x.map(e=>e.textContent.trim()));
ok(slots.join('|')==='아침 기록|마무리 기록','home: slots say 아침 기록 / 마무리 기록');
ok((await p.$eval('.slot.am',a=>a.getAttribute('href')))==='#/morning','home: 아침 기록 slot still opens writing');

// 2 위쪽/아래쪽 탭은 모아보기로
for(const nav of ['.topbar nav','nav.tab']){
  const hs=await p.$$eval(nav+' a',x=>x.map(a=>a.getAttribute('href')+'='+a.textContent.trim()));
  ok(hs.some(h=>h.startsWith('#/amlog='))&&hs.some(h=>h.startsWith('#/pmlog=')),nav+': tabs open the record lists');
  ok(hs.some(h=>h.endsWith('=마무리 기록')||h.endsWith('=마무리')),nav+': 저녁 renamed 마무리');
}

// 3 지난 기록 넣기: 어제 07:12, 그제 08:05, 3일 전 21:40에 마무리
const d1=ago(1),d2=ago(2),d3=ago(3);
await p.evaluate(({k1,k2,k3,t1,t2,t3})=>{
  const s=window.kirokApp.getState();
  s.days[k1]={morning:{memory:'바다 냄새',doneAt:t1,cheers:[{name:'민지',why:'실습을 같이 봐줬어요'}],tasks:[{id:'a',text:'과제',steps:[],done:true}],foods:{}},evening:{good:'산책',doneAt:t3},praises:['일찍 일어남']};
  s.days[k2]={morning:{memory:'첫 월급',doneAt:t2,cheers:[{name:'엄마',why:'아침 챙겨주심'}],tasks:[],foods:{}},evening:{},praises:['']};
  s.days[k3]={morning:{memory:'쓰다 만 날',tasks:[],foods:{}},evening:{good:'친구와 저녁',tomorrow:'물 많이 마시기',doneAt:t3},praises:['']};
  window.kirokApp.setState(s);window.kirokApp.refresh();
},{k1:key(d1),k2:key(d2),k3:key(d3),t1:at(d1,7,12),t2:at(d2,8,5),t3:at(d3,21,40)});

// 4 아침 기록 탭
await p.click('nav.tab a[href="#/amlog"]');await p.waitForTimeout(500);
ok(await vis(p,'.log'),'amlog: record list page');
ok(await p.$eval('nav.tab a[href="#/amlog"]',a=>a.classList.contains('on')),'amlog: tab highlighted');
const stats=await p.$$eval('.log-stats b',x=>x.map(e=>e.firstChild.textContent.trim()));
ok(stats[0]==='2'&&stats[2]==='2','amlog: streak 2, total 2 ('+stats.join(',')+')');
const sameMonth=d2.getMonth()===new Date().getMonth();
if(sameMonth){
  ok((await p.$$('.log-cal .d.full')).length===2,'amlog: 2 days marked on calendar');
  const rows=await p.$$eval('.log-row',x=>x.map(e=>e.innerText.replace(/\s+/g,' ')));
  ok(rows.length===2&&/오전 7:12/.test(rows[0])&&/민지/.test(rows[0])&&/오전 8:05/.test(rows[1]),'amlog: newest first with time and who was praised');
  ok(!rows.join().includes('쓰다 만 날'),'amlog: unfinished day not listed');
  await p.click('.log-row >> nth=0');await p.waitForTimeout(300);
  const t=await p.$eval('#modal',m=>m.innerText);
  ok(/오전 7:12에 마침/.test(t)&&/바다 냄새/.test(t)&&/민지[\s\S]*실습을 같이 봐줬어요/.test(t),'amlog: detail shows time, memory, praised person and reason');
  ok(!/산책/.test(t),'amlog: detail is morning only');
  if(out)await p.screenshot({path:out+'/amlog-detail.png'});
  await p.click('#modal .sheet-close');
}else console.log('(skip month checks: crossing month boundary)');
await p.click('[data-act=log-prev]');await p.waitForTimeout(200);
{const pm=new Date();pm.setDate(1);pm.setMonth(pm.getMonth()-1);ok((await p.$eval('.log-cal .cal-h strong',e=>e.textContent))===`${pm.getFullYear()}년 ${pm.getMonth()+1}월`,'amlog: month nav works');}
await p.click('[data-act=log-next]');
if(out){await p.evaluate(()=>scrollTo(0,0));await p.waitForTimeout(500);await p.screenshot({path:out+'/amlog.png',fullPage:true});}

// 5 마무리 기록 탭
await p.click('nav.tab a[href="#/pmlog"]');await p.waitForTimeout(500);
ok((await p.$eval('.log .head h1',e=>e.textContent))==='마무리 기록','pmlog: title');
if(sameMonth||d3.getMonth()===new Date().getMonth()){
  const rows=await p.$$eval('.log-row',x=>x.map(e=>e.innerText.replace(/\s+/g,' ')));
  ok(rows.length===2&&rows.every(r=>/오후 9:40|\d+\/\d+ 오후 9:40/.test(r)),'pmlog: both evenings with time');
  await p.click('.log-row >> nth=-1');await p.waitForTimeout(300);
  const t=await p.$eval('#modal',m=>m.innerText);
  ok(/친구와 저녁/.test(t)&&/물 많이 마시기/.test(t),'pmlog: detail shows what was written');
  await p.click('#modal .sheet-close');
}
// 오늘 쓰기 버튼 → 쓰는 화면
await p.click('.log .head .btn');await p.waitForTimeout(300);
ok(await p.evaluate(()=>location.hash==='#/evening'),'pmlog: 오늘 쓰기 opens writing');
ok(await p.$eval('nav.tab a[href="#/pmlog"]',a=>a.classList.contains('on')),'writing evening keeps 마무리 tab lit');

// 6 홈: 공부 체크
await p.goto(U+'#/');await p.waitForTimeout(500);
ok(await vis(p,'.study'),'home: study section');
const order=await p.evaluate(()=>{const a=document.querySelector('.goal'),s=document.querySelector('.study');return !!(a.compareDocumentPosition(s)&Node.DOCUMENT_POSITION_FOLLOWING);});
ok(order,'home: study sits below the goal');
await p.click('.study .check');await p.fill('.study input[data-bind$="study.note"]','서브넷팅 30분');await p.waitForTimeout(300);
ok(await p.$eval('.study-dots i.today',e=>e.classList.contains('on')),'study: today dot lit');
ok((await p.$eval('.study-streak',e=>e.textContent))==='1일 연속','study: streak 1');
await p.reload();await p.waitForTimeout(1500);
ok(await p.$eval('.study input[type=checkbox]',e=>e.checked),'study: kept after reload');
ok((await p.$eval('.study input[data-bind$="study.note"]',e=>e.value))==='서브넷팅 30분','study: note kept');
await p.click('.t.today');await p.waitForTimeout(300);
ok(/공부[\s\S]*서브넷팅 30분/.test(await p.$eval('#modal',m=>m.innerText)),'day detail shows study');
await p.click('#modal .sheet-close');
if(out){const y=await p.$eval('.study',e=>e.getBoundingClientRect().top+scrollY-300);await p.evaluate(y=>scrollTo(0,y),y);await p.waitForTimeout(400);await p.screenshot({path:out+'/study.png'});}

// 7 마무리를 다시 눌러도 처음 마친 시간 유지
await p.goto(U+'#/morning/'+key(d1));await p.waitForTimeout(300);
for(let i=0;i<3;i++){await p.click('[data-act=next]');}
await p.click('[data-act=finish]');await p.waitForTimeout(600);
ok((await p.evaluate(k=>window.kirokApp.getState().days[k].morning.doneAt,key(d1)))===at(d1,7,12),'re-finishing keeps the first finish time');

console.log('errors',errs);ok(!errs.length,'no page errors');console.log(fails?fails+' FAILED':'ALL LOG TESTS PASS');await b.close();process.exitCode=fails?1:0;})();
