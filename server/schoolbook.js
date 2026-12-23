

export const CHILDREN = { big: '大宝', small: '小宝' };
export const ENTRY_TYPES = { feedback: '老师反馈', report: '阶段报告', grade: '成绩测评', notice: '通知活动', work: '作品', homework: '作业' };

export const RUBRIC = ['优秀', '良好', '合格', '待提高'];
const RUBRIC_ALIAS = { outstanding: '优秀', excellent: '优秀', 'well done': '良好', good: '良好', acceptable: '合格', pass: '合格', poor: '待提高', 'needs improvement': '待提高', 'need improvement': '待提高' };
export function rubricLevel(v) {
  const t = String(v || '').trim();
  return RUBRIC.includes(t) ? t : RUBRIC_ALIAS[t.toLowerCase()] || '';
}

export const rubricScore = l => (RUBRIC.includes(l) ? 4 - RUBRIC.indexOf(l) : null);

const itemKey = n => (String(n).match(/[\u4e00-\u9fa5]+/g) || [String(n).trim().toLowerCase()]).join('');
export const SENTIMENTS = { positive: '表扬', neutral: '一般', concern: '要留意' };

export const DOMAINS = [
  ['编程乐高', /乐高|LEGO|编程|机器人|积木搭建/i],
  ['英语', /W\.?\s*C\.?\s*T|L\.?\s*C\.?\s*A|Language\s*Center|Alphabet|Phonics|Song\s*:|Role\s*Play|Picture\s*Telling|Sentence|target\s*words|I\s*can|CVC|英语|English|[A-Za-z]{4,}.*[A-Za-z]{4,}/i],
  ['数理思维', /数理|数学|数学区|Math|逻辑|思维|数一数|数数/i],
  ['科学科技', /科学|探究|实验|AI|人工智能|通识|自然|农作物|季节|植物|动物/i],
  ['语言阅读', /语言|阅读|绘本|故事|识字|字宝宝|拼音|古诗|儿歌/],
  ['生活技能', /蒙氏|生活技能|自理|厨具|日常生活/],
  ['社会安全', /社会|安全|礼仪|交往|帮助|关心|规则|习惯/],
  ['音乐', /音乐|歌曲|律动|节奏|钢琴|唱/],
  ['美术手工', /美术|美工|绘画|手工|画/],
  ['体育运动', /P\.?\s*E\b|体育|体能|运动|游泳|跳绳|球|轮滑|跆拳道|舞/i],
];
export function domainOf(text) {
  const t = String(text || '').replace(/^\s*(集体教学|学习活动)\s*[:：]?\s*/, '');
  if (!t.trim()) return '';
  for (const [d, re] of DOMAINS) if (re.test(t)) return d;
  return '其他';
}

export const LESSON_SLOT = /学习活动|课程活动|餐前活动|集体教学|Learning\s*Time|Lesson/i;

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
const isHM = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const strList = (v, n, each) => (Array.isArray(v) ? v : String(v || '').split(/\n+/)).map(x => s(x, each)).filter(Boolean).slice(0, n);
const num = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const mediaList = v => (Array.isArray(v) ? v : v ? [v] : []).map(x => s(x, 200)).filter(x => /^\/media\/[\w.-]+$/.test(x)).slice(0, 12);
function addDays(date, n) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
export function mondayOf(date) { const d = new Date(date + 'T00:00:00Z'); return addDays(date, -((d.getUTCDay() + 6) % 7)); }

