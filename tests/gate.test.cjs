const {chromium}=require('playwright');const U='http://localhost:8124/';const out=process.env.SHOTS;
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++;};
(async()=>{const b=await chromium.launch();const errs=[];
const vis=(p,sel)=>p.$eval(sel,e=>!!(e.offsetWidth||e.offsetHeight)).catch(()=>false);
// 1 첫 방문
let ctx=await b.newContext({viewport:{width:390,height:844}});let p=await ctx.newPage();p.on('pageerror',e=>errs.push(e.message));
await p.addInitScript(()=>{if(!sessionStorage.s){sessionStorage.s=1;localStorage.setItem('kirok:v1',JSON.stringify({ddays:[{id:'z1',title:'내 로컬 디데이',date:'2026-12-25'}]}));}});
await p.goto(U);await p.waitForTimeout(1200);
ok(await vis(p,'#landing'),'logged out: landing shown');ok(!(await vis(p,'#app')),'logged out: app hidden');ok(!(await vis(p,'.tab')),'logged out: tab bar hidden');
if(out)await p.screenshot({path:out+'/landing-mob.png'});
// 2 가입(설정 코드) → 앱 열림 + 로컬 기록 합쳐짐
await p.click('[data-land=signup]');await p.fill('#modal [name=username]','hailey');await p.fill('#modal [name=password]','Kirok-test-2026!');await p.fill('#modal [name=password2]','Kirok-test-2026!');await p.fill('#modal [name=code]','my-very-secret-setup');
await p.check('#modal [name=keep]');await p.click('#modal button[type=submit]');await p.waitForTimeout(1500);
ok(await vis(p,'#app'),'after signup: app visible');ok(!(await vis(p,'#landing')),'after signup: landing hidden');
ok((await p.$$eval('.dd span',x=>x.map(e=>e.innerText))).includes('내 로컬 디데이'),'pre-login local data merged into account');
// 3 새로고침해도 유지
await p.reload();await p.waitForTimeout(1200);ok(await vis(p,'#app'),'reload keeps signed in');
// 4 오프라인(서버 응답 없음) → 로그인 유지 중이면 그대로 쓸 수 있음
await p.route('**/api/**',r=>r.abort());await p.reload();await p.waitForTimeout(1500);ok(await vis(p,'#app'),'offline with kept login: app usable');await p.unroute('**/api/**');
// 5 로그아웃 → 첫 화면, 로컬 기록 지워짐
await p.reload();await p.waitForTimeout(1000);await p.goto(U+'#/settings');await p.waitForTimeout(600);
p.on('dialog',d=>d.accept());await p.click('[data-act=logout]');await p.waitForTimeout(1500);
ok(await vis(p,'#landing'),'after logout: landing');ok(!(await p.evaluate(()=>localStorage.getItem('kirok:v1')||'')).includes('로컬 디데이'),'after logout: local copy wiped');
await ctx.close();
// 6 다른 사람이 쓰던 기기: 기록이 내 계정에 섞이지 않음
ctx=await b.newContext({viewport:{width:1280,height:800}});p=await ctx.newPage();p.on('pageerror',e=>errs.push(e.message));
await p.addInitScript(()=>{if(!sessionStorage.s){sessionStorage.s=1;localStorage.setItem('kirok:uid','someoneelse');localStorage.setItem('kirok:v1',JSON.stringify({ddays:[{id:'z2',title:'남의 디데이',date:'2026-12-26'}]}));}});
await p.goto(U);await p.waitForTimeout(1200);ok(await vis(p,'#landing'),'desktop: landing shown');ok(!(await vis(p,'.topbar')),'desktop: top menu hidden');
if(out)await p.screenshot({path:out+'/landing-desk.png'});
await p.click('[data-land=login]');await p.fill('#modal [name=username]','hailey');await p.fill('#modal [name=password]','Kirok-test-2026!');await p.click('#modal button[type=submit]');await p.waitForTimeout(1500);
const dds=await p.$$eval('.dd span',x=>x.map(e=>e.innerText));
ok(await vis(p,'#app'),'login: app visible');ok(!dds.includes('남의 디데이'),'other user local data not merged');ok(dds.includes('내 로컬 디데이'),'own server data loaded');
// 7 세션 끊김(서버에서 401) → 첫 화면 + 로그인 창
await ctx.clearCookies();await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.waitForTimeout(1500);
ok(await vis(p,'#landing'),'session expired: back to landing');ok(!(await p.$eval('#modal',m=>m.hidden)),'session expired: login sheet open');
console.log('errors',errs);console.log(fails?fails+' FAILED':'ALL GATE TESTS PASS');await b.close();process.exitCode=fails?1:0;})();
