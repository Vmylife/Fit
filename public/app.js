const $=id=>document.getElementById(id), F={kcal:['熱量','kcal'],protein:['蛋白質','g'],carbs:['碳水','g'],fat:['脂肪','g'],sugar:['糖','g'],sodium:['鈉','mg'],fiber:['纖維','g']};
const date=(d=new Date())=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;const offset=(s,n)=>{let d=new Date(s+'T12:00:00');d.setDate(d.getDate()+n);return date(d)};const defaults={goals:{kcal:2300,protein:120,carbs:300,fat:69,sugar:50,sodium:2300,fiber:25},entries:[],weights:[]};let state;try{state=JSON.parse(localStorage.getItem('fitlog-v1'))||structuredClone(defaults)}catch{state=structuredClone(defaults)};let day=date(),draft=[],editing=null,photoData=null,source='manual',note='',mode='manual',photoMode='photo',rev=null,busy=false,reviewId=null;let jobs=[];try{jobs=JSON.parse(localStorage.getItem('fitlog-jobs-v3')||'[]');if(!Array.isArray(jobs))jobs=[]}catch{};for(const x of jobs)if(!x.remote&&(x.status==='running'||x.status==='queued'||x.status==='uploading')){x.status='failed';x.error='舊版任務已中斷，請重新選照片或輸入文字。'}const jobInputs=new Map();let syncing=false,submitting=false;let dismissed=[];try{dismissed=JSON.parse(localStorage.getItem('fitlog-job-dismissed')||'[]');if(!Array.isArray(dismissed))dismissed=[]}catch{};const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const round=x=>Math.round(x*10)/10;const blank=()=>({name:'',portion:'',...Object.fromEntries(Object.keys(F).map(k=>[k,null]))});const favorite=[{name:'福樂超能蛋白 堅果可可',portion:'375 ml',kcal:205,protein:21.4,carbs:24,fat:2.6,sugar:24,sodium:276.4,fiber:null,source:'label'},{name:'茶葉蛋',portion:'1 顆',kcal:75,protein:6.5,carbs:0.5,fat:5,sugar:null,sodium:null,fiber:0,source:'estimate'},{name:'白飯',portion:'熟重 150 g',kcal:195,protein:4,carbs:43,fat:0.4,sugar:null,sodium:null,fiber:0.6,source:'estimate'},{name:'雞胸肉',portion:'熟重 100 g',kcal:165,protein:31,carbs:0,fat:3.6,sugar:0,sodium:null,fiber:0,source:'estimate'}];
function toast(s){$('toast').textContent=s;$('toast').style.display='block';clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('toast').style.display='none',3500)}
function saveJobs(){try{localStorage.setItem('fitlog-jobs-v3',JSON.stringify(jobs))}catch{toast('待確認資料無法寫入本機，請保持網頁開啟')}renderJobs();renderRecommend()}
function persist(){persistRecords();render()}