export function sanitizeCourse(b, old = {}) {
  const pick = (k, f) => (b[k] === undefined ? old[k] : f(b[k]));
  const out = {
    id: old.id || uid('c'),
    child: CHILDREN[b.child] ? b.child : old.child || 'big',
    kind: pick('kind', v => (v === '在园' ? '在园' : '课外')) || '课外',
    weekday: pick('weekday', v => Math.min(7, Math.max(1, Number(v) || 1))) || 1,
    subject: pick('subject', v => s(v, 30)) || '',
    start: pick('start', v => (isHM(v) ? v : '')) || '',
    end: pick('end', v => (isHM(v) ? v : '')) || '',
    org: pick('org', v => s(v, 40)) || '',
    teacher: pick('teacher', v => s(v, 30)) || '',
    place: pick('place', v => s(v, 40)) || '',
    from: pick('from', v => (isDate(v) ? v : '')) || '',
    to: pick('to', v => (isDate(v) ? v : '')) || '',
    fee: pick('fee', v => s(v, 40)) || '',
    note: pick('note', v => s(v, 300)) || '',
    createdAt: old.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
  out.domain = domainOf(out.subject);
  return out;
}

export function sanitizePlan(b, old = {}) {
  const weekStart = isDate(b.weekStart) ? mondayOf(b.weekStart) : old.weekStart;
  if (!weekStart) throw new Error('周计划要有这周的日期');
  const rows = (Array.isArray(b.rows) ? b.rows : old.rows || []).slice(0, 30).map(r => ({
    slot: s(r.slot, 40), time: s(r.time, 20),
    cells: Array.from({ length: 5 }, (_, i) => s((r.cells || [])[i], 300)),
    lesson: r.lesson === undefined ? LESSON_SLOT.test(String(r.slot || '')) : !!r.lesson,
  })).filter(r => r.slot || r.cells.some(Boolean));
  const keep = (k, f) => (b[k] === undefined ? old[k] : f(b[k]));
  return {
    id: old.id || uid('p'),
    child: CHILDREN[b.child] ? b.child : old.child || 'big',
    weekStart, weekEnd: addDays(weekStart, 4),
    weekNo: keep('weekNo', v => (num(v) == null ? null : Math.round(num(v)))) ?? null,
    theme: keep('theme', v => s(v, 60)) || '',
    subTheme: keep('subTheme', v => s(v, 60)) || '',
    className: keep('className', v => s(v, 30)) || '',
    teachers: keep('teachers', v => s(v, 80)) || '',
    focus: keep('focus', v => strList(v, 10, 200)) || [],
    family: keep('family', v => strList(v, 10, 200)) || [],
    safety: keep('safety', v => strList(v, 10, 200)) || [],
    areas: keep('areas', v => strList(v, 10, 200)) || [],
    rows,
    note: keep('note', v => s(v, 800)) || '',
    media: keep('media', mediaList) || [],
    ocr: keep('ocr', v => (v && typeof v === 'object' ? { model: s(v.model, 60), at: Number(v.at) || Date.now() } : null)) || null,
    createdAt: old.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
}

export function planLessons(plan) {
  const out = [];
  for (const r of plan.rows || []) {
    if (!r.lesson) continue;
    r.cells.forEach((c, i) => {
      if (!c) return;
      out.push({ date: addDays(plan.weekStart, i), weekday: i + 1, child: plan.child, slot: r.slot, time: r.time, content: c, domain: domainOf(c), planId: plan.id });
    });
  }
  return out;
}

export function sanitizeEntry(b, old = {}, today) {
  const keep = (k, f, d) => (b[k] === undefined ? (old[k] ?? d) : f(b[k]));
  const out = {
    id: old.id || uid('e'),
    child: CHILDREN[b.child] ? b.child : old.child || 'big',
    date: isDate(b.date) ? b.date : old.date || today,
    type: ENTRY_TYPES[b.type] ? b.type : old.type || 'feedback',
    subject: keep('subject', v => s(v, 30), ''),
    title: keep('title', v => s(v, 80), ''),
    content: keep('content', v => s(v, 4000), ''),
    score: keep('score', num, null),
    maxScore: keep('maxScore', num, null),
    level: keep('level', v => s(v, 20), ''),
    teacher: keep('teacher', v => s(v, 30), ''),
    source: keep('source', v => s(v, 30), ''),
    sentiment: keep('sentiment', v => (SENTIMENTS[v] ? v : ''), ''),
    items: keep('items', v => (Array.isArray(v) ? v : []).slice(0, 20).map(x => ({ name: s(x?.name, 40), criteria: s(x?.criteria, 300), level: rubricLevel(x?.level) })).filter(x => x.name), []),
    tags: keep('tags', v => strList(Array.isArray(v) ? v : String(v || '').split(/[,，、\s]+/), 12, 20), []),
    media: keep('media', mediaList, []),
    by: keep('by', v => s(v, 20), ''),
    createdAt: old.createdAt || Date.now(),
    updatedAt: Date.now(),
  };
  if (out.score != null && out.maxScore != null && out.maxScore <= 0) out.maxScore = null;
  out.domain = domainOf(out.subject || out.title);
  return out;
}


const pctOf = e => (e.score != null && e.maxScore ? Math.round(e.score / e.maxScore * 1000) / 10 : null);
function courseActive(c, date) { return (!c.from || c.from <= date) && (!c.to || c.to >= date); }

export function analyze(book, { child = 'big', weeks = 8, today, daily = [] }) {
  const thisMon = mondayOf(today);
  const from = addDays(thisMon, -7 * (weeks - 1));
  const weekList = Array.from({ length: weeks }, (_, i) => addDays(from, 7 * i));
  const plans = book.plans.filter(p => p.child === child);
  const plansIn = plans.filter(p => p.weekStart >= from && p.weekStart <= thisMon);
  const lessons = plansIn.flatMap(planLessons);
  const courses = book.courses.filter(c => c.child === child);
  const entries = book.entries.filter(e => e.child === child);
  const entriesIn = entries.filter(e => e.date >= from && e.date <= addDays(thisMon, 6));

  const byWeek = weekList.map(w => {
    const row = { week: w, hasPlan: plansIn.some(p => p.weekStart === w), school: {}, fixed: {} };
    for (const l of lessons) if (mondayOf(l.date) === w) row.school[l.domain] = (row.school[l.domain] || 0) + 1;
    for (const c of courses) {
      if (!courseActive(c, addDays(w, c.weekday - 1))) continue;
      row.fixed[c.domain] = (row.fixed[c.domain] || 0) + 1;
    }
    return row;
  });
  const planWeeks = byWeek.filter(w => w.hasPlan).length;
  const domains = {};
  for (const w of byWeek) {
    for (const [d, n] of Object.entries(w.school)) (domains[d] ||= { school: 0, fixed: 0 }).school += n;
    for (const [d, n] of Object.entries(w.fixed)) (domains[d] ||= { school: 0, fixed: 0 }).fixed += n;
  }
  const exposure = Object.entries(domains).map(([domain, v]) => ({
    domain,
    schoolPerWeek: planWeeks ? Math.round(v.school / planWeeks * 10) / 10 : 0,
    fixedPerWeek: Math.round(v.fixed / weeks * 10) / 10,
  })).map(x => ({ ...x, perWeek: Math.round((x.schoolPerWeek + x.fixedPerWeek) * 10) / 10 }))
    .sort((a, b) => b.perWeek - a.perWeek);


  const grades = {};
  for (const e of entries.filter(e => e.type === 'grade').sort((a, b) => a.date.localeCompare(b.date))) {
    const k = e.subject || e.domain || '未分科目';
    (grades[k] ||= []).push({ date: e.date, title: e.title, score: e.score, maxScore: e.maxScore, pct: pctOf(e), level: e.level, id: e.id });
  }
  const gradeTrends = Object.entries(grades).map(([subject, pts]) => {
    const withPct = pts.filter(x => x.pct != null);
    const avg = withPct.length ? Math.round(withPct.reduce((t, x) => t + x.pct, 0) / withPct.length * 10) / 10 : null;
    const delta = withPct.length >= 2 ? Math.round((withPct.at(-1).pct - withPct[0].pct) * 10) / 10 : null;
    return { subject, n: pts.length, avg, delta, latest: pts.at(-1), points: pts };
  });


  const rubric = {};
  for (const e of entries.filter(e => e.items?.length).sort((a, b) => a.date.localeCompare(b.date))) {
    const subj = e.subject || e.domain || '综合';
    for (const it of e.items) {
      if (!it.level) continue;
      const k = subj + '|' + itemKey(it.name);
      (rubric[k] ||= { subject: subj, item: it.name, points: [] }).points.push({ date: e.date, level: it.level, score: rubricScore(it.level), entryId: e.id });
      rubric[k].item = it.name;
    }
  }
  const rubricTrends = Object.values(rubric).map(r => {
    const last = r.points.at(-1), prev = r.points.at(-2);
    return { ...r, latest: last.level, prev: prev?.level || '', change: prev ? last.score - prev.score : null };
  }).sort((a, b) => a.subject.localeCompare(b.subject) || a.points.at(-1).score - b.points.at(-1).score);

  const fb = entriesIn.filter(e => e.type === 'feedback' || e.type === 'report');
  const sentiment = Object.fromEntries(Object.keys(SENTIMENTS).map(k => [k, fb.filter(e => e.sentiment === k).length]));
  const fbBySubject = {};
  for (const e of fb) { const k = e.subject || e.domain || '综合'; (fbBySubject[k] ||= { n: 0, positive: 0, concern: 0 }); fbBySubject[k].n++; if (e.sentiment === 'positive') fbBySubject[k].positive++; if (e.sentiment === 'concern') fbBySubject[k].concern++; }


  const dailyIn = daily.filter(x => x.child === child && x.date >= from && x.date <= today);
  const classPerf = dailyIn.filter(x => x.classPerf);

  const cur = plans.find(p => p.weekStart === thisMon) || null;
  const next = plans.find(p => p.weekStart === addDays(thisMon, 7)) || null;
  const weekCourses = courses.filter(c => courseActive(c, addDays(thisMon, c.weekday - 1))).sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));

  const notes = [];
  const eng = exposure.find(x => x.domain === '英语');
  if (eng && eng.perWeek >= 6) notes.push(['ok', `英语每周约 ${eng.perWeek} 次（周计划 ${eng.schoolPerWeek} + 固定课 ${eng.fixedPerWeek}），输入量足够，家里多做「说出来」的输出，比再加课更有用。`]);
  const thin = ['体育运动', '美术手工', '音乐'].filter(d => !exposure.some(x => x.domain === d && x.perWeek >= 1));
  if (planWeeks && thin.length) notes.push(['flat', `正课里 ${thin.join('、')} 每周不到 1 次（户外活动不计入正课）。不必加课，周末在家安排一次就能补上。`]);
  if (sentiment.concern >= 2) notes.push(['warn', `最近 ${weeks} 周老师反馈里有 ${sentiment.concern} 条「要留意」，集中在 ${Object.entries(fbBySubject).filter(([, v]) => v.concern).map(([k]) => k).join('、')}，值得找老师当面聊一次。`]);
  for (const g of gradeTrends) if (g.delta != null && g.delta <= -10) notes.push(['warn', `${g.subject} 从 ${g.points.find(x => x.pct != null).pct}% 降到 ${g.latest.pct}%，看看是题型变了还是真没跟上。`]);
  const short = n => n.replace(/\s*[A-Za-z].*$/, '') || n;
  for (const [subj, list] of Object.entries(rubricTrends.reduce((m, r) => ((m[r.subject] ||= []).push(r), m), {}))) {
    const weak = list.filter(r => r.latest === '待提高');
    const down = list.filter(r => r.change != null && r.change < 0);
    const up = list.filter(r => r.change != null && r.change > 0);
    if (weak.length) notes.push(['warn', `${subj}最近一次报告里「待提高」${weak.length} 项：${weak.map(r => short(r.item)).join('、')}。挑一项在家每天练 5 分钟，下个月看它有没有挪到「合格」。`]);
    if (down.length) notes.push(['warn', `${subj}比上次下降：${down.map(r => `${short(r.item)}（${r.prev}→${r.latest}）`).join('、')}。`]);
    if (up.length) notes.push(['ok', `${subj}比上次进步：${up.map(r => `${short(r.item)}（${r.prev}→${r.latest}）`).join('、')}，记得具体地夸他。`]);
  }
  if (!planWeeks) notes.push(['flat', '还没有周计划。把老师每周发的那张计划表截图传上来，系统会自动拆成一节节课、归到科目里。']);

  return {
    child, weeks, from, to: addDays(thisMon, 6), today,
    counts: { reports: entries.filter(e => e.items?.length).length, plans: plansIn.length, planWeeks, lessons: lessons.length, courses: courses.length, entries: entriesIn.length, feedback: fb.length, grades: entries.filter(e => e.type === 'grade').length, daily: dailyIn.length },
    exposure, byWeek, gradeTrends, rubricTrends, sentiment, fbBySubject,
    classPerf: { n: classPerf.length, engaged: classPerf.filter(x => x.classPerf === '有兴趣参与').length },
    thisWeek: {
      monday: thisMon,
      plan: cur && { id: cur.id, theme: cur.theme, subTheme: cur.subTheme, weekNo: cur.weekNo, focus: cur.focus, family: cur.family, safety: cur.safety, lessons: planLessons(cur) },
      courses: weekCourses, nextPlan: !!next,
    },
    recent: entries.slice().sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt).slice(0, 8),
    notes,
  };
}


