const puppeteer = require('D:/Project/اتوماسیون هورمند/ثبت قالب پیامک کاوه نگار/kavenegar/node_modules/puppeteer-core');
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
(async()=>{
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); await p.setViewport({width:1000,height:1000});
await p.goto('http://localhost:8095/',{waitUntil:'networkidle2'}); await sleep(1500);
console.log('forgot on main login:', await p.evaluate(()=>!!document.querySelector('[data-admin-forgot-open]')));
await p.goto('http://localhost:8095/admin',{waitUntil:'networkidle2'}); await sleep(1500);
console.log('forgot on admin login:', await p.evaluate(()=>!!document.querySelector('[data-admin-forgot-open]')));
await p.click('[data-admin-forgot-open]'); await sleep(400);
await p.type('[data-admin-forgot-name]','demo'); await p.click('[data-admin-forgot-send]'); await sleep(1500);
console.log('error:', await p.evaluate(()=>document.querySelector('[data-admin-forgot-error]')?.textContent));
await p.screenshot({path: process.env.TEMP+'/forgot.png'});
await b.close();})();