const SYNC_KEY='fitlog-records-v1';
function recordMap(s){
 const m=new Map();
 for(const e of s.entries||[])m.set('entry:'+e.id,{kind:'entry',key:e.id,value:e});
 for(const x of s.weights||[])m.set('weight:'+x.day,{kind:'weight',key:x.day,value:x});
 for(const k of Object.keys(F))m.set('goal:'+k,{kind:'goal',key:k,value:s.goals[k]??defaults.goals[k]});
 return m;
}
function entryVersion(e){return JSON.stringify([e.items,e.leftoverJobId||null])}
function originalItems(e){return e.leftoverOriginal||e.items}
function consumedItems(base,percent){
 if(base.length!==percent.length||percent.some(p=>typeof p!=='number'||!Number.isFinite(p)||p<0||p>100))throw Error('請確認每項剩食比例（0～100%）');
 return base.map((x,i)=>{const p=percent[i],factor=1-p/100;return {...x,...(x.reference&&p!==0?{referenceAdjusted:true}:{}),portion:p===0?x.portion:(x.portion||'原份量')+' × '+round(100-p)+'%（已吃）',...Object.fromEntries(Object.keys(F).map(k=>[k,factor===0?0:x[k]==null?null:round(x[k]*factor)]))}});
}
function diffRecords(before,after,importOnly=false){
 const a=recordMap(before),b=recordMap(after),ops=[];
 for(const [k,v] of b)if(!a.has(k)||JSON.stringify(a.get(k).value)!==JSON.stringify(v.value))ops.push({...structuredClone(v),id:crypto.randomUUID(),importOnly,...(!importOnly&&v.kind==='entry'&&v.value.leftoverJobId&&a.get(k)?.value?.leftoverJobId!==v.value.leftoverJobId&&a.has(k)?{leftoverExpected:entryVersion(a.get(k).value)}:{})});
 if(!importOnly)for(const [k,v] of a)if(!b.has(k)&&v.kind!=='goal')ops.push({kind:v.kind,key:v.key,value:null,id:crypto.randomUUID(),importOnly:false});
 return ops;
}
function applyRecords(base,ops){
 const m=recordMap(base);
 for(const o of ops){const k=o.kind+':'+o.key;if(o.value===null)m.delete(k);else m.set(k,{kind:o.kind,key:o.key,value:structuredClone(o.value)})}
 const out=structuredClone(defaults);
 for(const v of m.values()){
  if(v.kind==='entry')out.entries.push(v.value);
  else if(v.kind==='weight')out.weights.push(v.value);
  else if(v.kind==='goal'&&Object.hasOwn(F,v.key))out.goals[v.key]=v.value;
 }
 return out;
}
function readEnvelope(){try{const v=JSON.parse(localStorage.getItem(SYNC_KEY)||'null');return v&&v.state&&Array.isArray(v.ops)&&Number.isSafeInteger(v.revision)?v:null}catch{return null}}
let envelope=readEnvelope(),storageOK=true,cloudBusy=false,cloudTimer=null,cloudAgain=false,cloudError='',lastCloudOK=false,lastState;
if(!envelope){
 envelope={state:structuredClone(state),ops:diffRecords(defaults,state,true),revision:-1};
 try{localStorage.setItem(SYNC_KEY,JSON.stringify(envelope))}catch{storageOK=false}
}
state=structuredClone(envelope.state);lastState=structuredClone(state);
function cloudStatus(){
 const n=envelope.ops.length;
 const msg=!storageOK?'本機儲存失敗，請立即匯出備份':!token?'尚未連線・輸入通行密碼即可同步':cloudError?(n?'尚有 '+n+' 筆待同步・':'')+cloudError:cloudBusy?'同步中…':n?'等待同步（'+n+' 筆變更）':lastCloudOK?'已同步至雲端':'等待雲端確認';
 for(const id of ['syncStatus','syncStatusSettings'])if($(id))$(id).textContent=msg;
 if($('syncNow'))$('syncNow').disabled=cloudBusy;
}
function storeEnvelope(next){
 localStorage.setItem(SYNC_KEY,JSON.stringify(next));
 envelope=next;state=structuredClone(next.state);lastState=structuredClone(state);storageOK=true;
}
function persistRecords(){
 const ops=diffRecords(lastState,state);
 const latest=readEnvelope()||envelope;
 const next={...latest,state:applyRecords(latest.state,ops),ops:latest.ops.concat(ops)};
 try{storeEnvelope(next)}catch(e){storageOK=false;cloudStatus();alert('本機儲存失敗，請立即匯出備份；這筆尚未確認儲存。');throw e}
 lastCloudOK=false;cloudStatus();requestSync();
}
function requestSync(){clearTimeout(cloudTimer);cloudTimer=setTimeout(()=>void syncCloud(),250)}
async function syncCloud(){
 if(!token){cloudStatus();return false}
 if(cloudBusy){cloudAgain=true;return false}
 cloudBusy=true;cloudError='';cloudStatus();
 let ok=false;
 try{
  // Bound batch length and byte size; server acknowledges unique operation IDs.
  envelope=readEnvelope()||envelope;
  const ops=[];let size=0;
  for(const o of envelope.ops){const n=JSON.stringify(o).length;if(ops.length&&(ops.length>=40||size+n>450000))break;ops.push(o);size+=n}
  const r=await api('sync','POST',{since:envelope.revision,ops});
  if(!Number.isSafeInteger(r.revision)||!Array.isArray(r.ack)||!(r.rows===null||Array.isArray(r.rows)))throw Error('雲端回應格式錯誤');
  const latest=readEnvelope()||envelope,acked=new Set(r.ack),pending=latest.ops.filter(o=>!acked.has(o.id));
  const snapshot=r.rows!==null&&r.revision>=latest.revision;
  const base=snapshot?applyRecords(defaults,r.rows):latest.state;
  const next={state:applyRecords(base,pending),ops:pending,revision:Math.max(latest.revision,r.revision)};
  const oldGoals=JSON.stringify(state.goals);
  try{storeEnvelope(next)}catch(e){storageOK=false;throw Error('無法儲存同步結果，請匯出備份')}
  lastCloudOK=true;ok=true;render();if(r.conflicts?.length)alert('剩食調整未套用：這筆餐點已在其他裝置修改或刪除，請重新辨識。其他資料已同步。');
  if(oldGoals!==JSON.stringify(state.goals)&&!$('goals').contains(document.activeElement))goals();
  if(pending.length)cloudAgain=true;
  void refreshJobs();
 }catch(e){cloudError=navigator.onLine?'同步未完成：'+e.message:'離線中・恢復網路後自動同步';lastCloudOK=false}
 finally{cloudBusy=false;cloudStatus();if(cloudAgain){cloudAgain=false;if(ok)requestSync()}}
 return ok;
}
function recordPending(id){return envelope.ops.some(o=>o.kind==='entry'&&o.key===id)}
window.addEventListener('online',()=>void syncCloud());
window.addEventListener('pageshow',()=>void syncCloud());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void syncCloud()});
window.addEventListener('storage',e=>{if(e.key!==SYNC_KEY||!e.newValue)return;const latest=readEnvelope();if(!latest)return;const oldGoals=JSON.stringify(state.goals);envelope=latest;state=structuredClone(latest.state);lastState=structuredClone(state);render();if(oldGoals!==JSON.stringify(state.goals)&&!$('goals').contains(document.activeElement))goals();cloudStatus();if(latest.ops.length)requestSync()});
setInterval(()=>{if(!document.hidden&&token)void syncCloud()},30000);