export function exportRows(book, daily, table) {
  const lbl = c => CHILDREN[c] || c;
  if (table === 'lessons') return book.plans.flatMap(p => planLessons(p).map(l => ({ date: l.date, weekday: WEEKDAYS[l.weekday - 1], child: lbl(l.child), source: '在园周计划', slot: l.slot, time: l.time, domain: l.domain, content: l.content, theme: p.theme, className: p.className, planId: p.id })));
  if (table === 'courses') return book.courses.map(c => ({ id: c.id, child: lbl(c.child), kind: c.kind, weekday: WEEKDAYS[c.weekday - 1], start: c.start, end: c.end, subject: c.subject, domain: c.domain, org: c.org, teacher: c.teacher, place: c.place, from: c.from, to: c.to, fee: c.fee, note: c.note }));
  if (table === 'entries') return book.entries.map(e => ({ id: e.id, date: e.date, child: lbl(e.child), type: ENTRY_TYPES[e.type], subject: e.subject, domain: e.domain, title: e.title, score: e.score, maxScore: e.maxScore, pct: pctOf(e), level: e.level, sentiment: SENTIMENTS[e.sentiment] || '', teacher: e.teacher, source: e.source, tags: e.tags.join('、'), content: e.content, media: e.media.join(' ') }));
  if (table === 'rubric') return book.entries.flatMap(e => (e.items || []).map(it => ({ date: e.date, child: lbl(e.child), subject: e.subject, title: e.title, item: it.name, criteria: it.criteria, level: it.level, score: rubricScore(it.level), entryId: e.id })));
  if (table === 'plans') return book.plans.map(p => ({ id: p.id, child: lbl(p.child), weekStart: p.weekStart, weekEnd: p.weekEnd, weekNo: p.weekNo, theme: p.theme, subTheme: p.subTheme, className: p.className, teachers: p.teachers, focus: p.focus.join('；'), family: p.family.join('；'), safety: p.safety.join('；'), areas: p.areas.join('；'), lessons: planLessons(p).length }));
  if (table === 'daily') return daily.map(({ media, thumb, ocr, ...x }) => ({ ...x, child: lbl(x.child) }));
  return null;
}
export function toCsv(rows) {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]);
  const cell = v => { const t = v == null ? '' : String(v); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  return '﻿' + [keys.join(','), ...rows.map(r => keys.map(k => cell(r[k])).join(','))].join('\r\n');
}


