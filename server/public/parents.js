'use strict';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const day = () => new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Shanghai' }).format(new Date());
const time = () => new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Shanghai', hour:'2-digit', minute:'2-digit', hour12:false }).format(new Date());
const stamp = s => new Date(s).toLocaleString('zh-CN', { timeZone:'Asia/Shanghai', hour12:false });
let state = { patients:[], providers:[], visionProviders:[], sources:[] }, selected = '', tab = 'overview', editor = null, busy = false;
const threads = {}, drafts = {}, consent = {};
const patient = () => state.patients.find(p => p.id === selected);
function notify(text, error = false) { $('#status').textContent = text; $('#status').className = error ? 'error' : ''; }
async function api(path, options = {}) {
  const r = await fetch('/api/parents' + path, { credentials:'same-origin', ...options });
  const j = await r.json().catch(() => ({ error:'服务暂时不可用，请稍后重试' }));
  if (!r.ok) { const e = new Error(j.error || '操作失败'); e.status = r.status; throw e; }
  return j;
}
const post = (path, data) => api(path, { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(data) });
async function load() {
  try {
    const next = await api(''); state = next;
    if (!patient()) selected = state.patients[0]?.id;
    $('#locked').hidden = true; $('#content').hidden = false; render();
  } catch (e) {
    if (e.status === 401 || e.status === 403) { state = { patients:[], providers:[], visionProviders:[], sources:[] }; $('#content').hidden = true; $('#panel').replaceChildren(); $('#locked').hidden = false; }
    notify(e.message, true);
  }
}
function section(title, sub, action = '') { return `<div class="section-head"><div><h2>${title}</h2><p>${sub}</p></div>${action}</div>`; }
function empty(title, sub, action = '') { return `<div class="empty"><div class="empty-symbol">＋</div><strong>${title}</strong><p>${sub}</p>${action}</div>`; }
function add(kind, label) { return `<button class="primary" data-add="${kind}">＋ ${label}</button>`; }
function tools(kind, item) { return `<div class="item-tools"><button data-edit="${kind}" data-id="${item.id}">编辑</button><button class="danger" data-delete="${kind}" data-id="${item.id}">删除</button></div>`; }
function unknown(s) { return s ? esc(s) : '<span class="muted">尚未填写</span>'; }
function sorted(items) { return [...items].sort((a,b) => (b.date + (b.time || '')).localeCompare(a.date + (a.time || ''))); }
function bpWarning(v) { return v && (v.systolic >= 180 || v.diastolic >= 120); }
function safety() { return '<div class="notice emergency"><b>遇到急症，先联系医护。</b>当前胸痛、明显呼吸困难、突发言语不清或一侧无力，或脊柱受伤后新出现腿无力、会阴麻木、大小便功能改变，请立即联系在院医护或拨打 120。不要等待 AI 回复。</div>'; }
function saveDraft() { if (tab === 'assistant' && $('#question')) drafts[selected] = $('#question').value; }
function render() {
  const p = patient(); if (!p) return;
  $('#patients').innerHTML = state.patients.map(x => `<button data-patient="${x.id}" class="${x.id === selected ? 'active' : ''}" aria-pressed="${x.id === selected}"><span class="avatar">${esc(x.profile.relation === '母亲' ? '母' : '父')}</span>${esc(x.profile.name)}</button>`).join('');
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $('#panel').innerHTML = ({ overview, records, medications, observations, followups, assistant, mobile })[tab](p);
  if (tab === 'assistant') { $('#question').value = drafts[selected] || ''; $('#aiConsent').checked = !!consent[selected]; const history = $('#chatHistory'); history.scrollTop = history.scrollHeight; }
}
function overview(p) {
  const prof = p.profile, vitals = sorted(p.observations), latestBP = vitals.find(x => x.systolic !== null), meds = p.medications.filter(m => m.status === '在用'), tasks = p.followups.filter(x => !x.done).sort((a,b) => a.date.localeCompare(b.date));
  const steps = [!prof.birthDate && '出生日期', !prof.allergies && '过敏情况', !prof.conditions && '既往诊断', !p.records.length && '第一份病历'].filter(Boolean);
  return `${steps.length ? `<div class="notice neutral">从一份病历开始，慢慢补齐。当前待补充：${steps.join('、')}。父母的具体病史尚未预填，避免记到错误的人名下。</div>` : ''}
  <div class="overview-grid"><div><div class="card profile-card"><span class="tag">${esc(prof.relation)}的健康档案</span><h2 class="profile-title" style="margin-top:12px">${esc(prof.name)}</h2><div class="profile-meta">${prof.birthDate ? esc(prof.birthDate) + ' 出生' : '出生日期待补充'} · ${esc(prof.sex)}</div><div class="profile-details"><div><span class="field-label">长期疾病 / 当前诊断</span><div class="text">${unknown(prof.conditions)}</div></div><div><span class="field-label">药物与食物过敏</span><div class="text">${unknown(prof.allergies)}</div></div><div><span class="field-label">主管医生 / 就诊医院</span><div class="text">${unknown(prof.doctor)}</div></div><div><span class="field-label">当前照护重点 / 医嘱</span><div class="text">${unknown(prof.carePlan)}</div></div></div></div>
  <div class="stats"><div class="card stat"><div class="stat-label">最近一次血压</div><div class="value ${latestBP ? 'value-text' : ''} ${bpWarning(latestBP) ? 'bp-high' : ''}">${latestBP ? latestBP.systolic + '/' + latestBP.diastolic : '—'}</div><div class="muted">${latestBP ? esc(latestBP.date) + ' ' + esc(latestBP.time) + ' · mmHg' : '还没有测量记录'}</div></div><div class="card stat"><div class="stat-label">正在使用的药物</div><div class="value">${meds.length}<small> 种</small></div><div class="muted">按已录入的医嘱记录</div></div><div class="card stat"><div class="stat-label">待完成的复诊 / 事项</div><div class="value">${tasks.length}<small> 项</small></div><div class="muted">${tasks.filter(x => x.date < day()).length} 项已过计划日期</div></div></div>
  <div class="card"><div class="card-head"><h3>最近的医疗记录</h3><button class="quiet" data-tab="records">全部病历 ↗</button></div>${p.records.length ? sorted(p.records).slice(0,3).map(r => `<div class="list-item"><div class="item-top"><div><div class="item-title">${esc(r.title)}</div><div class="item-meta">${esc(r.date)} · ${esc(r.hospital || '医院未填写')}</div></div><span class="tag gray">${esc(r.type)}</span></div></div>`).join('') : empty('把这次就医的资料收好', '入院记录、影像报告、出院小结和医生的交代，都可以放在这里。', add('records','添加第一份病历'))}</div></div>
  <div class="right-column"><div class="card"><div class="card-head"><h3>接下来要做的事</h3><button class="quiet" data-tab="followups">查看全部 ↗</button></div>${tasks.length ? tasks.slice(0,4).map(taskRow).join('') : empty('下一次复诊，记在这里', '根据医生交代设置复诊日期、检查项目和准备事项。', add('followups','添加待办'))}</div>
  <div class="assistant-teaser"><span class="spark">✧</span><h3>有疑问，和健康助手聊聊</h3><p>结合${esc(prof.name)}的病历、用药与近期记录，帮你理清问题，准备好下一次就医。</p><div class="quick-prompts"><button data-prompt="请整理现有资料，帮我准备下次复诊要向医生问的问题。">复诊时应该问医生什么？ ↗</button><button data-prompt="请梳理当前用药清单，指出需要向医生或药师核对的信息，不要调整药物。">用药有哪些信息还需核对？ ↗</button><button data-prompt="请根据已有资料，列出脊柱压缩性骨折出院前需要向主管医生确认的照护事项。">骨折出院前要确认什么？ ↗</button></div></div></div></div>
  <div style="margin-top:19px">${safety()}</div><div class="section-tools"><button data-print>导出就医摘要 / 打印</button><a class="quiet" href="/api/parents/${p.id}/export">下载完整档案 JSON ↗</a></div>`;
}
function records(p) {
  return section('病历与报告','按就医日期保存原件与文字，建立连续的治疗时间线。',add('records','添加病历')) + '<input class="search" id="recordSearch" aria-label="搜索病历" placeholder="搜索标题、医院或病历内容">' + `<div class="stack" id="recordList">${recordList(p,'')}</div>`;
}
function recordList(p, query) {
  const list = sorted(p.records).filter(x => (x.title+x.hospital+x.content).toLowerCase().includes(query.toLowerCase()));
  return list.length ? list.map(r => `<article class="card"><div class="item-top"><div><span class="tag gray">${esc(r.type)}</span> <span class="tag ${r.verified?'':'amber'}">${r.verified?'文字已人工核对':'待核对 / 家属录入'}</span><h3 style="margin-top:11px">${esc(r.title)}</h3><div class="item-meta">${esc(r.date)} · ${esc(r.hospital||'医院未填写')}</div></div>${tools('records',r)}</div><div class="record-content">${esc(r.content || '只有附件原件。请补充或识别文字，AI 才能读取病历内容。')}</div><div class="file-links">${r.attachments.map(fid => {const f=p.uploads.find(x=>x.id===fid);return f?`<a href="/api/parents/${p.id}/files/${f.id}">↓ ${esc(f.name)}</a>`:'';}).join('')}</div><div class="item-meta" style="margin:12px 0 0">资料编号 ${esc(r.id)}</div></article>`).join('') : `<div class="card">${empty(query?'没有匹配的病历':'还没有医疗记录','可上传图片或 PDF 原件，也可以直接粘贴病历、检查结果或医生医嘱。')}</div>`;
}
function medications(p) {
  const list = [...p.medications].sort((a,b) => Number(b.status==='在用')-Number(a.status==='在用') || b.date.localeCompare(a.date));
  return section('用药管理','把医生开的药记清楚，变更时保留记录。',add('medications','添加用药')) + '<div class="notice">剂量、服用频率和停药情况请照抄医嘱。不要根据 AI 回复自行加减量、换药或补服。“记录服药”仅留存实际服用情况，不代表提醒或建议服用。</div>' + `<div class="stack">${list.length?list.map(m => `<article class="card"><div class="item-top"><div><h3>${esc(m.name)} <span class="tag ${m.status==='在用'?'':'gray'}">${esc(m.status)}</span></h3><div class="item-meta">${esc(m.date)} 开始${m.endDate?' · '+esc(m.endDate)+' 结束':''} · ${esc(m.prescriber||'开药医生待补充')}</div></div>${tools('medications',m)}</div><div class="split"><div><span class="field-label">医嘱剂量 / 规格</span><div class="text">${esc(m.dose)}</div></div><div><span class="field-label">医嘱服用安排</span><div class="text">${esc(m.schedule)}${m.times?.length?`<br><span class="muted">手机打卡：${m.times.map(esc).join(' ')}</span>`:''}</div></div></div>${m.purpose?`<p class="muted">用途：${esc(m.purpose)}</p>`:''}${m.note?`<p class="text muted">${esc(m.note)}</p>`:''}<div class="item-meta">医嘱来源：${esc(p.records.find(r=>r.id===m.sourceId)?.title||'尚未关联病历，请核对原医嘱')}</div>${m.status==='在用'?`<button data-dose="${m.id}">记录实际服药</button>`:''}</article>`).join(''):`<div class="card">${empty('先把正在吃的药记下来','拍下药盒和处方，核对药名、规格、每次剂量和服用时间。不要凭印象补全。')}</div>`}</div><div class="card" style="margin-top:18px"><h3>最近的实际服药记录</h3>${p.doses.length ? [...p.doses].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,20).map(d=>`<div class="list-item"><div class="item-top"><div><b>${esc(d.name)}</b> · ${esc(d.dose)}<div class="item-meta">${esc(stamp(d.at))} · ${esc(d.note||'家属记录')}</div></div><button class="quiet danger" data-delete="doses" data-id="${d.id}">撤销</button></div></div>`).join('') : '<p class="muted">还没有记录；未记录不等于漏服。</p>'}</div>`;
}
function trend(p) {
  const list = sorted(p.observations).filter(v=>v.systolic!==null).slice(0,14).reverse();
  if(list.length<2)return '<p class="muted">记录至少两次血压后显示趋势。</p>';
  const low=Math.min(...list.map(v=>v.diastolic))-10, high=Math.max(...list.map(v=>v.systolic))+10;
  const x=i=>40+i*480/(list.length-1), y=v=>130-(v-low)/(high-low)*100;
  return `<svg class="trend" viewBox="0 0 560 165" role="img" aria-label="最近14次血压趋势，横轴按测量次序排列"><line x1="40" y1="130" x2="520" y2="130" stroke="#dce4dd"/><text x="3" y="33" font-size="10" fill="#70817f">${high}</text><text x="3" y="130" font-size="10" fill="#70817f">${low}</text>${['systolic','diastolic'].map((key,i)=>`<polyline fill="none" stroke="${i?'#b59058':'#267567'}" stroke-width="2" points="${list.map((v,j)=>`${x(j)},${y(v[key])}`).join(' ')}"/>${list.map((v,j)=>`<circle r="3" cx="${x(j)}" cy="${y(v[key])}" fill="${i?'#b59058':'#267567'}"><title>${esc(v.date+' '+v.time)} ${v[key]} mmHg</title></circle>`).join('')}`).join('')}<text x="40" y="155" font-size="10" fill="#70817f">${esc(list[0].date)}</text><text x="450" y="155" font-size="10" fill="#70817f">${esc(list.at(-1).date)}</text></svg><div class="trend-legend"><span>● 收缩压</span><span style="color:#b59058">● 舒张压</span></div><p class="trend-note">最近 ${list.length} 次测量 · mmHg · 按次序等距展示，不代表等时间间隔；趋势不用于诊断。</p>`;
}
function observations(p) {
  const list = sorted(p.observations), high = list.filter(bpWarning);
  return section('健康记录','记录血压、心率、血糖、疼痛与日常变化。',add('observations','记录一次')) + `${high.length?'<div class="notice emergency">记录中存在收缩压 ≥180 或舒张压 ≥120 mmHg 的读数。若这是当前读数且伴胸痛、呼吸困难等症状，请立即联系急救；无症状时至少间隔 1 分钟复测，仍很高请尽快联系医生。历史异常不能代表当前状态。</div>':''}<div class="card" style="margin-bottom:18px"><h3>血压变化</h3>${trend(p)}</div><div class="card">${list.length?`<div class="table-wrap"><table><thead><tr><th>测量时间</th><th>血压 mmHg</th><th>心率 次/分</th><th>体温 ℃</th><th>血糖 mmol/L</th><th>体重 kg</th><th>疼痛 0–10</th><th>操作</th></tr></thead><tbody>${list.map(v=>`<tr><td>${esc(v.date)}<br><span class="muted">${esc(v.time)}</span></td><td class="${bpWarning(v)?'bp-high':''}">${v.systolic===null?'—':v.systolic+'/'+v.diastolic}</td><td>${v.pulse??'—'}</td><td>${v.temperature??'—'}</td><td>${v.glucose??'—'}<br><span class="muted">${esc(v.glucoseContext)}</span></td><td>${v.weight??'—'}</td><td>${v.pain??'—'}</td><td>${tools('observations',v)}</td></tr>${v.note?`<tr><td colspan="8" class="text muted">观察：${esc(v.note)}</td></tr>`:''}`).join('')}</tbody></table></div>`:empty('还没有日常测量','保留真实测量时间，也可以单独记下疼痛、活动情况或新的不适。')}</div>`;
}
function taskRow(t) { return `<div class="list-item task ${t.done?'done':''}"><button class="tick" data-toggle="${t.id}" aria-label="${t.done?'标记未完成':'标记完成'}">${t.done?'✓':''}</button><div class="task-content"><div class="item-title">${esc(t.title)}</div><div class="item-meta">${esc(t.date)} · ${esc(t.hospital||'地点未填写')} ${!t.done&&t.date<day()?'<span class="due">已过计划日期</span>':''}</div>${t.note?`<div class="text muted">${esc(t.note)}</div>`:''}</div>${tools('followups',t)}</div>`; }
function followups(p) { const list=[...p.followups].sort((a,b)=>Number(a.done)-Number(b.done)||a.date.localeCompare(b.date));return section('复诊与待办','依照医生的计划安排，打开页面时查看到期事项。',add('followups','添加待办')) + '<div class="notice neutral">这里是就医计划清单，暂不发送手机通知。请将重要复诊同时加入手机日历。</div>' + `<div class="card">${list.length?list.map(taskRow).join(''):empty('把医生的交代变成下一步','复诊、影像复查、带齐资料，或与医生确认康复安排。')}</div>`; }
function providerOptions(list) { return list.map(x=>`<option value="${esc(x.id)}">${esc(x.name)} · ${esc(x.model)}</option>`).join(''); }
function assistant(p) {
  const groups = [...new Set(p.chats.map(c=>c.threadId))].reverse();
  if (!threads[p.id]) threads[p.id] = groups[0] || crypto.randomUUID();
  const history = p.chats.filter(c=>c.threadId===threads[p.id]);
  const choices = groups.map(t=>({ id:t, label:p.chats.find(c=>c.threadId===t)?.question.slice(0,24) }));
  if (!groups.includes(threads[p.id])) choices.unshift({id:threads[p.id],label:'新的咨询'});
  return section('健康助手',`只结合${esc(p.profile.name)}的资料，帮你准备更有针对性的就医沟通。`,'<button id="newChat">＋ 新的咨询</button>') + safety() + `<div class="chat-layout"><div class="card"><select class="thread-select" id="threadSelect" aria-label="咨询记录">${choices.map(t=>`<option value="${t.id}" ${t.id===threads[p.id]?'selected':''}>${esc(t.label)}</option>`).join('')}</select><div class="chat-history" id="chatHistory">${history.length?history.map(c=>`<article class="chat-turn"><div class="chat-question">${esc(c.question)}</div><div class="chat-answer">${esc(c.answer)}</div><div class="chat-meta">${esc(c.provider)} · ${esc(c.model)} · ${esc(stamp(c.createdAt))}</div><div class="chat-meta">本次使用病历 ${c.coverage.records}/${c.coverage.totalRecords} 份、观察 ${c.coverage.observations}/${c.coverage.totalObservations} 条、用药 ${c.coverage.medications}/${c.coverage.totalMedications} 条、实际服药 ${c.coverage.doses??0}/${c.coverage.totalDoses??0} 条${c.coverage.truncatedRecords?'；部分长病历文字有截取':''}。原件未直接读取。</div>${c.unverifiedCitations?.length?'<div class="notice">回答包含未匹配的资料编号，请勿将其当成有效引用。</div>':''}<details class="chat-sources"><summary>查看本次提供给助手的资料索引</summary>${c.references.map(r=>`<a class="source-link" href="#records" data-source="${r.id}">${esc(r.title)} · ${esc(r.date)}<br>${esc(r.id)}</a>`).join('')}</details></article>`).join(''):empty('从你最关心的事开始','你可以问：“出院前要确认什么？”或“帮我梳理一下目前的用药和复诊安排。”')}${busy?'<div class="notice neutral" role="status">正在结合资料整理回答，请稍候…</div>':''}</div><form id="chatForm" class="composer"><label for="question">关于${esc(p.profile.name)}，你想了解什么？</label><textarea id="question" maxlength="4000" required placeholder="描述当前情况、发生时间、症状与想确认的问题…"></textarea><label class="consent"><input type="checkbox" id="aiConsent">我同意将这位家人的相关档案、病历文字、用药、健康记录及本次对话发送给下方选定的 AI 服务商。附件原件不会随问答发送。</label><div class="composer-footer"><select id="chatProvider" aria-label="问答模型">${state.providers.length?providerOptions(state.providers):'<option>尚未配置问答模型</option>'}</select><button class="primary" ${busy||!state.providers.length?'disabled':''}>${busy?'正在整理…':'发送问题 ↗'}</button></div></form>${!state.providers.length?'<p class="muted">请先到 <a href="/admin#/ai">AI 大模型设置</a> 配置文字模型，档案仍可正常使用。</p>':''}</div><aside class="card chat-aside"><h3>这次对话的背景</h3><p>${esc(p.profile.name)} · 独立健康档案</p><ul><li>${p.records.length} 份病历与报告</li><li>${p.medications.filter(x=>x.status==='在用').length} 种在用药物</li><li>${p.observations.length} 条健康观察</li><li>${p.followups.filter(x=>!x.done).length} 项待办</li></ul><hr style="border:0;border-top:1px solid var(--line);margin:20px 0"><h3>让回答更可靠</h3><p class="muted">核对药名、剂量、检查日期和单位。信息缺失时，助手会提示需要补什么。</p><p class="muted">依据问题选择相关病历和近期记录，历史对话最多回看 6 轮。不会实时联网，也不能保证完整识别所有医疗风险。</p><h3 style="margin-top:22px">紧急信号参考</h3>${state.sources.map(s=>`<a class="source-link" target="_blank" rel="noopener noreferrer" href="${esc(s.url)}">${esc(s.title)} ↗</a>`).join('')}</aside></div>`;
}
function mobile(p) {
  const a=p.access||{}, alerts=[...(p.alerts||[])].sort((x,y)=>y.at.localeCompare(x.at)), meals=sorted(p.meals||[]).slice(0,40), open=alerts.filter(x=>!x.ackAt);
  return section('长辈手机端','长辈用手机记饮食、血压和吃药，也能只读看宝宝日记。',`<a href="/nainai" target="_blank" rel="noopener">打开长辈页面 ↗</a>`)
  + `<div class="stack"><div class="split"><article class="card"><h3>手机账号</h3><p class="muted">${a.hasLogin?`已开通。长辈打开 <b>${esc(location.origin)}/nainai</b>，输入登录码即可，180 天内不用再输。`:'尚未开通。设置一个 6–12 位数字登录码，长辈打开 /nainai 输入即可。'}</p>
    <form id="accessForm"><div class="form-grid">${field('displayName','页面上怎么称呼她',a.displayName||'','text','maxlength="20" placeholder="例如：奶奶"')}${field('kcalTarget','每日热量目标（千卡）',a.kcalTarget??'','number','min="800" max="4000"')}${field('targetWeight','目标体重（公斤）',a.targetWeight??'','number','min="30" max="200" step="0.1"')}</div><button class="primary">保存设置</button></form>
    <form id="codeForm" style="margin-top:16px">${field('loginCode',a.hasLogin?'更换登录码（旧的立即失效，长辈需重新输入）':'设置登录码','','text','inputmode="numeric" pattern="[0-9]{6,12}" required autocomplete="off"')}<button class="primary">${a.hasLogin?'更换':'开通'}</button> ${a.hasLogin?'<button type="button" class="danger" data-access="disableLogin">停用账号</button>':''}</form></article>
    <article class="card"><h3>微信小管家令牌</h3><p class="muted">给自托管的微信小管家用：只能读写这一位的健康数据，看不到宝宝日记。令牌只在生成时显示一次。</p><p>${a.hasToken?'<span class="tag">已生成</span>':'<span class="tag gray">未生成</span>'}</p><button data-access="rotateToken">${a.hasToken?'重新生成（旧的失效）':'生成令牌'}</button> ${a.hasToken?'<button class="danger" data-access="revokeToken">吊销</button>':''}<pre id="tokenBox" hidden style="white-space:pre-wrap;word-break:break-all"></pre></article></div>`
  + `<article class="card"><h3>提醒 <span class="muted">${open.length?open.length+' 条未确认':'没有未确认的提醒'}</span></h3>${alerts.length?alerts.slice(0,30).map(x=>`<div class="item-top"><div><b>${x.level==='urgent'?'‼ 紧急':'▲ 提醒'}</b> ${esc(x.message)}<div class="item-meta">${esc(stamp(x.at))}${x.ackAt?' · 已确认':''}</div></div>${x.ackAt?'':`<button data-ack="${x.id}">已知晓</button>`}</div>`).join(''):empty('还没有提醒','血压到提醒线或偏低，或者记录里提到头晕、胸闷、摔倒等不适时，会出现在这里。')}</article>`
  + `<article class="card"><h3>饮食记录</h3>${meals.length?meals.map(m=>`<div class="item-top"><div><b>${esc(m.date)} ${esc(m.time)} ${esc(m.mealType||'')}</b> ${esc(m.description)}<div class="item-meta">${m.kcal!=null?m.kcal+' 千卡 · ':''}${m.salt?esc(m.salt)+'盐 · ':''}来源：${esc(m.source||'')}${m.photoId?` · <a href="/api/parents/${p.id}/files/${m.photoId}" target="_blank" rel="noopener">照片</a>`:''}</div>${m.advice?`<p class="muted">${esc(m.advice)}</p>`:''}</div><button class="danger" data-delete="meals" data-id="${m.id}">删除</button></div>`).join(''):empty('还没有饮食记录','长辈在手机上拍饭菜，或在微信里发给小管家后，会出现在这里。')}</article></div>`;
}
async function access(data){const p=patient();try{const r=await post(`/${p.id}/access`,data);await load();if(r.token){const box=$('#tokenBox');box.hidden=false;box.textContent='新令牌（只显示这一次，请复制到 自托管服务器）：\n'+r.token;}notify('已保存。');}catch(e){notify(e.message,true);}}
function field(name,label,value='',type='text',extra='') { return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`; }
function area(name,label,value='',extra='') { return `<label>${label}<textarea name="${name}" ${extra}>${esc(value)}</textarea></label>`; }
function select(name,label,values,current) { return `<label>${label}<select name="${name}">${values.map(x=>`<option ${x===current?'selected':''}>${esc(x)}</option>`).join('')}</select></label>`; }
async function openEditor(kind, entryId) {
  if(busy){notify('正在整理回答，请等完成后再编辑资料。');return;}
  const p=patient();if(!p)return;
  const item=kind==='profile'?p.profile:(p[kind]||[]).find(x=>x.id===entryId)||{};
  editor={kind,id:entryId,patientId:p.id,revision:p.revision,attachments:[...(item.attachments||[])],uploading:false};
  $('#formPatient').textContent=p.profile.name+' · '+p.profile.relation;
  $('#formTitle').textContent=({profile:'健康档案',records:'病历与报告',medications:'用药记录',observations:'健康观察',followups:'复诊与待办',doses:'记录实际服药'})[kind];
  $('#formError').textContent='';$('#saveEditor').disabled=false;
  let html='';
  if(kind==='profile')html=`<div class="form-grid">${field('name','称呼 / 姓名',item.name,'text','required maxlength="40"')}${field('relation','与我的关系',item.relation)}</div><div class="form-grid">${field('birthDate','出生日期',item.birthDate,'date',`max="${day()}"`)}${select('sex','性别',['未填写','男','女'],item.sex)}</div>${area('conditions','已知诊断与慢病',item.conditions,'placeholder="如高血压；请注明诊断时间和来源，不确定的请写待确认"')}${area('allergies','过敏情况',item.allergies,'placeholder="药物 / 食物及反应；不清楚请写未知，确认没有再写无已知过敏"')}${area('history','既往治疗 / 手术 / 跌倒史',item.history)}${field('doctor','主管医生 / 科室 / 医院',item.doctor)}${field('emergencyContact','紧急联系人及联系方式',item.emergencyContact)}${area('carePlan','当前医嘱与照护重点',item.carePlan,'placeholder="可照抄出院要求，注明日期和医生；待确认内容请单独标明"')}`;
  if(kind==='records')html=`${field('title','记录标题',item.title,'text','required maxlength="150" placeholder="例如：住院记录 / 腰椎 MRI 报告"')}<div class="form-grid">${field('date','就医 / 检查日期',item.date||day(),'date','required')}${select('type','资料类型',['门诊','住院','出院小结','检查报告','医嘱','其他'],item.type||'住院')}</div>${field('hospital','医院 / 科室',item.hospital)}<div class="upload-zone"><label>原件附件 · 每份不超过 15 MB<input id="fileInput" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf"></label><div class="help">支持 JPG、PNG、WebP、PDF。PDF 保存原件，文字请粘贴或将页面转为图片后识别。</div><div id="uploadList"></div><div class="ocr-tools"><select id="ocrProvider" aria-label="图片识别模型">${state.visionProviders.length?providerOptions(state.visionProviders):'<option>尚未配置图片识别模型</option>'}</select></div><label class="consent"><input type="checkbox" id="ocrConsent">识别时，同意将选中的图片发送给上方 AI 服务商。</label></div>${area('content','病历文字 / 检查结果 / 医嘱',item.content,'maxlength="20000" placeholder="粘贴原文，保留日期、数值、单位与参考区间。识别结果必须核对。"')}<label class="consent"><input type="checkbox" name="verified" ${item.verified?'checked':''}>我已对照原件核对以上文字，特别是药名、剂量、数值和日期。</label><div class="help">识别仅转录，不会自动新增药物或改变医嘱。</div>`;
  if(kind==='medications')html=`${field('name','药物名称（照抄处方）',item.name,'text','required')}${field('dose','规格和每次剂量（照抄医嘱）',item.dose,'text','required placeholder="包含剂型、规格、每次用量和单位；不清楚先询问医生"')}${field('schedule','服用时间 / 频率 / 途径（医嘱）',item.schedule,'text','required')}${field('times','长辈手机打卡时间（可选，如 08:00, 20:00）',(item.times||[]).join(', '),'text','placeholder="照医嘱填；不填就不在手机上提醒打卡"')}<div class="form-grid">${field('date','开始日期',item.date||day(),'date','required')}${field('endDate','结束日期（如有）',item.endDate,'date')}</div><div class="form-grid">${field('prescriber','开药医生 / 医院',item.prescriber)}${select('status','当前状态',['在用','已停用'],item.status)}</div>${field('purpose','医嘱用途',item.purpose)}<label>关联医嘱病历<select name="sourceId"><option value="">尚未关联</option>${sorted(p.records).map(r=>`<option value="${r.id}" ${item.sourceId===r.id?'selected':''}>${esc(r.date+' '+r.title)}</option>`).join('')}</select></label>${area('note','注意事项 / 医嘱变更说明',item.note,'placeholder="停药或变更时注明医生、日期与原因，避免覆盖历史医嘱"')}`;
  if(kind==='observations')html=`<div class="form-grid">${field('date','测量日期（北京时间）',item.date||day(),'date',`required max="${day()}"`)}${field('time','测量时间',item.time||time(),'time','required')}</div><div class="form-grid">${field('systolic','收缩压 mmHg',item.systolic,'number','min="40" max="300"')}${field('diastolic','舒张压 mmHg',item.diastolic,'number','min="20" max="200"')}${field('pulse','心率 次/分',item.pulse,'number','min="20" max="250"')}${field('temperature','体温 ℃',item.temperature,'number','min="30" max="45" step="0.1"')}${field('glucose','血糖 mmol/L',item.glucose,'number','min="0.5" max="50" step="0.1"')}${select('glucoseContext','血糖测量条件',['未说明','空腹','餐后2小时','随机'],item.glucoseContext)}${field('weight','体重 kg',item.weight,'number','min="20" max="300" step="0.1"')}${field('pain','疼痛评分 0–10',item.pain,'number','min="0" max="10"')}</div>${area('note','症状 / 活动情况 / 测量备注',item.note,'placeholder="如测量姿势、是否服药、新发症状与发生时间；0 分表示不痛，10 分最痛"')}<div class="notice">有紧急症状时先联系医护，不必先完成记录。</div>`;
  if(kind==='followups')html=`${field('title','复诊 / 待办事项',item.title,'text','required')}<div class="form-grid">${field('date','计划日期',item.date||day(),'date','required')}${field('hospital','医院 / 科室 / 地点',item.hospital)}</div>${area('note','需要带的材料 / 要问的问题',item.note)}<label class="consent"><input type="checkbox" name="done" ${item.done?'checked':''}>已经完成</label>`;
  if(kind==='doses') { const med=p.medications.find(m=>m.id===entryId);editor.medicationId=entryId;editor.id=null;html=`<div class="notice neutral">${esc(med.name)} · 记录的医嘱剂量：${esc(med.dose)}<br>只记录已经实际服用的情况，不是服药建议。</div>${field('at','实际服用时间（北京时间）',day()+'T'+time(),'datetime-local','required')}${area('note','备注 / 实际剂量如有不同请注明','','placeholder="例如：家属在场确认。不要因记录重复而再次服药。"')}`; }
  $('#formFields').innerHTML=html;
  if(kind==='records')renderUploads();
  $('#editor').showModal();
}
function renderUploads(){const p=state.patients.find(p=>p.id===editor.patientId);$('#uploadList').innerHTML=editor.attachments.map(fid=>{const f=p.uploads.find(x=>x.id===fid);return f?`<div class="upload-list">${esc(f.name)} ${f.mime.startsWith('image/')?`<button type="button" data-ocr="${f.id}" ${!state.visionProviders.length?'disabled':''}>识别文字</button>`:''} <button type="button" class="quiet" data-unattach="${f.id}">移除</button></div>`:'';}).join('');}
async function uploadFiles(files){
  if(editor.uploading)return;editor.uploading=true;$('#saveEditor').disabled=true;
  try{for(const f of files){if(editor.attachments.length>=12)throw new Error('每条病历最多 12 份附件');if(f.size>15*1024*1024)throw new Error('每份附件最大 15 MB');const result=await api(`/${editor.patientId}/files`,{method:'POST',headers:{'x-file-name':encodeURIComponent(f.name),'Content-Type':f.type||'application/octet-stream'},body:f});state.patients.find(p=>p.id===editor.patientId).uploads.push(result);editor.attachments.push(result.id);renderUploads();}$('#formError').textContent='附件已上传，填写文字后请点击保存记录。';}catch(e){$('#formError').textContent=e.message;}finally{editor.uploading=false;$('#saveEditor').disabled=false;$('#fileInput').value='';}
}
async function recognize(fileId,button){
  if(editor.uploading)return;if(!$('#ocrConsent').checked){$('#formError').textContent='请先勾选图片发送授权。';return;}
  editor.uploading=true;$('#saveEditor').disabled=true;button.disabled=true;button.textContent='正在识别…';
  try{const result=await post(`/${editor.patientId}/ocr`,{fileId,providerId:$('#ocrProvider').value,consent:true});const field=$('[name="content"]');field.value=(field.value?field.value+'\n\n':'')+result.text;$('[name="verified"]').checked=false;$('#formError').textContent='识别完成，请对照原件核对。尚未保存，药名和剂量尤其需要确认。';}catch(e){$('#formError').textContent=e.message;}finally{editor.uploading=false;$('#saveEditor').disabled=false;button.disabled=false;button.textContent='识别文字';}
}
$('#editForm').addEventListener('submit',async e=>{
  e.preventDefault();if(editor.uploading)return;const ctx={...editor};const values=Object.fromEntries(new FormData(e.target));
  values.revision=ctx.revision;
  if(ctx.kind==='records'){values.attachments=ctx.attachments;values.verified=$('[name="verified"]').checked;}
  if(ctx.kind==='followups')values.done=$('[name="done"]').checked;
  if(ctx.kind==='doses'){values.medicationId=ctx.medicationId;values.at=new Date(values.at+':00+08:00').toISOString();}
  $('#saveEditor').disabled=true;
  try{const result=await post(`/${ctx.patientId}/${ctx.kind}${ctx.id?'/'+ctx.id:''}`,values);state.patients=state.patients.map(p=>p.id===ctx.patientId?result.patient:p);$('#editor').close();render();notify('已保存到'+result.patient.profile.name+'的健康档案。');if(ctx.kind==='observations'&&bpWarning(values))notify('记录已保存。这次血压读数较高；如为当前情况，请查看健康记录中的处理提示。',true);}
  catch(err){$('#formError').textContent=err.message;if(err.status===409){try{state=await api('');}catch{}$('#formError').textContent+=' 请先复制需要保留的文字，再关闭并重新打开表单核对最新内容，避免覆盖别处的更改。';}}
  finally{$('#saveEditor').disabled=false;}
});
async function remove(kind,entryId){const p=patient();if(!confirm('确认删除这条记录？已有 AI 对话中的引用不会随之改写。'))return;try{await api(`/${p.id}/${kind}/${entryId}?revision=${p.revision}`,{method:'DELETE'});await load();notify('记录已删除。');}catch(e){notify(e.message,true);}}
async function toggleTask(entryId){const p=patient(),task=p.followups.find(x=>x.id===entryId);try{await post(`/${p.id}/followups/${entryId}`,{...task,done:!task.done,revision:p.revision});await load();}catch(e){notify(e.message,true);}}
async function sendChat(form){
  if(busy)return;const p=patient(),q=$('#question').value.trim();if(!q)return;
  if(!$('#aiConsent').checked){notify('请先确认将相关健康资料发送给选定的 AI 服务商。',true);return;}
  const req={question:q,consent:true,providerId:$('#chatProvider').value,threadId:threads[p.id]};consent[p.id]=true;drafts[p.id]=q;busy=true;render();notify('');
  try{const result=await post(`/${p.id}/chat`,req);p.chats.push(result);drafts[p.id]='';notify('回答已保存。请核对引用的资料，诊疗决定与医生确认。');}
  catch(e){notify(e.message,true);}finally{busy=false;render();}
}
function printSummary(){const p=patient(),r=p.profile;let el=$('#printSummary');if(!el){el=document.createElement('div');el.id='printSummary';el.className='print-only';document.body.append(el);}el.textContent=`${r.name} · 就医资料摘要\n生成时间：${stamp(Date.now())}\n本摘要来自家属录入，并非诊断书或医嘱。\n\n基础资料\n出生：${r.birthDate||'未知'}  性别：${r.sex}\n诊断/慢病：${r.conditions||'待补充'}\n过敏：${r.allergies||'未知'}\n既往治疗：${r.history||'待补充'}\n医生：${r.doctor||'待补充'}\n紧急联系人：${r.emergencyContact||'待补充'}\n当前医嘱：${r.carePlan||'待补充'}\n\n用药清单（含已停用）\n${p.medications.map(m=>`${m.name}【${m.status}】 ${m.dose}；${m.schedule}；开始 ${m.date}；医生 ${m.prescriber||'未知'}；${m.note}`).join('\n')||'未录入'}\n\n医疗记录\n${sorted(p.records).map(x=>`${x.date} ${x.title}（${x.hospital||'医院未知'}；${x.verified?'文字已核对':'待核对'}）\n${x.content||'仅存附件，请携带原件'}\n`).join('\n')||'未录入'}\n\n最近20次健康观察\n${sorted(p.observations).slice(0,20).map(v=>`${v.date} ${v.time} 血压 ${v.systolic===null?'未测':v.systolic+'/'+v.diastolic+' mmHg'}；心率 ${v.pulse??'未测'}；体温 ${v.temperature??'未测'}℃；血糖 ${v.glucose??'未测'} mmol/L（${v.glucoseContext}）；体重 ${v.weight??'未测'}kg；疼痛 ${v.pain??'未评估'}/10；${v.note}`).join('\n')||'未录入'}\n\n待向医生确认 / 复诊计划\n${p.followups.filter(x=>!x.done).map(x=>`${x.date} ${x.title} ${x.hospital} ${x.note}`).join('\n')||'未录入'}`;window.print();}
function closeEditor(){if(editor?.uploading){$('#formError').textContent='正在上传或识别，请等完成后关闭。';return;}$('#editor').close();}
$('#closeEditor').onclick=closeEditor;$('#cancelEditor').onclick=closeEditor;
$('#editor').addEventListener('cancel',e=>{if(editor?.uploading)e.preventDefault();});
$('#quickRecord').onclick=()=>openEditor('observations');$('#editProfile').onclick=()=>openEditor('profile');
$('#unlockForm').addEventListener('submit',async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{const r=await fetch('/api/admin/unlock',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:new FormData(e.target).get('password')})});const j=await r.json();if(!r.ok)throw new Error(j.error||'解锁失败');e.target.reset();notify('');await load();}catch(err){notify(err.message,true);}finally{b.disabled=false;}});
document.addEventListener('click',async e=>{
  const b=e.target.closest('button,a');if(!b)return;
  if(b.dataset.patient){if(busy){notify('正在整理回答，请稍候再切换家人。');return;}saveDraft();selected=b.dataset.patient;notify('');render();}
  if(b.dataset.tab){saveDraft();tab=b.dataset.tab;notify('');render();}
  if(b.dataset.add)openEditor(b.dataset.add);
  if(b.dataset.edit)openEditor(b.dataset.edit,b.dataset.id);
  if(b.dataset.delete)remove(b.dataset.delete,b.dataset.id);
  if(b.dataset.toggle)toggleTask(b.dataset.toggle);
  if(b.dataset.dose)openEditor('doses',b.dataset.dose);
  if(b.dataset.ack){const p=patient();try{await post(`/${p.id}/alerts/${b.dataset.ack}`,{});await load();}catch(err){notify(err.message,true);}}
  if(b.dataset.access){const k=b.dataset.access;if((k==='disableLogin'&&!confirm('停用后长辈的手机会退出登录，确定吗？'))||(k==='rotateToken'&&patient().access?.hasToken&&!confirm('重新生成后，旧令牌立即失效，需要更新 自托管服务器 上的配置。确定吗？'))||(k==='revokeToken'&&!confirm('吊销后微信小管家将无法写入，确定吗？')))return;access({[k]:true});}
  if(b.dataset.prompt){saveDraft();tab='assistant';drafts[selected]=b.dataset.prompt;render();$('#question').focus();}
  if(b.dataset.ocr)recognize(b.dataset.ocr,b);
  if(b.dataset.unattach&&!editor.uploading){editor.attachments=editor.attachments.filter(x=>x!==b.dataset.unattach);renderUploads();}
  if(b.hasAttribute('data-print'))printSummary();
  if(b.id==='newChat'){if(busy)return;saveDraft();threads[selected]=crypto.randomUUID();render();}
  if(b.dataset.source){e.preventDefault();saveDraft();const ref=b.dataset.source;tab=ref==='档案'?'overview':(ref.startsWith('M-')||ref.startsWith('D-'))?'medications':ref.startsWith('V-')?'observations':ref.startsWith('T-')?'followups':'records';render();if(tab==='records'){const r=patient().records.find(r=>r.id===ref);if(r){$('#recordSearch').value=r.title;$('#recordList').innerHTML=recordList(patient(),r.title);}else notify('原病历已删除，请核对对话中的历史引用。',true);}}
});
document.addEventListener('change',e=>{if(e.target.id==='fileInput')uploadFiles([...e.target.files]);if(e.target.id==='threadSelect'&&!busy){saveDraft();threads[selected]=e.target.value;render();}if(e.target.id==='aiConsent')consent[selected]=e.target.checked;});
document.addEventListener('input',e=>{if(e.target.id==='recordSearch')$('#recordList').innerHTML=recordList(patient(),e.target.value);if(e.target.id==='question')drafts[selected]=e.target.value;});
document.addEventListener('submit',e=>{if(e.target.id==='chatForm'){e.preventDefault();sendChat(e.target);}if(e.target.id==='accessForm'){e.preventDefault();const v=Object.fromEntries(new FormData(e.target));access({displayName:v.displayName,kcalTarget:v.kcalTarget,targetWeight:v.targetWeight});}if(e.target.id==='codeForm'){e.preventDefault();access({loginCode:new FormData(e.target).get('loginCode')});}});
load();