function total(d){const items=state.entries.filter(x=>x.day===d).flatMap(x=>x.items);return Object.fromEntries(Object.keys(F).map(k=>[k,{v:round(items.reduce((s,x)=>s+(x[k]??0),0)),unknown:items.some(x=>x[k]==null)}]))}
function bar(k,t){let a=t[k],g=state.goals[k]||defaults.goals[k];return `<div class="barrow"><div class="between"><span>${F[k][0]}${a.unknown?' *':''}</span><b>${a.v} / ${g} ${F[k][1]}</b></div><div class="bar"><i style="width:${Math.min(100,a.v/g*100)}%"></i></div></div>`}
function render(){ renderJobs();renderRecommend(); $('day').value=day;const t=total(day),g=state.goals.kcal; $('totals').innerHTML=`<div class="hero"><div class="ring" style="--p:${Math.min(100,t.kcal.v/g*100)}%"><div><strong>${Math.round(t.kcal.v/g*100)}%</strong><small>熱量進度</small></div></div><div><small>已攝取${t.kcal.unknown?'（部分未知）':''}</small><strong class="big">${t.kcal.v}</strong><small>/ ${g} kcal · ${t.kcal.v<=g?'剩餘 '+round(g-t.kcal.v):'超過 '+round(t.kcal.v-g)}</small></div></div>${['protein','carbs','fat','sugar','sodium','fiber'].map(k=>bar(k,t)).join('')}<p class="muted">* 有未知數值，合計僅包含已知資料。糖為總糖；糖與鈉參考值不是必須吃滿的目標。</p>`;let es=state.entries.filter(x=>x.day===day);$('count').textContent=es.length+' 筆';$('entries').innerHTML=es.length?es.map(e=>`<div class="entry"><div><small>${esc(e.meal)} · ${e.source==='label'?'營養標示':e.source==='manual'?'手動':'估算'}${e.model?' · '+esc(e.model):''}${e.leftoverJobId?' · 已扣剩食':''}${e.items.some(i=>i.reference?.kind==='official_snapshot')?' · 含官方資料':''}</small><strong>${e.items.map(i=>esc(i.name)).join('＋')}</strong><small>${round(e.items.reduce((s,i)=>s+(i.kcal??0),0))} kcal · 蛋白質 ${round(e.items.reduce((s,i)=>s+(i.protein??0),0))} g${e.items.some(i=>i.kcal==null||i.protein==null)?'（部分未知）':''}</small></div><div class="tools entrytools"><button data-left="${esc(e.id)}">${e.leftoverJobId?'重拍剩食':'拍剩食'}</button><button data-edit="${esc(e.id)}">修改</button><button data-del="${esc(e.id)}">刪除</button></div></div>`).join(''):'<div class="empty">還沒有飲食紀錄，拍下第一餐吧！</div>';$('favorites').innerHTML=favorite.map((f,i)=>`<button data-fav="${i}">＋ ${esc(f.name)}</button>`).join('');$('week').innerHTML=Array.from({length:7},(_,i)=>{let d=offset(date(),i-6),t=total(d);return `<div class="weekrow"><span>${d.slice(5)}</span><div class="bar"><i style="width:${Math.min(100,t.kcal.v/g*100)}%"></i></div><span>${t.kcal.v} kcal<br>${t.protein.v} g 蛋白質${t.kcal.unknown||t.protein.unknown?' *':''}</span></div>`}).join('');$('bodylist').innerHTML=[...state.weights].sort((a,b)=>b.day.localeCompare(a.day)).map(w=>`<div class="entry"><div>${esc(w.day)}<br><small>體重 ${esc(w.weight??'—')} kg · 腰圍 ${esc(w.waist??'—')} cm</small></div><button data-bodydel="${esc(w.day)}">刪除</button></div>`).join('')||'<p class="muted">尚無紀錄</p>'}
function goals(){ $('goals').innerHTML=Object.keys(F).map(k=>`<label>${F[k][0]} (${F[k][1]})<input name="${k}" type="number" required min="1" max="50000" step="any" value="${state.goals[k]||defaults.goals[k]}"></label>`).join('')+'<button class="primary">儲存目標</button>'}
let draftLookup=null;
function openEditor(m,e=null,f=null){draftLookup=e?.lookup?structuredClone(e.lookup):null;reviewId=null;mode=m;$('meal').disabled=false;$('leftoverHint').hidden=true;$('description').placeholder='例如：雞腿去皮、飯半碗';editing=e?.id||null;draft=e?structuredClone(e.items):f?[structuredClone(f)]:[blank()];source=e?.source||f?.source||'manual';note=e?.note||'';photoData=null;$('editTitle').textContent=e?'修改飲食':m==='manual'?'新增飲食':'AI 飲食辨識';$('aiTools').hidden=m==='manual';$('preview').hidden=true;$('preview').removeAttribute('src');$('description').value='';$('aiStatus').textContent='';$('runAI').disabled=false;$('runAI').textContent=m==='label'?'開始讀取營養標示':'開始 AI 辨識';$('editItems').hidden=m!=='manual';$('addItem').hidden=m!=='manual';$('save').hidden=m!=='manual';busy=false;$('meal').value=e?.meal||(['早餐','午餐','晚餐','點心'][new Date().getHours()<11?0:new Date().getHours()<15?1:new Date().getHours()<21?2:3]);drawDraft();drawLookup();$('editor').showModal()}
function safeReferenceUrl(u){try{const a=new URL(u);return a.protocol==='https:'&&!a.username&&!a.password&&String(u).length<=1500?a.href:null}catch{return null}}
function referenceLink(s){const u=safeReferenceUrl(s?.url);return u?'<a href="'+esc(u)+'" target="_blank" rel="noopener noreferrer">'+esc(s.title||'資料來源')+'</a>':''}
function nutrientSource(x,k){const r=x.reference;if(r?.kind!=='official_snapshot')return '';if(r.fields?.includes(k))return x.referenceAdjusted?'官方換算':'官方';if(r.estimatedFields?.includes(k)&&x[k]!=null)return 'AI 估算';if(r.manualFields?.includes(k)&&x[k]!=null)return '手動';return ''}
function referenceInfo(x){
 const r=x.reference;if(!r||r.kind!=='official_snapshot')return '';
 const names=(r.fields||[]).filter(k=>Object.hasOwn(F,k)).map(k=>F[k][0]).join('、');
 const estimated=(r.estimatedFields||[]).filter(k=>Object.hasOwn(F,k)&&x[k]!=null).map(k=>F[k][0]).join('、');
 return '<p class="muted referenceNote">官方資料快照 · '+esc(names)+' · '+esc(r.checked)+(estimated?'<br>AI 估算 · '+esc(estimated):'')+'<br>'+referenceLink(r)+'<br>'+esc(r.assumption||'')+(x.referenceAdjusted?'（已按剩食比例換算，非原杯數值）':'')+'</p>';
}
function drawLookup(){
 const el=$('lookupInfo'),r=draftLookup;el.hidden=!r;
 if(!r){el.innerHTML='';return}
 const sources=(r.sources||[]).map(referenceLink).filter(Boolean).join('<br>');
 const queries=(r.queries||[]).map(q=>'<a target="_blank" rel="noopener noreferrer" href="https://www.google.com/search?q='+esc(encodeURIComponent(q))+'">'+esc(q)+'</a>').join('<br>');
 el.innerHTML='<b>'+(r.status==='review'?'聯網查證・待核對':'聯網查證狀態')+'</b>'+(r.model?'<p class="muted">聯網搜尋模型：'+esc(r.model)+'</p>':'')+'<p style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(r.message||'')+'</p>'+(sources?'<p>搜尋引用來源<br>'+sources+'</p>':'')+(queries?'<p>Google 搜尋建議<br>'+queries+'</p>':'')+(r.status==='review'?'<p class="muted">尚未自動覆蓋原估算；核對品名、份量與官網後可手動修改。'+(r.customized?'有客製化資訊，原配方可能不適用。':'')+'</p>':'');
}
function drawDraft(){ $('editItems').innerHTML=draft.map((x,i)=>`<div class="editcard" data-item="${i}"><div class="between"><b>食物 ${i+1}</b><button data-remove="${i}" class="sub">移除</button></div><label>食物名稱<input data-key="name" value="${esc(x.name)}" placeholder="例：雞腿便當"></label><label>份量<input data-key="portion" value="${esc(x.portion)}" placeholder="例：1 份"></label>${referenceInfo(x)}${source!=='label'&&!state.entries.find(e=>e.id===editing)?.leftoverJobId?`<button type="button" class="sub" data-recheck="${i}">重新查證營養</button><small class="muted">品牌或杯型有誤？先改上方品名、份量，再查證。</small>`:''}<div class="nums">${Object.keys(F).map(k=>`<label>${F[k][0]} (${F[k][1]}) <small data-nutrient-source="${k}" class="muted">${esc(nutrientSource(x,k))}</small><input data-key="${k}" type="number" min="0" max="100000" step="any" placeholder="未知" value="${esc(x[k])}"></label>`).join('')}</div></div>`).join('');$('note').textContent=note+(source==='estimate'?'　營養估算，請確認份量。':'')}
$('editItems').oninput=e=>{let el=e.target,k=el.dataset.key;if(!k)return;let i=+el.closest('[data-item]').dataset.item;const before=draft[i][k];draft[i][k]=k==='name'||k==='portion'?el.value:el.value===''?null:Number(el.value);if(before!==draft[i][k]&&['name','portion'].includes(k)&&draftLookup){draftLookup=null;drawLookup()}if(draft[i].reference&&before!==draft[i][k]){
 const item=draft[i],r=item.reference,card=el.closest('[data-item]');
 if(['name','portion'].includes(k)){delete item.reference;}
 else{
  r.fields=(r.fields||[]).filter(f=>f!==k);
  r.estimatedFields=(r.estimatedFields||[]).filter(f=>f!==k);
  r.manualFields=[...new Set([...(r.manualFields||[]),k])];
  if(!r.fields.length)delete item.reference;
 }
 const p=card.querySelector('.referenceNote');if(p){const html=referenceInfo(item);if(html)p.outerHTML=html;else p.remove();}
 for(const badge of card.querySelectorAll('[data-nutrient-source]'))badge.textContent=nutrientSource(item,badge.dataset.nutrientSource);
 }};
