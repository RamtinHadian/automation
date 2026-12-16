const puppeteer = require('D:/Project/اتوماسیون هورمند/ثبت قالب پیامک کاوه نگار/kavenegar/node_modules/puppeteer-core');
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const BASE='http://localhost:8095';
const lg = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: 'demo', password: 'demo' }) })).json();
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); await p.setViewport({width:1440,height:1000});
p.on('pageerror',e=>console.log('PAGEERR',e.message)); p.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});
await p.goto(BASE+'/'); await p.evaluate((t)=>{localStorage.setItem('app_token_v6',t);localStorage.setItem('admin_session_auth_v5','1');localStorage.setItem('hoormand_notice_version','9.9.9');},lg.token);
await p.goto(BASE+'/'); await sleep(2500);
const click=async(txt)=>p.evaluate((t)=>{const e=[...document.querySelectorAll('button,a,[role=tab]')].find(x=>x.textContent.trim().includes(t)&&x.offsetParent);if(e){e.click();return true}return false},txt);
await click('نامه‌نگاری')||await click('نامه'); await sleep(1200);
await click('نامه‌های وارده'); await sleep(1000);
for (const [file,subj,sender,cat] of [['_scan.png','نامهٔ تصویری','شرکت آلفا','آلفا'],['_scan.pdf','نامهٔ پی‌دی‌اف','سازمان بتا','سازمان‌ها']]) {
  await click('ثبت نامهٔ وارده'); await sleep(500);
  const texts=await p.$$('.z-\\[80\\] input[type=text], .z-\\[80\\] input:not([type])');
  await texts[1].type(sender); await texts[2].type(subj);
  await texts[texts.length-1].type(cat);
  const fi=await p.$('.z-\\[80\\] input[type=file]'); await fi.uploadFile('D:/Project/Automation/guide/'+file);
  await p.waitForFunction(()=>/←|همان ماند/.test(document.querySelector('.z-\\[80\\]').innerText),{timeout:60000});
  console.log(file, await p.evaluate(()=>[...document.querySelectorAll('.z-\\[80\\] .text-emerald-700')].map(x=>x.innerText).join('|')));
  await p.evaluate(()=>{[...document.querySelectorAll('.z-\\[80\\] button')].find(x=>x.textContent.trim()==='ثبت نامه').click()}); await sleep(4000);
}
await p.screenshot({path:'inl3.png'});
await p.evaluate(()=>{const c=[...document.querySelectorAll('[data-in-card]')].find(x=>x.innerText.includes('پی‌دی‌اف'));c.click()}); await sleep(800);
await click('دیدن اسکن'); await sleep(3000);
await p.screenshot({path:'inl4.png'});
await b.close();
})();
