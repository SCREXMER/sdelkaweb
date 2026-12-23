// Shared arithmetic and Android-compatible wire format. All amounts are hundredths internally.
(function(g){
'use strict';
const types={D:'Дневная',N:'Ночная',O:'Выходной',V:'Отпуск',B:'Больничный'};
const clean=s=>String(s).trim().replace(/\s+/gu,' ').toLocaleLowerCase('ru');
const id=()=>crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
const require=(ok,msg='Некорректные данные')=>{if(!ok)throw Error(msg)};
const today=(t=new Date())=>[t.getFullYear(),String(t.getMonth()+1).padStart(2,'0'),String(t.getDate()).padStart(2,'0')].join('-');
const date=s=>{require(typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s),'Некорректная дата');const d=new Date(s+'T12:00:00');require(!isNaN(d)&&today(d)===s,'Некорректная дата');return d};
const plus=(s,n)=>{const d=date(s);d.setDate(d.getDate()+n);return today(d)};
const diff=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000);
const empty=()=>({models:[],shifts:[],calendar:null,catalogs:{active:1,names:[{id:1,name:'Основной'}]},prefs:{theme:'dark',columns:3},guide:false});
const amount=s=>{const v=String(s).trim().replace(',','.');if(v==='')return 0;require(/^\d+(\.\d{1,2})?$/.test(v),'Введите число с точностью до сотых');const [whole,frac='']=v.split('.');const x=Number(whole)*100+Number(frac.padEnd(2,'0'));require(Number.isSafeInteger(x)&&x>=0&&x<=1e7,'Допустимо от 0 до 100 000');return x};
const validAmount=n=>{require(Number.isSafeInteger(n)&&n>=0&&n<=1e7,'Некорректная норма или тариф');return n};
const fromRub=n=>{require(typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1e5,'Некорректная норма или тариф');let x=Math.round(n*100);require(Math.abs(n*100-x)<1e-7);return validAmount(x)};
const dec=n=>(n/100).toLocaleString('ru-RU',{maximumFractionDigits:2,useGrouping:false});
const rub=n=>(n/100).toLocaleString('ru-RU',{maximumFractionDigits:2})+' ₽';
const pay=r=>Number((BigInt(r.m)*BigInt(r.r)*BigInt(r.p)+5000n)/10000n);
const total=rows=>rows.reduce((s,r)=>s+pay(r),0);
const routes=s=>typeof s==='string'&&/^[\p{L}\p{Nd}]+$/u.test(s);
const checkName=(s,lim=512)=>{require(typeof s==='string'&&s.trim().length>0&&s.length<=lim&&!/[\u0000-\u001f\u007f-\u009f]/.test(s),'Проверьте название');return s.trim()};
const rowsFor=(s,day)=>s.shifts.filter(x=>x.day===day).flatMap(x=>x.rows);
const allRows=s=>s.shifts.flatMap(x=>x.rows);
function type(plan,day){if(!plan)return null;return plan.changes[day]||plan.pattern[((diff(plan.first,day)%plan.pattern.length)+plan.pattern.length)%plan.pattern.length]}
function period(plan,t=new Date()){
 function nominal(d){const day=today(d),m=d.getHours()*60+d.getMinutes();return m<450?{day:plus(day,-1),kind:'N'}:m<1170?{day,kind:'D'}:{day,kind:'N'}}
 const real=nominal(t);if(type(plan,real.day)===real.kind)return real;
 const minute=t.getHours()*60+t.getMinutes();
 if((minute>=420&&minute<=480)||(minute>=1140&&minute<=1200)){
 for(const n of [-30,30]){const q=nominal(new Date(+t+n*60000));if(type(plan,q.day)===q.kind)return q;}
 }return null
}
function correctionEnd(t=new Date()){let x=new Date(t);if(t.getHours()<8)x.setHours(8,0,0,0);else if(t.getHours()<20)x.setHours(20,0,0,0);else{x.setDate(x.getDate()+1);x.setHours(8,0,0,0)}return +x}
function addRows(state,day,items,keepActive){
 date(day);require(items.length>0,'Добавьте хотя бы одно изделие');
 const used=new Set(allRows(state).filter(x=>x.no).map(x=>x.no));
 const next=items.map(x=>{require(checkName(x.name));validAmount(x.m);validAmount(x.r);require(Number.isInteger(x.p)&&x.p>=1&&x.p<=100);if(x.no){require(routes(x.no),'Номер должен содержать только буквы и цифры');require(!used.has(x.no),'Такой маршрутный уже есть');used.add(x.no)}return {...x,id:id(),ok:false,time:new Date().toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}});
 let shift=state.shifts.find(x=>x.day===day);
 if(!shift){shift={id:id(),day,closed:!!keepActive,rows:[]};if(keepActive)state.shifts.splice(state.shifts[0]&&!state.shifts[0].closed?1:0,0,shift);else{state.shifts.forEach(x=>x.closed=true);state.shifts.unshift(shift)}}
 shift.rows.unshift(...next.reverse());return next
}
function validateCatalog(raw){
 require(raw&&raw.format==='sdelka.catalog'&&raw.v===1&&Array.isArray(raw.models)&&raw.models.length<=10000,'Нужен JSON списка изделий «Сделки»');
 const name=checkName(raw.name,80);require(name===raw.name);
 return {name,models:raw.models.map(m=>({name:checkName(m.name),m:validAmount(m.minutes),r:validAmount(m.rate)}))}
}
function mergeCatalog(state, incoming, dest){
 require(dest===null||state.catalogs.names.some(x=>x.id===dest),'Список не найден');
 if(dest===null){require(state.catalogs.names.length<100,'Слишком много списков');dest=Math.max(...state.catalogs.names.map(x=>x.id))+1;let name=incoming.name,n=2;while(state.catalogs.names.some(x=>clean(x.name)===clean(name)))name=incoming.name.slice(0,70)+' ('+n+++')';state.catalogs.names.push({id:dest,name})}
 const names=new Set(state.models.filter(x=>x.listId===dest).map(x=>clean(x.name))),added=[];
 for(const m of incoming.models){const k=clean(m.name);if(names.has(k))continue;names.add(k);const model={...m,id:id(),fav:false,last:0,listId:dest};state.models.push(model);added.push(model.id)}
 return {listId:dest,added,skipped:incoming.models.length-added.length}
}
function exportCatalog(state,listId){
 const l=state.catalogs.names.find(x=>x.id===listId);require(l,'Список не найден');
 return {format:'sdelka.catalog',v:1,name:l.name,models:state.models.filter(x=>x.listId===listId).map(x=>({name:x.name,minutes:x.m,rate:x.r}))}
}
function exportBackup(s){
 const priced=x=>({name:x.name,m:x.m/100,r:x.r/100});
 return {v:2,catalogs:s.catalogs,models:s.models.map(x=>({...priced(x),fav:x.fav,p:100,last:x.last,listId:x.listId})),shifts:s.shifts.map(x=>({day:x.day,closed:x.closed,rows:x.rows.map(r=>({...priced(r),p:r.p,no:r.no||'',extra:!r.no,time:r.time,ok:r.ok}))})),calendar:s.calendar}
}
function importBackup(raw){
 require(raw&&[1,2].includes(raw.v)&&Array.isArray(raw.models)&&Array.isArray(raw.shifts)&&raw.models.length<=150000&&raw.shifts.length<=150000,'Нужна резервная копия «Сделки»');
 const s=empty();
 if(raw.v===2){
 const c=raw.catalogs;require(c&&Array.isArray(c.names)&&c.names.length>=1&&c.names.length<=100);const ids=new Set(),names=new Set();
 s.catalogs={active:c.active,names:c.names.map(l=>{const name=checkName(l.name,80);require(name===l.name&&Number.isInteger(l.id)&&l.id>0&&l.id<=2147483647&&!ids.has(l.id)&&!names.has(clean(name)));ids.add(l.id);names.add(clean(name));return {id:l.id,name}})};
 require(ids.has(c.active));
 }
 s.models=raw.models.map(m=>{const listId=raw.v===2?m.listId:1;require(s.catalogs.names.some(x=>x.id===listId));return {id:id(),name:checkName(m.name),m:fromRub(m.m),r:fromRub(m.r),fav:m.fav===true,last:Number.isSafeInteger(m.last)?m.last:0,listId}});
 const used=new Set();let count=0;
 s.shifts=raw.shifts.map((sh,i)=>{date(sh.day);require(typeof sh.closed==='boolean'&&(i===0||sh.closed)&&Array.isArray(sh.rows));count+=sh.rows.length;require(count<=150000);
 return {id:id(),day:sh.day,closed:sh.closed,rows:sh.rows.map(r=>{require(typeof r.no==='string'&&Number.isInteger(r.p)&&r.p>=1&&r.p<=100&&((r.extra===true)===(r.no===''))&&typeof r.time==='string');if(r.no){require(routes(r.no)&&!used.has(r.no),'Повтор номера в копии');used.add(r.no)}return {id:id(),name:checkName(r.name),m:fromRub(r.m),r:fromRub(r.r),p:r.p,no:r.no,time:r.time,ok:r.ok===true}})}});
 if(raw.calendar!=null){const p=raw.calendar;date(p.first);require(typeof p.pattern==='string'&&/^[DNO]{1,62}$/.test(p.pattern)&&p.changes&&typeof p.changes==='object'&&!Array.isArray(p.changes));const changes={};for(const [day,kind] of Object.entries(p.changes)){date(day);require(Object.keys(types).includes(kind));changes[day]=kind}s.calendar={first:p.first,pattern:p.pattern,changes}}
 s.guide=true;return s
}
function grouped(models){const sorted=models.slice().sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true})),map=new Map();for(const m of sorted){const base=m.name.trim().split(/\s+/u)[0],k=clean(base);if(!map.has(k))map.set(k,{base,models:[]});map.get(k).models.push(m)}return [...map.values()]}