async function recheckDraft(i){
 if(busy||!draft[i])return;
 const item=draft[i];if(!item.name.trim()||!item.portion.trim())return toast('請先填寫完整品牌、品名及份量');
 if(!token)return toast('請先設定 App 通行密碼');
 if(state.entries.find(e=>e.id===editing)?.leftoverJobId)return toast('已扣剩食的餐點請手動調整');
 busy=true;const controls=[...$('editItems').querySelectorAll('input,button'),$('close'),$('save'),$('addItem'),$('meal')];for(const c of controls)c.disabled=true;
 const b=$('editItems').querySelector('[data-recheck="'+i+'"]');if(b)b.textContent='查證中…';
 try{const r=await api('recheck','POST',{item});if(!r.items?.[0])throw Error('查證結果格式不符');draft[i]=r.items[0];draftLookup=r.lookup||null;note=[note,r.note].filter(Boolean).join('\n');drawDraft();drawLookup();toast(draft[i].reference?'已套用官方資料，其他營養仍為估算':'查證完成，請核對結果')}
 catch(e){toast(e.message)}finally{busy=false;for(const c of controls)c.disabled=false;if(b&&b.isConnected)b.textContent='重新查證營養'}
}
$('editItems').onclick=e=>{if(busy)return;if(e.target.dataset.recheck!==undefined){void recheckDraft(+e.target.dataset.recheck);return}if(e.target.dataset.remove!==undefined){draft.splice(+e.target.dataset.remove,1);drawDraft()}};$('addItem').onclick=()=>{draft.push(blank());drawDraft()};$('close').onclick=()=>{if(!busy)$('editor').close()};$('editor').addEventListener('cancel',e=>{if(busy)e.preventDefault()});$('save').onclick=()=>{if(busy)return;let items=draft.filter(x=>x.name.trim());if(!items.length)return toast('請輸入食物名稱');if(items.some(x=>Object.keys(F).some(k=>x[k]!==null&&(!Number.isFinite(x[k])||x[k]<0||x[k]>100000))))return toast('營養數值不正確');let old=state.entries.find(x=>x.id===editing);let pending=jobs.find(x=>x.id===reviewId);let e={...(old||{}),id:editing||pending?.id||crypto.randomUUID(),day:old?.day||pending?.day||day,meal:$('meal').value,source,note,items,lookup:draftLookup,...(pending?.result?.model?{model:pending.result.model}:old?.model?{model:old.model}:{})};state.entries=state.entries.filter(x=>x.id!==e.id).concat(e);persist();if(pending){jobs=jobs.filter(x=>x.id!==pending.id);jobInputs.delete(pending.id);/* Cloud transaction dismisses the confirmed job only after the meal is saved. */saveJobs()}reviewId=null;$('editor').close();toast('已儲存')};
let leftoverEntry=null,leftoverReview=null;
$('entries').onclick=e=>{const leftId=e.target.dataset.left;if(leftId){const old=state.entries.find(x=>x.id===leftId);if(!old)return;if(jobs.some(x=>x.mode==='leftover'&&x.status!=='failed'&&(x.leftoverEntryId===leftId||x.result?.leftover?.entryId===leftId)))return toast('已有剩食任務待完成或確認');leftoverEntry=structuredClone(old);choosePhoto('leftover');return}let id=e.target.dataset.edit;if(id)openEditor('manual',state.entries.find(x=>x.id===id));id=e.target.dataset.del;if(id&&confirm('刪除此餐紀錄？')){state.entries=state.entries.filter(x=>x.id!==id);persist()}};$('favorites').onclick=e=>{if(e.target.dataset.fav!==undefined)openEditor('manual',null,favorite[+e.target.dataset.fav])};$('manualBtn').onclick=()=>openEditor('manual');$('textBtn').onclick=()=>openEditor('text');function choosePhoto(m){if(m!=='leftover')leftoverEntry=null;photoMode=m;$('photo').value='';$('photo').click()}$('photoBtn').onclick=()=>choosePhoto('photo');$('labelBtn').onclick=()=>choosePhoto('label');
async function resize(file){const u=URL.createObjectURL(file);try{const img=new Image();img.src=u;await img.decode();let max=photoMode==='label'?1500:1100,c=document.createElement('canvas'),url='';for(let attempt=0;attempt<4;attempt++){let scale=Math.min(1,max/Math.max(img.width,img.height));c.width=Math.max(1,Math.round(img.width*scale));c.height=Math.max(1,Math.round(img.height*scale));let ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);url=c.toDataURL('image/jpeg',photoMode==='label'?0.82:0.75);if(url.length<450000)break;max=Math.round(max*0.75)}if(url.length>1500000)throw Error('照片太大');return {mime:'image/jpeg',data:url.split(',')[1],url}}finally{URL.revokeObjectURL(u)}}$('photo').onchange=async()=>{if(!$('photo').files[0])return;try{const p=await resize($('photo').files[0]);openEditor(photoMode);if(photoMode==='leftover'){if(!leftoverEntry){$('editor').close();return toast('請重新選取原餐點')}$('editTitle').textContent='拍攝剩食・'+leftoverEntry.meal;$('meal').value=leftoverEntry.meal;$('meal').disabled=true;$('runAI').textContent='辨識剩食並扣除';$('description').placeholder='例如：白飯剩一半，雞腿只剩骨頭';$('leftoverHint').hidden=false;}photoData={mime:p.mime,data:p.data};$('preview').src=p.url;$('preview').hidden=false}catch{toast('照片無法讀取，請改用 JPEG 或 PNG')}};
let token=localStorage.getItem('fitlog-token')||'';$('token').value=token;async function api(path,method='GET',data){if(!token)throw Error('請先到設定輸入 App 通行密碼');const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),145000);try{let r;try{r=await fetch('/api/'+path,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},cache:'no-store',signal:controller.signal,...(data?{body:JSON.stringify(data)}:{})})}catch(e){throw Error(controller.signal.aborted?'請求超過時間，請重新辨識':'連線中斷（'+e.message+'），請確認網路後重試')}let j;try{j=await r.json()}catch{throw Error('後端 HTTP '+r.status+'（非 JSON 回應），請確認 Cloudflare 部署及 Logs')};if(!r.ok)throw Error(j.error||'HTTP '+r.status);return j}finally{clearTimeout(timer)}}
function renderJobs(){
 const el=$('jobs');if(!el)return;
 const visible=jobs.filter(x=>!state.entries.some(e=>e.id===x.id||e.leftoverJobId===x.id)&&!dismissed.includes(x.id));
 el.hidden=!visible.length;
 el.innerHTML=visible.length?'<h2>AI 辨識任務 <small>'+visible.length+' 筆</small></h2>'+visible.map(x=>{
 const status={uploading:'上傳照片中・請勿關閉',queued:'雲端排隊中・可關閉 App',running:'雲端辨識中・可關閉 App',ready:'辨識完成・待確認',failed:'辨識失敗'}[x.status]||'未知';
 const items=x.result?.items||[],sum=k=>round(items.reduce((s,i)=>s+(i[k]??0),0));
 const details=x.status==='ready'&&x.mode==='recommend'?'三種餐點搭配已完成・'+esc(x.result.model||''):x.status==='ready'&&x.mode==='leftover'?'剩食比例已估算，請確認各食物剩餘量<br>'+esc(x.result.model||''):x.status==='ready'?esc(items.map(i=>i.name).join('＋')||'沒有辨識到食物')+'<br>'+sum('kcal')+' kcal · 蛋白質 '+sum('protein')+' g'+(items.some(i=>i.kcal==null||i.protein==null)?'（部分未知）':'')+'<br>'+esc(x.result.model||'')+(x.result.attempts?.length?'<br>備用原因：'+esc(x.result.attempts.join('；')):''):x.status==='failed'?esc(x.error):x.mode==='recommend'?'依今日營養與目標規劃下一餐':x.mode==='label'?'營養標示 · Flash Lite 優先':x.mode==='text'?'常吃食物查表／高階 AI':'精準模式 · Hydrogen 優先';
 return '<div class="entry job"><div><small>'+esc(x.day)+' · '+esc(x.meal)+'</small><strong>'+(x.status==='running'?'<span class="spinner"></span> ':'')+ (x.mode==='recommend'?'下一餐・':x.mode==='leftover'?'剩食・':'')+(x.mode==='recommend'&&x.status==='ready'?'推薦完成':status)+'</strong><small>'+details+'</small></div><div class="tools">'+(x.status==='ready'?'<button data-review="'+esc(x.id)+'">'+(x.mode==='recommend'?'查看':'確認')+'</button>':x.status==='failed'&&(x.retryable||jobInputs.has(x.id))?'<button data-retry="'+esc(x.id)+'">重試</button>':'')+(['running','queued','uploading'].includes(x.status)?'':'<button data-drop="'+esc(x.id)+'">移除</button>')+'</div></div>';
 }).join(''):'';
}
function storeDismissed(){localStorage.setItem('fitlog-job-dismissed',JSON.stringify(dismissed))}
async function dismissRemote(id){
 if(!dismissed.includes(id)){dismissed.push(id);try{storeDismissed()}catch{}}
 try{await api('jobs/'+id,'DELETE');dismissed=dismissed.filter(x=>x!==id);try{storeDismissed()}catch{}}catch{/* retry next refresh */}
}
async function refreshJobs(){
 if(!token||syncing)return;syncing=true;
 try{
  const r=await api('jobs');const incoming=r.jobs||[];
  const before=new Map(jobs.map(x=>[x.id,x.status]));
  const local=jobs.filter(x=>!incoming.some(y=>y.id===x.id)).filter(x=>!x.remote||x.status==='uploading'||x.status==='failed'||(['queued','running'].includes(x.status)&&Date.now()-(x.acceptedAt||0)<30000));for(const x of local){if(x.remote&&x.status==='uploading'&&!jobInputs.has(x.id)){x.status='failed';x.error='上次上傳未收到雲端確認，請重新選照片或輸入文字。'}}
  jobs=local.concat(incoming.filter(x=>!dismissed.includes(x.id)&&!state.entries.some(e=>e.id===x.id||e.leftoverJobId===x.id)));
  for(const x of incoming){if(x.status==='ready'&&['queued','running','uploading'].includes(before.get(x.id)))toast('雲端辨識完成，請到首頁確認');if(['queued','running','ready','failed'].includes(x.status))jobInputs.delete(x.id)}
  saveJobs();$('jobStatus').textContent='雲端辨識已連線';
  for(const id of [...new Set([...dismissed,...incoming.filter(x=>state.entries.some(e=>e.id===x.id)&&!recordPending(x.id)&&envelope.revision>=0).map(x=>x.id)])])void dismissRemote(id);
 }catch(e){$('jobStatus').textContent='雲端任務：'+e.message}finally{syncing=false}
}
async function uploadJob(task,input){
 task.status='uploading';task.error='';saveJobs();
 try{
  const r=await api('jobs','POST',{id:task.id,day:task.day,meal:task.meal,mode:task.mode,input});
  if(!r.accepted)throw Error('伺服器未確認收到任務');
  const current=jobs.find(x=>x.id===task.id);
  if(current&&current.status==='uploading'){current.status=r.status==='ready'?'queued':r.status||'queued';current.acceptedAt=Date.now();}
  jobInputs.delete(task.id);saveJobs();toast('已交給雲端，現在可以關閉 App');void refreshJobs();
 }catch(e){
  const current=jobs.find(x=>x.id===task.id);
  if(current&&current.status==='uploading'){current.status='failed';current.error='尚未確認雲端收到：'+e.message;saveJobs()}
  toast('尚未確認上傳成功，請檢查首頁');void refreshJobs();
 }
}
const retrying=new Set();
async function retryRemote(x,b){
 if(retrying.has(x.id))return;retrying.add(x.id);b.disabled=true;
 try{const r=await api('jobs/'+x.id+'/retry','POST');if(!r.accepted)throw Error('未收到重試確認');const current=jobs.find(t=>t.id===x.id);if(current&&current.status==='failed'){current.status=r.status;current.error='';current.acceptedAt=Date.now();saveJobs()}toast('已交給雲端重試，可關閉 App');void refreshJobs()}
 catch(e){toast(e.message)}finally{retrying.delete(x.id);b.disabled=false}
}
$('jobs').onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 const id=b.dataset.review||b.dataset.retry||b.dataset.drop,x=jobs.find(t=>t.id===id);if(!x)return;
 if(b.dataset.review&&x.status==='ready'){
  if(x.mode==='recommend'){openRecommend(x);return}
  if(x.mode==='leftover'){openLeftoverReview(x);return}
  const detail=[x.result.note,'資料來源：'+x.result.model,x.result.attempts?.length?'切換原因：'+x.result.attempts.join('；'):''].filter(Boolean).join('\n');
  openEditor('manual',{id:x.id,items:x.result.items,source:x.result.source,note:detail,meal:x.meal,lookup:x.result.lookup});
  editing=null;reviewId=x.id;$('editTitle').textContent='確認 AI 辨識結果';
 }else if(b.dataset.retry&&x.status==='failed'){if(x.retryable){void retryRemote(x,b)}else if(jobInputs.has(id)){void uploadJob(x,jobInputs.get(id))}}
 else if(b.dataset.drop&&!['running','queued','uploading'].includes(x.status)){
  if(x.status==='ready'&&!confirm('放棄這份尚未儲存的辨識結果？'))return;
  jobs=jobs.filter(t=>t.id!==id);jobInputs.delete(id);if(x.remote)void dismissRemote(id);saveJobs()
 }
};
async function runAI(){
 if(submitting)return;
 const desc=$('description').value.trim();if(!desc&&!photoData)return toast('請輸入食物描述');
 if(!token)return toast('請先到設定輸入 App 通行密碼');
 if(jobs.filter(x=>['running','queued','uploading'].includes(x.status)).length>=5)return toast('目前最多 5 筆處理中任務');
 const isLeft=mode==='leftover',old=isLeft?leftoverEntry:null;
 if(isLeft&&(!old||!photoData))return toast('請選擇剩食照片');
 const id=crypto.randomUUID(),task={id,day:old?.day||day,meal:old?.meal||$('meal').value,mode,status:'uploading',remote:true,...(old?{leftoverEntryId:old.id}:{})};
 const input={text:(mode==='label'?'優先讀取營養標示。 ':'')+desc,image:photoData,...(old?{leftover:{entryId:old.id,baseVersion:entryVersion(old),originalItems:originalItems(old)}}:{})};
 jobInputs.set(id,input);jobs.push(task);saveJobs();
 $('editor').close();document.querySelector('nav [data-page="home"]').click();
 toast('正在上傳至雲端，收到成功通知後即可關閉');submitting=true;
 try{await uploadJob(task,input)}finally{submitting=false}
}
function openLeftoverReview(job){
 const r=job.result,info=r?.leftover,old=state.entries.find(e=>e.id===info?.entryId);
 if(!info||!old||entryVersion(old)!==info.baseVersion||!Array.isArray(r.remaining))return toast('原餐點已修改或刪除，請移除這筆任務並重新拍剩食');
 leftoverReview={jobId:job.id,info,percent:r.remaining.slice(),note:r.note,model:r.model};
 $('leftRows').innerHTML=info.originalItems.map((x,i)=>'<label>'+esc(x.name)+' · '+esc(x.portion||'原份量')+'<input type="number" min="0" max="100" step="any" data-percent="'+i+'" placeholder="待確認（0～100）" value="'+esc(r.remaining[i])+'"><small>剩餘百分比（0 = 吃完，100 = 完全沒吃）</small></label>').join('');
 $('leftNote').textContent=(r.note||'')+' · '+(r.model||'');updateLeftSummary();$('leftDialog').showModal();
}
function updateLeftSummary(){
 const r=leftoverReview;if(!r)return;
 try{
  const items=consumedItems(r.info.originalItems,r.percent);
  const sum=(a,k)=>round(a.reduce((s,i)=>s+(i[k]??0),0));
  $('leftSummary').textContent=['kcal','protein','carbs','fat'].map(k=>{const original=sum(r.info.originalItems,k),eaten=sum(items,k),unknown=items.some(i=>i[k]==null)||r.info.originalItems.some(i=>i[k]==null);return F[k][0]+'：'+original+' → '+eaten+' '+F[k][1]+'（扣 '+round(original-eaten)+'）'+(unknown?'＊':'')}).join('\\n').replace(/\\n/g,'\n');
  $('leftConfirm').disabled=false;
 }catch{$('leftSummary').textContent='請填寫所有剩食比例，才能計算實際攝取。';$('leftConfirm').disabled=true}
}
$('leftRows').oninput=e=>{const i=e.target.dataset.percent;if(i===undefined||!leftoverReview)return;leftoverReview.percent[+i]=e.target.value===''?null:Number(e.target.value);updateLeftSummary()};
$('leftClose').onclick=()=>$('leftDialog').close();
$('leftConfirm').onclick=()=>{
 const r=leftoverReview;if(!r)return;
 const old=state.entries.find(e=>e.id===r.info.entryId);
 if(!old||entryVersion(old)!==r.info.baseVersion){$('leftDialog').close();return toast('原餐點已變更，請重新拍攝')}
 let items;try{items=consumedItems(r.info.originalItems,r.percent)}catch(e){return toast(e.message)}
 const updated={...old,items,leftoverOriginal:r.info.originalItems,leftoverJobId:r.jobId,leftoverPercent:r.percent.slice(),leftoverNote:r.note,leftoverModel:r.model,source:'estimate'};
 state.entries=state.entries.map(e=>e.id===old.id?updated:e);
 try{persist()}catch{return}
 jobs=jobs.filter(x=>x.id!==r.jobId);saveJobs();$('leftDialog').close();leftoverReview=null;toast('已更新實際攝取，正在同步');
};


