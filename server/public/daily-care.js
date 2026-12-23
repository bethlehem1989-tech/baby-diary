(() => {
  const root = document.getElementById('dailyCare');
  if (!root) return;
  let data, role, date, form, version=0, dirty=false, busy=false, photoMap=new Map(), notice='', draftReview=null;
  const titles={baby:'宝宝照片',breakfast:'早餐',lunch:'午餐',dinner:'晚餐',cleaning:'清洁照片'};
  const escape = value => String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const label = status => ({empty:'尚未开始',draft:'草稿 · 待提交',submitted:'已提交'}[status]||'尚未开始');
  const key = () => 'baobao-care-v1:'+ (data.mine ? 'staff:'+data.staffId : 'preview') + ':'+date+':'+role;
  const editable = () => data.canWrite && (data.demo || data.mine===role) && date<=data.today;
  const record = () => data.records.find(r=>r.role===role);
  async function request(path,options) {
    const res=await fetch(path,options), body=await res.json();
    if(!res.ok) throw new Error(body.missing?.join('\n') || body.error || '保存失败，请稍后重试');
    return body;
  }
  function notify(message,error=false) {
    const box=root.querySelector('#careNotice');
    if(box){box.textContent=message;box.classList.toggle('error',error);box.hidden=!message;}
  }
  function emptyForm(){return {baby:'',growth:'',growthActivities:[],storyTitle:'',englishNote:'',cantoneseNote:'',skillNote:'',expressionNote:'',questionNote:'',sleep:'',sleepDetail:'',sleepNote:'',fight:'',fightDetail:'',fightNote:'',relations:[],relationNote:'',health:'',eating:'',healthNote:'',emotion:'',emotionNote:'',feedback:'',laundryNote:'',laundry:{},cleaning:{},meals:{},photos:{baby:[]}};}
  function loadForm(){
    form=structuredClone(record()?.form||emptyForm());version=record()?.version||0;dirty=false;notice='';
    for(const group of ['laundry','cleaning','meals','photos']) form[group] ||= {};
    form.photos.baby ||= [];
    if(!form.baby && editable()) form.baby=data.babies?.[role]||data.roles[role].baby;
    if(!editable())return;
    try {
      const local=JSON.parse(localStorage.getItem(key())||'null');
      if(local && local.version===version){form=local.form;dirty=true;for(const p of local.photos||[])photoMap.set(p.id,p);notice='已恢复这台设备上的草稿。还需点击提交，才算完成当天记录。';}
      else if(local)notice='服务器已有更新，当前显示最新版本。旧的设备草稿未自动覆盖。';
    }catch{}
  }
  function normalizeForm(){form.growthActivities ||= [];form.relations ||= [];for(const group of ['laundry','cleaning','meals','photos'])form[group] ||= {}; }
  function remember(){
    dirty=true;
    try{localStorage.setItem(key(),JSON.stringify({version,form,photos:[...photoMap.values()].filter(p=>Object.values(form.photos).flat().includes(p.id))}));
      root.querySelector('#careSaveHint').textContent='修改已暂存这台设备 · 尚未提交';
    }catch{root.querySelector('#careSaveHint').textContent='设备暂存失败，请及时保存草稿';}
  }
  async function load(nextDate,nextRole){
    if(busy)return;
    const previous=date;
    try{
      const next=await request('/api/daily-care'+(nextDate?'?date='+encodeURIComponent(nextDate):''));
      data=next;date=next.dateKey;role=nextRole||data.mine||role||'careA';
      photoMap=new Map((data.photos||[]).map(p=>[p.id,p]));
      loadForm();render();
    }catch(e){
      if(!data)root.innerHTML='<div class="care-notice error">'+escape(e.message)+' <button id="careRetry">重新加载</button></div>';
      else {notify(e.message,true);root.querySelector('#careDate').value=previous;}
      root.querySelector('#careRetry')?.addEventListener('click',()=>load());
    }
  }
  function textarea(path,placeholder='',value){return '<textarea class="care-input" maxlength="2000" data-field="'+path+'" aria-label="'+escape(placeholder||path)+'" placeholder="'+escape(placeholder)+'">'+escape(value??get(path)??'')+'</textarea>';}
  function choices(path,options){return '<div class="care-choices">'+options.map(v=>'<label class="care-choice"><input type="radio" name="care-'+path+'" data-field="'+path+'" value="'+escape(v)+'"'+(get(path)===v?' checked':'')+'><span>'+escape(v)+'</span></label>').join('')+'</div>';}
  function optional(title,body,open=false){return '<details class="care-optional"'+(open?' open':'')+'><summary>'+title+'</summary>'+body+'</details>';}
  function growthDetails(){return data.growthOptions.filter(i=>form.growthActivities.includes(i.id)&&i.detail).map(i=>'<label class="care-label">'+(i.id==='story'?'故事名称':'补充'+i.title+'的内容（选填）')+'</label>'+(i.id==='story'?'<input class="care-input care-short" data-field="storyTitle" maxlength="2000" aria-label="故事名称" placeholder="'+escape(i.placeholder)+'" value="'+escape(form.storyTitle||'')+'">'+((data.storyTitles[role]||[]).length?'<div class="care-recent">'+data.storyTitles[role].map((t,index)=>'<button type="button" data-story-index="'+index+'">'+escape(t)+'</button>').join('')+'</div>':''):textarea(i.detail,i.placeholder))).join('');}
  function growth(){return '<div class="care-growth-options">'+data.growthOptions.map(i=>'<label class="care-choice"><input type="checkbox" data-growth="'+i.id+'"'+(form.growthActivities.includes(i.id)?' checked':'')+'><span>'+i.title+'</span></label>').join('')+'</div><div id="careGrowthDetails">'+growthDetails()+'</div>'+'<label class="care-label">一句话总结（必填）</label>'+textarea('growth','新收获、新变化，或想记住的瞬间…');}
  function routineList(){
    return (data.routines||[]).filter(t=>t.role===role).map(t=>'<label class="care-routine'+(t.due?' due':'')+'"><input type="checkbox" data-routine="'+t.id+'"'+(t.completedOnDate?' checked':'')+(!editable()?' disabled':'')+'><span><strong>'+t.title+'洗好了</strong><small>'+(!t.lastDate?'还没记录过 · 洗完勾一下':t.completedOnDate?'已记录 '+t.lastDate+' 清洗 · 下次 '+t.nextDate:t.due?'该清洗了 · 上次 '+t.lastDate+' · 到期 '+t.nextDate:'上次 '+t.lastDate+' · 下次 '+t.nextDate)+'</small></span>'+(t.due?'<b>到期</b>':'')+'</label>').join('');
  }
  function dueBanner(){if(data.mine&&data.mine!==role)return '<div id="careDueBanner"></div>';const due=(data.routines||[]).filter(t=>t.role===role&&t.due);return '<div id="careDueBanner">'+(due.length?'<button type="button" id="careDueJump">'+due.map(t=>t.title).join('、')+'到期该洗了 <span>去勾选 ›</span></button>':'')+'</div>';}
  function bindDue(){root.querySelector('#careDueJump')?.addEventListener('click',()=>root.querySelector('.care-routines')?.scrollIntoView({behavior:'smooth',block:'start'}));}
  function updateDue(){const banner=root.querySelector('#careDueBanner');if(banner){banner.outerHTML=dueBanner();bindDue();}}
  function aggregatedBabyPhotosHtml(){
    const list = data.allBabyPhotos || (data.photos||[]).filter(p=>p.slot==='baby');
    if(!list.length) return '';
    return '<div class="care-block care-baby-pool"><h3>今日宝宝照片汇总 <span class="care-state done">共 '+list.length+' 张</span></h3><p class="care-hint">两位阿姨提交的宝宝照片已自动汇总在一起：</p><div class="care-photos">'+list.map(p=>'<div class="care-photo"><a href="'+escape(p.media)+'" target="_blank" rel="noopener"><img alt="宝宝照片" src="'+escape(p.media)+'"></a><span class="care-photo-tag">'+escape(data.roles[p.role]?.name||'阿姨')+'</span></div>').join('')+'</div></div>';
  }
  function routines(){return '<section class="care-block care-routines"><h3>定期清洗 <span class="care-state">每 7 天</span></h3><p class="care-hint">洗完勾一下，立即保存。下次提醒自动往后排 7 天；误点可以取消。</p><div id="careRoutineList">'+routineList()+'</div><div id="careRoutineNotice" class="care-hint" role="status"></div><p class="care-hint" style="margin-bottom:0">到期后首页会提醒；手机通知沿用“我的”里已开启的每日提醒。</p></section>';}
  function sleepDetail(){return form.sleep!=='哭闹或其他'?'':'<div class="care-sub">'+choices('sleepDetail',data.sleepDetailOptions||[])+textarea('sleepNote','什么情况？比如尿裤子、尿床、做梦惊醒…（选填）')+'</div>';}
  function fightDetail(){return form.fight!=='吵架或打架'?'':'<div class="care-sub">'+choices('fightDetail',data.fightDetailOptions||[])+textarea('fightNote','为什么吵、怎么处理的（选填）')+'</div>';}
  function relations(){return '<label class="care-label">大宝小宝今天吵架打架了吗</label>'+choices('fight',data.fightOptions||[])+'<div id="careFightDetail">'+fightDetail()+'</div><label class="care-label">今天还有这些</label><div class="care-growth-options">'+(data.relationOptions||[]).map(i=>'<label class="care-choice"><input type="checkbox" data-relation="'+i.id+'"'+(form.relations.includes(i.id)?' checked':'')+'><span>'+i.title+'</span></label>').join('')+'</div>'+optional('＋ 补充一句（选填）',textarea('relationNote','谁来了、和老师聊了什么、矛盾怎么说开的…'),!!form.relationNote);}
  const babyText=b=>({'大宝':'带大宝','二宝':'带二宝','两个都带':'两个宝宝都带'})[b]||b||'';
  function get(path){return path.split('.').reduce((o,k)=>o?.[k],form);}
  function set(path,value){const parts=path.split('.'),last=parts.pop();let at=form;for(const p of parts)at=at[p]||=( {} );at[last]=value;}
  function block(n,title,hint,body){return '<section class="care-block"><h3><span class="care-no">'+String(n).padStart(2,'0')+'</span>'+title+'</h3><p class="care-hint">'+hint+'</p>'+body+'</section>';}
  function photoList(slot){return (form.photos[slot]||[]).map(id=>{
    const p=photoMap.get(id);if(!p)return '';
    return '<div class="care-photo"><a href="'+escape(p.media)+'" target="_blank" rel="noopener"><img alt="'+titles[slot]+'" src="'+escape(p.media)+'"></a><button type="button" data-remove="'+escape(id)+'" data-slot="'+slot+'" aria-label="移除'+titles[slot]+'">×</button></div>';
  }).join('');}
  function photos(slot,hint='上传照片'){
    return '<div class="care-photos" data-photos="'+slot+'">'+photoList(slot)+'</div><label class="care-upload">＋ '+hint+'<input type="file" accept="image/jpeg,image/png,image/webp" multiple data-photo="'+slot+'" aria-label="上传'+titles[slot]+'"></label>';
  }
  function checklist(items,group){return '<div class="care-checklist">'+items.map(item=>'<label class="care-checkrow"><input type="checkbox" data-field="'+group+'.'+item.id+'.status"'+(get(group+'.'+item.id+'.status')==='已完成'?' checked':'')+'><span><strong>'+escape(item.title)+'</strong>'+(item.detail?'<small>'+escape(item.detail)+'</small>':'')+'</span></label>').join('')+'</div>'+items.filter(item=>get(group+'.'+item.id+'.note')).map(item=>optional(item.title+'的补充记录（选填）',textarea(group+'.'+item.id+'.note','补充记录（选填）'))).join('');}
  function render(){
    normalizeForm();
    const person=data.roles[role], r=record(), can=editable(), submitted=data.statuses.filter(s=>s.status==='submitted').length;
    root.dataset.role=role;
    root.innerHTML=(data.demo?'<div class="care-preview">设计预览 · 仅测试数据<br>可切换两位阿姨体验，正式使用时由各自账号识别身份。</div>':'')+
      '<h2 class="care-title">今天照顾得怎么样？</h2><p class="care-lead">点一点就记好，成长部分再写一句话总结。</p>'+
      '<div class="care-toolbar"><label for="careDate">照料日期</label><input id="careDate" aria-label="照料日期" type="date" value="'+date+'" max="'+data.today+'"><span class="care-state'+(submitted===2?' done':'')+'">'+submitted+' / 2 人已提交</span></div>'+
      '<div class="care-people">'+Object.entries(data.roles).map(([id,p])=>{const status=data.statuses.find(s=>s.role===id)?.status;return '<button type="button" class="care-person'+(role===id?' active':'')+'" data-role="'+id+'" aria-pressed="'+(role===id)+'"><span class="care-avatar">'+p.name.slice(0,1)+'</span><strong>'+p.name+'</strong><small>'+babyText((data.records.find(r=>r.role===id)?.form.baby)||data.babies?.[id]||p.baby)+'</small><small>'+ (id==='careA'?'家庭卫生 · 衣物':'三餐 · 厨房 · 衣物')+'</small><span class="care-state'+(status==='submitted'?' done':'')+'">'+label(status)+'</span></button>';}).join('')+'</div>'+
      '<div class="care-head-links"><button type="button" id="careWallet">查看记账</button><button type="button" id="careTools">日常随手记</button></div>'+
      dueBanner()+
      aggregatedBabyPhotosHtml()+
      '<h3 style="margin:22px 0 6px;font-size:20px">'+person.name+'的每日记录 <span id="careBabyText" style="font-size:13px;font-weight:400;color:#718175">'+babyText(form.baby||data.babies?.[role])+'</span></h3>'+
      (!can?'<p class="care-hint">'+(data.mine&&data.mine!==role?'各自的详细记录由本人填写。这里仅显示对方提交状态。':'家人查看 · 按日期查看两位阿姨的记录与完成情况。')+'</p>':'<p class="care-hint">宝宝情况 + 负责的家务，分块记录，完成后统一提交。</p>')+
      (r?'<div class="care-metric"><div><b>'+[r.form.growth||r.form.growthActivities?.length,r.form.health&&r.form.eating,r.form.emotion].filter(Boolean).length+'/3</b>宝宝记录板块</div><div><b>'+(role==='careA'?Object.values(r.form.cleaning).filter(x=>x.status==='已完成').length+'/'+data.cleaning.length:['breakfast','lunch','dinner'].filter(k=>r.form.photos[k]?.length).length+'/3')+'</b>'+(role==='careA'?'卫生已完成':'三餐已有照片')+'</div><div><b>'+Object.values(r.form.laundry).filter(x=>x.status==='已完成').length+'/3</b>衣物环节已完成</div></div>':'')+
      (r?'<p class="care-meta">'+label(r.status)+' · '+new Date(r.updatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+' · 第 '+r.version+' 次保存</p>':'')+
      (data.mine&&data.mine!==role?'<div class="care-empty">'+label(data.statuses.find(s=>s.role===role)?.status)+'</div>':
      (!can&&!r?'<div class="care-empty">这一天还没有'+person.name+'的记录。</div>':'')+
      '<form id="careForm"><fieldset '+(!can?'disabled':'')+'>'+
      '<section class="care-block care-baby"><h3>今天主要带</h3><p class="care-hint">轮岗时改一下就行，下次会记住。</p>'+choices('baby',data.babyOptions||[])+'</section>'+
      block(1,'今天的成长与照片','做过的点一下，写一句话总结，并上传今天拍的宝宝照片。',growth()+'<div class="care-item" style="margin-top:14px"><strong>宝宝照片（必传照片）</strong><p class="care-hint">拍摄或从相册选择今天宝宝的照片（至少 1 张），两位阿姨提交的照片会自动汇总在一起。</p>'+photos('baby','上传宝宝照片')+'</div>')+
      block(2,'健康、吃饭与情绪','点选就好，补充文字随意。','<button type="button" class="care-normal" id="careAllNormal">✓ 今天都正常</button><label class="care-label">身体情况</label>'+choices('health',['正常','不舒服'])+'<label class="care-label">吃饭情况</label>'+choices('eating',['正常','不太正常'])+'<label class="care-label">情绪情况</label>'+choices('emotion',['平稳愉快','有波动，已安抚','有哭闹'])+'<label class="care-label">晚上睡觉</label>'+choices('sleep',data.sleepOptions||[])+'<div id="careSleepDetail">'+sleepDetail()+'</div>'+optional('＋ 补充情况（选填）',textarea('healthNote','健康或吃饭的补充（选填）')+textarea('emotionNote','情绪或安抚的补充（选填）'),!!form.healthNote||!!form.emotionNote))+
      block(3,'关系与配合','今天有的点一下，没有就跳过。有矛盾如实点出来不扣分，说开了就是加分。',relations())+
      (role==='careB'?block(4,'今天的三餐','每餐必须拍一张照片，备注选填。', ['breakfast','lunch','dinner'].map(slot=>'<div class="care-item"><strong>'+titles[slot]+'（必传照片）</strong>'+photos(slot,'上传'+titles[slot]+'照片')+optional('＋ 备注（选填）',textarea('meals.'+slot,'菜名或反馈（选填）'),!!form.meals[slot])+'</div>').join('')):'')+
      block(role==='careA'?4:5,role==='careA'?'家庭卫生':'厨房台面与餐具','做完的勾一下就好，未勾选不代表已完成。',checklist(role==='careA'?data.cleaning:data.kitchen,'cleaning')+optional('＋ 清洁照片（选填）',photos('cleaning','上传清洁照片'),!!form.photos.cleaning?.length))+
      block(role==='careA'?5:6,'衣物照料','只勾选今天自己做过的环节。',checklist(data.laundry,'laundry')+optional('＋ 衣物备注（选填）',textarea('laundryNote','今天负责哪些衣物？有需要再补充。'),!!form.laundryNote))+
      routines()+
      optional('＋ 其他交接与反馈（选填）',textarea('feedback','还想反馈什么？'),!!form.feedback)+
      '</fieldset><div id="careNotice" class="care-notice" role="status" '+(!notice?'hidden':'')+'>'+escape(notice)+'</div>'+
      (can?'<div class="care-actions"><button type="button" id="careDraft">保存草稿</button><button type="submit" id="careSubmit">'+(r?.status==='submitted'?'更新并重新提交':'提交本日记录')+'</button></div><p class="care-meta" id="careSaveHint">草稿不算提交；两个人都需完成自己的记录。'+(dirty?'已恢复设备草稿。':'')+'</p>':'')+'</form>')+
      reviewBlock()+
      '<div class="care-block"><h3>每月绩效怎么算？</h3><p class="care-hint" style="margin-bottom:0">创造性健康成长 40 分、各自分工 20 分、和睦关系 30 分、配合度 10 分。每月 1 号系统按这些每日记录出初评，5 号前在「我的 → 月度绩效」自评，9 号收到结果核对确认。</p></div>';
    bind();
  }
  function bind(){
    root.querySelectorAll('.care-person').forEach(b=>b.onclick=()=>{if(busy)return;role=b.dataset.role;loadForm();render();});
    root.querySelector('#careDate').onchange=e=>{if(!busy)load(e.target.value,role);};
    root.querySelector('#careWallet').onclick=()=>{document.querySelector('#tabbar [data-tab=mine]')?.click();};
    root.querySelector('#careTools').onclick=()=>{const d=document.querySelector('.care-legacy');d.open=true;d.scrollIntoView({behavior:'smooth'});};
    bindFields();bindRoutines();bindDue();
    root.querySelectorAll('[data-growth]').forEach(el=>el.addEventListener('change',()=>{
      if(!editable()||busy)return;
      const id=el.dataset.growth;
      form.growthActivities=form.growthActivities.filter(x=>x!==id);
      if(el.checked){if(id==='usual')form.growthActivities=[];else form.growthActivities=form.growthActivities.filter(x=>x!=='usual');form.growthActivities.push(id);}
      root.querySelectorAll('[data-growth]').forEach(box=>box.checked=form.growthActivities.includes(box.dataset.growth));
      root.querySelector('#careGrowthDetails').innerHTML=growthDetails();bindFields(root.querySelector('#careGrowthDetails'));remember();
    }));
    root.querySelectorAll('[data-relation]').forEach(el=>el.addEventListener('change',()=>{
      if(!editable()||busy)return;
      const id=el.dataset.relation;
      form.relations=form.relations.filter(x=>x!==id);
      if(el.checked)form.relations.push(id);
      remember();
    }));
    root.querySelector('#careAllNormal')?.addEventListener('click',()=>{
      if(!editable()||busy)return;
      Object.assign(form,{health:'正常',eating:'正常',emotion:'平稳愉快',sleep:'未哭闹',sleepDetail:'',sleepNote:''});
      root.querySelectorAll('input[type=radio][data-field]').forEach(el=>el.checked=form[el.dataset.field]===el.value);root.querySelector('#careSleepDetail').innerHTML='';remember();
    });
    root.querySelectorAll('[data-photo]').forEach(el=>el.onchange=()=>upload(el));
    bindRemove();
    root.querySelector('#careForm')?.addEventListener('submit',e=>{e.preventDefault();save('submitted');});
    root.querySelector('#careDraft')?.addEventListener('click',()=>save('draft'));
    bindReview();
  }
  const STAR_LABELS=['','差','一般','合格','良好','出色'];
  function reviewDraft(){
    if(!draftReview || draftReview.dateKey!==date){
      const r=data.review;
      draftReview={dateKey:date,scores:Object.fromEntries(Object.keys(data.roles).map(role=>[role,{
        score:Number(r?.scores?.[role]?.score)||0,comment:r?.scores?.[role]?.comment||''
      }])),summary:r?.summary||''};
    }
    return draftReview;
  }
  function stars(roleId,value,can){
    return '<div class="care-stars" role="group" aria-label="给'+escape(data.roles[roleId].name)+'打分">'+[1,2,3,4,5].map(n=>
      '<button type="button" data-star-role="'+roleId+'" data-star="'+n+'" class="'+(n===value?'on':'')+'" '+(can?'':'disabled')+' aria-pressed="'+(n===value)+'" aria-label="'+n+'分 '+STAR_LABELS[n]+'">'+n+'</button>'
    ).join('')+(value?'<small>'+STAR_LABELS[value]+'</small>':'')+'</div>';
  }
  function reviewBlock(){
    if(!data.canReview) return '';
    const d=reviewDraft(), both=!!data.bothSubmitted, can=both&&!busy;
    return '<section class="care-block care-admin-review" id="careReview"><h3>今日评分与总结</h3>'
      +(both?'<p class="care-hint">两位阿姨都已提交。按 1–5 分给当天照料打分，并写一段给家里看的总结。</p>':'<p class="care-hint">等两位阿姨都提交后，这里可以打分和写当天总结。</p>')
      +Object.entries(data.roles).map(([id,p])=>'<div class="care-review-person"><strong>'+escape(p.name)+'</strong>'+stars(id,d.scores[id].score,can)
        +'<label class="care-label" for="careReviewNote-'+id+'">给'+escape(p.name)+'的一句评语（选填）</label>'
        +'<textarea class="care-input care-short" id="careReviewNote-'+id+'" data-review-note="'+id+'" maxlength="1000" '+(can?'':'disabled')+' placeholder="今天哪一点做得好，或需要提醒的地方">'+escape(d.scores[id].comment)+'</textarea></div>'
      ).join('')
      +'<label class="care-label" for="careReviewSummary">当天总结（必填）</label>'
      +'<textarea class="care-input" id="careReviewSummary" maxlength="4000" '+(can?'':'disabled')+' placeholder="宝宝今天的状态、两位阿姨的配合、你想记下的判断…">'+escape(d.summary)+'</textarea>'
      +(can?'<div class="care-actions" style="grid-template-columns:1fr"><button type="button" id="careReviewSave">'+(data.review?'更新评分与总结':'保存评分与总结')+'</button></div>':'')
      +(data.review?'<p class="care-meta">上次保存 '+new Date(data.review.updatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})+'</p>':'')
      +'<div id="careReviewNotice" class="care-notice" hidden></div></section>';
  }
  function bindReview(){
    const box=root.querySelector('#careReview');
    if(!box||!data.canReview)return;
    const d=reviewDraft();
    box.querySelectorAll('[data-star-role]').forEach(b=>b.addEventListener('click',()=>{
      if(!data.bothSubmitted||busy)return;
      d.scores[b.dataset.starRole].score=Number(b.dataset.star);
      const wrap=b.parentElement;
      wrap.querySelectorAll('[data-star]').forEach(x=>x.classList.toggle('on',x.dataset.star===b.dataset.star));
      let lab=wrap.querySelector('small');if(!lab){lab=document.createElement('small');wrap.appendChild(lab);}
      lab.textContent=STAR_LABELS[d.scores[b.dataset.starRole].score];
    }));
    box.querySelectorAll('[data-review-note]').forEach(el=>el.addEventListener('input',()=>{d.scores[el.dataset.reviewNote].comment=el.value;}));
    box.querySelector('#careReviewSummary')?.addEventListener('input',e=>{d.summary=e.target.value;});
    box.querySelector('#careReviewSave')?.addEventListener('click',saveReview);
  }
  async function saveReview(){
    if(!data.canReview||!data.bothSubmitted||busy)return;
    const d=reviewDraft();
    const notice=root.querySelector('#careReviewNotice');
    for(const [id,p] of Object.entries(data.roles)){
      if(!(d.scores[id].score>=1 && d.scores[id].score<=5)){
        if(notice){notice.hidden=false;notice.classList.add('error');notice.textContent='请给'+p.name+'打 1–5 分';}
        return;
      }
    }
    if(!String(d.summary||'').trim()){
      if(notice){notice.hidden=false;notice.classList.add('error');notice.textContent='请写当天总结';}
      root.querySelector('#careReviewSummary')?.focus();
      return;
    }
    lock(true);
    if(notice){notice.hidden=false;notice.classList.remove('error');notice.textContent='正在保存评分…';}
    try{
      const result=await request('/api/daily-care/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({dateKey:date,scores:d.scores,summary:d.summary})});
      data.review=result.review;draftReview={dateKey:date,scores:structuredClone(result.review.scores),summary:result.review.summary};
    }catch(e){
      if(notice){notice.hidden=false;notice.classList.add('error');notice.textContent=e.message;}
      lock(false);
      return;
    }
    busy=false;
    render();
    const done=root.querySelector('#careReviewNotice');
    if(done){done.hidden=false;done.classList.remove('error');done.textContent='评分已保存 ✓ 当天总结已记下。';}
  }
  function bindFields(container=root){
    container.querySelectorAll('[data-field]').forEach(el=>el.addEventListener('input',()=>{if(!editable()||busy)return;set(el.dataset.field,el.type==='checkbox'?(el.checked?'已完成':'未勾选'):el.value);if(el.dataset.field==='baby'){const t=root.querySelector('#careBabyText');if(t)t.textContent=babyText(el.value);}if(el.dataset.field==='sleep'){const box=root.querySelector('#careSleepDetail');box.innerHTML=sleepDetail();bindFields(box);}if(el.dataset.field==='fight'){const box=root.querySelector('#careFightDetail');box.innerHTML=fightDetail();bindFields(box);}remember();}));
    container.querySelectorAll('[data-story-index]').forEach(b=>b.onclick=()=>{if(!editable()||busy)return;form.storyTitle=data.storyTitles[role][Number(b.dataset.storyIndex)];root.querySelector('[data-field=storyTitle]').value=form.storyTitle;remember();});
  }
  function bindRoutines(){
    root.querySelectorAll('[data-routine]').forEach(el=>el.onchange=async()=>{
      if(!editable()||busy)return;
      const task=data.routines.find(t=>t.id===el.dataset.routine), completed=el.checked;
      lock(true);
      const message=root.querySelector('#careRoutineNotice');message.textContent='正在保存清洗记录…';
      try{
        const result=await request('/api/daily-care/routines',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({taskId:task.id,dateKey:date,completed,eventId:task.eventId})});
        data.routines=result.routines;
        const saved=data.routines.find(t=>t.id===task.id);
        message.textContent=completed?'已记录，'+saved.nextDate+' 会提醒再次清洗。':'已取消这次勾选，提醒恢复按上一次清洗计算。';
      }catch(e){message.textContent='没有保存成功：'+e.message;}
      finally{root.querySelector('#careRoutineList').innerHTML=routineList();bindRoutines();updateDue();lock(false);}
    });
  }
  function bindRemove(){root.querySelectorAll('[data-remove]').forEach(el=>el.onclick=()=>{if(!editable()||busy)return;form.photos[el.dataset.slot]=form.photos[el.dataset.slot].filter(id=>id!==el.dataset.remove);remember();refreshPhotos(el.dataset.slot);});}
  function refreshPhotos(slot){root.querySelector('[data-photos="'+slot+'"]').innerHTML=photoList(slot);bindRemove();}
  function lock(value){busy=value;root.querySelectorAll('button,input,textarea,select').forEach(e=>e.disabled=value || ((!!e.closest('fieldset')||e.hasAttribute('data-routine'))&&!editable()));}
  async function prepare(file){
    if(!file.type.startsWith('image/'))throw new Error('请选择照片');

    const bitmap=await createImageBitmap(file).catch(()=>{throw new Error('这张照片暂不支持，请选择 JPG、PNG 或 WebP');});
    const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),canvas=document.createElement('canvas');
    canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
    canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
    return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('照片处理失败')),'image/jpeg',0.84));
  }
  async function upload(input){
    if(!editable()||busy)return;
    const files=[...input.files],slot=input.dataset.photo;
    if(!files.length)return;
    if((form.photos[slot]||[]).length+files.length>12){notify('每个项目最多上传 12 张照片',true);input.value='';return;}
    lock(true);
    try{
      for(let i=0;i<files.length;i++){
        notify('正在上传 '+titles[slot]+' '+(i+1)+' / '+files.length+'…');
        const blob=await prepare(files[i]);
        const p=await request('/api/daily-care/photo?'+new URLSearchParams({role,date,slot}),{method:'POST',headers:{'Content-Type':'image/jpeg'},body:blob});
        photoMap.set(p.id,p);(form.photos[slot]||=[]).push(p.id);remember();refreshPhotos(slot);
      }
      notify('照片已上传，请保存草稿或提交记录。');
    }catch(e){notify(e.message+'；已上传的照片会保留。',true);}
    finally{input.value='';lock(false);}
  }
  async function save(status){
    if(!editable()||busy)return;
    lock(true);notify(status==='draft'?'正在保存草稿…':'正在核对并提交…');
    try{
      const result=await request('/api/daily-care',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({role,dateKey:date,status,version,form})});
      const r=result.record;data.records=data.records.filter(r=>r.role!==role).concat(r);
      data.statuses=data.statuses.map(s=>s.role===role?{role,status:r.status,submittedAt:r.submittedAt}:s);
      version=r.version;form=r.form;dirty=false;
      try{localStorage.removeItem(key());}catch{}
      notice=status==='submitted'?'已提交 ✓ '+data.roles[role].name+'的记录已保存。'+(data.statuses.every(s=>s.status==='submitted')?'两位阿姨均已提交。':'另一位阿姨仍需独立提交。'):'草稿已保存到服务器。内容可以分次补齐，最后记得提交。';
      render();
    }catch(e){notify(e.message,true);root.querySelector('#careNotice')?.scrollIntoView({behavior:'smooth',block:'center'});}
    finally{lock(false);}
  }
  const historyRoot=document.createElement('div');
  historyRoot.id='careHistory';document.querySelector('#view-journal')?.prepend(historyRoot);
  async function refreshHistory(){
    historyRoot.innerHTML='<div class="care-block"><h3>每日照料与分工</h3><p class="care-hint">正在加载…</p></div>';
    try {
      const result=await request('/api/daily-care/history');
      historyRoot.innerHTML='<div class="care-block"><h3>每日照料与分工</h3><p class="care-hint">最近 90 个有记录的日期；更早记录可在首页按日期查看。</p>'+(!result.days.length?'<p class="care-hint">还没有每日提交，保存后会出现在这里。</p>':result.days.map(d=>'<button class="care-history-day" data-day="'+d.dateKey+'"><strong>'+d.dateKey+'</strong><span>'+d.statuses.map(s=>s.name+' · '+label(s.status)).join('　')+'</span><b>查看 ›</b></button>').join(''))+'</div>';
      historyRoot.querySelectorAll('[data-day]').forEach(b=>b.onclick=()=>{document.querySelector('#tabbar [data-tab=today]').click();load(b.dataset.day);});
    }catch(e){historyRoot.innerHTML='<div class="care-notice error">'+escape(e.message)+'</div>';}
  }
  document.querySelector('#tabbar [data-tab=journal]')?.addEventListener('click',refreshHistory);
  async function refreshRoutines(){
    if(!data||busy||document.hidden)return;
    try{const next=await request('/api/daily-care/routines?date='+date);
      if(next.today!==data.today && date===data.today){
        if(!dirty){await load(next.today,role);return;}
        notify('已经是新的一天，当前仍在编辑 '+date+' 的草稿。保存后可切换今天。');
      }
      data.today=next.today;data.routines=next.routines;
      const box=root.querySelector('#careRoutineList');if(box){box.innerHTML=routineList();bindRoutines();updateDue();}
    }catch{}
  }
  document.addEventListener('visibilitychange',refreshRoutines);
  setInterval(refreshRoutines,60000);
  load();
})();