// Goals use cents, same formulas as Android 0.3.61; storage remains compatible.
const daysInMonth=m=>{const d=date(m+'-01');return new Date(d.getFullYear(),d.getMonth()+1,0).getDate()};
const goalAmount=s=>{const v=String(s).trim().replace(',','.');require(/^\d{1,8}(\.\d{1,2})?$/.test(v),'Введите сумму от 0 до 10 000 000 ₽');const [whole,frac='']=v.split('.'),n=Number(whole)*100+Number(frac.padEnd(2,'0'));require(Number.isSafeInteger(n)&&n>=0&&n<=1e9,'Введите сумму от 0 до 10 000 000 ₽');return n};
const monthGoal=(s,m)=>Object.entries(s.prefs?.goals||{}).filter(([k,n])=>/^\d{4}-\d{2}$/.test(k)&&k<=m&&Number.isSafeInteger(n)&&n>=0&&n<=1e9).sort(([a],[b])=>b.localeCompare(a))[0]?.[1]||0;
const monthEarned=(s,m)=>total(s.shifts.filter(x=>x.day.slice(0,7)===m).flatMap(x=>x.rows));
function salaryProgress(s,m,now=new Date()){
 const target=monthGoal(s,m),earned=monthEarned(s,m),left=Math.max(0,target-earned);if(!target)return null;
 let remaining=null;if(s.calendar){remaining=0;for(let n=1;n<=daysInMonth(m);n++){const day=m+'-'+String(n).padStart(2,'0'),k=type(s.calendar,day);if(k==='D'||k==='N'){const end=date(k==='N'?plus(day,1):day);end.setHours(k==='N'?7:19,30,0,0);if(now<end)remaining++}}}
 return {target,earned,left,percent:Math.floor(earned/target*100),remaining,perShift:remaining>0?Math.ceil(left/remaining):null,fraction:Math.min(1,earned/target)};
}
function dailyGoal(s,day){const m=day.slice(0,7),target=monthGoal(s,m);if(!s.calendar||!target)return null;const earned=total(rowsFor(s,day)),other=monthEarned(s,m)-earned;let shifts=1;for(let n=+day.slice(-2)+1;n<=daysInMonth(m);n++){if(['D','N'].includes(type(s.calendar,m+'-'+String(n).padStart(2,'0'))))shifts++}const daily=Math.ceil(Math.max(0,target-other)/shifts);return {target:daily,earned,left:Math.max(0,daily-earned),shifts,fraction:daily?Math.min(1,earned/daily):1}}
function journalStats(s,m){
 const dayMap={},monthMap={};let shiftRecord=null,monthRecord=null;
 for(const sh of s.shifts){if(!sh.rows.length)continue;const amount=total(sh.rows);dayMap[sh.day]=(dayMap[sh.day]||0)+amount;const month=sh.day.slice(0,7);monthMap[month]=(monthMap[month]||0)+amount;if(!shiftRecord||amount>shiftRecord.amount)shiftRecord={day:sh.day,amount}}
 for(const [month,amount] of Object.entries(monthMap)){if(!monthRecord||amount>monthRecord.amount)monthRecord={month,amount}}
 const days=[],weeks=[],rest=s.calendar?{D:0,N:0,O:0,V:0,B:0}:null;
 for(let n=1;n<=daysInMonth(m);n++){const day=m+'-'+String(n).padStart(2,'0'),amount=dayMap[day]||0;days.push({first:day,last:day,amount});if(!weeks.length||date(day).getDay()===1)weeks.push({first:day,last:day,amount});else{const w=weeks.at(-1);w.last=day;w.amount+=amount}if(rest)rest[type(s.calendar,day)]++}
 return {days,weeks,shiftRecord,monthRecord,rest}
}
const api={types,clean,id,require,today,date,plus,diff,empty,amount,dec,rub,pay,total,routes,checkName,validAmount,rowsFor,allRows,type,period,correctionEnd,addRows,validateCatalog,mergeCatalog,exportCatalog,exportBackup,importBackup,grouped,goalAmount,monthGoal,monthEarned,salaryProgress,dailyGoal,journalStats};
if(typeof module!=='undefined')module.exports=api;else g.Core=api;
})(globalThis);