function recommendSnapshot(d,meal,preference,detail=''){
 return {day:d,meal,preference,detail:detail.trim().slice(0,300),totals:total(d),goals:Object.fromEntries(Object.keys(F).map(k=>[k,state.goals[k]??defaults.goals[k]])),foods:state.entries.filter(e=>e.day===d).flatMap(e=>e.items.map(i=>String(i.name||'').slice(0,100))).slice(0,30)};
}
function nutritionSignature(c){return JSON.stringify([c.day,Object.keys(F).map(k=>[c.totals[k]?.v,c.totals[k]?.unknown,c.goals[k]]),c.foods])}
function recommendIsStale(c){return !c||nutritionSignature(c)!==nutritionSignature(recommendSnapshot(c.day,c.meal,c.preference,c.detail))}
function renderRecommend(){
 const el=$('recommendGap');if(!el)return;
 const t=total(day);el.textContent=['kcal','protein','fiber'].map(k=>F[k][0]+' '+round(Math.max(0,(state.goals[k]||defaults.goals[k])-t[k].v))+' '+F[k][1]+(t[k].unknown?'*':'')).join(' · ');
 const pending=jobs.some(x=>x.day===day&&x.mode==='recommend'&&['queued','running','uploading'].includes(x.status));
 $('recommendBtn').disabled=pending||day!==date();
 $('recommendBtn').textContent=day!==date()?'僅今日可產生推薦':pending?'AI 規劃中…':'AI 推薦下一餐';
 $('recommendPending').textContent=day!==date()?'切回今天即可使用。':jobs.some(x=>x.day===day&&x.status==='ready'&&x.mode==='recommend')?'已有推薦可在下方 AI 任務查看。':'依已確認的紀錄計算；* 含未知營養，差額僅供參考。';
}
$('recommendBtn').onclick=()=>{
 if(day!==date())return;
 const hour=new Date().getHours(),meal=hour<10?'早餐':hour<14?'午餐':hour<20?'晚餐':'點心';
 $('recMeal').value=meal;$('recPreference').value='不限';$('recDetail').value='';$('recSetup').showModal();
};
$('recCancel').onclick=()=>$('recSetup').close();
$('recForm').onsubmit=async e=>{
 e.preventDefault();if(submitting)return;
 if(!token)return toast('請先到設定輸入 App 通行密碼');
 if(day!==date())return toast('請切回今天');
 if(jobs.filter(x=>['running','queued','uploading'].includes(x.status)).length>=5)return toast('目前最多 5 筆處理中任務');
 const meal=$('recMeal').value,preference=$('recPreference').value,detail=$('recDetail').value;
 const context=recommendSnapshot(day,meal,preference,detail);
 const id=crypto.randomUUID(),task={id,day,meal,mode:'recommend',status:'uploading',remote:true};
 const input={text:'推薦下一餐',recommendation:context};
 jobInputs.set(id,input);jobs.push(task);saveJobs();renderRecommend();$('recSetup').close();submitting=true;
 try{await uploadJob(task,input)}finally{submitting=false;renderRecommend()}
};
function openRecommend(job){
 const r=job.result,c=r?.context;
 if(!c||!Array.isArray(r.options))return toast('推薦資料不完整，請重新產生');
 const stale=recommendIsStale(c)||c.day!==date();
 $('recTitle').textContent=c.meal+'推薦 · '+c.day;
 $('recWarning').textContent=stale?'今日紀錄或目標已變更（或日期已過），請重新產生推薦。':'依當時已確認紀錄及目標估算，三種方案擇一即可。';
 $('recOptions').innerHTML=r.options.map((o,i)=>{
  const sums=Object.fromEntries(Object.keys(F).map(k=>[k,{v:round(o.items.reduce((s,x)=>s+(x[k]??0),0)),unknown:o.items.some(x=>x[k]==null)}]));
  const metrics=Object.keys(F).map(k=>'<div><small>'+F[k][0]+'</small><b>'+sums[k].v+' '+F[k][1]+(sums[k].unknown?'*':'')+'</b></div>').join('');
  const after=['kcal','protein','fiber'].map(k=>F[k][0]+' '+round(c.totals[k].v+sums[k].v)+' / '+c.goals[k]+' '+F[k][1]+(c.totals[k].unknown||sums[k].unknown?'*':'')).join(' · ');
  return '<div class="panel recoption"><h2>'+ (i+1)+'. '+esc(o.title)+'</h2><p>'+esc(o.reason)+'</p><ul>'+o.items.map(x=>'<li>'+esc(x.name)+' · '+esc(x.portion)+'</li>').join('')+'</ul><div class="recmetrics">'+metrics+'</div><p class="muted">若吃完這份，當日合計（依推薦當時）：'+esc(after)+'</p></div>';
 }).join('');
 $('recNote').textContent=(r.note||'')+' · '+(r.model||'')+'。* 含未知數值，合計僅含已知資料。推薦不等於已食用，不會新增飲食紀錄。';
 $('recResult').showModal();
}
$('recClose').onclick=()=>$('recResult').close();