const OCR_PROMPTS = {
  plan: {
    system: '你是幼儿园周计划表识别助手。用户给你一张班级《周计划》表格照片或截图。' +
      '读出表头：主题、班级、老师、执行日期（取周一那天，YYYY-MM-DD）、第几周、本周主题(subTheme)；' +
      '「本周工作重点」「家园共育」「安全教育要点」「区域自学活动」各自按条拆成字符串数组，去掉序号。' +
      '表格主体按行输出 rows：每行 slot 是左侧环节名（如 学习活动、餐前活动、户外活动），time 是时间段（如 11:00-11:20），' +
      'cells 固定 5 个字符串，依次是周一到周五那一格的原文；一格里有「课程类别 / 课名 / 说明」几层时，第一行写「类别：课名」，说明另起一行放后面（合并单元格覆盖整周时只填进周一，其余留空；空格留空字符串）。' +
      '原样抄写中英文，不翻译、不编造，看不清留空。',
    schema: {
      type: 'object', additionalProperties: false,
      required: ['weekStart', 'weekNo', 'theme', 'subTheme', 'className', 'teachers', 'focus', 'family', 'safety', 'areas', 'rows'],
      properties: {
        weekStart: { type: 'string' }, weekNo: { type: 'string' }, theme: { type: 'string' }, subTheme: { type: 'string' },
        className: { type: 'string' }, teachers: { type: 'string' },
        focus: { type: 'array', items: { type: 'string' } }, family: { type: 'array', items: { type: 'string' } },
        safety: { type: 'array', items: { type: 'string' } }, areas: { type: 'array', items: { type: 'string' } },
        rows: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['slot', 'time', 'cells'], properties: { slot: { type: 'string' }, time: { type: 'string' }, cells: { type: 'array', items: { type: 'string' } } } } },
      },
    },
    ask: '把这张周计划表按要求转成 JSON。',
    tokens: 4000,
  },
  courses: {
    system: '你是课程表识别助手。用户给你一张孩子的课程表/课外班安排图片。' +
      '每一节固定课输出一条 courses：weekday 用数字 1-7（周一=1），subject 科目名称，start/end 为 HH:MM（没有就留空），' +
      'org 机构或老师（没有就留空）。如果图上写了孩子姓名，填进 childName。原样抄写，不编造。',
    schema: {
      type: 'object', additionalProperties: false, required: ['childName', 'courses'],
      properties: {
        childName: { type: 'string' },
        courses: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['weekday', 'subject', 'start', 'end', 'org'], properties: { weekday: { type: 'integer' }, subject: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' }, org: { type: 'string' } } } },
      },
    },
    ask: '这张课程表每天上什么课？',
    tokens: 1500,
  },
  entry: {
    system: '你是学校资料整理助手。用户给你一张老师反馈、成绩单、测评报告、通知或作品的照片/截图。' +
      'type 只能是 feedback(老师评语反馈)/grade(成绩或测评)/notice(通知活动)/work(作品)/homework(作业) 之一。' +
      '读出日期(YYYY-MM-DD，没有留空)、科目、标题、老师；content 原样抄写正文要点；' +
      '有分数时 score/maxScore 填数字字符串，只有等级(优/A/三颗星)填 level；' +
      '如果是「能力项 × 等级」的格子表（如月度报告：优秀/良好/合格/待提高 或 Outstanding/Well Done/Acceptable/Poor），type 填 report，' +
      '每一行输出到 items：name 为项目名（中英文照抄），criteria 为标准原文，level 为打勾那一列，统一写成 优秀/良好/合格/待提高 之一；老师的建议/Comments 原文放进 content。' +
      '月度报告没写具体日期时，date 填该月最后一天。' +
      'sentiment 判断老师语气：positive(表扬)/neutral/concern(指出问题或需要家长配合)。不编造，看不清留空。',
    schema: {
      type: 'object', additionalProperties: false,
      required: ['type', 'date', 'subject', 'title', 'teacher', 'content', 'score', 'maxScore', 'level', 'sentiment', 'items'],
      properties: {
        ...Object.fromEntries(['type', 'date', 'subject', 'title', 'teacher', 'content', 'score', 'maxScore', 'level', 'sentiment'].map(k => [k, { type: 'string' }])),
        items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'criteria', 'level'], properties: { name: { type: 'string' }, criteria: { type: 'string' }, level: { type: 'string', enum: [...RUBRIC, ''] } } } },
      },
    },
    ask: '把这张图整理成一条学校记录。',
    tokens: 3000,
  },
};

