

export const BUCKETS = [
  { id: 'grow', name: '创造性健康成长', weight: 40, shared: true, desc: '两人共有：孩子的身体、情绪、好奇专注和陪伴质量' },
  { id: 'role', name: '差异化指标', weight: 20, shared: false, desc: '各自分工：乙阿姨管健康安全的饮食，甲阿姨管清洁整理' },
  { id: 'harmony', name: '和睦关系', weight: 30, shared: true, desc: '两人共有：家里和两位阿姨之间、亲属、周边关系' },
  { id: 'coop', name: '配合度', weight: 10, shared: true, desc: '两人共有：按时提交、交接补位、交代的事落实' },
];

const ITEMS = {
  grow: [
    ['body', '身体与作息', 10, '每天户外运动、按时睡觉，安全看护到位'],
    ['emotion', '情绪与安全感', 10, '孩子跟人亲、有安全感；不打骂、不吓唬、不羞辱'],
    ['curious', '好奇、专注与独立思考', 12, '鼓励提问、让孩子自己琢磨和动手，遇到难题陪着坚持，不急着替他做'],
    ['company', '高质量陪伴', 8, '共读、聊天、一起玩，不用手机电视哄'],
  ],
  food: [
    ['meals', '三餐按时有记录', 8, '早中晚三餐照片齐全'],
    ['nutrition', '营养搭配与少糖', 8, '蔬菜够、有优质蛋白、主食粗细搭配，少糖少油炸，不用零食哄饭'],
    ['kitchen', '食品安全与厨房卫生', 4, '生熟分开、餐具消毒、台面灶台水槽干净'],
  ],
  clean: [
    ['areas', '每日区域完成', 10, '客厅、活动区、卧室、公共区域、卫生间、垃圾每天做完并勾选'],
    ['bedding', '床品定期换洗', 4, '负责的被子 7 天一洗，洗完按时勾选'],
    ['standard', '五星标准抽查', 6, '没有可吐槽的死角；东西有固定位置，孩子能自己放回去'],
  ],
  other: [
    ['duty', '本职工作', 20, '当月分工完成情况'],
  ],
  harmony: [
    ['inside', '家里和两位阿姨之间', 12, '两人互相补位，有矛盾当天说开；帮大宝二宝好好相处'],
    ['relatives', '亲属关系', 10, '爷爷奶奶、姑姑一家来访或视频时热情周到，帮孩子和亲人亲近'],
    ['outside', '周边关系', 8, '同学、小朋友、老师、朋友客户，礼貌得体，帮孩子交到朋友'],
  ],
  coop: [
    ['coop', '配合度', 10, '每天按时提交记录、交接清楚、爸爸交代的事落实'],
  ],
};

export const GRADES = [
  ['S', 95, 100, 1.2, '卓越'],
  ['A', 90, 94, 1.0, '优秀'],
  ['B', 80, 89, 0.8, '良好'],
  ['C', 70, 79, 0.5, '合格'],
  ['D', 0, 69, 0.2, '待改进'],
];
export const DUTY = { careB: 'food', careA: 'clean' };
const DUTY_NAME = { food: '健康安全的饮食', clean: '清洁整理', other: '本职工作' };
const SELF_DEADLINE_DAY = 5, SEND_DAY = 9, PAY_DAY = 10, PUSH_HM = '09:00';