$('runAI').onclick=runAI;
$('refreshJobs').onclick=()=>void refreshJobs();
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshJobs()});
window.addEventListener('pageshow',()=>void refreshJobs());
let lastPoll=0;setInterval(()=>{if(document.hidden||!token)return;const active=jobs.some(x=>x.remote&&['queued','running','uploading'].includes(x.status));if(active||Date.now()-lastPoll>=20000){lastPoll=Date.now();void refreshJobs()}},5000);
function setDay(d){if(!d)return;day=d;render()}$('day').onchange=e=>setDay(e.target.value);$('prev').onclick=()=>setDay(offset(day,-1));$('next').onclick=()=>setDay(offset(day,1));$('today').onclick=()=>setDay(date());$('bodydate').value=date();$('bodyform').onsubmit=e=>{e.preventDefault();let d=$('bodydate').value,w=$('weight').value===''?null:+$('weight').value,z=$('waist').value===''?null:+$('waist').value;if(w===null&&z===null)return toast('請輸入體重或腰圍');let old=state.weights.find(x=>x.day===d);state.weights=state.weights.filter(x=>x.day!==d).concat({day:d,weight:w??old?.weight??null,waist:z??old?.waist??null});persist();toast('已儲存')};$('bodylist').onclick=e=>{let d=e.target.dataset.bodydel;if(d&&confirm('刪除這筆體態紀錄？')){state.weights=state.weights.filter(x=>x.day!==d);persist()}};$('goals').onsubmit=e=>{e.preventDefault();state.goals=Object.fromEntries([...new FormData(e.target)].map(([k,v])=>[k,+v]));persist();toast('目標已更新')};
$('connect').onclick=async()=>{
 token=$('token').value.trim();localStorage.setItem('fitlog-token',token);rev=null;lastCloudOK=false;cloudStatus();
 try{const r=await api('status');$('status').textContent='AI：'+(r.ai?'已設定':'未設定')+'；自動雲端同步：'+(r.autosync?'已啟用':'未啟用')+'；背景辨識：'+(r.background?'已啟用':'未啟用');if(r.background)void refreshJobs();if(r.autosync)void syncCloud();void refreshUsage()}
 catch(e){$('status').textContent=e.message;cloudStatus()}
};
$('syncNow').onclick=()=>void syncCloud();

