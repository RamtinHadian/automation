const puppeteer = require('D:/Project/اتوماسیون هورمند/ثبت قالب پیامک کاوه نگار/kavenegar/node_modules/puppeteer-core');
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const BASE='http://localhost:8095';
const lg = await (await fetch(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifier: 'demo', password: 'demo' }) })).json();
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); await p.setViewport({width:1440,height:1000});
await p.goto(BASE+'/'); await p.evaluate((t)=>{localStorage.setItem('app_token_v6',t);localStorage.setItem('admin_session_auth_v5','1');localStorage.setItem('hoormand_notice_version','9.9.9');},lg.token);
await p.goto(BASE+'/'); await sleep(2500);
const click=async(txt)=>p.evaluate((t)=>{const e=[...document.querySelectorAll('button,a,[role=tab]')].find(x=>x.textContent.trim().includes(t)&&x.offsetParent);if(e){e.click();return true}return false},txt);
console.log('menu',await click('نامه‌نگاری')||await click('نامه')); await sleep(1500);
console.log('tab',await click('نامه‌های وارده')); await sleep(1500);
await p.screenshot({path:'inl1.png'});
console.log('card',await p.evaluate(()=>{const e=document.querySelector('[data-in-card]');if(e){e.click();return true}return false})); await sleep(800);
await p.screenshot({path:'inl2.png'});
await b.close();
})();