const pad = n => String(n).padStart(2, '0');
const isMonth = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
export function prevMonth(month) {
  const [y, m] = String(month).split('-').map(Number);
  return m > 1 ? `${y}-${pad(m - 1)}` : `${y - 1}-12`;
}
export function nextMonth(month) {
  const [y, m] = String(month).split('-').map(Number);
  return m < 12 ? `${y}-${pad(m + 1)}` : `${y + 1}-01`;
}
function monthDays(month) {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${pad(i + 1)}`);
}
export function gradeOf(total) {
  const g = GRADES.find(x => total >= x[1] && total <= x[2]) || GRADES[GRADES.length - 1];
  return { grade: g[0], coef: g[3], label: g[4] };
}
const clampScore = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v))));
const text = (v, n) => (typeof v === 'string' ? v : '').trim().slice(0, n);

const JUDGE = 0.85;
const lift = (rate, target) => rate == null ? JUDGE : 0.6 + 0.4 * Math.min(1, rate / target);
const ratio = (a, b) => b ? a / b : null;
const frac = (a, b) => `${a}/${b} 天`;

export function createPayroll(d) {
  const { store } = d;
  store.payroll ||= {};

  if (!store.meta.payrollSince) { store.meta.payrollSince = d.cnParts().dateKey.slice(0, 7); d.persistNow(); }

  const dutyOf = s => DUTY[d.careRoleOf(s)] || 'other';
  const activeStaff = () => store.staff.filter(s => s.active !== false);
  const itemsFor = s => BUCKETS.flatMap(b => (ITEMS[b.id === 'role' ? dutyOf(s) : b.id])
    .map(([key, name, max, desc]) => ({ bucket: b.id, key, name, max, desc, shared: b.shared })));
  const sharedItems = () => BUCKETS.filter(b => b.shared).flatMap(b => ITEMS[b.id].map(([key, name, max, desc]) => ({ bucket: b.id, key, name, max, desc, shared: true })));


  function cnDate(iso) { return iso ? d.cnParts(Date.parse(iso)).dateKey : ''; }
  function firstSubmit(r) {
    const all = [r.submittedAt, ...(r.history || []).map(h => h.submittedAt)].filter(Boolean).sort();
    return all[0] || null;
  }
  function staffRecords(s, month) {
    const role = d.careRoleOf(s);
    return store.dailyCare.filter(r => r.status === 'submitted' && String(r.dateKey).startsWith(month + '-')
      && (r.staffId ? r.staffId === s.id : (!!role && r.role === role)));
  }
  function staffMetrics(s, month, today) {
    const days = monthDays(month).filter(x => x <= today);
    const leave = new Set(d.leaveDates(month, s.id).filter(x => x <= today));
    const due = days.filter(x => !leave.has(x));
    const recs = staffRecords(s, month);
    const dueSet = new Set(due);

    const submitted = new Set(recs.filter(r => dueSet.has(r.dateKey)).map(r => r.dateKey)).size;
    const onTime = recs.filter(r => { const f = firstSubmit(r); return f && cnDate(f) <= r.dateKey; }).length;
    const v2 = recs.filter(r => Array.isArray(r.form.relations));
    const g = (r, ...ids) => ids.some(id => (r.form.growthActivities || []).includes(id));
    const rel = (r, ...ids) => ids.some(id => (r.form.relations || []).includes(id));
    const count = fn => v2.filter(fn).length;
    const m = {
      days: days.length, leaveDays: leave.size, dueDays: due.length, submitted, onTime,
      coverage: ratio(submitted, due.length), onTimeRate: ratio(onTime, recs.length),
      v2Days: v2.length,
      outdoor: count(r => g(r, 'outdoor')),
      curious: count(r => g(r, 'explore', 'question', 'persist')),
      company: count(r => g(r, 'story', 'toys', 'english', 'cantonese')),
      handover: count(r => rel(r, 'handover')), siblings: count(r => rel(r, 'siblings')),
      family: count(r => rel(r, 'family')), outside: count(r => rel(r, 'peers', 'teacher')),
      repaired: count(r => rel(r, 'conflict')), needHelp: count(r => rel(r, 'needhelp')),
    };
    const duty = dutyOf(s);
    if (duty === 'food') {
      m.mealsFull = recs.filter(r => ['breakfast', 'lunch', 'dinner'].every(k => (r.form.photos?.[k] || []).length)).length;
      m.kitchenDone = recs.filter(r => r.form.cleaning?.kitchen?.status === '已完成').length;
    }
    if (duty === 'clean') {
      let sum = 0;
      for (const r of recs) {
        const rows = Object.values(r.form.cleaning || {});
        if (rows.length) sum += rows.filter(x => x.status === '已完成' || x.status === '今日不适用').length / rows.length;
      }
      m.areasDone = Math.round(sum * 10) / 10;
      const tasks = d.routines().filter(t => t.role === d.careRoleOf(s));
      const events = store.careRoutineEvents.filter(e => !e.voidedAt && String(e.dateKey).startsWith(month + '-') && tasks.some(t => t.id === e.taskId));
      m.beddingDone = events.length;
      m.beddingExpected = tasks.reduce((a, t) => a + Math.max(1, Math.floor(days.length / t.days)), 0);
    }
    return m;
  }

  function sharedMetrics(per) {
    const sum = k => per.reduce((a, m) => a + (m[k] || 0), 0);
    const covs = per.map(m => m.coverage).filter(x => x != null);
    const ots = per.map(m => m.onTimeRate).filter(x => x != null);
    return {
      v2Days: sum('v2Days'), outdoor: sum('outdoor'),
      curious: sum('curious'), company: sum('company'), handover: sum('handover'), siblings: sum('siblings'),
      family: sum('family'), outside: sum('outside'), repaired: sum('repaired'), needHelp: sum('needHelp'),
      dueDays: sum('dueDays'), submitted: sum('submitted'),
      coverage: covs.length ? covs.reduce((a, b) => a + b, 0) / covs.length : null,
      onTimeRate: ots.length ? ots.reduce((a, b) => a + b, 0) / ots.length : null,
    };
  }

  function systemScore(item, m, sm) {
    const n = sm.v2Days, none = '新版每日记录还没有这项数据，按 B 档起评';
    let pct = JUDGE, basis = '需要你判断，按 B 档起评';
    const rateOf = k => n ? sm[k] / n : null;
    switch (item.key) {
      case 'body': {
        if (n) pct = lift(rateOf('outdoor'), 0.7);
        basis = n ? `户外运动 ${frac(sm.outdoor, n)}` : none;
        break;
      }
      case 'emotion': basis = '需要你判断（宝宝哭闹、生病不扣分），按 B 档起评'; break;
      case 'curious': pct = lift(rateOf('curious'), 0.6); basis = n ? `孩子提问、自己琢磨或坚持解决难题 ${frac(sm.curious, n)}` : none; break;
      case 'company': pct = lift(rateOf('company'), 0.8); basis = n ? `讲故事、学英语或一起玩 ${frac(sm.company, n)}` : none; break;
      case 'inside': pct = lift(rateOf('handover'), 0.5);
        basis = n ? `交接补位 ${frac(sm.handover, n)}，两个孩子玩得好 ${frac(sm.siblings, n)}；矛盾已和好 ${sm.repaired} 次、请家长帮忙 ${sm.needHelp} 次（如实上报不扣分）` : none; break;
      case 'relatives': pct = n ? 0.6 + 0.4 * Math.min(1, sm.family / 4) : JUDGE; basis = n ? `和亲属互动 ${sm.family} 天（每周日聚餐约 4 次算满）` : none; break;
      case 'outside': pct = lift(rateOf('outside'), 0.3); basis = n ? `和同学小朋友玩或和老师沟通 ${frac(sm.outside, n)}` : none; break;
      case 'coop': {
        const parts = [sm.coverage, sm.onTimeRate].filter(x => x != null);
        if (sm.dueDays && parts.length) pct = 0.4 + 0.6 * Math.min(1, parts.reduce((a, b) => a + b, 0) / parts.length / 0.95);
        basis = sm.dueDays ? `两人合计应提交 ${sm.dueDays} 天（已扣请假），实际提交 ${sm.submitted} 天，当天提交率 ${Math.round((sm.onTimeRate || 0) * 100)}%` : '本月还没有应提交的日子，按 B 档起评';
        break;
      }
      case 'meals': if (m.dueDays) pct = 0.4 + 0.6 * Math.min(1, m.mealsFull / m.dueDays / 0.95); basis = `三餐照片齐全 ${frac(m.mealsFull || 0, m.dueDays)}`; break;
      case 'nutrition': basis = '看三餐照片和备注判断，按 B 档起评'; break;
      case 'kitchen': pct = lift(ratio(m.kitchenDone || 0, m.submitted), 0.9); basis = `厨房台面与餐具已完成 ${frac(m.kitchenDone || 0, m.submitted)}`; break;
      case 'areas': if (m.dueDays) pct = 0.4 + 0.6 * Math.min(1, m.areasDone / m.dueDays / 0.9); basis = `六个区域平均完成 ${m.areasDone} / ${m.dueDays} 天`; break;
      case 'bedding': pct = m.beddingExpected ? lift(m.beddingDone / m.beddingExpected, 1) : JUDGE; basis = `被子换洗 ${m.beddingDone || 0} 次，按 7 天一次应约 ${m.beddingExpected || 0} 次`; break;
      case 'standard': basis = '需要你抽查判断：死角、物有定位，按 B 档起评'; break;
    }
    return { score: Math.round(item.max * Math.max(0, Math.min(1, pct))), basis };
  }


  function blankStaff() {
    return { override: {}, self: null, redline: false, redlineNote: '', comments: '', toStaff: '', ai: null, slip: null, confirm: null, paidAt: null, paidNote: '' };
  }
  function ensureMonth(month) {
    let rec = store.payroll[month];
    if (!rec) {
      rec = store.payroll[month] = { month, createdAt: new Date().toISOString(), auto: {}, sharedOverride: {}, staff: {}, calibratedAt: null, notes: '', seq: d.nextSeq() };
    }
    for (const s of activeStaff()) rec.staff[s.id] ||= blankStaff();
    return rec;
  }
  function asOf(month) {
    const today = d.cnParts().dateKey;
    const last = monthDays(month).at(-1);
    return today < last ? today : last;
  }

  function evaluate(month) {
    const rec = store.payroll[month];
    const today = asOf(month);
    const people = activeStaff().filter(s => !rec || rec.staff[s.id]);
    const per = people.map(s => ({ s, m: staffMetrics(s, month, today) }));
    const sm = sharedMetrics(per.map(x => x.m));
    const shared = {};
    for (const it of sharedItems()) shared[it.key] = systemScore(it, null, sm);
    const staff = per.map(({ s, m }) => {
      const st = rec?.staff[s.id] || blankStaff();
      const items = itemsFor(s).map(it => {
        const sys = it.shared ? shared[it.key] : systemScore(it, m, sm);
        const ov = it.shared ? rec?.sharedOverride?.[it.key] : st.override?.[it.key];
        const final = Number.isFinite(ov) ? clampScore(ov, it.max) : sys.score;
        return { ...it, system: sys.score, basis: sys.basis, final, overridden: Number.isFinite(ov) };
      });
      return { s, m, st, result: resultOf(s, st, items) };
    });
    return { rec, staff, sharedMetrics: sm };
  }
  function resultOf(s, st, items) {
    const buckets = BUCKETS.map(b => {
      const list = items.filter(it => it.bucket === b.id);
      return { id: b.id, name: b.id === 'role' ? `${b.name}·${DUTY_NAME[dutyOf(s)]}` : b.name, weight: b.weight, shared: b.shared,
        system: list.reduce((a, it) => a + it.system, 0), final: list.reduce((a, it) => a + it.final, 0) };
    });
    const total = buckets.reduce((a, b) => a + b.final, 0);
    const g = gradeOf(total);
    const coef = st.redline ? 0 : g.coef;
    const baseSalary = Number(s.baseSalary) || 0, bonusBase = Number(s.bonusBase) || 0;
    const bonus = Math.round(bonusBase * coef);
    return { items, buckets, total, systemTotal: buckets.reduce((a, b) => a + b.system, 0),
      grade: st.redline ? '红线' : g.grade, gradeLabel: st.redline ? '触碰红线' : g.label, coef,
      redline: !!st.redline, baseSalary, bonusBase, bonus, payTotal: baseSalary + bonus };
  }

  function forStaff(r) {
    return { items: r.items.map(({ bucket, key, name, max, desc, shared, final, system, basis }) => ({ bucket, key, name, max, desc, shared, final, system, basis })),
      buckets: r.buckets, total: r.total, grade: r.grade, gradeLabel: r.gradeLabel, coef: r.coef };
  }
  function slipOf(s, st, r) {
    return { sentAt: new Date().toISOString(), ...r, toStaff: st.toStaff || '' };
  }

  function changedSince(slip, r) {
    if (!slip) return false;
    return slip.total !== r.total || slip.coef !== r.coef || slip.items.some(it => (r.items.find(x => x.key === it.key) || {}).final !== it.final);
  }
  function phaseOf(rec, st) {
    if (st?.paidAt) return 'paid';
    if (st?.slip) return st.confirm?.status === 'confirmed' ? 'confirmed' : st.confirm?.status === 'disputed' ? 'disputed' : 'sent';
    return 'self';
  }
  function timeline(month) {
    const n = nextMonth(month);
    return { initDate: `${n}-01`, selfDeadline: `${n}-${pad(SELF_DEADLINE_DAY)}`, sendDate: `${n}-${pad(SEND_DAY)}`, payDate: `${n}-${pad(PAY_DAY)}` };
  }


  async function pushStaff(staffId, title, body) { await d.push(sub => sub.staffId === staffId, { title, body, url: '/?review=1', tag: 'payroll-' + staffId }); }
  async function pushAdmin(title, body) { await d.push(sub => !sub.staffId && !sub.viewer, { title, body, url: '/admin#/perf', tag: 'payroll-admin' }); }
  const monthCN = m => `${Number(m.slice(5))} 月`;

  async function sendSlips(month, ids) {
    const ev = evaluate(month);
    const sent = [];
    for (const x of ev.staff) {
      if (ids && !ids.includes(x.s.id)) continue;
      if (x.st.paidAt) continue;
      x.st.slip = slipOf(x.s, x.st, x.result);
      x.st.confirm = { status: 'pending', note: '', at: null };
      sent.push(x.s);
    }
    if (sent.length) { ev.rec.seq = d.nextSeq(); d.persistNow(); }
    for (const s of sent) await pushStaff(s.id, `${monthCN(month)}绩效结果出来了`, '打开「我的 → 月度绩效」看得分，没问题点「确认无误」，有疑问写一句给家长。');
    return sent;
  }


  async function tick(now = d.cnParts()) {
    const cur = now.dateKey.slice(0, 7), month = prevMonth(cur), day = Number(now.dateKey.slice(8));
    if (month < store.meta.payrollSince || now.hm < PUSH_HM) return;
    let rec = store.payroll[month];
    if (!rec) {
      rec = ensureMonth(month);
      rec.auto.initAt = new Date().toISOString();
      d.persistNow();
      for (const s of activeStaff()) await pushStaff(s.id, `${monthCN(month)}绩效自评开始了`, `系统初评已经算好，请在 ${SELF_DEADLINE_DAY} 号前到「我的 → 月度绩效」给自己打个分，写写这个月最得意的事。`);
      draftAll(month).catch(() => {});
    }
    if (day >= SELF_DEADLINE_DAY - 1 && !rec.auto.selfRemindAt) {
      rec.auto.selfRemindAt = new Date().toISOString(); d.persist();
      for (const s of activeStaff()) if (rec.staff[s.id] && !rec.staff[s.id].self) await pushStaff(s.id, '明天截止：月度绩效自评', '还没填自评，花两分钟点一下就好。');
    }
    if (day >= SEND_DAY - 1 && !rec.calibratedAt && !rec.auto.calibrateRemindAt) {
      rec.auto.calibrateRemindAt = new Date().toISOString(); d.persist();
      await pushAdmin(`${monthCN(month)}绩效等你校准`, `明天 ${SEND_DAY} 号上午会自动把绩效结果推给阿姨核对，还没校准的按系统初评发出。`);
    }
    if (day >= SEND_DAY && !rec.auto.sentAt) {
      rec.auto.sentAt = new Date().toISOString(); d.persist();
      const pending = activeStaff().filter(s => rec.staff[s.id] && !rec.staff[s.id].slip).map(s => s.id);
      if (pending.length) await sendSlips(month, pending);
    }
    if (day >= PAY_DAY && !rec.auto.payRemindAt) {
      rec.auto.payRemindAt = new Date().toISOString(); d.persist();
      await pushAdmin(`今天 ${PAY_DAY} 号发工资`, '打开管理端「阿姨绩效」看每人到手金额，转账后点「已发」。');
    }
  }


  const AI_SYSTEM = `请根据提交的记录，整理照护团队的月度绩效。甲负责整理，乙负责餐食。
考核四项共 100 分：创造性健康成长 40（两人共有）、差异化指标 20（各自分工）、和睦关系 30（两人共有）、配合度 10（两人共有）。
要求：
1. 只依据给你的分数、依据和阿姨自评说话，绝不编造没发生过的事。
2. summary 给家长看：先列 2-3 条有记录支撑的亮点，再列 1-2 条值得校准或关注的地方（例如自评和系统差距大的项），可以直说。
3. toStaff 给阿姨看：口语、温和、具体，先肯定具体的事，再说一件下个月可以做得更好的动作。不能出现任何金额、底薪、奖金数字，也不要提另一位阿姨的分数。
4. 不写空话套话，不讲育儿大道理。孩子哭闹生病、如实上报矛盾都不是扣分理由。
5. 中文，简体。`;
  function aiInput(month, x) {
    const r = x.result, self = x.st.self;
    const lines = [`考核月份：${month}`, `阿姨：${x.s.alias || x.s.name}，分工：${DUTY_NAME[dutyOf(x.s)]}`, `当前总分 ${r.total}（系统初评 ${r.systemTotal}），等级 ${r.grade}`, ''];
    for (const b of r.buckets) {
      lines.push(`【${b.name}】${b.final}/${b.weight}${b.shared ? '（两人共有）' : ''}${self ? `，阿姨自评 ${self.scores[b.id] ?? '未填'}` : ''}`);
      for (const it of r.items.filter(i => i.bucket === b.id)) lines.push(`- ${it.name} ${it.final}/${it.max}：${it.basis}`);
    }
    if (self) {
      if (self.highlights) lines.push('', `阿姨自己说的亮点：${self.highlights}`);
      if (self.improve) lines.push(`阿姨想改进的：${self.improve}`);
      if (self.note) lines.push(`阿姨的补充：${self.note}`);
    } else lines.push('', '阿姨还没有自评。');
    return lines.join('\n');
  }
  async function draftOne(month, staffId) {
    const ev = evaluate(month), x = ev.staff.find(y => y.s.id === staffId);
    if (!x) throw new Error('这个月没有这个人');
    const out = await d.aiJson('月度绩效', AI_SYSTEM, aiInput(month, x), { summary: 'string', toStaff: 'string' });
    x.st.ai = { summary: text(out.summary, 3000), model: out.model || '', ts: Date.now() };
    if (!x.st.toStaff) x.st.toStaff = text(out.toStaff, 3000);
    d.persist();
    return { ai: x.st.ai, toStaff: text(out.toStaff, 3000) };
  }
  async function draftAll(month) {
    if (!d.aiEnabled()) return;
    for (const s of activeStaff()) { try { await draftOne(month, s.id); } catch {} }
  }


  function adminView(month) {
    const ev = evaluate(month), rec = ev.rec;
    const months = new Set([prevMonth(d.cnParts().dateKey.slice(0, 7)), ...Object.keys(store.payroll)]);
    return {
      month, exists: !!rec, since: store.meta.payrollSince, timeline: timeline(month), today: d.cnParts().dateKey,
      months: [...months].filter(isMonth).sort().reverse().slice(0, 36),
      buckets: BUCKETS, grades: GRADES, calibratedAt: rec?.calibratedAt || null, notes: rec?.notes || '', auto: rec?.auto || {},
      sharedMetrics: ev.sharedMetrics, aiEnabled: d.aiEnabled(),
      staff: ev.staff.map(x => ({
        id: x.s.id, name: x.s.name, alias: x.s.alias || '', duty: dutyOf(x.s), dutyName: DUTY_NAME[dutyOf(x.s)], hasLogin: !!x.s.loginCode,
        baseSalary: Number(x.s.baseSalary) || 0, bonusBase: Number(x.s.bonusBase) || 0,
        metrics: x.m, result: x.result, self: x.st.self, redline: x.st.redline, redlineNote: x.st.redlineNote,
        comments: x.st.comments, toStaff: x.st.toStaff, ai: x.st.ai, slip: x.st.slip, confirm: x.st.confirm,
        paidAt: x.st.paidAt, paidNote: x.st.paidNote, phase: phaseOf(rec, x.st), changedSinceSlip: changedSince(x.st.slip, x.result),
      })),
      legacy: Object.values(store.reviews || {}).filter(r => r && r.month).sort((a, b) => b.month.localeCompare(a.month)).map(r => ({
        month: r.month, staff: Object.values(r.staff || {}).map(x => ({ name: x.name, total: x.total, grade: x.grade, bonus: x.bonus, payTotal: x.payTotal })),
      })),
    };
  }
  function staffView(s) {
    const months = Object.keys(store.payroll).filter(m => store.payroll[m].staff[s.id]).sort().reverse().slice(0, 6);
    return {
      name: s.alias || s.name, dutyName: DUTY_NAME[dutyOf(s)], buckets: BUCKETS.map(({ id, name, weight, shared, desc }) => ({ id, name: id === 'role' ? `${name}·${DUTY_NAME[dutyOf(s)]}` : name, weight, shared, desc })),
      cycles: months.map(month => {
        const rec = store.payroll[month], st = rec.staff[s.id];
        const phase = phaseOf(rec, st);
        const base = { month, phase, timeline: timeline(month), self: st.self, confirm: st.confirm, paid: !!st.paidAt };
        if (st.slip) return { ...base, slip: { ...forStaff(st.slip), sentAt: st.slip.sentAt, toStaff: st.slip.toStaff } };
        const x = evaluate(month).staff.find(y => y.s.id === s.id);

        const sys = x ? forStaff({ ...x.result, items: x.result.items.map(it => ({ ...it, final: it.system })), buckets: x.result.buckets.map(b => ({ ...b, final: b.system })), total: x.result.systemTotal }) : null;
        return { ...base, initial: sys && { items: sys.items, buckets: sys.buckets, total: sys.total } };
      }),
    };
  }

  async function handle(req, res, p, q, method) {
    if (!p.startsWith('/api/payroll')) return false;
    const reply = (status, body) => { d.json(res, status, body); return true; };
    if (!d.hasGate(req)) return reply(401, { error: '请先登录' });
    const me = d.whoAmI(req);

    if (p === '/api/payroll/mine' && method === 'GET') {
      if (!me) return reply(403, { error: '只有阿姨本人的账号能看自己的绩效' });
      return reply(200, staffView(me));
    }
    if ((p === '/api/payroll/self' || p === '/api/payroll/confirm') && method === 'POST') {
      if (!me) return reply(403, { error: '请用本人账号操作' });
      const b = await d.readJson(req);
      const rec = isMonth(b.month) ? store.payroll[b.month] : null;
      const st = rec?.staff[me.id];
      if (!st) return reply(404, { error: '这个月的绩效还没开始' });
      if (p === '/api/payroll/self') {
        if (st.slip) return reply(409, { error: '绩效结果已经发出，自评不能再改了；有疑问请在结果下面写给家长' });
        const scores = {};
        for (const bk of BUCKETS) {
          const v = Number(b.scores?.[bk.id]);
          if (!Number.isFinite(v)) return reply(400, { error: `请给「${bk.name}」打分` });
          scores[bk.id] = clampScore(v, bk.weight);
        }
        st.self = { scores, total: Object.values(scores).reduce((a, v) => a + v, 0), highlights: text(b.highlights, 1000), improve: text(b.improve, 1000), note: text(b.note, 1000), submittedAt: new Date().toISOString() };
        rec.seq = d.nextSeq(); d.persistNow();
        return reply(200, staffView(me));
      }
      if (!st.slip || st.paidAt) return reply(409, { error: st.paidAt ? '这个月已经发过了' : '绩效结果还没发出' });
      if (!['confirm', 'dispute'].includes(b.action)) return reply(400, { error: '操作无效' });
      const note = text(b.note, 1000);
      if (b.action === 'dispute' && !note) return reply(400, { error: '请写一句哪里有疑问' });
      st.confirm = { status: b.action === 'confirm' ? 'confirmed' : 'disputed', note, at: new Date().toISOString() };
      rec.seq = d.nextSeq(); d.persistNow();
      const who = me.alias || me.name;
      await pushAdmin(b.action === 'confirm' ? `${who}已确认${monthCN(b.month)}绩效` : `${who}对${monthCN(b.month)}绩效有疑问`, b.action === 'confirm' ? `${PAY_DAY} 号转账后在管理端点「已发」。` : note);
      return reply(200, staffView(me));
    }

    if (!d.hasAdminGate(req)) return reply(403, { error: 'admin-locked' });
    if (p === '/api/payroll' && method === 'GET') {
      const month = isMonth(q.get('month')) ? q.get('month') : prevMonth(d.cnParts().dateKey.slice(0, 7));
      return reply(200, adminView(month));
    }
    if (method !== 'POST') return reply(404, { error: 'not found' });
    const b = await d.readJson(req);
    if (!isMonth(b.month)) return reply(400, { error: '月份不对' });
    if (b.month >= d.cnParts().dateKey.slice(0, 7) && (p === '/api/payroll/send' || p === '/api/payroll/paid')) {

      return reply(400, { error: '这个月还没过完，月底后再推送和发放' });
    }
    if (p === '/api/payroll/init') { ensureMonth(b.month); d.persistNow(); return reply(200, adminView(b.month)); }
    const rec = store.payroll[b.month];
    if (!rec) return reply(404, { error: '这个月还没开始核算' });
    if (p === '/api/payroll/save') {
      for (const it of sharedItems()) {
        const v = b.sharedOverride?.[it.key];
        if (v === null || v === undefined || v === '') delete rec.sharedOverride[it.key];
        else if (Number.isFinite(Number(v))) rec.sharedOverride[it.key] = clampScore(v, it.max);
      }
      for (const s of activeStaff()) {
        const st = rec.staff[s.id], in_ = b.staff?.[s.id];
        if (!st || !in_ || st.paidAt) continue;
        for (const it of itemsFor(s).filter(i => !i.shared)) {
          const v = in_.override?.[it.key];
          if (v === null || v === undefined || v === '') delete st.override[it.key];
          else if (Number.isFinite(Number(v))) st.override[it.key] = clampScore(v, it.max);
        }
        st.redline = !!in_.redline; st.redlineNote = text(in_.redlineNote, 300);
        st.comments = text(in_.comments, 3000); st.toStaff = text(in_.toStaff, 3000);
      }
      rec.notes = text(b.notes, 3000);
      if (b.calibrated === true) rec.calibratedAt = new Date().toISOString();
      if (b.calibrated === false) rec.calibratedAt = null;
      rec.seq = d.nextSeq(); d.persistNow();
      return reply(200, adminView(b.month));
    }
    if (p === '/api/payroll/send') {
      const ids = Array.isArray(b.staffIds) && b.staffIds.length ? b.staffIds : null;
      const sent = await sendSlips(b.month, ids);
      if (!sent.length) return reply(409, { error: '没有可以推送的人（已发放的不会再推）' });
      return reply(200, adminView(b.month));
    }
    if (p === '/api/payroll/paid') {
      const st = rec.staff[b.staffId];
      if (!st) return reply(404, { error: '没有这个人' });
      if (b.paid) {
        if (!st.slip) return reply(409, { error: '先把绩效结果推给她核对，再发工资' });
        st.paidAt = new Date().toISOString(); st.paidNote = text(b.note, 300);
      } else { st.paidAt = null; st.paidNote = ''; }
      rec.seq = d.nextSeq(); d.persistNow();
      return reply(200, adminView(b.month));
    }
    if (p === '/api/payroll/draft') {
      if (!d.aiEnabled()) return reply(200, { enabled: false });
      try { const out = await draftOne(b.month, b.staffId); return reply(200, { ...out, view: adminView(b.month) }); }
      catch (e) { return reply(502, { error: e.message || 'AI 暂时不可用' }); }
    }
    return reply(404, { error: 'not found' });
  }

  return { handle, tick, evaluate, ensureMonth };
}