export const CAL_SOURCE = 'schoolbook';
const CAL_BABY = { big: '大宝', small: '二宝' };
const CAL_KEEP = ['remindMin', 'place', 'note', 'skipDates', 'active'];
const splitTime = v => { const m = /(\d{1,2}):(\d{2})\s*[-–~至]\s*(\d{1,2}):(\d{2})/.exec(String(v || '')); const p2 = n => String(n).padStart(2, '0'); return m ? [p2(m[1]) + ':' + m[2], p2(m[3]) + ':' + m[4]] : ['', '']; };
const lessonTitle = c => String(c).replace(/^\s*集体教学\s*[:：]\s*/, '').replace(/\s+/g, ' ').trim().slice(0, 40);
export function calendarFromBook(book) {
  const out = [];
  for (const c of book.courses) {
    const school = c.kind === '在园';
    out.push({
      id: 'SB-c-' + c.id, title: (c.subject + (c.org ? ' · ' + c.org : '')).slice(0, 40), baby: CAL_BABY[c.child] || '大宝',
      category: school ? '园内课' : '上课', date: null, weekdays: [c.weekday % 7], startDate: c.from || null, endDate: c.to || null,
      startTime: c.start, endTime: c.end || null, place: c.place || '', note: c.note || '', remindMin: school || !c.start ? 0 : 30,
    });
  }
  for (const p of book.plans) {
    p.rows.forEach((r, ri) => {
      if (!r.lesson) return;
      const [start, end] = splitTime(r.time);
      r.cells.forEach((cell, i) => {
        if (!cell) return;
        const date = addDays(p.weekStart, i);
        out.push({

          id: `SB-l-${p.id}-${ri}-${i}`, title: lessonTitle(cell.split('\n')[0]), baby: CAL_BABY[p.child] || '大宝', category: '园内课',
          date, weekdays: [], startDate: null, endDate: null, startTime: start, endTime: end || null,
          place: '', note: [domainOf(cell), p.theme && '主题「' + p.theme + '」', cell.split('\n').slice(1).join(' ')].filter(Boolean).join(' · ').slice(0, 200), remindMin: 0,
        });
      });
    });
  }
  return out;
}