let usageData=null,usageBusy=false,usageLimits={};
try{const q=JSON.parse(localStorage.getItem('fitlog-quota-limits-v1')||'{}');if(q&&typeof q==='object'&&!Array.isArray(q))usageLimits=q}catch{}
const quotaKeys=['rpd','rpm','tpm'];
function quotaLimit(m,k){const n=usageLimits[m.id]?.[k]??m.defaults[k];return Number.isSafeInteger(n)&&n>=0?n:null}
function usageDate(t){return new Date(t).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false})}
function usageStatus(v){return v==='pending'?'尚未取得回應':v==='timeout'?'逾時':v==='network'?'連線失敗':v==='429'?'429 額度／頻率限制':/^2[0-9]{2}$/.test(v)?'HTTP '+v+' 成功':'HTTP '+v}
function drawUsage(){
 const r=usageData;if(!r)return;
 $('usageTime').textContent='額度日（美西）：'+r.day+'｜下次重置（台灣）：'+usageDate(r.reset)+'｜統計自 '+usageDate(r.started)+' 起';
 $('usageRows').innerHTML=r.models.map(m=>{
  const limit=quotaLimit(m,'rpd'),rpm=quotaLimit(m,'rpm'),tpm=quotaLimit(m,'tpm');
  const remaining=limit===null?'未設定':Math.max(0,limit-m.attempts)+' 次';
  const pct=limit>0?Math.min(100,m.attempts/limit*100):0;
  const label=(v,l)=>v.toLocaleString('zh-TW')+' / '+(l===null?'未設定':l.toLocaleString('zh-TW'));
  return '<div class="quota-row"><strong>'+esc(m.id)+'</strong><small class="muted">'+esc(m.role)+'</small><div class="between"><span>今日呼叫 '+label(m.attempts,limit)+'</span><b>估計剩 '+remaining+'</b></div><progress max="100" value="'+pct+'"></progress><small>最近 60 秒：'+label(m.rpm,rpm)+' 次 · 輸入 Token '+label(m.tpm,tpm)+(m.unknownMinute?'（'+m.unknownMinute+' 次未知）':'')+'</small><small>聯網搜尋呼叫：'+(m.searchCalls||0)+' 次</small><small>成功 HTTP 2xx：'+m.success+' · 429：'+m.limited+' · 其他錯誤：'+Math.max(0,m.attempts-m.success-m.limited-m.pending)+' · 未回應：'+m.pending+'</small><small>今日已知 Token（輸入／總計）：'+m.inputTokens.toLocaleString('zh-TW')+' / '+m.totalTokens.toLocaleString('zh-TW')+(m.unknownTokens?'（'+m.unknownTokens+' 次輸入未知）':'')+'</small><small>最近呼叫：'+(m.last?esc(usageStatus(m.last.status))+' · '+esc(usageDate(m.last.ts)):'尚無紀錄')+'</small><details><summary>調整參考額度</summary><div class="quota-inputs">'+quotaKeys.map(k=>'<label>'+({rpd:'每日次數',rpm:'每分鐘次數',tpm:'每分鐘輸入 Token'}[k])+'<input type="number" min="0" max="1000000000" step="1" data-model="'+esc(m.id)+'" data-quota="'+k+'" value="'+esc(quotaLimit(m,k))+'" placeholder="未知"></label>').join('')+'</div></details></div>';
 }).join('');
}
async function refreshUsage(){
 if(usageBusy)return;if(!token){$('usageMessage').textContent='請先設定 App 通行密碼';return}
 usageBusy=true;$('usageRefresh').disabled=true;$('usageMessage').textContent='讀取雲端統計中…';
 try{const r=await api('usage');if(!Array.isArray(r.models)||r.scope!=='fitlog_only')throw Error('統計格式不符');usageData=r;drawUsage();$('usageMessage').textContent='最後更新 '+usageDate(r.now)+'｜雲端版本 '+(r.backendVersion||'舊版')}
 catch(e){let version='';try{const s=await api('status');version='｜Worker '+(s.workerVersion||'舊版／未回報版本')}catch{}$('usageMessage').textContent='無法更新：'+e.message+version+(usageData?'（下方為上次資料）':'')}
 finally{usageBusy=false;$('usageRefresh').disabled=false}
}
$('usageRefresh').onclick=()=>void refreshUsage();
$('usageRows').onchange=e=>{
 const el=e.target,id=el.dataset.model,k=el.dataset.quota;if(!id||!quotaKeys.includes(k)||!usageData?.models.some(m=>m.id===id))return;
 const n=el.value===''?null:Number(el.value);
 if(n!==null&&(!Number.isSafeInteger(n)||n<0||n>1000000000)){toast('額度必須為非負整數');return}
 const old=usageLimits[id]||{};if(n===null)delete old[k];else old[k]=n;usageLimits[id]=old;
 try{localStorage.setItem('fitlog-quota-limits-v1',JSON.stringify(usageLimits))}catch{toast('額度設定無法儲存')}
 drawUsage();
};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('settings').hidden)void refreshUsage()});
setInterval(()=>{if(!document.hidden&&!$('settings').hidden&&token&&!$('usageRows').contains(document.activeElement)&&!$('usageRows').querySelector('details[open]'))void refreshUsage()},30000);

