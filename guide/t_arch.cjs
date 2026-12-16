(async()=>{
const B='http://localhost:8095';
const lg=await (await fetch(B+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identifier:'demo',password:'demo'})})).json();
const H={Authorization:'Bearer '+lg.token,'Content-Type':'application/json'};
const j=async(m,u,b)=>{const r=await fetch(B+u,{method:m,headers:H,body:b?JSON.stringify(b):undefined});const t=await r.text();let o;try{o=JSON.parse(t)}catch{o=t}return [r.status,o]};
const ok=(n,c)=>console.log(c?'PASS':'FAIL',n);
// incoming letters in two categories
const a=(await j('POST','/api/inletters',{subject:'نامه یک',senderName:'شرکت آلفا',category:'آلفا',receivedDate:'2026-12-10'}))[1];
const b=(await j('POST','/api/inletters',{subject:'نامه دو',senderName:'شرکت بتا',category:'آلفا',receivedDate:'2026-12-11'}))[1];
// category delete without destination is refused
let r=await j('DELETE','/api/inletters/categories?name='+encodeURIComponent('آلفا')); ok('cat delete needs destination',r[0]===400);
r=await j('POST','/api/inletters/categories/rename',{name:'آلفا',to:'آلفا نو'}); ok('cat rename',r[0]===200);
let L=(await j('GET','/api/inletters'))[1].letters; ok('renamed in letters',L.every(l=>l.category==='آلفا نو'));
r=await j('DELETE','/api/inletters/categories?name='+encodeURIComponent('آلفا نو')+'&moveTo='+encodeURIComponent('گروه ب')); ok('cat delete+move',r[0]===200&&r[1].moved===2);
L=(await j('GET','/api/inletters'))[1].letters; ok('moved',L.every(l=>l.category==='گروه ب'));
// archive
const f1=(await j('POST','/api/archive/folders',{name:'شرکت آلفا'}))[1].id;
const f2=(await j('POST','/api/archive/folders',{name:'۱۴۰۵',parentId:f1}))[1].id;
const f3=(await j('POST','/api/archive/folders',{name:'ماه آذر',parentId:f2}))[1].id;
r=await j('POST','/api/archive/folders',{name:'عمیق',parentId:f3}); ok('depth limit',r[0]===400);
r=await j('POST','/api/archive/items',{kind:'incoming',refId:a.id,folderId:f2,note:'تست'}); ok('archive item',r[0]===200);
r=await j('POST','/api/archive/items',{kind:'incoming',refId:b.id,folderId:f1}); ok('archive item 2',r[0]===200);
r=await j('POST','/api/archive/items',{kind:'incoming',refId:'nope',folderId:f1}); ok('unknown letter refused',r[0]===403);
r=await j('DELETE','/api/archive/folders/'+f1); ok('folder with kids refused',r[0]===400);
r=await j('DELETE','/api/archive/folders/'+f3); ok('empty leaf folder delete',r[0]===200);
r=await j('DELETE','/api/archive/folders/'+f2); ok('folder with items needs dest',r[0]===400);
r=await j('DELETE','/api/archive/folders/'+f2+'?moveTo='+f1); ok('folder delete+move',r[0]===200&&r[1].moved===1);
const A=(await j('GET','/api/archive'))[1];
ok('items now in f1',A.items.length===2&&A.items.every(i=>i.folderId===f1));
console.log(A.items.map(i=>[i.number,i.subject,i.party,i.date]));
// circulation: internal letter with incomingId (needs target)
const o=(await j('GET','/api/icorr/options'))[1]; const to=(o.targets||[])[0];
console.log('targets',(o.targets||[]).length);
if(to){ r=await j('POST','/api/icorr',{subject:'گردش',html:'<p>متن</p>',toId:to.id,incomingId:a.id}); ok('circulate create',r[0]===200);
 L=(await j('GET','/api/inletters'))[1].letters.find(l=>l.id===a.id); ok('circulation recorded',(L.circulation||[]).length===1);
 const ic=(await j('GET','/api/icorr?box=sent'))[1].letters[0]; ok('incomingRef on internal',ic.incomingRef&&ic.incomingRef.id===a.id); }
// cleanup
for(const l of [a,b]) await j('DELETE','/api/inletters/'+l.id);
await j('DELETE','/api/inletters/categories?name='+encodeURIComponent('گروه ب')+'&none=1');
for(const i of A.items) await j('DELETE','/api/archive/items/'+i.id);
await j('DELETE','/api/archive/folders/'+f1);
})();