export function createSchoolbook(d) {
  const { store } = d;
  store.schoolbook ||= {};
  const book = store.schoolbook;
  book.courses ||= []; book.plans ||= []; book.entries ||= [];
  const today = () => d.cnParts().dateKey;
  const daily = () => Object.values(store.school || {});
  const canRead = (req, q) => d.hasGate(req) || d.hasReadToken(req, q);
  function syncCalendar() {
    if (!Array.isArray(store.events)) return 0;
    const want = calendarFromBook(book);
    const old = new Map(store.events.filter(e => e.source === CAL_SOURCE).map(e => [e.id, e]));
    let changed = 0;
    const next = want.map(w => {
      const o = old.get(w.id);
      const ev = { kind: 'baby', allDay: false, throughDate: null, staffId: null, private: false, active: true, skipDates: [], ...w, source: CAL_SOURCE };
      if (o) {
        for (const k of CAL_KEEP) if (o[k] !== undefined && (k !== 'place' && k !== 'note' || o[k])) ev[k] = o[k];

        if (!ev.startTime && o.startTime) { ev.startTime = o.startTime; ev.endTime = o.endTime; }

        if (!o.startTime && w.startTime) ev.remindMin = w.remindMin;
        const same = JSON.stringify({ ...o, seq: 0, createdAt: 0, by: 0, updatedBy: 0, updatedAt: 0 }) === JSON.stringify({ ...o, ...ev, seq: 0, createdAt: 0, by: 0, updatedBy: 0, updatedAt: 0 });
        if (same) return o;
        changed++;
        return { ...o, ...ev, seq: d.nextSeq(), updatedBy: '学校档案', updatedAt: new Date().toISOString() };
      }
      changed++;
      return { ...ev, seq: d.nextSeq(), createdAt: new Date().toISOString(), by: '学校档案', updatedBy: null, updatedAt: null };
    });
    const wantIds = new Set(want.map(w => w.id));
    for (const id of old.keys()) if (!wantIds.has(id)) changed++;
    if (!changed) return 0;
    const rest = store.events.filter(e => e.source !== CAL_SOURCE);
    store.events.splice(0, store.events.length, ...rest, ...next);
    return changed;
  }
  if (syncCalendar()) d.persist();
  const save = () => { syncCalendar(); d.persist(); };

  const COLL = { courses: [book.courses, sanitizeCourse], plans: [book.plans, sanitizePlan], entries: [book.entries, sanitizeEntry] };

  async function ocr(kind, media) {
    const conf = OCR_PROMPTS[kind];
    if (!conf) throw new Error('不认识的识别类型');
    const { parsed, model } = await d.vision('学校资料识别', conf.system, conf.ask, media, conf.schema, conf.tokens);
    if (kind === 'plan') {
      const ws = String(parsed.weekStart || '').trim();
      return {
        model, weekStart: isDate(ws) ? mondayOf(ws) : '', weekNo: num(String(parsed.weekNo || '').replace(/\D/g, '')),
        theme: s(parsed.theme, 60), subTheme: s(parsed.subTheme, 60), className: s(parsed.className, 30), teachers: s(parsed.teachers, 80),
        focus: strList(parsed.focus, 10, 200), family: strList(parsed.family, 10, 200), safety: strList(parsed.safety, 10, 200), areas: strList(parsed.areas, 10, 200),
        rows: (parsed.rows || []).slice(0, 30).map(r => ({ slot: s(r.slot, 40), time: s(r.time, 20), cells: Array.from({ length: 5 }, (_, i) => s((r.cells || [])[i], 300)), lesson: LESSON_SLOT.test(String(r.slot || '')) })),
      };
    }
    if (kind === 'courses') {
      return {
        model, childName: s(parsed.childName, 20),
        courses: (parsed.courses || []).slice(0, 40).map(c => ({ weekday: Math.min(7, Math.max(1, Number(c.weekday) || 1)), subject: s(c.subject, 30), start: isHM(c.start) ? c.start : '', end: isHM(c.end) ? c.end : '', org: s(c.org, 40) })).filter(c => c.subject),
      };
    }
    return { model, ...sanitizeEntry(parsed, {}, today()), id: undefined, createdAt: undefined, updatedAt: undefined };
  }

  async function handle(req, res, p, q, method) {
    if (!p.startsWith('/api/schoolbook')) return false;
    const reply = (code, body) => { d.json(res, code, body); return true; };
    if (method === 'GET') {
      if (!canRead(req, q)) return reply(401, { error: 'locked' });
      if (p === '/api/schoolbook') {
        return reply(200, {
          courses: book.courses, plans: book.plans, entries: book.entries.slice().sort((a, b) => b.date.localeCompare(a.date)),
          children: CHILDREN, types: ENTRY_TYPES, sentiments: SENTIMENTS, rubric: RUBRIC, domains: DOMAINS.map(x => x[0]).concat('其他'),
          ocr: d.visionEnabled(), canWrite: d.hasGate(req) && !d.isViewer(req),
        });
      }
      if (p === '/api/schoolbook/analysis') {
        const child = CHILDREN[q.get('child')] ? q.get('child') : 'big';
        const weeks = Math.min(52, Math.max(1, Number(q.get('weeks')) || 8));
        return reply(200, analyze(book, { child, weeks, today: today(), daily: daily() }));
      }
      if (p === '/api/schoolbook/export') {
        const table = q.get('table') || '';
        if (!table) return reply(200, Object.fromEntries(['lessons', 'courses', 'plans', 'entries', 'rubric', 'daily'].map(t => [t, exportRows(book, daily(), t)])));
        const rows = exportRows(book, daily(), table);
        if (!rows) return reply(400, { error: 'table 只能是 lessons/courses/plans/entries/rubric/daily' });
        if (q.get('format') !== 'csv') return reply(200, { table, rows });
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="school-${table}.csv"` });
        res.end(toCsv(rows));
        return true;
      }
      return reply(404, { error: 'not found' });
    }
    if (!d.hasGate(req)) return reply(401, { error: 'locked' });
    if (d.isViewer(req)) return reply(403, { error: '这是只读账号，只能看，不能修改' });

    if (p === '/api/schoolbook/ocr' && method === 'POST') {
      const b = await d.readJson(req);
      if (!d.visionEnabled()) return reply(200, { enabled: false, note: '还没配置视觉模型，请手动填写' });
      try { return reply(200, { enabled: true, kind: b.kind, ...(await ocr(b.kind, b.media)) }); }
      catch (e) { console.error('schoolbook ocr failed:', e.message); return reply(200, { enabled: true, error: e.message }); }
    }

    if (p === '/api/schoolbook/courses/batch' && method === 'POST') {
      const b = await d.readJson(req);
      const list = (Array.isArray(b.courses) ? b.courses : []).slice(0, 40).map(c => sanitizeCourse({ ...c, child: b.child ?? c.child, kind: b.kind ?? c.kind, from: b.from ?? c.from }));
      book.courses.push(...list.filter(c => c.subject));
      save();
      return reply(200, { items: list });
    }
    const m = /^\/api\/schoolbook\/(courses|plans|entries)(?:\/([\w-]+))?$/.exec(p);
    if (!m) return reply(404, { error: 'not found' });
    const [arr, clean] = COLL[m[1]];
    const idx = m[2] ? arr.findIndex(x => x.id === m[2]) : -1;
    if (m[2] && idx < 0) return reply(404, { error: '找不到这一条' });
    if (method === 'DELETE' && m[2]) { arr.splice(idx, 1); save(); return reply(200, { ok: true }); }
    if ((method === 'POST' && !m[2]) || (method === 'PUT' && m[2])) {
      const b = await d.readJson(req);
      let item;
      try { item = clean(b, m[2] ? arr[idx] : {}, today()); } catch (e) { return reply(400, { error: e.message }); }
      if (m[1] === 'entries' && !m[2]) item.by = item.by || d.whoName(req);
      if (m[1] === 'plans') {

        const dup = arr.findIndex((x, i) => i !== idx && x.child === item.child && x.weekStart === item.weekStart);
        if (dup >= 0) { item.id = arr[dup].id; item.media = [...new Set([...arr[dup].media, ...item.media])]; arr.splice(dup, 1, item); if (idx >= 0 && idx !== dup) arr.splice(idx, 1); save(); return reply(200, { item, replaced: true }); }
      }
      if (m[1] === 'entries' && !item.title && !item.content && item.score == null && !item.media.length && !item.items.length) return reply(400, { error: '至少写点内容、分数或传张图' });
      if (m[1] === 'courses' && !item.subject) return reply(400, { error: '课程名称不能空' });
      if (m[2]) arr[idx] = item; else arr.push(item);
      save();
      return reply(200, { item });
    }
    return reply(405, { error: 'method not allowed' });
  }
  return { handle, syncCalendar, analyze: (child, weeks) => analyze(book, { child, weeks, today: today(), daily: daily() }) };
}