function validate(s){if(!s||!Array.isArray(s.entries)||!Array.isArray(s.weights)||!s.goals||s.entries.some(e=>typeof e.id!=='string'||typeof e.day!=='string'||!Array.isArray(e.items)||e.items.some(i=>typeof i.name!=='string'||Object.keys(F).some(k=>i[k]!=null&&(typeof i[k]!=='number'||!Number.isFinite(i[k])||i[k]<0))))||s.weights.some(w=>typeof w.day!=='string'))throw Error('備份格式錯誤');s.goals=Object.fromEntries(Object.keys(F).map(k=>[k,Number.isFinite(s.goals[k])&&s.goals[k]>0?s.goals[k]:defaults.goals[k]]));return s}$('export').onclick=()=>{let a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));a.href=url;a.download='fitlog-'+date()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};$('importBtn').onclick=()=>$('import').click();$('import').onchange=async()=>{try{let s=validate(JSON.parse(await $('import').files[0].text()));if(confirm('匯入備份並合併到現有紀錄？同一筆 ID 以備份內容為準，其他紀錄保留；營養目標也會更新。')){state=applyRecords(state,[...recordMap(s).values()]);persist();goals();toast('已合併備份')}}catch(e){toast(e.message)}finally{$('import').value=''}};
document.querySelector('nav').onclick=e=>{let b=e.target.closest('[data-page]');if(!b)return;for(let x of ['home','trends','settings'])$(x).hidden=x!==b.dataset.page;document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('active',x===b));$('heading').textContent={home:'今日營養',trends:'紀錄與趨勢',settings:'個人設定'}[b.dataset.page];if(b.dataset.page==='settings')void refreshUsage()};goals();saveJobs();render();cloudStatus();void syncCloud();void refreshJobs();if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
