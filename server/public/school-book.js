

(() => {
  const root = document.getElementById('schoolbookBox');
  if (!root) return;
  const $ = (s, el = document) => el.querySelector(s), $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const WD = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  const KIDS = { big: '大宝', small: '小宝' };
  const DOMAIN_COLOR = { '英语': '#3b6fd6', '数理思维': '#e0972d', '编程乐高': '#8a5cd1', '科学科技': '#1f9aa8', '语言阅读': '#d0577b', '社会安全': '#6f8f3a', '音乐': '#c47a2c', '美术手工': '#b5568f', '体育运动': '#3aa76d', '生活技能': '#7a8a52', '其他': '#9aa3ae' };
  const LV_TONE = { '优秀': 'good', '良好': 'good', '合格': 'med', '待提高': 'bad' };
  const lvBadge = l => l ? `<span class="sgn ${LV_TONE[l] || ''}">${esc(l)}</span>` : '<span class="d2">—</span>';
  const color = d => DOMAIN_COLOR[d] || '#9aa3ae';
  let kid = 'big', weeks = 8, data = null, ana = null, entryFilter = '', edit = null;

  const modal = document.createElement('div');
  modal.className = 'modal'; modal.id = 'sbModal';
  modal.innerHTML = '<div class="modal-c sb-modal" id="sbForm"></div>';
  document.body.appendChild(modal);
  const form = $('#sbForm', modal);
  const close = () => { modal.classList.remove('open'); edit = null; };
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  const toast = m => { const t = document.getElementById('toast'); if (!t) return alert(m); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); };

  async function api(path, method = 'GET', body) {
    const r = await fetch(path, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '没有保存成功');
    return j;
  }

  async function upload(file) {
    let blob = file;
    if (/^image\//.test(file.type) && file.size > 900 * 1024) {
      const img = await createImageBitmap(file);
      const k = Math.min(1, 2000 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
    }
    const ext = blob.type === 'image/png' ? 'png' : blob.type === 'application/pdf' ? 'pdf' : 'jpg';
    const r = await fetch('/api/media', { method: 'POST', headers: { 'x-ext': ext, 'x-kind': 'photo' }, body: blob });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || '图片没传上去');
    return j.url;
  }
  async function ocr(kind, media) {
    const j = await api('/api/schoolbook/ocr', 'POST', { kind, media });
    if (!j.enabled) { toast(j.note || '没开识别，请手动填写'); return null; }
    if (j.error) { toast('没认出来：' + j.error + '，请手动填写'); return null; }
    return j;
  }

  async function load() {
    try {
      [data, ana] = await Promise.all([api('/api/schoolbook'), api(`/api/schoolbook/analysis?child=${kid}&weeks=${weeks}`)]);
    } catch (e) { root.innerHTML = '<div class="md-note">学校档案加载失败：' + esc(e.message) + '</div>'; return; }
    render();
  }


  function render() {
    const can = data.canWrite;
    const md = d => d.slice(5).replace('-', '/');
    root.innerHTML =
      '<div class="sc-tabs">'
      + Object.entries(KIDS).map(([k, l]) => `<button class="btn${kid === k ? ' solid' : ''}" data-kid="${k}">${l}</button>`).join('')
      + '<span style="flex:1"></span>'
      + [[4, '4 周'], [8, '8 周'], [16, '一学期'], [52, '一年']].map(([n, l]) => `<button class="btn${weeks === n ? ' solid' : ''}" data-wk="${n}">${l}</button>`).join('')
      + '</div>'
      + (can ? '<div class="sb-acts"><button class="btn solid" data-new="plan">＋ 周计划</button><button class="btn" data-new="courses">＋ 课程表 / 课外班</button><button class="btn" data-new="entry">＋ 反馈 / 成绩 / 通知</button></div>' : '')
      + thisWeek() + analysis() + coursesPanel() + plansPanel() + entriesPanel() + exportPanel();

    $$('[data-kid]', root).forEach(b => b.onclick = () => { kid = b.dataset.kid; load(); });
    $$('[data-wk]', root).forEach(b => b.onclick = () => { weeks = +b.dataset.wk; load(); });
    $$('[data-new]', root).forEach(b => b.onclick = () => open(b.dataset.new));
    $$('[data-ef]', root).forEach(b => b.onclick = () => { entryFilter = b.dataset.ef; render(); });
    $$('[data-edit]', root).forEach(b => b.onclick = () => { const [k, id] = b.dataset.edit.split(':'); open(k, data[k === 'plan' ? 'plans' : k === 'entry' ? 'entries' : 'courses'].find(x => x.id === id)); });
    $$('img[data-full]', root).forEach(el => el.onclick = () => window.open(el.dataset.full, '_blank'));

    function thisWeek() {
      const w = ana.thisWeek, plan = w.plan;
      const byDay = Array.from({ length: 7 }, () => []);
      (plan?.lessons || []).forEach(l => byDay[l.weekday - 1].push({ t: l.time, s: l.content, d: l.domain, src: '园' }));
      w.courses.forEach(c => byDay[c.weekday - 1].push({ t: c.start, s: c.subject + (c.org ? ' · ' + c.org : ''), d: c.domain, src: c.kind === '在园' ? '园' : '外' }));
      const days = byDay.map((xs, i) => ({ i, xs: xs.sort((a, b) => String(a.t).localeCompare(String(b.t))) })).filter(x => x.i < 5 || x.xs.length);
      return '<div class="panel" style="margin-bottom:14px"><div class="panel-h">这周 · ' + md(w.monday) + ' 起'
        + (plan ? ` <span class="d2" style="font-weight:400">主题「${esc(plan.theme)}」${plan.subTheme ? ' · ' + esc(plan.subTheme) : ''}${plan.weekNo ? ' · 第 ' + plan.weekNo + ' 周' : ''}</span>` : '')
        + '</div><div class="panel-b">'
        + (!plan && !w.courses.length ? '<div class="md-note" style="margin:8px 0 0">这周还没有课。点上面「＋ 周计划」，把老师发的周计划截图传上来；固定的课外班用「＋ 课程表」录一次，之后每周自动出现。</div>' : '')
        + (days.some(x => x.xs.length) ? '<div class="sb-week">' + days.map(({ i, xs }) => `<div class="sb-day"><div class="sb-dh">${WD[i]}</div>`
          + (xs.map(x => `<div class="sb-les" style="border-color:${color(x.d)}"><span class="sb-src ${x.src === '外' ? 'out' : ''}">${x.src}</span>${x.t ? '<i>' + esc(x.t) + '</i>' : ''}${esc(x.s)}<em style="color:${color(x.d)}">${esc(x.d)}</em></div>`).join('') || '<div class="d2" style="font-size:12px">—</div>') + '</div>').join('') + '</div>' : '')
        + (plan || w.courses.length ? '<div class="d2" style="font-size:12px;margin-top:8px">这些课已自动同步到「日程安排」，阿姨手机首页也看得到；课外班默认提前 30 分钟提醒，园内课不提醒。</div>' : '')
        + (plan && plan.family.length ? '<div class="verdict ok"><b>家里怎么配合（家园共育）：</b>' + plan.family.map(esc).join('；') + '</div>' : '')
        + (plan && plan.lessons.some(l => l.domain === '英语') ? '<div class="verdict flat"><b>本周英语：</b>' + plan.lessons.filter(l => l.domain === '英语').map(l => esc(l.content)).join(' / ') + '。接娃路上、睡前用这几句问问他，比额外上课更管用。</div>' : '')
        + '</div></div>';
    }

    function analysis() {
      const c = ana.counts;
      const max = Math.max(1, ...ana.exposure.map(x => x.perWeek));
      const fb = ana.sentiment;
      return '<div class="panel" style="margin-bottom:14px"><div class="panel-h">分析 · 最近 ' + ana.weeks + ' 周（' + md(ana.from) + '–' + md(ana.to) + '）</div><div class="panel-b">'
        + '<div class="sb-kpis">' + [[c.planWeeks + '/' + ana.weeks, '周有周计划'], [c.lessons, '节正课'], [c.courses, '门固定课'], [c.feedback, '条反馈/报告'], [c.grades, '次成绩测评']].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('') + '</div>'
        + '<div class="sb-sub">每周各领域课次 <span class="d2">实色=周计划正课（按有计划的周平均）· 浅色=固定课程/课外班</span></div>'
        + (ana.exposure.length ? '<div class="sb-bars">' + ana.exposure.map(x => `<div class="row"><span class="lb">${esc(x.domain)}</span><span class="bar"><i style="width:${x.schoolPerWeek / max * 100}%;background:${color(x.domain)}"></i><i style="width:${x.fixedPerWeek / max * 100}%;background:${color(x.domain)};opacity:.4"></i></span><span class="v">${x.perWeek}<small> 次/周</small></span></div>`).join('') + '</div>' : '<div class="d2" style="font-size:13px;padding:6px 0">还没有课次数据</div>')
        + (c.feedback ? `<div class="sb-sub">老师反馈语气</div><div class="sb-pills"><span class="ok">表扬 ${fb.positive}</span><span>一般 ${fb.neutral}</span><span class="warn">要留意 ${fb.concern}</span>`
          + Object.entries(ana.fbBySubject).map(([k, v]) => `<span class="d">${esc(k)} ${v.n}${v.concern ? ' · ⚠' + v.concern : ''}</span>`).join('') + '</div>' : '')
        + (ana.gradeTrends.length ? '<div class="sb-sub">成绩测评</div><div class="md-tblwrap"><table class="md"><thead><tr><th>科目</th><th>次数</th><th>平均得分率</th><th>首末变化</th><th>最近一次</th><th>走势</th></tr></thead><tbody>'
          + ana.gradeTrends.map(g => `<tr><td>${esc(g.subject)}</td><td>${g.n}</td><td>${g.avg == null ? '—' : g.avg + '%'}</td><td>${g.delta == null ? '—' : `<span class="sgn ${g.delta >= 0 ? 'good' : 'bad'}">${g.delta > 0 ? '+' : ''}${g.delta}</span>`}</td><td>${md(g.latest.date)} ${g.latest.score != null ? esc(g.latest.score) + (g.latest.maxScore ? '/' + esc(g.latest.maxScore) : '') : ''} ${esc(g.latest.level)}</td><td>${spark(g.points)}</td></tr>`).join('') + '</tbody></table></div>' : '')
        + (ana.rubricTrends.length ? '<div class="sb-sub">能力项（阶段报告） <span class="d2">按最近一次从弱到强排</span></div><div class="md-tblwrap"><table class="md"><thead><tr><th>科目</th><th>能力项</th><th>上次</th><th>最近</th><th>变化</th><th>历次</th></tr></thead><tbody>'
          + ana.rubricTrends.map(r => `<tr><td>${esc(r.subject)}</td><td style="white-space:normal">${esc(r.item)}</td><td>${lvBadge(r.prev)}</td><td>${lvBadge(r.latest)}</td><td>${r.change == null ? '<span class="d2">首次</span>' : r.change > 0 ? '<span class="sgn good">↑ 进步</span>' : r.change < 0 ? '<span class="sgn bad">↓ 下降</span>' : '<span class="d2">持平</span>'}</td><td>${r.points.map(x => `<i class="sb-dot ${LV_TONE[x.level]}" title="${esc(x.date + ' ' + x.level)}"></i>`).join('')}</td></tr>`).join('') + '</tbody></table></div>' : '')
        + (ana.classPerf.n ? `<div class="sb-sub">每日反馈表里的「课堂表现」</div><div class="d2" style="font-size:13px">${ana.classPerf.n} 天里 ${ana.classPerf.engaged} 天老师勾「有兴趣参与」（${Math.round(ana.classPerf.engaged / ana.classPerf.n * 100)}%）</div>` : '')
        + ana.notes.map(([t, x]) => `<div class="verdict ${t}">${esc(x)}</div>`).join('')
        + '</div></div>';
    }
    function spark(pts) {
      const ys = pts.map(p => p.pct).filter(v => v != null);
      if (ys.length < 2) return '<span class="d2">—</span>';
      const W = 90, H = 22, lo = Math.min(...ys), hi = Math.max(...ys), span = hi - lo || 1;
      const xy = ys.map((v, i) => `${(i / (ys.length - 1) * (W - 4) + 2).toFixed(1)},${(H - 3 - (v - lo) / span * (H - 6)).toFixed(1)}`);
      return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="得分率走势"><polyline points="${xy.join(' ')}" fill="none" stroke="#3b6fd6" stroke-width="1.6"/><circle cx="${xy.at(-1).split(',')[0]}" cy="${xy.at(-1).split(',')[1]}" r="2.4" fill="#3b6fd6"/></svg>`;
    }

    function coursesPanel() {
      const list = data.courses.filter(c => c.child === kid).sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
      return '<div class="panel" style="margin-bottom:14px"><div class="panel-h">固定课程 / 课外班 <span class="d2" style="margin-left:auto;font-weight:400">' + list.length + ' 节/周</span></div><div class="panel-b">'
        + (list.length ? '<div class="md-tblwrap"><table class="md"><thead><tr><th>星期</th><th>时间</th><th>课程</th><th>领域</th><th>类型</th><th>机构 / 老师</th><th>开课期</th><th></th></tr></thead><tbody>'
          + list.map(c => `<tr><td>${WD[c.weekday - 1]}</td><td>${esc(c.start)}${c.end ? '–' + esc(c.end) : ''}</td><td><b>${esc(c.subject)}</b></td><td><span style="color:${color(c.domain)};font-weight:700">${esc(c.domain)}</span></td><td>${esc(c.kind)}</td><td>${esc([c.org, c.teacher].filter(Boolean).join(' · '))}</td><td class="d2">${c.from || c.to ? esc((c.from || '…') + ' ~ ' + (c.to || '至今')) : '—'}</td><td>${can ? `<button class="btn" data-edit="courses:${c.id}">改</button>` : ''}</td></tr>`).join('') + '</tbody></table></div>'
          : '<div class="d2" style="font-size:13px;padding:6px 0">还没有。课外班的排课截图传上来就能一次认出整周。</div>')
        + '</div></div>';
    }
    function plansPanel() {
      const list = data.plans.filter(p => p.child === kid).sort((a, b) => b.weekStart.localeCompare(a.weekStart));
      return '<div class="panel" style="margin-bottom:14px"><div class="panel-h">园所周计划 <span class="d2" style="margin-left:auto;font-weight:400">' + list.length + ' 周</span></div><div class="panel-b">'
        + (list.length ? '<div class="md-tblwrap"><table class="md"><thead><tr><th>周</th><th>原表</th><th>主题</th><th>班级 / 老师</th><th>正课</th><th></th></tr></thead><tbody>'
          + list.map(p => { const n = p.rows.filter(r => r.lesson).reduce((t, r) => t + r.cells.filter(Boolean).length, 0); return `<tr><td>${md(p.weekStart)}–${md(p.weekEnd)}${p.weekNo ? ' <span class="d2">第' + p.weekNo + '周</span>' : ''}</td><td>${p.media.map(m => `<img class="sc-shot" src="${esc(m)}" data-full="${esc(m)}" alt="">`).join('') || '—'}</td><td style="white-space:normal">${esc(p.theme)}${p.subTheme ? ' · ' + esc(p.subTheme) : ''}</td><td>${esc([p.className, p.teachers].filter(Boolean).join(' · '))}</td><td>${n} 节</td><td><button class="btn" data-edit="plan:${p.id}">${can ? '看 / 改' : '看'}</button></td></tr>`; }).join('') + '</tbody></table></div>'
          : '<div class="d2" style="font-size:13px;padding:6px 0">还没有。</div>')
        + '</div></div>';
    }
    function entriesPanel() {
      const list = data.entries.filter(e => e.child === kid && (!entryFilter || e.type === entryFilter));
      return '<div class="panel" style="margin-bottom:14px"><div class="panel-h">反馈 · 成绩 · 通知 · 作品</div><div class="panel-b">'
        + '<div class="chips" style="margin:6px 0 10px">' + [['', '全部'], ...Object.entries(data.types)].map(([k, l]) => `<button class="chip${entryFilter === k ? ' on' : ''}" data-ef="${k}">${l}</button>`).join('') + '</div>'
        + (list.length ? '<div class="sb-entries">' + list.map(e => `<div class="sb-entry ${e.sentiment}">
            <div class="h"><b>${esc(e.date)}</b><span class="tp">${esc(data.types[e.type])}</span>${e.subject ? '<span class="sj">' + esc(e.subject) + '</span>' : ''}${e.score != null ? `<span class="sc">${esc(e.score)}${e.maxScore ? '/' + esc(e.maxScore) : ''}</span>` : ''}${e.level ? '<span class="sc">' + esc(e.level) + '</span>' : ''}${e.sentiment ? '<span class="st">' + esc(data.sentiments[e.sentiment]) + '</span>' : ''}<span style="flex:1"></span>${can ? `<button class="btn" data-edit="entry:${e.id}">改</button>` : ''}</div>
            ${e.title ? '<div class="t">' + esc(e.title) + '</div>' : ''}${e.items?.length ? '<div class="sb-rub">' + e.items.map(it => `<div><span>${esc(it.name)}</span>${lvBadge(it.level)}</div>`).join('') + '</div>' : ''}${e.content ? '<div class="c">' + esc(e.content) + '</div>' : ''}
            <div class="m">${e.media.map(m => /\.pdf$/i.test(m) ? `<a href="${esc(m)}" target="_blank">PDF</a>` : `<img class="sc-shot" src="${esc(m)}" data-full="${esc(m)}" alt="">`).join('')}<span class="d2">${esc([e.teacher, e.source, e.by && '录入：' + e.by, e.tags.join('、')].filter(Boolean).join(' · '))}</span></div></div>`).join('') + '</div>'
          : '<div class="d2" style="font-size:13px;padding:6px 0">还没有。老师微信里的评语、测评报告、通知截图都可以传进来。</div>')
        + '</div></div>';
    }
    function exportPanel() {
      const t = [['lessons', '每节正课'], ['courses', '固定课程'], ['plans', '周计划'], ['entries', '反馈成绩'], ['rubric', '报告能力项'], ['daily', '每日反馈表']];
      return '<div class="panel"><div class="panel-h">导出给分析用</div><div class="panel-b"><div class="d2" style="font-size:13px;margin:6px 0 10px">一行一条，Excel / 数据库直接能读。自己的系统用 <code>GET /api/schoolbook/export?table=lessons&amp;format=csv&amp;token=读取令牌</code> 拉取，不带 table 返回全部 JSON。</div><div class="chips">'
        + t.map(([k, l]) => `<a class="btn" href="/api/schoolbook/export?table=${k}&format=csv">⬇ ${l} CSV</a>`).join('') + '</div></div></div>';
    }
  }


  function open(kind, item) {
    if (kind === 'plan') edit = { kind, v: item ? structuredClone(item) : { child: kid, weekStart: mondayOf(todayCN()), theme: '', subTheme: '', className: '', teachers: '', weekNo: null, focus: [], family: [], safety: [], areas: [], rows: defaultRows(), note: '', media: [] } };
    if (kind === 'courses') edit = { kind, id: item?.id, kindOf: item?.kind || '课外', from: item?.from || '', to: item?.to || '', rows: item ? [{ ...item }] : [{ weekday: 1, subject: '', start: '', end: '', org: '' }] };
    if (kind === 'entry') edit = { kind, v: item ? structuredClone(item) : { child: kid, date: todayCN(), type: 'feedback', subject: '', title: '', content: '', score: null, maxScore: null, level: '', teacher: '', source: '', sentiment: '', tags: [], media: [], items: [] } };
    draw(); modal.classList.add('open');
  }
  const todayCN = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
  function mondayOf(d) { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() - (t.getUTCDay() + 6) % 7); return t.toISOString().slice(0, 10); }
  const defaultRows = () => [['学习活动', '11:00-11:20'], ['餐前活动', '11:20-11:35'], ['学习活动', '15:00-15:30']].map(([slot, time]) => ({ slot, time, cells: ['', '', '', '', ''], lesson: true }));
  const fld = (label, inner, opt) => `<div class="fld"><label>${label}${opt ? '<span class="opt">' + opt + '</span>' : ''}</label>${inner}</div>`;
  const inp = (k, v, type = 'text', ph = '') => `<input type="${type}" data-k="${k}" value="${esc(v ?? '')}" placeholder="${esc(ph)}">`;
  const area = (k, v, rows = 3, ph = '') => `<textarea class="sb-ta" data-k="${k}" rows="${rows}" placeholder="${esc(ph)}">${esc(v ?? '')}</textarea>`;
  const kidChips = cur => '<div class="chips">' + Object.entries(KIDS).map(([k, l]) => `<button class="chip${cur === k ? ' on' : ''}" data-set="child" data-v="${k}">${l}</button>`).join('') + '</div>';
  const photoBox = (media, ocrLabel) => '<div class="sb-photos">' + media.map((m, i) => (/\.pdf$/i.test(m) ? `<a href="${esc(m)}" target="_blank">PDF</a>` : `<img src="${esc(m)}" alt="">`) + `<button class="x" data-rm="${i}">✕</button>`).join('')
    + `<label class="btn"><input type="file" accept="image/*,application/pdf" multiple hidden data-up="1">📷 传图</label>${data.ocr && media.length ? `<button class="btn" data-ocr="1">✨ ${ocrLabel}</button>` : ''}</div>`
    + (data.ocr ? '' : '<div class="d2" style="font-size:12px;margin-top:4px">没配置视觉模型（AI 大模型里加），图会留底，内容需手动填。</div>');

  function draw() {
    const e = edit;
    if (e.kind === 'plan') {
      const v = e.v;
      form.innerHTML = `<h3>${v.id ? '周计划' : '加一张周计划'}</h3>`
        + fld('孩子', kidChips(v.child))
        + fld('原表照片 / 截图', photoBox(v.media, '自动识别整张表'), '传完点「自动识别」，认完逐格核对')
        + '<div class="sb-2">' + fld('这周周一', inp('weekStart', v.weekStart, 'date')) + fld('第几周', inp('weekNo', v.weekNo ?? '', 'text', '10')) + '</div>'
        + '<div class="sb-2">' + fld('主题', inp('theme', v.theme, 'text', '你好，朋友')) + fld('本周主题', inp('subTheme', v.subTheme)) + '</div>'
        + '<div class="sb-2">' + fld('班级', inp('className', v.className, 'text', 'K2C 班')) + fld('老师', inp('teachers', v.teachers)) + '</div>'
        + fld('本周工作重点', area('focus', v.focus.join('\n'), 2), '一行一条')
        + fld('家园共育', area('family', v.family.join('\n'), 2), '家里要配合的，会显示在「这周」')
        + fld('安全教育要点', area('safety', v.safety.join('\n'), 2))
        + fld('区域自学活动', area('areas', v.areas.join('\n'), 2))
        + fld('课表', '<div class="sb-grid"><div class="gh"><span>环节</span><span>时间</span>' + WD.slice(0, 5).map(d => '<span>' + d + '</span>').join('') + '<span title="算作正课">正课</span><span></span></div>'
          + v.rows.map((r, i) => `<div class="gr${r.lesson ? ' les' : ''}"><input data-r="${i}" data-c="slot" value="${esc(r.slot)}"><input data-r="${i}" data-c="time" value="${esc(r.time)}">`
            + r.cells.map((c, j) => `<textarea data-r="${i}" data-cell="${j}" rows="2">${esc(c)}</textarea>`).join('')
            + `<input type="checkbox" data-r="${i}" data-c="lesson"${r.lesson ? ' checked' : ''}><button class="x" data-delrow="${i}">✕</button></div>`).join('')
          + '</div><button class="btn" data-addrow="1" style="margin-top:6px">＋ 加一行</button>', '勾「正课」的行会拆成一节节课计入分析（如红框里的学习活动、餐前活动）')
        + fld('备注', area('note', v.note, 2))
        + actions(!!v.id);
    } else if (e.kind === 'courses') {
      form.innerHTML = `<h3>${e.id ? '改这节课' : '录入课程表 / 课外班'}</h3>`
        + (e.id ? '' : fld('孩子', kidChips(e.child || kid)))
        + (e.id ? '' : fld('课表截图', photoBox(e.media || [], '自动识别'), '可选：传图自动认出每天的课'))
        + fld('类型', '<div class="chips">' + ['课外', '在园'].map(k => `<button class="chip${e.kindOf === k ? ' on' : ''}" data-kindof="${k}">${k === '课外' ? '课外班' : '园里固定课'}</button>`).join('') + '</div>')
        + '<div class="sb-2">' + fld('开课日期', `<input type="date" data-ek="from" value="${esc(e.from)}">`, '选填') + fld('结课日期', `<input type="date" data-ek="to" value="${esc(e.to)}">`, '选填，停课了就填') + '</div>'
        + fld('每周的课', '<div class="sb-crs">' + e.rows.map((r, i) => `<div class="cr"><select data-cr="${i}" data-c="weekday">${WD.map((d, j) => `<option value="${j + 1}"${r.weekday === j + 1 ? ' selected' : ''}>${d}</option>`).join('')}</select>`
          + `<input data-cr="${i}" data-c="subject" value="${esc(r.subject)}" placeholder="科目，如 英语"><input type="time" data-cr="${i}" data-c="start" value="${esc(r.start)}"><input type="time" data-cr="${i}" data-c="end" value="${esc(r.end)}"><input data-cr="${i}" data-c="org" value="${esc(r.org)}" placeholder="机构/老师">`
          + (e.id ? '' : `<button class="x" data-delcr="${i}">✕</button>`) + '</div>').join('') + '</div>'
          + (e.id ? '' : '<button class="btn" data-addcr="1" style="margin-top:6px">＋ 加一节</button>'))
        + actions(!!e.id);
    } else {
      const v = e.v;
      form.innerHTML = `<h3>${v.id ? '改这条记录' : '记一条学校资料'}</h3>`
        + fld('孩子', kidChips(v.child))
        + fld('类型', '<div class="chips">' + Object.entries(data.types).map(([k, l]) => `<button class="chip${v.type === k ? ' on' : ''}" data-set="type" data-v="${k}">${l}</button>`).join('') + '</div>')
        + fld('照片 / 截图 / PDF', photoBox(v.media, '从第一张图识别'), '老师微信评语截图、测评报告、通知都行')
        + '<div class="sb-2">' + fld('日期', inp('date', v.date, 'date')) + fld('科目', inp('subject', v.subject, 'text', '英语 / 数理思维 / 综合')) + '</div>'
        + fld('标题', inp('title', v.title, 'text', '如 期中英语测评、10 月成长报告'))
        + (v.type === 'grade' ? '<div class="sb-3">' + fld('得分', inp('score', v.score ?? '', 'text', '92')) + fld('满分', inp('maxScore', v.maxScore ?? '', 'text', '100')) + fld('等级', inp('level', v.level, 'text', 'A / 优 / ★★★')) + '</div>' : '')
        + (v.type === 'report' || v.items?.length ? fld('分项评级', '<div class="sb-rubed">' + (v.items || []).map((it, i) => `<div class="ri"><input data-it="${i}" data-c="name" value="${esc(it.name)}" placeholder="能力项，如 专注度"><input data-it="${i}" data-c="criteria" value="${esc(it.criteria)}" placeholder="标准（选填）"><div class="chips">`
            + data.rubric.map(l => `<button class="chip${it.level === l ? ' on' : ''}" data-itlv="${i}" data-v="${l}">${l}</button>`).join('') + `</div><button class="x" data-delit="${i}">✕</button></div>`).join('')
            + '</div><button class="btn" data-addit="1" style="margin-top:6px">＋ 加一项</button>' + (lastItems(v).length ? ' <button class="btn" data-copyit="1">沿用上次的项目</button>' : ''), '传报告截图会自动认出每项勾在哪一档') : '')
        + fld(v.type === 'report' ? '老师建议 / Comments' : '内容', area('content', v.content, 5, '老师原话、评语要点、通知内容'))
        + fld('老师语气', '<div class="chips">' + [['', '不标'], ...Object.entries(data.sentiments)].map(([k, l]) => `<button class="chip${v.sentiment === k ? ' on' : ''}" data-set="sentiment" data-v="${k}">${l}</button>`).join('') + '</div>', '分析里会统计「要留意」集中在哪些科目')
        + '<div class="sb-2">' + fld('老师', inp('teacher', v.teacher)) + fld('来源', inp('source', v.source, 'text', '微信群 / 家长会 / 纸质')) + '</div>'
        + fld('标签', inp('tags', v.tags.join('、'), 'text', '用、隔开'))
        + actions(!!v.id);
    }
    bind();
  }

  const lastItems = v => (data.entries.filter(x => x.id !== v.id && x.child === v.child && x.items?.length && (!v.subject || x.subject === v.subject)).sort((a, b) => b.date.localeCompare(a.date))[0]?.items || []);
  const actions = canDel => '<div class="modal-act">' + (canDel && data.canWrite ? '<button class="btn danger" data-del="1">删掉</button>' : '') + '<span class="sp"></span><button class="btn" data-cancel="1">取消</button>' + (data.canWrite ? '<button class="btn solid" data-save="1">保存</button>' : '') + '</div>';

  function bind() {
    const e = edit, v = e.v;
    $$('[data-k]', form).forEach(el => el.oninput = () => { v[el.dataset.k] = el.value; });
    $$('[data-set]', form).forEach(el => el.onclick = () => { (v || e)[el.dataset.set] = el.dataset.v; draw(); });
    $$('[data-r]', form).forEach(el => el.oninput = el.onchange = () => {
      const r = v.rows[+el.dataset.r];
      if (el.dataset.cell != null) r.cells[+el.dataset.cell] = el.value; else if (el.dataset.c === 'lesson') { r.lesson = el.checked; el.parentNode.classList.toggle('les', el.checked); } else r[el.dataset.c] = el.value;
    });
    $$('[data-delrow]', form).forEach(el => el.onclick = () => { v.rows.splice(+el.dataset.delrow, 1); draw(); });
    $('[data-addrow]', form)?.addEventListener('click', () => { v.rows.push({ slot: '', time: '', cells: ['', '', '', '', ''], lesson: true }); draw(); });
    $$('[data-cr]', form).forEach(el => el.oninput = el.onchange = () => { const r = e.rows[+el.dataset.cr]; r[el.dataset.c] = el.dataset.c === 'weekday' ? +el.value : el.value; });
    $$('[data-delcr]', form).forEach(el => el.onclick = () => { e.rows.splice(+el.dataset.delcr, 1); draw(); });
    $('[data-addcr]', form)?.addEventListener('click', () => { e.rows.push({ weekday: Math.min(7, (e.rows.at(-1)?.weekday || 0) + 1), subject: '', start: e.rows.at(-1)?.start || '', end: e.rows.at(-1)?.end || '', org: e.rows.at(-1)?.org || '' }); draw(); });
    $$('[data-it]', form).forEach(el => el.oninput = () => { v.items[+el.dataset.it][el.dataset.c] = el.value; });
    $$('[data-itlv]', form).forEach(el => el.onclick = () => { const it = v.items[+el.dataset.itlv]; it.level = it.level === el.dataset.v ? '' : el.dataset.v; draw(); });
    $$('[data-delit]', form).forEach(el => el.onclick = () => { v.items.splice(+el.dataset.delit, 1); draw(); });
    $('[data-addit]', form)?.addEventListener('click', () => { (v.items ||= []).push({ name: '', criteria: '', level: '' }); draw(); });
    $('[data-copyit]', form)?.addEventListener('click', () => { v.items = lastItems(v).map(x => ({ name: x.name, criteria: x.criteria, level: '' })); draw(); });
    $$('[data-kindof]', form).forEach(el => el.onclick = () => { e.kindOf = el.dataset.kindof; draw(); });
    $$('[data-ek]', form).forEach(el => el.oninput = () => { e[el.dataset.ek] = el.value; });
    const media = () => (v ? v.media : (e.media ||= []));
    $$('[data-rm]', form).forEach(el => el.onclick = () => { media().splice(+el.dataset.rm, 1); draw(); });
    $('[data-up]', form)?.addEventListener('change', async ev => {
      const files = Array.from(ev.target.files || []);
      const btn = ev.target.parentNode; btn.textContent = '上传中…';
      try { for (const f of files) media().push(await upload(f)); }
      catch (err) { toast(err.message); }
      draw();

      if (data.ocr && files.length && !(v && v.id) && !e.id) runOcr();
    });
    $('[data-ocr]', form)?.addEventListener('click', runOcr);
    $('[data-cancel]', form).onclick = close;
    $('[data-save]', form)?.addEventListener('click', save);
    $('[data-del]', form)?.addEventListener('click', del);
  }

  async function runOcr() {
    const e = edit, img = (e.v ? e.v.media : e.media || []).find(m => !/\.pdf$/i.test(m));
    if (!img) return toast('先传一张图片');
    const btn = $('[data-ocr]', form); if (btn) { btn.disabled = true; btn.textContent = '识别中…（大表要 20–40 秒）'; }
    try {
      if (e.kind === 'plan') {
        const r = await ocr('plan', img); if (!r) return;
        for (const k of ['theme', 'subTheme', 'className', 'teachers']) if (r[k]) e.v[k] = r[k];
        if (r.weekStart) e.v.weekStart = r.weekStart;
        if (r.weekNo != null) e.v.weekNo = r.weekNo;
        for (const k of ['focus', 'family', 'safety', 'areas']) if (r[k]?.length) e.v[k] = r[k];
        if (r.rows?.length) e.v.rows = r.rows;
        toast('认出 ' + (r.rows || []).length + ' 行，请逐格核对');
      } else if (e.kind === 'courses') {
        const r = await ocr('courses', img); if (!r) return;
        if (r.courses.length) e.rows = r.courses;
        toast('认出 ' + r.courses.length + ' 节课' + (r.childName ? '（' + r.childName + '）' : ''));
      } else {
        const r = await ocr('entry', img); if (!r) return;
        for (const k of ['type', 'date', 'subject', 'title', 'content', 'score', 'maxScore', 'level', 'teacher', 'sentiment']) if (r[k] != null && r[k] !== '') e.v[k] = r[k];
        if (r.items?.length) e.v.items = r.items;
        toast('已识别，请核对');
      }
    } catch (err) { toast(err.message); }
    finally { draw(); }
  }

  async function save() {
    const e = edit;
    try {
      if (e.kind === 'plan') {
        const v = { ...e.v, focus: lines(e.v.focus), family: lines(e.v.family), safety: lines(e.v.safety), areas: lines(e.v.areas) };
        const r = await api('/api/schoolbook/plans' + (v.id ? '/' + v.id : ''), v.id ? 'PUT' : 'POST', v);
        toast(r.replaced ? '这周已有计划，已合并覆盖，日历已更新 ✓' : '已保存，已同步到日程安排 ✓');
      } else if (e.kind === 'courses') {
        const rows = e.rows.filter(r => r.subject.trim());
        if (!rows.length) return toast('至少写一节课');
        if (e.id) await api('/api/schoolbook/courses/' + e.id, 'PUT', { ...rows[0], kind: e.kindOf, from: e.from, to: e.to });
        else await api('/api/schoolbook/courses/batch', 'POST', { child: e.child || kid, kind: e.kindOf, from: e.from, courses: rows.map(r => ({ ...r, to: e.to })) });
        toast('已保存 ✓');
      } else {
        const v = e.v;
        await api('/api/schoolbook/entries' + (v.id ? '/' + v.id : ''), v.id ? 'PUT' : 'POST', v);
        toast('已保存 ✓');
      }
      close(); load();
    } catch (err) { toast(err.message); }
  }
  const lines = v => (Array.isArray(v) ? v : String(v || '').split('\n')).map(x => x.trim()).filter(Boolean);
  async function del() {
    if (!confirm('确认删掉吗？')) return;
    const e = edit, path = e.kind === 'plan' ? 'plans/' + e.v.id : e.kind === 'courses' ? 'courses/' + e.id : 'entries/' + e.v.id;
    try { await api('/api/schoolbook/' + path, 'DELETE'); close(); load(); toast('已删除'); } catch (err) { toast(err.message); }
  }

  window.renderSchoolbook = () => { if (!data) load(); else render(); };
  window.reloadSchoolbook = load;

  if (document.getElementById('view-schoolbook')?.classList.contains('on')) load();
})();
