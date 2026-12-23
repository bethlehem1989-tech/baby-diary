

import http from 'node:http';
import { readFileSync, writeFileSync, existsSync, mkdirSync, createReadStream, createWriteStream, statSync, unlinkSync, renameSync, readdirSync, copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname, basename } from 'node:path';
import crypto from 'node:crypto';
import { generateVapidKeys, sendPush } from './push.js';
import { createParentHealth } from './parent-health.js';
import { createElder } from './elder.js';
import { createPayroll } from './payroll.js';
import { createSchoolbook } from './schoolbook.js';
import { expenseCents, walletAnalytics } from './wallet-analytics.js';

const __dirname = dirname(fileURLToPath(import.meta.url));


try {
  for (const line of readFileSync(join(__dirname, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}

const {
  PORT = 3200,
  HOST = '127.0.0.1',
  ACCESS_PASSWORD = '',
  VIEWER_PASSWORD = '',
  WALLET_PASSWORD = '',
  ADMIN_PASSWORD = '',
  READ_TOKEN = '',
  SESSION_SECRET = '',
  MAX_MEDIA_MB = 200,

  DEEPSEEK_API_KEY = '',
  DEEPSEEK_MODEL = 'deepseek-chat',
  DEEPSEEK_BASE_URL = 'https://api.deepseek.com',
  ANTHROPIC_API_KEY = '',
  ANTHROPIC_MODEL = 'claude-opus-4-8',
  ANTHROPIC_BASE_URL = 'https://api.anthropic.com',

  QWEN_API_KEY = '',

  QWEN_MODEL = 'qwen-vl-ocr',
  QWEN_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1',

  SCHOOL_VISION_MODEL = 'qwen-vl-max',
  RECEIPT_MODEL = 'claude-opus-4-8',

  ELDER_MOBILE = '',
  WALLET_LOW_YUAN = 300,
 } = process.env;
if (!ACCESS_PASSWORD || !ADMIN_PASSWORD || !SESSION_SECRET || !WALLET_PASSWORD) {
  throw new Error('请先运行 npm run setup，并配置家庭、管理、账本密码和会话密钥');
}

const MAX_MEDIA = Number(MAX_MEDIA_MB) * 1024 * 1024;


const PUBLIC_DIR = join(__dirname, 'public');
const MEDIA_DIR = join(__dirname, 'media');
if (!existsSync(MEDIA_DIR)) mkdirSync(MEDIA_DIR, { recursive: true });
const MONTHLY_DIR = join(__dirname, 'monthly-films');
if (!existsSync(MONTHLY_DIR)) mkdirSync(MONTHLY_DIR, { recursive: true });


const DATA_FILE = join(__dirname, 'data.json');
let store = existsSync(DATA_FILE)
  ? JSON.parse(readFileSync(DATA_FILE, 'utf8'))
  : { records: [], summaries: {}, meta: { seq: 0 } };
store.records = store.records || [];
store.summaries = store.summaries || {};
store.logs = store.logs || [];

store.wallet = store.wallet || { entries: [], lowThresholdCents: 0, lastLowNotifyDate: null };
store.wallet.entries = store.wallet.entries || [];

store.wallet.thresholds = store.wallet.thresholds || {};
if (typeof store.wallet.lastLowNotifyDate !== 'object' || store.wallet.lastLowNotifyDate === null) {
  store.wallet.lastLowNotifyDate = {};
}

store.events = store.events || [];
store.eventSent = store.eventSent || {};
store.coach = store.coach || {};
store.qa = store.qa || [];
store.push = store.push || { subs: [] };
store.shares = store.shares || {};

store.meetings = store.meetings || [];


store.goals = store.goals || [];

store.staff = store.staff || defaultStaff();
store.reviews = store.reviews || {};


if (!Array.isArray(store.meta.aiProviders)) {
  const seed = [];
  if (DEEPSEEK_API_KEY) seed.push({ id: 'deepseek', name: 'DeepSeek', kind: 'openai', baseUrl: DEEPSEEK_BASE_URL, model: DEEPSEEK_MODEL, apiKey: DEEPSEEK_API_KEY, use: 'text', enabled: true });
  if (QWEN_API_KEY) seed.push({ id: 'qwen', name: '通义千问', kind: 'openai', baseUrl: QWEN_BASE_URL, model: QWEN_MODEL, apiKey: QWEN_API_KEY, use: 'vision', enabled: true });
  if (ANTHROPIC_API_KEY) seed.push({ id: 'claude', name: 'Claude', kind: 'anthropic', baseUrl: ANTHROPIC_BASE_URL, model: ANTHROPIC_MODEL, apiKey: ANTHROPIC_API_KEY, use: 'both', enabled: true });
  store.meta.aiProviders = seed;
}
const aiStatus = {};
function textProviders() { return (store.meta.aiProviders || []).filter(x => x.enabled && x.apiKey && (x.use === 'text' || x.use === 'both')); }
function visionProviders() { return (store.meta.aiProviders || []).filter(x => x.enabled && x.apiKey && (x.use === 'vision' || x.use === 'both')); }
store.meta.familyFlag = store.meta.familyFlag || { enabled: false, since: '', updatedAt: 0 };

store.careGuide = store.careGuide || defaultCareGuide();
function defaultCareGuide() {
  return [
    {id:'guide-1',group:'principle',icon:'🌱',title:'尊重孩子',text:'先听孩子表达，再一起想办法。'},
    {id:'guide-2',group:'habit',icon:'📚',title:'亲子共读',text:'挑一本喜欢的书，记录今天的新发现。'}
  ];
}

function defaultStaff() {
  return [
    {id:'staff-a',name:'照护员甲',alias:'甲阿姨',careRole:'careA',loginCode:'',baseSalary:0,bonusBase:0,active:true},
    {id:'staff-b',name:'照护员乙',alias:'乙阿姨',careRole:'careB',loginCode:'',baseSalary:0,bonusBase:0,active:true}
  ];
}

function sanitizeStaff(b, old) {

  const careRole = b.careRole === undefined ? ((old && old.careRole) || '') : (['careA', 'careB'].includes(b.careRole) ? b.careRole : '');
  const num = (v, dflt) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : dflt; };

  const code = b.loginCode === undefined || b.loginCode === null || String(b.loginCode).trim() === '' || /^•+$/.test(String(b.loginCode))
    ? ((old && old.loginCode) || '')
    : String(b.loginCode).trim().slice(0, 32);
  return {
    name: (b.name != null ? String(b.name) : (old && old.name) || '').trim().slice(0, 20),
    alias: (b.alias != null ? String(b.alias) : (old && old.alias) || '').trim().slice(0, 20),
    careRole, loginCode: code,
    baseSalary: num(b.baseSalary, (old && old.baseSalary) ?? 0),
    bonusBase: num(b.bonusBase, (old && old.bonusBase) ?? 0),
    active: b.active === undefined ? (old ? old.active !== false : true) : !!b.active,
  };
}

function staffPublic(s) {
  const { loginCode, ...rest } = s;
  return { ...rest, hasLogin: !!loginCode };
}

function staffAliases(s) {
  const out = [s.name, s.alias].filter(Boolean).map(x => x.trim());
  if (s.name && s.name.length >= 2) out.push(s.name.slice(-2));
  return [...new Set(out.filter(Boolean))];
}
function matchStaff(item, s) {
  if (item && typeof item === 'object') {
    if (item.staffId) return item.staffId === s.id;
    return matchStaff(item.uploader || item.author, s);
  }
  const u = String(item || '').trim();
  if (!u) return false;
  return staffAliases(s).some(a => u === a || u.includes(a) || a.includes(u));
}
function sanitizeCareItem(b, old) {
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const group = ['principle', 'emotion', 'habit', 'baby', 'clean', 'home', 'family'].includes(b.group) ? b.group : ((old || {}).group || 'baby');
  return Object.assign({}, old || {}, {
    group,
    icon: s(b.icon, 4) || ((old || {}).icon || '📌'),
    title: s(b.title, 40),
    text: s(b.text, 500),
  });
}

store.nightlog = store.nightlog || {};
const NL_SLEEP = ['睡得安稳', '踢腿多', '翻来覆去', '说梦话', '打鼾', '张嘴呼吸', '入睡困难', '要人一直陪'];
const NL_BEDMOOD = ['很平静', '有点闹', '哭着睡', '大哭很久'];
const NL_TRIGGER = ['玩具被拿走', '照护者离开', '想念家人', '吃饭时', '洗澡睡觉时', '被说了两句', '没看出原因', '其他'];
const NL_SHOUT = ['没有', '偶尔一下', '很吵'];
const NL_ACTIVITY = ['没有', '散步', '游乐场', '户外运动'];
const NL_SCHOOL = ['没上学', '高高兴兴去的', '有点不想去', '哭着去的', '怎么都送不进去'];
const NL_SCHOOLCRY = ['没哭', '送的时候哭一下', '在班里哭过一阵', '哭了很久', '老师说哭了大半天'];
function sanitizeNightlog(b, old) {
  const o = old || {};
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const num = (v, max, dflt) => {
    if (v === '' || v == null) return dflt;
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : dflt;
  };
  const pick = (v, list, dflt) => (list.includes(v) ? v : dflt);
  const many = (v, list, dflt) => (Array.isArray(v) ? v.filter(x => list.includes(x)) : dflt);
  const bool = (v, dflt) => (typeof v === 'boolean' ? v : dflt);
  return {
    date: o.date || '',
    child: pick(b.child, ['big', 'small'], o.child || 'big'),

    wake: num(b.wake, 9, o.wake == null ? null : o.wake),
    nightCry: num(b.nightCry, 9, o.nightCry == null ? null : o.nightCry),
    sleepSigns: many(b.sleepSigns, NL_SLEEP, o.sleepSigns || []),
    bedMood: pick(b.bedMood, NL_BEDMOOD, o.bedMood || ''),
    outbursts: num(b.outbursts, 20, o.outbursts == null ? null : o.outbursts),
    triggers: many(b.triggers, NL_TRIGGER, o.triggers || []),
    mealShout: pick(b.mealShout, NL_SHOUT, o.mealShout || ''),
    outdoorActivity: pick(b.outdoorActivity, NL_ACTIVITY, o.outdoorActivity || ''),
    school: pick(b.school, NL_SCHOOL, o.school || ''),
    schoolCry: pick(b.schoolCry, NL_SCHOOLCRY, o.schoolCry || ''),
    familyTime: bool(b.familyTime, o.familyTime === true),
    familyTimeMin: num(b.familyTimeMin, 180, o.familyTimeMin == null ? null : o.familyTimeMin),
    priority: bool(b.priority, o.priority === true),
    hugs: bool(b.hugs, o.hugs === true),
    calm: bool(b.calm, o.calm === true),
    love: bool(b.love, o.love === true),

    note: b.note === undefined ? (o.note || '') : s(b.note, 500),
    by: s(b.by, 20) || o.by || '',
    updatedAt: Date.now(),
  };
}

function trimNightlog() {
  const keys = Object.keys(store.nightlog).sort();
  while (keys.length > 180) delete store.nightlog[keys.shift()];
}

store.school = store.school || {};
const SC_ARRIVE = ['哭闹', '基本稳定', '稳定'];
const SC_EAT    = ['全部吃完', '基本吃完', '少量'];
const SC_WATER  = ['大量', '一般', '少量'];
const SC_JOIN   = ['积极参与', '一般', '不参与'];
const SC_PEER   = ['团结友爱', '独处', '不友好'];
const SC_CLASS  = ['有兴趣参与', '一般', '没兴趣参与'];
const SC_YN     = ['有', '无'];
const SC_CHANGE = ['一次', '二次', '三次或以上'];
const SC_NAP    = ['很快入睡', '较长时间入睡', '没睡'];

const SC_FIELDS = [
  ['arriveMood', '早上来园情绪', SC_ARRIVE],
  ['breakfast',  '早餐',         SC_EAT],
  ['water',      '饮水',         SC_WATER],
  ['gamesAM',    '参与游戏活动', SC_JOIN],
  ['peers',      '与小朋友相处', SC_PEER],
  ['classPerf',  '课堂表现',     SC_CLASS],
  ['wetPants',   '尿湿衣裤',     SC_YN],
  ['poop',       '大便情况',     SC_YN],
  ['changes',    '衣服更换次数', SC_CHANGE],
  ['lunch',      '中餐',         SC_EAT],
  ['nap',        '午睡',         SC_NAP],
  ['snack',      '午点',         SC_EAT],
  ['fruit',      '水果',         SC_EAT],
  ['gamesPM',    '下午游戏',     SC_JOIN],
];
const SC_OPTIONS = Object.fromEntries(SC_FIELDS.map(([k, , opts]) => [k, opts]));
function schoolKey(date, child) { return date + '|' + child; }
function sanitizeSchool(b, old) {
  const o = old || {};
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const pick = (v, list, dflt) => (list.includes(v) ? v : dflt);
  const out = {
    date: o.date || '',
    child: pick(b.child, ['big', 'small'], o.child || 'big'),
    className: b.className === undefined ? (o.className || '') : s(b.className, 20),
    childName: b.childName === undefined ? (o.childName || '') : s(b.childName, 20),

    teacherNote: b.teacherNote === undefined ? (o.teacherNote || '') : s(b.teacherNote, 800),
    note: b.note === undefined ? (o.note || '') : s(b.note, 500),
    media: b.media === undefined ? (o.media || null) : (s(b.media, 200) || null),
    thumb: b.thumb === undefined ? (o.thumb || null) : (b.thumb || null),
    ocr: b.ocr === undefined ? (o.ocr || null) : (b.ocr || null),
    by: s(b.by, 20) || o.by || '',
    updatedAt: Date.now(),
  };

  for (const [k, , opts] of SC_FIELDS) out[k] = pick(b[k], opts, o[k] || '');
  return out;
}

function trimSchool() {
  const keys = Object.keys(store.school).sort();
  while (keys.length > 400) delete store.school[keys.shift()];
}

store.meta = store.meta || {};
store.meta.seq = store.meta.seq || 0;
let _vapidNew = false;
if (!store.meta.vapid) { store.meta.vapid = generateVapidKeys(); _vapidNew = true; }
const VAPID = store.meta.vapid;
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || 'mailto:admin@example.invalid';

const BACKUP_DIR = join(__dirname, 'backups');
function writeStore() {
  const tmp = DATA_FILE + '.tmp';
  const text = JSON.stringify(store);
  writeFileSync(tmp, text);
  renameSync(tmp, DATA_FILE);
}
let persistTimer = null;
function persist() {

  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { writeStore(); }
    catch (e) { console.error('persist failed:', e.message); }
  }, 300);
}
function persistNow() {
  clearTimeout(persistTimer);
  try { writeStore(); }
  catch (e) { console.error('persist failed:', e.message); }
}


const BACKUP_KEEP = 14;
function backupNow() {
  try {
    if (!existsSync(BACKUP_DIR)) mkdirSync(BACKUP_DIR, { recursive: true });
    if (!existsSync(DATA_FILE)) return;
    const day = cnParts().dateKey;
    const dest = join(BACKUP_DIR, `data-${day}.json`);
    if (existsSync(dest)) return;

    JSON.parse(readFileSync(DATA_FILE, 'utf8'));
    copyFileSync(DATA_FILE, dest);
    const olds = readdirSync(BACKUP_DIR).filter(f => /^data-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
    for (const f of olds.slice(0, Math.max(0, olds.length - BACKUP_KEEP))) {
      try { unlinkSync(join(BACKUP_DIR, f)); } catch {}
    }
    console.log('  数据已备份 →', dest.replace(__dirname + '/', ''));
  } catch (e) { console.error('backup failed:', e.message); }
}
if (_vapidNew) persistNow();
function nextSeq() { store.meta.seq += 1; return store.meta.seq; }

const LOG_TYPES = ['meal', 'activity', 'health', 'issue', 'shine', 'note', 'medical'];
const LOG_TYPE_CN = { meal: '吃饭', activity: '活动', health: '身体', issue: '情况', shine: '闪光点', note: '补一句', medical: '就医' };


function sanitizeFields(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw).slice(0, 30)) {
    const key = String(k).slice(0, 30);
    if (Array.isArray(v)) {
      const arr = v.slice(0, 30).map(x => String(x).slice(0, 60)).filter(Boolean);
      if (arr.length) out[key] = arr;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[key] = v;
    } else if (v != null && v !== '') {
      out[key] = String(v).slice(0, 200);
    }
  }
  return out;
}

function logToLine(l) {
  const parts = [];
  if (l.type === 'note' && l.uploader) parts.push(`记录人：${l.uploader}`);
  for (const [k, v] of Object.entries(l.fields || {})) {

    if (Array.isArray(v) && v.length && v.every(x => /^\/media\//.test(String(x)))) continue;
    parts.push(`${k}：${Array.isArray(v) ? v.join('、') : v}`);
  }
  if (l.note) parts.push(`补充：${l.note}`);
  return `${l.time} [${LOG_TYPE_CN[l.type] || l.type}] ${l.baby}` + (parts.length ? ' · ' + parts.join('；') : '');
}
function logsOfDay(dateKey) {
  return store.logs.filter(l => l.dateKey === dateKey).sort((a, b) => a.ts - b.ts);
}

const SUM_ORDER = ['meal', 'activity', 'health', 'shine', 'issue', 'medical', 'note'];
const SUM_ICO = { meal: '🍚', activity: '🎮', health: '💗', shine: '✨', issue: '⚠️', medical: '🩺', note: '💬' };
function fieldArr(f, k) { const v = (f || {})[k]; return Array.isArray(v) ? v : (v ? [String(v)] : []); }
function composeProseFromLogs(dateKey) {
  const list = logsOfDay(dateKey);
  if (!list.length) return '';

  const people = [...new Set(list.map(l => (l.uploader || '').trim()).filter(Boolean))];
  const who = l => (people.length > 1 && l.uploader) ? `[${l.uploader}] ` : '';
  const seg = [];
  for (const type of SUM_ORDER) {
    const rows = list.filter(l => l.type === type);
    if (!rows.length) continue;
    let body = '';
    if (type === 'meal') {
      body = rows.map(l => {
        const f = l.fields || {};
        const what = fieldArr(f, '吃了什么').join('、');
        return who(l) + (f['哪一餐'] || '吃饭') + (what ? '吃了' + what : '')
          + (f['吃了多少'] ? `（${String(f['吃了多少']).replace(' 👏', '')}）` : '');
      }).join('；');
    } else if (type === 'activity') {
      body = rows.map(l => {
        const f = l.fields || {};
        const items = fieldArr(f, '做了什么').join('、');
        return who(l) + (items || '有活动') + (f['心情怎么样'] ? '，心情' + f['心情怎么样'] : '');
      }).join('；');
    } else if (type === 'health') {
      body = rows.map(l => {
        const f = l.fields || {}, bits = [];
        const sl = fieldArr(f, '睡觉').join('、'); if (sl) bits.push(sl);
        if (f['几点睡的']) bits.push(f['几点睡的'] + '睡的');
        if (f['拉臭臭']) bits.push('拉臭臭' + f['拉臭臭']);
        const st = fieldArr(f, '身体情况').filter(x => x !== '一切都好 ✅');
        if (st.length) bits.push('身体：' + st.join('、'));
        else if (fieldArr(f, '身体情况').length) bits.push('身体一切都好');
        if (f['体温']) bits.push('体温' + f['体温'] + '℃');
        return bits.length ? who(l) + bits.join('，') : '';
      }).filter(Boolean).join('；');
    } else if (type === 'shine') {
      body = rows.map(l => {
        const items = fieldArr(l.fields, '今天棒在哪').join('、');
        return who(l) + items + (l.note ? '。' + l.note : '');
      }).filter(x => x.trim()).join('；');
    } else if (type === 'issue') {
      body = rows.map(l => {
        const f = l.fields || {};
        const d = fieldArr(f, '具体表现').join('、');
        return who(l) + l.baby + (f['什么情况'] || '') + (d ? `（${d}）` : '')
          + (f['严重程度'] ? '，' + f['严重程度'] : '') + (l.note ? '。' + l.note : '');
      }).join('；');
    } else {
      body = rows.map(l => {
        const parts = Object.entries(l.fields || {})
          .filter(([, v]) => !(Array.isArray(v) && v.length && v.every(x => /^\/media\//.test(String(x)))))
          .map(([k, v]) => `${k}${Array.isArray(v) ? v.join('、') : v}`);
        return who(l) + parts.join('，') + (l.note ? (parts.length ? '。' : '') + l.note : '');
      }).filter(x => x.trim()).join('；');
    }
    if (body) seg.push(SUM_ICO[type] + ' ' + body);
  }
  return seg.length ? fmtDayCN(dateKey) + '\n' + seg.join('\n') : '';
}

function rebuildSummary(dateKey) {
  const cur = store.summaries[dateKey] || {};
  const diary = Array.isArray(cur.diary) ? cur.diary.slice().sort((a, b) => a.ts - b.ts) : [];
  const auto = composeProseFromLogs(dateKey);
  const care = typeof composeDailyCareSummary === 'function' ? composeDailyCareSummary(dateKey) : '';
  if (!auto && !care && !diary.length) {
    if (store.summaries[dateKey] && store.summaries[dateKey].auto) delete store.summaries[dateKey];
    return null;
  }
  const parts = [];
  if (care) parts.push(care);
  if (auto) parts.push(auto);
  for (const e of diary) parts.push(`✍️ ${e.author || '家人'}手记（${e.time}）\n${e.text}`);
  const sum = {
    ...cur,
    eat: cur.eat || '', sleep: cur.sleep || '', mood: cur.mood || '', out: cur.out || '',
    auto: !diary.length,
    diary,

    highlight: diary.map(e => e.text).join('\n'),
    highlightBy: diary.length ? [...new Set(diary.map(e => e.author).filter(Boolean))].join('、') : '',
    prose: parts.join('\n\n'),
    ts: Date.now(),
    seq: nextSeq(),
  };
  store.summaries[dateKey] = sum;
  return sum;
}
function addDiaryEntry(dateKey, { text, author, staffId = null, clientId }) {
  const t = String(text || '').trim().slice(0, 3000);
  if (!t) return null;
  const cur = store.summaries[dateKey] || (store.summaries[dateKey] = {});
  cur.diary = Array.isArray(cur.diary) ? cur.diary : [];
  if (clientId) {
    const dup = cur.diary.find(e => e.clientId === clientId);
    if (dup) return dup;
  }
  const ts = Date.now();
  const entry = {
    id: 'D-' + ts.toString(36) + crypto.randomBytes(3).toString('hex'),
    clientId: clientId || null, ts, time: cnParts(ts).hm,
    author: String(author || '家人').trim().slice(0, 20) || '家人',
    staffId,
    text: t,
  };
  cur.diary.push(entry);
  return entry;
}


function migrateSummaryDiary() {
  let changed = false;
  for (const [dk, s] of Object.entries(store.summaries || {})) {
    if (!s || Array.isArray(s.diary)) continue;
    const txt = String(s.highlight || '').trim();
    s.diary = txt ? [{
      id: 'D-legacy-' + dk, clientId: null, ts: s.ts || Date.now(),
      time: s.ts ? cnParts(s.ts).hm : '00:00',
      author: (s.highlightBy || '阿姨').trim() || '阿姨', text: txt,
    }] : [];
    changed = true;
  }
  if (changed) writeStore();
}

const CN_OFFSET_MIN = 8 * 60;
function cnParts(ts) {
  const d = new Date((ts || Date.now()) + CN_OFFSET_MIN * 60000);
  return {
    dateKey: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()),
    hm: pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()),
    minutes: d.getUTCHours() * 60 + d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

function weekdayOf(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

const EVENT_CATEGORIES = ['上课', '接送', '玩耍', '就医', '其他', '园内课'];
const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const hmToMin = s => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

const EVENT_KINDS = ['baby', 'leave', 'trip'];
const LEAVE_QUOTA = 4;
const MAX_SPAN_DAYS = 60;
const kindOf = e => (EVENT_KINDS.includes(e.kind) ? e.kind : 'baby');
const isAllDay = e => kindOf(e) !== 'baby';
function addDay(dateKey, n) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
}

function spanDays(e) {
  if (!e.date) return [];
  const end = e.throughDate && e.throughDate >= e.date ? e.throughDate : e.date;
  const out = [];
  let cur = e.date, guard = 0;
  while (cur <= end && guard++ < MAX_SPAN_DAYS) {
    if (!(e.skipDates || []).includes(cur)) out.push(cur);
    cur = addDay(cur, 1);
  }
  return out;
}


function eventsOfDay(dateKey) {
  const wd = weekdayOf(dateKey);
  return store.events
    .filter(e => {
      if (e.active === false) return false;
      if ((e.skipDates || []).includes(dateKey)) return false;
      if (e.weekdays && e.weekdays.length) {
        if (!e.weekdays.includes(wd)) return false;
        if (e.startDate && dateKey < e.startDate) return false;
        if (e.endDate && dateKey > e.endDate) return false;
        return true;
      }
      if (e.throughDate && e.throughDate > e.date) {
        return dateKey >= e.date && dateKey <= e.throughDate;
      }
      return e.date === dateKey;
    })

    .sort((a, b) => (isAllDay(b) - isAllDay(a))
      || ((hmToMin(a.startTime) || 0) - (hmToMin(b.startTime) || 0)));
}

function leaveUsage(month, excludeId) {
  const rows = new Map();
  for (const s of store.staff) {
    if (s.active === false) continue;
    rows.set(s.id, { staffId: s.id, name: s.alias || s.name, quota: LEAVE_QUOTA, used: 0, dates: [] });
  }
  for (const e of store.events) {
    if (kindOf(e) !== 'leave' || e.active === false || e.id === excludeId) continue;
    const row = rows.get(e.staffId);
    if (!row) continue;
    for (const d of spanDays(e)) if (d.slice(0, 7) === month) row.dates.push(d);
  }
  return [...rows.values()].map(r => {
    const dates = [...new Set(r.dates)].sort();
    return { ...r, dates, used: dates.length, left: Math.max(0, LEAVE_QUOTA - dates.length) };
  });
}
function monthDayKeys(month) {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => month + '-' + pad(i + 1));
}
const staffName = id => { const s = staffById(id); return s ? (s.alias || s.name) : '阿姨'; };

function scheduleConflicts(month) {
  const activeCount = store.staff.filter(s => s.active !== false).length;
  const out = [];
  for (const ds of monthDayKeys(month)) {
    const list = eventsOfDay(ds);
    const leaves = list.filter(e => kindOf(e) === 'leave');
    const trips = list.filter(e => kindOf(e) === 'trip');
    const baby = list.filter(e => kindOf(e) === 'baby' && e.category !== '园内课');
    if (!leaves.length) continue;


    const offIds = [...new Set(leaves.map(e => e.staffId))];
    const who = offIds.map(staffName).join('、');
    if (offIds.length >= 2 && offIds.length >= activeCount) {
      out.push({ date: ds, level: 'high', code: 'all-off', text: `${who} 同一天都休假，家里没人带娃` });
    } else if (trips.length) {

      out.push({ date: ds, level: 'high', code: 'trip-leave', text: `家长出差期间 ${who} 休假，家里只剩一个人` });
    } else if (baby.length) {
      out.push({ date: ds, level: 'warn', code: 'leave-busy', text: `${who} 休假，当天还有 ${baby.length} 件安排要人（${baby.map(e => e.title).slice(0, 3).join('、')}）` });
    }
  }
  return out;
}


function viewEvent(e, isStaff) {
  if (!isStaff || kindOf(e) !== 'trip' || e.private === false) return e;
  return { ...e, place: '', note: '', title: e.title || '家长出差' };
}
const viewEvents = (list, isStaff) => (isStaff ? list.map(e => viewEvent(e, true)) : list);

const babyOnly = list => list.filter(e => (kindOf(e)) === 'baby');

const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');

function sanitizeEvent(b, old) {
  const kind = EVENT_KINDS.includes(b.kind) ? b.kind : (old ? kindOf(old) : 'baby');
  const allDay = kind !== 'baby';

  const wds = allDay ? [] : (Array.isArray(b.weekdays)
    ? [...new Set(b.weekdays.map(Number).filter(n => n >= 0 && n <= 6))].sort()
    : (old ? old.weekdays : []));
  const date = isDate(b.date) ? b.date : (wds.length ? null : (old ? old.date : null));
  const base = {
    title: (b.title != null ? b.title : (old && old.title) || '').toString().slice(0, 40),
    baby: (b.baby || (old && old.baby) || '两个宝').toString().slice(0, 10),
    category: EVENT_CATEGORIES.includes(b.category) ? b.category : ((old && old.category) || '上课'),
    date,
    weekdays: wds,
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(b.startDate || '') ? b.startDate : (old ? old.startDate : null),
    endDate: /^\d{4}-\d{2}-\d{2}$/.test(b.endDate || '') ? b.endDate : (old ? old.endDate : null),
    startTime: /^\d{1,2}:\d{2}$/.test(b.startTime || '') ? b.startTime : ((old && old.startTime) || '09:00'),
    endTime: /^\d{1,2}:\d{2}$/.test(b.endTime || '') ? b.endTime : (b.endTime === '' ? null : (old ? old.endTime : null)),
    place: (b.place != null ? b.place : (old && old.place) || '').toString().slice(0, 60),
    note: (b.note != null ? b.note : (old && old.note) || '').toString().slice(0, 200),
    remindMin: Number.isFinite(Number(b.remindMin)) ? Math.max(0, Math.min(1440, Math.round(Number(b.remindMin))))
      : (old ? old.remindMin : 30),
    active: b.active === false ? false : (b.active === true ? true : (old ? old.active !== false : true)),
    skipDates: Array.isArray(b.skipDates) ? b.skipDates.slice(0, 200) : ((old && old.skipDates) || []),
    kind,
  };
  if (!allDay) {
    return Object.assign(base, { allDay: false, throughDate: null, staffId: null, private: false });
  }

  const through = isDate(b.throughDate) ? b.throughDate
    : (b.throughDate === '' || b.throughDate === null ? null : (old ? old.throughDate : null));
  return Object.assign(base, {
    allDay: true,
    startTime: '00:00',
    endTime: null,
    remindMin: 0,
    weekdays: [],
    startDate: null,
    endDate: null,


    throughDate: through && date && through === date ? null : through,
    category: kind === 'leave' ? '休假' : '出差',
    staffId: kind === 'leave' ? (staffById(b.staffId) ? b.staffId : (old ? old.staffId : null)) : null,
    private: kind === 'trip' ? b.private !== false : false,
    title: (base.title || (kind === 'leave' ? (staffById(b.staffId) ? staffName(b.staffId) + '休假' : '休假') : '家长出差')).slice(0, 40),
  });
}

function checkAllDay(req, e, selfId, body) {
  if (!isAllDay(e)) return null;
  const meStaff = whoAmI(req);

  if (kindOf(e) === 'trip' && meStaff) return { status: 403, error: '出差安排只有爸爸能加' };
  const bad = badSpan(e);
  if (bad) return { status: 400, error: bad };
  if (kindOf(e) !== 'leave') return null;


  const byMonth = {};
  for (const d of spanDays(e)) (byMonth[d.slice(0, 7)] ||= []).push(d);
  for (const [month, days] of Object.entries(byMonth)) {
    const row = leaveUsage(month, selfId).find(r => r.staffId === e.staffId);
    if (!row) continue;
    const merged = new Set([...row.dates, ...days]);
    if (merged.size <= LEAVE_QUOTA) continue;


    const added = merged.size - row.used;
    if (added <= 0) continue;

    if (meStaff || !body || body.force !== true) {
      return {
        status: 400,
        error: `${row.name} ${Number(month.slice(5))}月的假已经排了 ${row.used} 天，`
          + `再加这 ${added} 天就是 ${merged.size} 天，超过每月 ${LEAVE_QUOTA} 天。`
          + (meStaff ? '换个日子，或者跟家长说一声。' : '换个日子，或者确认一下按超额排。'),
      };
    }
  }
  return null;
}


function badSpan(e) {
  if (!isAllDay(e)) return null;
  if (!e.date) return '请选休假/出差的开始日期';
  if (e.throughDate && e.throughDate < e.date) return '结束日期不能早于开始日期';
  if (spanDays(e).length >= MAX_SPAN_DAYS) return `一次最多排 ${MAX_SPAN_DAYS} 天，太长的请分两条`;
  if (kindOf(e) === 'leave' && !staffById(e.staffId)) return '请选是哪位阿姨休假';
  return null;
}

function badTimeRange(e) {
  if (!e.endTime) return null;
  const s = hmToMin(e.startTime), en = hmToMin(e.endTime);
  if (!Number.isFinite(s) || !Number.isFinite(en)) return null;
  if (en <= s) return '结束时间要晚于开始时间（现在填的是 ' + e.startTime + ' 到 ' + e.endTime + '）';
  return null;
}


function mondayOf(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const back = (weekdayOf(dateKey) + 6) % 7;
  const t = new Date(Date.UTC(y, m - 1, d) - back * 86400000);
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
}

function currentMeeting(dateKey) {
  return store.meetings
    .filter(m => m.date <= dateKey && (Date.parse(dateKey) - Date.parse(m.date)) <= 10 * 86400000)
    .sort((a, b) => b.date.localeCompare(a.date))[0] || null;
}
function sanitizeMeeting(b, old) {
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const arr = (v, n, len) => (Array.isArray(v) ? v : []).slice(0, n).map(x => s(x, len)).filter(Boolean);
  const dk = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
  const date = dk(b.date) || dk((old || {}).date) || cnParts().dateKey;
  return Object.assign({}, old || {}, {
    weekKey: dk(b.weekKey) || mondayOf(date),
    date,
    attendees: arr(b.attendees, 6, 10),
    text: s(b.text, 5000),
    watch: arr(b.watch, 3, 60),
    agreements: arr(b.agreements, 3, 30),
    author: '家长',
  });
}

function meetingForAunt(m) {
  return m ? { id: m.id, weekKey: m.weekKey, date: m.date, agreements: m.agreements || [] } : null;
}

const GOAL_CHILDREN = [['big', '大宝'], ['small', '小宝']];
function goalChildName(c) { return (GOAL_CHILDREN.find(x => x[0] === c) || [])[1] || c; }
function sanitizeGoal(b, old) {
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const dk = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
  const o = old || {};
  const child = (b.child === 'big' || b.child === 'small') ? b.child : (o.child || 'big');
  const rawItems = Array.isArray(b.items) ? b.items : (o.items || []);
  const items = rawItems.slice(0, 5).map(it => ({
    id: s(it.id, 24) || 'GI-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
    text: s(it.text, 60),
    why: s(it.why, 160),
    how: s(it.how, 300),
    measure: s(it.measure, 100),
    who: (Array.isArray(it.who) ? it.who : []).slice(0, 4).map(x => s(x, 6)).filter(Boolean),
  })).filter(it => it.text);
  return Object.assign({}, o, {
    child,
    period: s(b.period, 20) || o.period || String(new Date().getFullYear()),
    title: s(b.title, 40) || o.title || '',
    startDate: dk(b.startDate) || o.startDate || null,
    endDate: dk(b.endDate) || o.endDate || null,
    note: b.note != null ? s(b.note, 500) : (o.note || ''),
    items,
    author: '家长',
  });
}

function currentGoal(child, dateKey) {
  const mine = store.goals.filter(g => g.child === child);
  const live = mine.filter(g => !g.endDate || g.endDate >= dateKey);
  const pick = arr => arr.slice().sort((a, b) =>
    String(b.startDate || b.period).localeCompare(String(a.startDate || a.period)))[0];
  return pick(live.length ? live : mine) || null;
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
function monthlyManifestPath(month) { return join(MONTHLY_DIR, month + '.json'); }
function monthlyVideoPath(month) { return join(MONTHLY_DIR, month + '.mp4'); }
function monthlyPosterPath(month) { return join(MONTHLY_DIR, month + '-poster.jpg'); }
function readMonthlyFilm(month) {
  if (!MONTH_RE.test(month || '')) return null;
  try {
    const film = JSON.parse(readFileSync(monthlyManifestPath(month), 'utf8'));
    if (film.month !== month || !existsSync(monthlyVideoPath(month))) return null;
    return film;
  } catch { return null; }
}
function listMonthlyFilms() {
  return readdirSync(MONTHLY_DIR).filter(x => /^\d{4}-(0[1-9]|1[0-2])\.json$/.test(x))
    .map(x => readMonthlyFilm(x.slice(0, 7))).filter(Boolean)
    .sort((a, b) => b.month.localeCompare(a.month));
}
function monthlyPublicFilm(f) {
  return {
    month: f.month, title: f.title || `宝宝的${Number(f.month.slice(5))}月高光时刻`,
    duration: Number(f.duration) || null, createdAt: f.createdAt || null,
    updatedAt: f.updatedAt || null, summary: String(f.summary || ''),
    videoUrl: `/api/monthly-films/${f.month}/video`,
    posterUrl: existsSync(monthlyPosterPath(f.month)) ? `/api/monthly-films/${f.month}/poster` : null,
  };
}
function serveMonthlyVideo(req, res, path) {
  let st;
  try { st = statSync(path); if (!st.isFile()) throw new Error('not file'); }
  catch { return json(res, 404, { error: '短片不存在' }); }
  const headers = {
    'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Cross-Origin-Resource-Policy': 'same-origin',
    'Content-Disposition': 'inline',
  };
  let start = 0, end = st.size - 1, code = 200;
  const range = String(req.headers.range || '');
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (!m[1] && !m[2])) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${st.size}` }); return res.end();
    }
    if (!m[1]) {
      const suffix = Number(m[2]);
      if (!Number.isSafeInteger(suffix) || suffix <= 0) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${st.size}` }); return res.end();
      }
      start = Math.max(0, st.size - suffix);
    } else start = Number(m[1]);
    if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= st.size) {
      res.writeHead(416, { ...headers, 'Content-Range': `bytes */${st.size}` }); return res.end();
    }
    code = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(code, headers);
  if (req.method === 'HEAD') return res.end();
  createReadStream(path, { start, end }).pipe(res);
}

const SHARE_DAYS_MAX = 30;
const SHARE_TYPES_HIDDEN = ['issue', 'medical'];

function pruneShares() {
  const now = Date.now();
  let changed = false;
  for (const [t, s] of Object.entries(store.shares)) {
    if (!s || Number(s.expiresAt) < now) { delete store.shares[t]; changed = true; }
  }
  return changed;
}
function findShare(token) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token || '')) return null;
  const s = store.shares[token];
  if (!s || Number(s.expiresAt) < Date.now()) return null;
  return s;
}
function shareOfDay(dateKey) {
  for (const [token, s] of Object.entries(store.shares))
    if (s.dateKey === dateKey && Number(s.expiresAt) >= Date.now()) return { token, ...s };
  return null;
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function shareLogLine(l) {
  const f = l.fields || {};
  const bits = [];
  for (const [k, v] of Object.entries(f)) {
    const val = Array.isArray(v) ? v.join('、') : v;
    if (val !== '' && val != null) bits.push(String(val).replace(' 👏', ''));
  }
  return bits.join(' · ');
}

function shareBlurb(dk) {
  const logs = logsOfDay(dk).filter(l => !SHARE_TYPES_HIDDEN.includes(l.type));
  const recs = store.records.filter(r => r.dateKey === dk);
  const n = t => logs.filter(l => l.type === t).length;
  const photos = recs.filter(r => r.kind === 'photo').length;
  const vids = recs.filter(r => r.kind === 'video').length;
  const bits = [];
  const shines = [...new Set(logs.filter(l => l.type === 'shine')
    .flatMap(l => (l.fields || {})['今天棒在哪'] || []))];
  if (shines.length) bits.push('✨ ' + shines.slice(0, 3).join('、'));
  if (n('meal')) bits.push('吃饭 ' + n('meal') + ' 次');
  if (n('activity')) bits.push('活动 ' + n('activity') + ' 次');
  if (n('health')) bits.push('身体记录 ' + n('health') + ' 条');
  if (photos) bits.push(photos + ' 张照片');
  if (vids) bits.push(vids + ' 段视频');
  return bits.join(' · ') || '看看宝宝这一天';
}

function coverRecord(dk) {
  return store.records.filter(x => x.dateKey === dk && x.kind === 'photo')
    .sort((a, b) => a.ts - b.ts)[0] || null;
}
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length - 9) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i + 1];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC)
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) break;
    i += 2 + len;
  }
  return null;
}
function shareMeta(dk) {
  const r = coverRecord(dk);
  const out = { title: '宝宝日记 · ' + fmtDayCN(dk), desc: shareBlurb(dk), cover: r ? basename(r.media || '') : null };
  if (r) {
    const m = /^data:image\/[a-z+]+;base64,(.+)$/i.exec(String(r.thumb || ''));
    const sz = m && jpegSize(Buffer.from(m[1], 'base64'));
    if (sz) { out.coverW = sz.w; out.coverH = sz.h; }
  }
  return out;
}
function sharePageHtml(token, sh, origin) {
  const dk = sh.dateKey;
  const sum = store.summaries[dk] || {};
  const recs = store.records.filter(r => r.dateKey === dk).sort((a, b) => a.ts - b.ts);
  const logs = logsOfDay(dk).filter(l => !SHARE_TYPES_HIDDEN.includes(l.type));
  const ICO = { meal: '🍚', activity: '🎮', health: '💗', shine: '✨' };
  const NAME = { meal: '吃饭', activity: '活动', health: '身体', shine: '闪光点' };
  const until = new Date(Number(sh.expiresAt) + 8 * 3600000);
  const untilTxt = (until.getUTCMonth() + 1) + '月' + until.getUTCDate() + '日';
  const prose = String(sum.prose || '').trim();

  const cells = recs.map(r => {
    const src = '/s/' + token + '/t/' + encodeURIComponent(r.id);
    const full = '/s/' + token + '/m/' + encodeURIComponent(basename(r.media || ''));
    return `<a class="cell${r.kind === 'video' ? ' vid' : ''}" href="${full}" target="_blank" rel="noopener">`
      + `<img src="${src}" alt="" loading="lazy"><span class="t">${esc(r.time || '')}</span></a>`;
  }).join('');


  const meta = shareMeta(dk);
  const coverUrl = meta.cover ? `${origin}/s/${token}/cover` : '';

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">
<title>${esc(meta.title)}</title>
<meta name="description" content="${esc(meta.desc)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(meta.title)}">
<meta property="og:description" content="${esc(meta.desc)}">
<meta property="og:site_name" content="宝宝日记">
<meta property="og:url" content="${esc(origin)}/s/${esc(token)}">
${coverUrl ? `<meta property="og:image" content="${esc(coverUrl)}">
<meta property="og:image:width" content="${meta.coverW || 180}">
<meta property="og:image:height" content="${meta.coverH || 240}">
<meta itemprop="image" content="${esc(coverUrl)}">
<link rel="image_src" href="${esc(coverUrl)}">` : ''}
<meta name="twitter:card" content="summary_large_image">
<style>
*{box-sizing:border-box}
body{margin:0;background:#f4f2ed;font-family:"PingFang SC","HarmonyOS Sans SC","Noto Sans SC",sans-serif;color:#141414;line-height:1.65}
.wrap{max-width:640px;margin:0 auto;background:#fff;min-height:100vh;padding:24px 18px 46px}
h1{font-size:24px;font-weight:900;margin:0 0 2px}
.sub{color:#8d887c;font-size:13.5px;margin:0 0 20px}
.sec{font-size:13px;font-weight:800;letter-spacing:.05em;color:#8d887c;margin:26px 0 10px}
.prose{font-size:16px;line-height:1.95;white-space:pre-wrap;background:#f8f6f1;border-radius:12px;padding:15px 16px}
.tl{display:flex;flex-direction:column;gap:9px}
.item{border:1.5px solid #e8e5dd;border-radius:11px;padding:11px 13px}
.item.shine{border-color:#f3e0a8;background:#fffdf3}
.item .h{display:flex;align-items:baseline;gap:7px;font-size:14.5px;font-weight:800}
.item .h .who{font-size:11.5px;font-weight:800;background:#f1efe9;border-radius:99px;padding:1px 8px;color:#5c5648}
.item .h .t{margin-left:auto;font-size:12px;color:#8d887c;font-weight:600}
.item .b{font-size:14px;color:#4a453c;margin-top:4px}
.item .n{font-size:14.5px;margin-top:6px;padding-top:6px;border-top:1px dashed #e8e5dd;color:#3d382e}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.cell{position:relative;aspect-ratio:1;border-radius:9px;overflow:hidden;background:#f1efe9;display:block}
.cell img{width:100%;height:100%;object-fit:cover;display:block}
.cell .t{position:absolute;left:0;right:0;bottom:0;padding:4px 6px;font-size:11px;font-weight:700;color:#fff;
  background:linear-gradient(transparent,rgba(0,0,0,.6))}
.cell.vid::before{content:"▶";position:absolute;top:6px;right:8px;color:#fff;font-size:13px;text-shadow:0 1px 3px rgba(0,0,0,.6);z-index:1}
.foot{margin-top:34px;padding-top:16px;border-top:1.5px solid #e8e5dd;font-size:12.5px;color:#8d887c;line-height:1.9}
.empty{color:#8d887c;font-size:14px;text-align:center;padding:26px 0}
</style></head><body><div class="wrap">
<h1>${esc(fmtDayCN(dk))}</h1>
<p class="sub">宝宝日记 · 家人分享</p>
${prose ? `<div class="sec">这一天</div><div class="prose">${esc(prose)}</div>` : ''}
${logs.length ? `<div class="sec">记录</div><div class="tl">` + logs.map(l =>
    `<div class="item${l.type === 'shine' ? ' shine' : ''}"><div class="h">${ICO[l.type] || '•'} ${esc(NAME[l.type] || '')}`
    + `<span class="who">${esc(l.baby || '')}</span><span class="t">${esc(l.time || '')}</span></div>`
    + `<div class="b">${esc(shareLogLine(l))}</div>`
    + (l.note ? `<div class="n">${esc(l.note)}</div>` : '') + `</div>`).join('') + `</div>` : ''}
${recs.length ? `<div class="sec">照片 ${recs.length} 张</div><div class="grid">${cells}</div>` : ''}
${(!prose && !logs.length && !recs.length) ? '<div class="empty">这一天还没有记录</div>' : ''}
<div class="foot">这个链接 ${untilTxt} 后自动失效，家里人也可以随时收回。<br>请不要转发到家庭以外的地方。</div>
</div></body></html>`;
}
function shareGoneHtml() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><title>链接已失效</title>
<style>body{margin:0;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f4f2ed;
font-family:"PingFang SC","Noto Sans SC",sans-serif;color:#8d887c;text-align:center;padding:30px;line-height:1.9}</style>
</head><body><div><div style="font-size:40px">🕰️</div><p style="font-size:16px;color:#141414;font-weight:700">这个分享链接已经失效了</p>
<p style="font-size:14px">找家里人再发一个新的吧</p></div></body></html>`;
}

const WALLET_TYPES = ['topup', 'expense', 'adjust'];
const WALLET_CATEGORIES = ['买菜', '水果', '肉蛋奶', '日用品', '餐饮外食', '育儿教育', '玩具', '游乐', '医疗健康', '交通出行', '家居大件', '其他'];
const LOW_THRESHOLD_CENTS = Math.max(0, Math.round(Number(WALLET_LOW_YUAN) * 100)) || 30000;


function yuanToCents(v) {
  const n = typeof v === 'string' ? Number(v.replace(/[^\d.-]/g, '')) : Number(v);
  if (!Number.isFinite(n)) return NaN;
  return Math.round(n * 100);
}
function fmtYuan(cents) {
  const n = Number(cents) || 0;
  return (n < 0 ? '-' : '') + '¥' + (Math.abs(n) / 100).toFixed(2);
}


const SHARED_WALLET = 'shared';
function walletIdOf(e) { return e.walletId || SHARED_WALLET; }
function walletEntries(walletId) {
  return walletId ? store.wallet.entries.filter(e => walletIdOf(e) === walletId) : store.wallet.entries;
}

function walletBalanceCents(walletId) {
  return walletEntries(walletId).reduce((sum, e) => sum + (Number(e.amountCents) || 0), 0);
}
function walletThresholdCents(walletId) {
  const per = store.wallet.thresholds && Number(store.wallet.thresholds[walletId]);
  if (Number.isFinite(per) && per > 0) return per;
  const t = Number(store.wallet.lowThresholdCents);
  return Number.isFinite(t) && t > 0 ? t : LOW_THRESHOLD_CENTS;
}
function walletNameOf(walletId) {
  if (!walletId || walletId === SHARED_WALLET) return '公用';
  const s = staffById(walletId);
  return s ? (s.alias || s.name) : '已离开的成员';
}

function walletSummary(walletId = null) {
  const list = walletEntries(walletId);
  const balanceCents = list.reduce((s, e) => s + (Number(e.amountCents) || 0), 0);
  const thresholdCents = walletThresholdCents(walletId || SHARED_WALLET);
  const spentThisMonth = list
    .filter(e => (e.dateKey || '').slice(0, 7) === cnParts().dateKey.slice(0, 7))
    .reduce((s, e) => s + expenseCents(e), 0);
  return {
    walletId: walletId || null,
    walletName: walletId ? walletNameOf(walletId) : '全部',
    balanceCents,
    balance: fmtYuan(balanceCents),
    thresholdCents,
    threshold: fmtYuan(thresholdCents),

    low: walletId ? balanceCents < thresholdCents : false,
    spentThisMonthCents: spentThisMonth,
    spentThisMonth: fmtYuan(spentThisMonth),
    count: list.length,
    ocr: visionProviders().length ? 'enabled' : 'disabled',
  };
}

function walletList() {
  const ids = store.staff.filter(s => s.active !== false).map(s => s.id);
  if (!ids.includes(SHARED_WALLET) && walletEntries(SHARED_WALLET).length) ids.push(SHARED_WALLET);

  for (const e of store.wallet.entries) {
    const w = walletIdOf(e);
    if (!ids.includes(w)) ids.push(w);
  }
  return ids.map(id => walletSummary(id));
}


const CARE_ROLES = {
  careA: { name: '甲阿姨', baby: '大宝', babyLabel: '大宝', duty: '家庭卫生', color: 'green' },
  careB: { name: '乙阿姨', baby: '二宝', babyLabel: '二宝', duty: '三餐记录', color: 'orange' },
};
const CARE_CLEANING = [
  { id: 'living', title: '客厅与地面', detail: '地面、桌面、沙发周边与卫生死角' },
  { id: 'play', title: '宝宝活动区', detail: '爬行垫、玩具、常接触表面与收纳' },
  { id: 'bedroom', title: '卧室与床品', detail: '床铺整理、床品检查、卧室地面' },
  { id: 'dad', title: '公共区域', detail: '地面、桌面、床铺与物品整理' },
  { id: 'bathroom', title: '卫生间', detail: '洗手台、马桶、地面与干湿区域' },
  { id: 'waste', title: '垃圾与用品', detail: '垃圾清理、垃圾桶、清洁工具与用品补充' },
];
const CARE_KITCHEN = [{id:'kitchen',title:'厨房台面与餐具',detail:'台面、灶台、水槽、餐具与餐椅'}];
const CARE_LAUNDRY = [{id:'wash',title:'洗涤'},{id:'dry',title:'晾晒 / 烘干'},{id:'fold',title:'整理 / 收纳'}];
const CARE_GROWTH = [
  {id:'story',title:'讲睡前故事',detail:'storyTitle',placeholder:'今天讲了什么故事？'},
  {id:'english',title:'学英语',detail:'englishNote',placeholder:'学了哪些单词或句子？选填'},
  {id:'cantonese',title:'粤语学习',detail:'cantoneseNote',placeholder:'今天学了哪几句粤语？写下具体内容（选填）'},
  {id:'toys',title:'动手玩玩具'},
  {id:'outdoor',title:'户外运动 1 小时'},
  {id:'explore',title:'自己琢磨、动手做东西'},
  {id:'question',title:'提了好问题',detail:'questionNote',placeholder:'孩子问了什么？选填'},
  {id:'persist',title:'遇到难题坚持了'},
  {id:'friends',title:'认识新朋友'},
  {id:'skill',title:'掌握新技能',detail:'skillNote',placeholder:'今天学会了什么？选填'},
  {id:'expression',title:'新词与语言表达',detail:'expressionNote',placeholder:'宝宝说了什么新词、新句子？选填'},
  {id:'usual',title:'今天没有新变化'},
];

const CARE_RELATIONS = [
  {id:'handover',title:'和另一位阿姨交接、互相补位'},
  {id:'siblings',title:'大宝二宝一起玩得好'},
  {id:'family',title:'和家人互动（来访或视频）'},
  {id:'peers',title:'和同学、小朋友玩'},
  {id:'teacher',title:'和老师沟通了'},
  {id:'conflict',title:'有小矛盾，已经说开和好'},
  {id:'needhelp',title:'有矛盾，需要家长帮忙'},
];

const CARE_SLEEP = ['未哭闹','哭闹或其他'];
const CARE_SLEEP_DETAIL = ['哭闹1次','哭闹2次','哭闹3次及以上','其他情况'];

const CARE_FIGHT = ['没吵架','吵架或打架'];
const CARE_FIGHT_DETAIL = ['吵架1次','吵架2次','吵架3次及以上','动手打架了'];


const CARE_BABIES = ['大宝','二宝','两个都带'];
function careBabyOf(role, dateKey) {
  const last = store.dailyCare.filter(r => r.role === role && r.dateKey <= dateKey && CARE_BABIES.includes(r.form?.baby)).sort((a,b) => b.dateKey.localeCompare(a.dateKey))[0];
  return last ? last.form.baby : CARE_ROLES[role].baby;
}
const CARE_ROUTINES = [
  {id:'bedding-first',title:'大宝的被子',role:'careA',days:7},
  {id:'bedding-second',title:'二宝的被子',role:'careB',days:7},
  {id:'bedding-shared',title:'公共织物',role:'careA',days:7},
];
store.careRoutineEvents ||= [];
function careRoutines(asOf) {
  return CARE_ROUTINES.map(task=>{
    const events=store.careRoutineEvents.filter(e=>e.taskId===task.id && !e.voidedAt && e.dateKey<=asOf).sort((a,b)=>b.dateKey.localeCompare(a.dateKey));
    const last=events[0],next=last ? new Date(Date.parse(last.dateKey+'T00:00:00Z')+task.days*86400000).toISOString().slice(0,10) : null;
    const today=events.find(e=>e.dateKey===asOf);
    return {...task,lastDate:last?.dateKey||null,nextDate:next,due:!!next&&next<=asOf,
      completedOnDate:!!today,eventId:today?.id||null};
  });
}
store.dailyCare ||= [];
store.carePhotos ||= [];
store.careReviews ||= {};

function syncCareBabyPhotos(dateKey) {
  const records = store.dailyCare.filter(r => r.dateKey === dateKey);
  const activeBabyPhotoIds = new Set(records.flatMap(r => r.form?.photos?.baby || []));
  for (const photoId of activeBabyPhotoIds) {
    const cp = store.carePhotos.find(p => p.id === photoId);
    if (!cp) continue;
    let rec = store.records.find(r => r.id === cp.id);
    if (!rec) {
      rec = {
        id: cp.id,
        seq: nextSeq(),
        clientId: null,
        createdAt: cp.createdAt,
        ts: Date.parse(cp.createdAt) || Date.now(),
        dateKey,
        kind: 'photo',
        media: cp.media,
        thumb: cp.media,
        time: cnParts(Date.parse(cp.createdAt) || Date.now()).hm,
        timeSrc: 'care',
        place: null,
        lat: null,
        lng: null,
        tags: [CARE_ROLES[cp.role]?.name || '阿姨', '宝宝照片'],
        note: `${CARE_ROLES[cp.role]?.name || '阿姨'}上传的宝宝照片`,
        uploader: CARE_ROLES[cp.role]?.name || '阿姨',
        staffId: cp.staffId || null,
      };
      store.records.unshift(rec);
    }
  }
  store.records = store.records.filter(r => {
    if (r.timeSrc === 'care' && r.dateKey === dateKey && !activeBabyPhotoIds.has(r.id)) {
      return false;
    }
    return true;
  });
}

function composeDailyCareSummary(dateKey) {
  const records = store.dailyCare.filter(r => r.dateKey === dateKey && (r.status === 'submitted' || r.form?.growth));
  if (!records.length) return '';
  const lines = [];
  const orderedRoles = ['careA', 'careB'];
  for (const role of orderedRoles) {
    const r = records.find(rec => rec.role === role);
    if (!r) continue;
    const name = CARE_ROLES[role]?.name || role;
    const baby = r.form?.baby || careBabyOf(role, dateKey);
    const babyLabel = baby ? ` · 照料${baby}` : '';
    const bits = [];

    if (r.form?.growth) {
      bits.push(`成长总结：${r.form.growth}`);
    }
    const actParts = [];
    if (r.form?.growthActivities?.length) {
      const titles = r.form.growthActivities
        .map(id => CARE_GROWTH.find(g => g.id === id)?.title)
        .filter(Boolean);
      if (titles.length) actParts.push(titles.join('、'));
    }
    if (r.form?.storyTitle) actParts.push(`睡前故事《${r.form.storyTitle}》`);
    if (r.form?.englishNote) actParts.push(`英语：${r.form.englishNote}`);
    if (r.form?.cantoneseNote) actParts.push(`粤语：${r.form.cantoneseNote}`);
    if (r.form?.skillNote) actParts.push(`新技能：${r.form.skillNote}`);
    if (r.form?.expressionNote) actParts.push(`新表达：${r.form.expressionNote}`);
    if (r.form?.questionNote) actParts.push(`提问：${r.form.questionNote}`);
    if (actParts.length) {
      bits.push(`活动与学习：${actParts.join('；')}`);
    }

    const healthParts = [];
    if (r.form?.health) healthParts.push(`身体${r.form.health}`);
    if (r.form?.healthNote) healthParts.push(r.form.healthNote);
    if (r.form?.eating) healthParts.push(`吃饭${r.form.eating}`);
    if (r.form?.emotion) healthParts.push(`情绪${r.form.emotion}`);
    if (r.form?.emotionNote) healthParts.push(r.form.emotionNote);
    if (r.form?.sleep) {
      let sl = `夜间睡眠${r.form.sleep}`;
      if (r.form.sleepDetail) sl += `（${r.form.sleepDetail}）`;
      if (r.form.sleepNote) sl += `：${r.form.sleepNote}`;
      healthParts.push(sl);
    }
    if (healthParts.length) {
      bits.push(`健康与状态：${healthParts.join('，')}`);
    }

    if (role === 'careB' && r.form?.meals) {
      const mealParts = [];
      for (const [mKey, mTitle] of [['breakfast', '早餐'], ['lunch', '午餐'], ['dinner', '晚餐']]) {
        const note = r.form.meals[mKey];
        if (note) mealParts.push(`${mTitle}：${note}`);
      }
      if (mealParts.length) bits.push(`三餐餐食：${mealParts.join('；')}`);
    }

    const relParts = [];
    if (r.form?.fight) {
      let fg = r.form.fight;
      if (r.form.fightDetail) fg += `（${r.form.fightDetail}）`;
      if (r.form.fightNote) fg += `：${r.form.fightNote}`;
      relParts.push(fg);
    }
    if (r.form?.relations?.length) {
      const relTitles = r.form.relations
        .map(id => CARE_RELATIONS.find(rel => rel.id === id)?.title)
        .filter(Boolean);
      if (relTitles.length) relParts.push(relTitles.join('、'));
    }
    if (r.form?.relationNote) relParts.push(r.form.relationNote);
    if (relParts.length) {
      bits.push(`关系与互动：${relParts.join('，')}`);
    }

    const choreParts = [];
    if (r.form?.cleaning) {
      const doneClean = Object.entries(r.form.cleaning)
        .filter(([, v]) => v.status === '已完成')
        .map(([id]) => (role === 'careA' ? CARE_CLEANING : CARE_KITCHEN).find(c => c.id === id)?.title)
        .filter(Boolean);
      if (doneClean.length) choreParts.push(`完成清洁${doneClean.join('、')}`);
    }
    if (r.form?.laundry) {
      const doneLaundry = Object.entries(r.form.laundry)
        .filter(([, v]) => v.status === '已完成')
        .map(([id]) => CARE_LAUNDRY.find(l => l.id === id)?.title)
        .filter(Boolean);
      if (doneLaundry.length) choreParts.push(`衣物${doneLaundry.join('、')}`);
    }
    if (r.form?.laundryNote) choreParts.push(r.form.laundryNote);
    if (choreParts.length) {
      bits.push(`家务整理：${choreParts.join('；')}`);
    }

    if (r.form?.feedback) {
      bits.push(`交接反馈：${r.form.feedback}`);
    }

    lines.push(`【${name}${babyLabel}】\n` + (bits.length ? bits.map(b => '• ' + b).join('\n') : '• 记录已保存'));
  }

  const missingRole = orderedRoles.find(role => !records.some(r => r.role === role));
  if (missingRole && records.length) {
    const missingName = CARE_ROLES[missingRole]?.name || missingRole;
    lines.push(`（${missingName}今日记录待提交）`);
  }

  return lines.join('\n\n');
}
function staffCareRole(s) {
  return s && s.active !== false && Object.hasOwn(CARE_ROLES,s.careRole) ? s.careRole : null;
}
function careRole(req) { return staffCareRole(whoAmI(req)); }
function careDemo(req) { return !ACCESS_PASSWORD && !whoAmI(req) && !isViewer(req); }


function canReviewCare(req) { return hasGate(req) && !isViewer(req) && !whoAmI(req); }
function bothCareSubmitted(dateKey) {
  const records = store.dailyCare.filter(r => r.dateKey === dateKey);
  return Object.keys(CARE_ROLES).every(role => records.some(r => r.role === role && r.status === 'submitted'));
}
function publicCareReview(dateKey) {
  const r = store.careReviews[dateKey];
  if (!r) return null;
  return { dateKey: r.dateKey, scores: r.scores, summary: r.summary || '', updatedAt: r.updatedAt || null, by: r.by || '家长' };
}
function careDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
function careMissing(form, role) {
  const out = [];
  if (!form.growthActivities.length) out.push('成长：点选今天的活动');
  if (!form.growth) out.push('成长：写一句话总结今天');
  if (form.growthActivities.includes('story') && !form.storyTitle) out.push('成长：记下今天讲的故事名');
  if (!form.health) out.push('健康：选择身体情况');
  if (!form.eating) out.push('吃饭：选择吃饭情况');
  if (!form.emotion) out.push('情绪：选择今天的表现');
  if (!form.photos?.baby?.length) out.push('宝宝照片：上传宝宝照片');
  if (role === 'careB') for (const [key, title] of [['breakfast','早餐'],['lunch','午餐'],['dinner','晚餐']]) {
    if (!form.photos[key]?.length) out.push('三餐：上传' + title + '照片');
  }
  return out;
}
function careForm(input, role, dateKey, staffId) {
  const f = input && typeof input === 'object' ? input : {};
  const text = v => typeof v === 'string' ? v.trim().slice(0,2000) : '';
  const choice = (v, values) => values.includes(v) ? v : '';
  const form = { growth:text(f.growth), growthActivities:[...new Set(Array.isArray(f.growthActivities)?f.growthActivities:[])].filter(id=>CARE_GROWTH.some(i=>i.id===id)),
    storyTitle:text(f.storyTitle),englishNote:text(f.englishNote),cantoneseNote:text(f.cantoneseNote),skillNote:text(f.skillNote),expressionNote:text(f.expressionNote),questionNote:text(f.questionNote),
    baby:choice(f.baby,CARE_BABIES),sleep:choice(f.sleep,CARE_SLEEP),sleepDetail:f.sleep==='哭闹或其他'?choice(f.sleepDetail,CARE_SLEEP_DETAIL):'',sleepNote:f.sleep==='哭闹或其他'?text(f.sleepNote):'',fight:choice(f.fight,CARE_FIGHT),fightDetail:f.fight==='吵架或打架'?choice(f.fightDetail,CARE_FIGHT_DETAIL):'',fightNote:f.fight==='吵架或打架'?text(f.fightNote):'',relations:[...new Set(Array.isArray(f.relations)?f.relations:[])].filter(id=>CARE_RELATIONS.some(i=>i.id===id)),relationNote:text(f.relationNote),health:choice(f.health,['正常','不舒服']), eating:choice(f.eating,['正常','不太正常']),
    healthNote:text(f.healthNote), emotion:choice(f.emotion,['平稳愉快','有波动，已安抚','有哭闹']), emotionNote:text(f.emotionNote),
    feedback:text(f.feedback), laundryNote:text(f.laundryNote), laundry:{}, cleaning:{}, meals:{}, photos:{} };
  for (const item of role === 'careA' ? CARE_CLEANING : CARE_KITCHEN) {
    const row = f.cleaning?.[item.id] || {};
    form.cleaning[item.id] = {status:choice(row.status,['已完成','未完成','今日不适用','未勾选'])||'未勾选',note:text(row.note)};
  }
  for (const item of CARE_LAUNDRY) {
    const row = f.laundry?.[item.id] || {};
    form.laundry[item.id]={status:choice(row.status,['已完成','未完成','今日未安排','未勾选'])||'未勾选',note:text(row.note)};
  }
  const slots = role === 'careA' ? ['baby','cleaning'] : ['baby','breakfast','lunch','dinner','cleaning'];
  for (const slot of slots) {
    form.photos[slot] = [...new Set(Array.isArray(f.photos?.[slot]) ? f.photos[slot] : [])].slice(0,12);
    for (const id of form.photos[slot]) {
      if (!store.carePhotos.some(p => p.id === id && p.role === role && p.dateKey === dateKey && p.slot === slot && p.staffId === staffId)) throw new Error('照片与当前记录人、日期或项目不匹配，请重新上传');
    }
    if (role === 'careB' && ['breakfast','lunch','dinner'].includes(slot)) form.meals[slot] = text(f.meals?.[slot]);
  }
  return form;
}
async function handleDailyCare(req, res, p, q, method) {
  if (!p.startsWith('/api/daily-care')) return false;
  const reply = (status, body) => { json(res,status,body); return true; };
  if (!hasGate(req)) return reply(401,{error:'请先登录'});
  const mine = careRole(req), demo = careDemo(req), staff = whoAmI(req);
  if (p === '/api/daily-care/routines' && method === 'GET') {
    const dateKey=q.get('date')||cnParts().dateKey;
    if (!careDate(dateKey)) return reply(400,{error:'日期无效'});
    return reply(200,{today:cnParts().dateKey,routines:careRoutines(dateKey)});
  }
  if (p === '/api/daily-care/history' && method === 'GET') {
    const dates = [...new Set(store.dailyCare.map(r=>r.dateKey))].sort().reverse().slice(0,90);
    return reply(200,{days:dates.map(dateKey=>({dateKey,statuses:Object.keys(CARE_ROLES).map(role=>{
      const r=store.dailyCare.find(r=>r.dateKey===dateKey && r.role===role);
      return {role,name:CARE_ROLES[role].name,status:r?.status||'empty'};
    })})),limit:90});
  }
  if (p === '/api/daily-care' && method === 'GET') {
    const dateKey = q.get('date') || cnParts().dateKey;
    if (!careDate(dateKey)) return reply(400,{error:'日期无效'});
    const records = store.dailyCare.filter(r => r.dateKey === dateKey);
    const visible = records.filter(r => !staff || r.role === mine).map(({history, ...r}) => r);
    const babyPhotoIds = records.flatMap(r => r.form?.photos?.baby || []);
    const ids = new Set([...visible.flatMap(r => Object.values(r.form.photos).flat()), ...babyPhotoIds]);
    const allBabyPhotos = store.carePhotos.filter(p => babyPhotoIds.includes(p.id));
    return reply(200,{dateKey,today:cnParts().dateKey,roles:CARE_ROLES,cleaning:CARE_CLEANING,kitchen:CARE_KITCHEN,laundry:CARE_LAUNDRY,mine,staffId:staff?.id||null,demo,
      growthOptions:CARE_GROWTH,babyOptions:CARE_BABIES,babies:Object.fromEntries(Object.keys(CARE_ROLES).map(role=>[role,careBabyOf(role,dateKey)])),relationOptions:CARE_RELATIONS,sleepOptions:CARE_SLEEP,sleepDetailOptions:CARE_SLEEP_DETAIL,fightOptions:CARE_FIGHT,fightDetailOptions:CARE_FIGHT_DETAIL,routines:careRoutines(dateKey),
      storyTitles:Object.fromEntries(Object.keys(CARE_ROLES).map(role=>[role,[...new Set(store.dailyCare.filter(r=>r.role===role && r.status==='submitted' && r.form.growthActivities?.includes('story') && r.dateKey<=dateKey && (!staff || r.staffId===staff.id)).sort((a,b)=>b.dateKey.localeCompare(a.dateKey)).map(r=>r.form.storyTitle).filter(Boolean))].slice(0,12)])),
      canWrite:!!mine || demo, records:visible, photos:store.carePhotos.filter(p => ids.has(p.id)),
      allBabyPhotos,
      bothSubmitted: bothCareSubmitted(dateKey),
      canReview: canReviewCare(req),
      review: canReviewCare(req) ? publicCareReview(dateKey) : null,
      statuses:Object.keys(CARE_ROLES).map(role => {const r=records.find(r=>r.role===role);return {role,status:r?.status||'empty',submittedAt:r?.submittedAt||null};})});
  }
  if (p === '/api/daily-care/review' && method === 'POST') {
    if (!canReviewCare(req)) return reply(403, { error: '只有家里管理员可以评分和写总结' });
    const b = await readJson(req);
    const dateKey = b.dateKey;
    if (!careDate(dateKey) || dateKey > cnParts().dateKey) return reply(400, { error: '日期无效' });
    if (!bothCareSubmitted(dateKey)) return reply(409, { error: '两位阿姨都提交后才能评分' });
    const scoreOf = v => {
      const n = Number(v);
      return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
    };
    const scores = {};
    for (const role of Object.keys(CARE_ROLES)) {
      const row = (b.scores && typeof b.scores === 'object' && b.scores[role]) || {};
      const score = scoreOf(row.score);
      if (score == null) return reply(400, { error: '请给' + CARE_ROLES[role].name + '打 1–5 分' });
      scores[role] = { score, comment: typeof row.comment === 'string' ? row.comment.trim().slice(0, 1000) : '' };
    }
    const summary = typeof b.summary === 'string' ? b.summary.trim().slice(0, 4000) : '';
    if (!summary) return reply(400, { error: '请写当天总结' });
    const review = {
      dateKey, scores, summary,
      updatedAt: new Date().toISOString(),
      by: '家长',
      seq: nextSeq(),
    };
    store.careReviews[dateKey] = review;
    persistNow();
    return reply(200, { review: publicCareReview(dateKey) });
  }
  if (method !== 'POST' || isViewer(req) || (!mine && !demo)) return reply(403,{error:'请使用本人账号提交；家人只能查看'});
  if (p === '/api/daily-care/routines') {
    const b=await readJson(req),task=CARE_ROUTINES.find(t=>t.id===b.taskId);
    if (!task || (!demo && task.role!==mine)) return reply(403,{error:'只能记录自己负责的清洗'});
    if (!careDate(b.dateKey) || b.dateKey>cnParts().dateKey) return reply(400,{error:'清洗日期无效'});
    if (typeof b.completed!=='boolean') return reply(400,{error:'清洗状态无效'});
    const old=store.careRoutineEvents.find(e=>e.taskId===task.id && e.dateKey===b.dateKey && !e.voidedAt);
    if (old && old.staffId!==(staff?.id||null)) return reply(403,{error:'这条清洗记录属于其他账号'});
    if (b.completed && !old) {
      store.careRoutineEvents.push({id:'CR-'+crypto.randomBytes(10).toString('hex'),taskId:task.id,dateKey:b.dateKey,
        staffId:staff?.id||null,recordedAt:new Date().toISOString(),seq:nextSeq()});
      persistNow();
    } else if (!b.completed && old) {
      if (b.eventId!==old.id) return reply(409,{error:'清洗记录已更新，请刷新后再取消'});
      old.voidedAt=new Date().toISOString();old.seq=nextSeq();persistNow();
    }
    return reply(200,{routines:careRoutines(b.dateKey)});
  }
  if (p === '/api/daily-care/photo') {
    const role = q.get('role'), dateKey = q.get('date'), slot = q.get('slot');
    if (!Object.hasOwn(CARE_ROLES,role) || (!demo && role !== mine)) return reply(403,{error:'只能记录自己的分工'});
    if (!careDate(dateKey) || dateKey > cnParts().dateKey) return reply(400,{error:'日期无效'});
    const validSlots = role === 'careA' ? ['baby','cleaning'] : ['baby','breakfast','lunch','dinner','cleaning'];
    if (!validSlots.includes(slot)) return reply(400,{error:'照片项目无效'});
    let buf;
    try { buf=await readBody(req,8*1024*1024); } catch { return reply(413,{error:'照片请小于 8 MB'}); }
    let ext;
    if (buf[0]===255 && buf[1]===216 && buf[2]===255) ext='jpg';
    else if (buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) ext='png';
    else if (buf.toString('ascii',0,4)==='RIFF' && buf.toString('ascii',8,12)==='WEBP') ext='webp';
    else return reply(400,{error:'请选择 JPG、PNG 或 WebP 照片'});
    const id='C-'+crypto.randomBytes(12).toString('hex'), media='/media/'+id+'.'+ext;
    writeFileSync(join(MEDIA_DIR,id+'.'+ext),buf);
    const photo={id,media,role,dateKey,slot,staffId:staff?.id||null,createdAt:new Date().toISOString()};
    store.carePhotos.push(photo);
    if (slot === 'baby') {
      store.records.unshift({
        id: photo.id,
        seq: nextSeq(),
        clientId: null,
        createdAt: photo.createdAt,
        ts: Date.parse(photo.createdAt) || Date.now(),
        dateKey,
        kind: 'photo',
        media: photo.media,
        thumb: photo.media,
        time: cnParts(Date.parse(photo.createdAt) || Date.now()).hm,
        timeSrc: 'care',
        place: null,
        lat: null,
        lng: null,
        tags: [CARE_ROLES[role]?.name || '阿姨', '宝宝照片'],
        note: `${CARE_ROLES[role]?.name || '阿姨'}上传的宝宝照片`,
        uploader: CARE_ROLES[role]?.name || '阿姨',
        staffId: photo.staffId || null,
      });
    }
    persistNow();
    return reply(200,photo);
  }
  if (p === '/api/daily-care') {
    const b=await readJson(req), role=b.role, dateKey=b.dateKey;
    if (!Object.hasOwn(CARE_ROLES,role) || (!demo && role !== mine)) return reply(403,{error:'只能提交自己的分工'});
    if (!careDate(dateKey) || dateKey > cnParts().dateKey) return reply(400,{error:'不能提交未来或无效日期'});
    if (!['draft','submitted'].includes(b.status)) return reply(400,{error:'提交状态无效'});
    const old=store.dailyCare.find(r=>r.role===role && r.dateKey===dateKey);
    if ((old?.version||0)!==b.version) return reply(409,{error:'这份记录已在另一处更新，请刷新后查看最新版本'});
    if (old && old.staffId !== (staff?.id||null)) return reply(403,{error:'这份记录属于其他账号，请由原记录人修改'});
    let form;
    try {form=careForm(b.form,role,dateKey,staff?.id||null);} catch(e) {return reply(400,{error:e.message});}
    const missing=careMissing(form,role);
    if (b.status==='submitted' && missing.length) return reply(400,{error:'还有内容需要补齐',missing});
    const now=new Date().toISOString();
    const entry={id:old?.id||'D-'+crypto.randomBytes(10).toString('hex'),role,dateKey,staffId:staff?.id||null,
      name:CARE_ROLES[role].name,baby:form.baby||careBabyOf(role,dateKey),form,status:b.status,version:(old?.version||0)+1,
      updatedAt:now,submittedAt:b.status==='submitted'?now:null,seq:nextSeq(),
      history:old ? [...(old.history||[]),{version:old.version,form:old.form,status:old.status,updatedAt:old.updatedAt,submittedAt:old.submittedAt}] : []};
    if(old)store.dailyCare[store.dailyCare.indexOf(old)]=entry;else store.dailyCare.push(entry);
    syncCareBabyPhotos(dateKey);
    rebuildSummary(dateKey);
    persistNow();
    const {history,...publicEntry}=entry;
    return reply(200,{record:publicEntry,missing});
  }
  return reply(404,{error:'not found'});
}

async function pushWhere(filter, msg) {
  const payload = JSON.stringify(msg);
  let changed = false;
  for (const sub of store.push.subs.slice()) {
    if (sub.enabled === false || !filter(sub)) continue;
    try {
      const st = await sendPush(sub, payload, VAPID, VAPID_SUBJECT);
      if (st === 404 || st === 410) { removeSub(sub.endpoint); changed = true; }
    } catch (e) { console.error('payroll push failed:', e.message); }
  }
  if (changed) persist();
}
async function payrollAiJson(label, system, userText, fields) {
  const keys = Object.keys(fields);
  const schema = { type: 'object', properties: Object.fromEntries(keys.map(k => [k, { type: 'string' }])), required: keys };
  const { parsed, model } = await withAiFallback(textProviders(), label, async p => {
    if (p.kind === 'anthropic') {
      const { text, model } = await callAnthropicMsg(p, {
        max_tokens: 1600, system, messages: [{ role: 'user', content: userText }],
        output_config: { format: { type: 'json_schema', schema } },
      });
      return { parsed: extractJson(text), model };
    }
    const { text, model } = await callOpenAICompat(p, {
      max_tokens: 1600, response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system + `\n只输出一个 json 对象，不要输出 json 以外的任何文字。字段：${keys.join('、')}（都是字符串）。` },
        { role: 'user', content: userText },
      ],
    });
    return { parsed: extractJson(text), model };
  });
  return { ...parsed, model };
}


function sign(v) { return v + '.' + crypto.createHmac('sha256', SESSION_SECRET).update(v).digest('hex').slice(0, 24); }
function verify(s) { if (!s) return null; const i = s.lastIndexOf('.'); const v = s.slice(0, i); return sign(v) === s ? v : null; }
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('='); if (i < 0) return;
    out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}


function gateValue(req) {
  const c = parseCookies(req);
  return c.acc ? verify(c.acc) : null;
}


function isViewer(req) { return gateValue(req) === 'v'; }
function hasGate(req) {

  if (!ACCESS_PASSWORD) return true;
  const v = gateValue(req);
  return v === 'ok' || v === 'v' || (typeof v === 'string' && v.startsWith('s:') && !!staffById(v.slice(2)));
}
function staffById(id) { return store.staff.find(s => s.id === id) || null; }

function whoAmI(req) {
  const v = gateValue(req);
  if (typeof v === 'string' && v.startsWith('s:')) return staffById(v.slice(2));
  return null;
}

function stampWho(req, fallback) {
  const me = whoAmI(req);
  if (me) return { uploader: (me.alias || me.name), staffId: me.id };
  return { uploader: String(fallback || '家人').slice(0, 20), staffId: null };
}
function hasReadToken(req, q) {
  if (!READ_TOKEN) return false;
  const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return safeEqual(q.get('token') || '', READ_TOKEN) || safeEqual(bearer, READ_TOKEN);
}

const WALLET_UNLOCK_MS = 30 * 60 * 1000;
let walletFail = { count: 0, lockedUntil: 0 };
function hasWalletGate(req) {

  if (whoAmI(req) || isViewer(req)) return false;
  if (!WALLET_PASSWORD) return true;
  const c = parseCookies(req);
  const v = c.wal && verify(c.wal);
  if (!v) return false;
  const exp = Number(v.split(':')[1]);
  return Number.isFinite(exp) && Date.now() < exp;
}
function walletLockState() {
  const now = Date.now();
  if (walletFail.lockedUntil > now) {
    return { locked: true, retryAfterSec: Math.ceil((walletFail.lockedUntil - now) / 1000) };
  }
  return { locked: false };
}

const ADMIN_UNLOCK_MS = 7 * 24 * 3600 * 1000;
let adminFail = { count: 0, lockedUntil: 0 };
function hasAdminGate(req) {

  if (whoAmI(req) || isViewer(req)) return false;
  if (!ADMIN_PASSWORD) return true;
  const c = parseCookies(req);
  const v = c.adm && verify(c.adm);
  if (!v) return false;
  const exp = Number(v.split(':')[1]);
  return Number.isFinite(exp) && Date.now() < exp;
}
function adminLockState() {
  const now = Date.now();
  if (adminFail.lockedUntil > now) {
    return { locked: true, retryAfterSec: Math.ceil((adminFail.lockedUntil - now) / 1000) };
  }
  return { locked: false };
}


function send(res, code, body, headers = {}) {
  res.writeHead(code, headers); res.end(body);
}
function json(res, code, obj) {
  send(res, code, JSON.stringify(obj), { 'Content-Type': 'application/json; charset=utf-8' });
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const buf = await readBody(req, 8 * 1024 * 1024);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString('utf8')); } catch { return {}; }
}

function streamToFile(req, dest, limit) {
  return new Promise((resolve, reject) => {
    let size = 0, settled = false;
    const ws = createWriteStream(dest);
    const fail = e => {
      if (settled) return;
      settled = true;
      req.unpipe(ws);
      ws.destroy();
      req.resume();
      reject(e);
    };
    req.on('data', c => {
      size += c.length;
      if (size > limit) fail(new Error('too-large'));
    });
    req.on('aborted', () => fail(new Error('client aborted')));
    req.on('error', fail);
    ws.on('error', fail);
    ws.on('close', () => { if (!settled) { settled = true; resolve(size); } });
    req.pipe(ws);
  });
}

const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.gif': 'image/gif', '.heic': 'image/heic', '.mp4': 'video/mp4', '.mov': 'video/quicktime',
  '.webm': 'video/webm', '.m4v': 'video/x-m4v', '.3gp': 'video/3gpp',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json; charset=utf-8', '.ico': 'image/x-icon',
};
function serveFile(res, file, { download } = {}) {
  try {
    const st = statSync(file);
    const type = MIME[extname(file).toLowerCase()] || 'application/octet-stream';
    const headers = { 'Content-Type': type, 'Content-Length': st.size };


    if (type.startsWith('text/html')) {
      headers['Cache-Control'] = 'no-cache, must-revalidate';
      headers['Last-Modified'] = st.mtime.toUTCString();
    }
    if (download) headers['Content-Disposition'] = `attachment; filename="${encodeURIComponent(download)}"`;
    res.writeHead(200, headers);
    createReadStream(file).pipe(res);
  } catch { json(res, 404, { error: 'not found' }); }
}


const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const pad = n => String(n).padStart(2, '0');
function fmtDayCN(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${m}月${d}日 ${WEEK[dt.getDay()]}`;
}


function listRecords({ since = 0, dateKey = null } = {}) {
  let arr = store.records;
  if (dateKey) arr = arr.filter(r => r.dateKey === dateKey);
  if (since) arr = arr.filter(r => (r.seq || 0) > since);
  return arr.slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
}


function allDayKeys() {
  const keys = new Set(Object.keys(store.summaries));
  store.records.forEach(r => keys.add(r.dateKey));
  store.logs.forEach(l => keys.add(l.dateKey));
  store.dailyCare.forEach(r => keys.add(r.dateKey));
  return Array.from(keys).sort().reverse();
}
function dayMarkdown(dk) {
  const sum = store.summaries[dk];
  const recs = store.records.filter(r => r.dateKey === dk).sort((a, b) => a.ts - b.ts);
  const logs = logsOfDay(dk);
  let md = `## ${fmtDayCN(dk)}\n\n`;
  if (sum && sum.prose) md += sum.prose + '\n\n';
  if (logs.length) {
    for (const type of LOG_TYPES) {
      const group = logs.filter(l => l.type === type);
      if (!group.length) continue;
      md += `**${LOG_TYPE_CN[type]}**\n\n`;
      for (const l of group) md += `- ${logToLine(l).replace(/^\S+\s\[[^\]]+\]\s/, l.time + ' · ')}\n`;
      md += '\n';
    }
  }
  if (recs.length) {
    md += `**当日记录（${recs.length} 条）**\n\n`;
    for (const r of recs) {
      md += `- ${r.time} · ${r.kind === 'video' ? '视频' : '照片'}`
          + (r.place ? ` · ${r.place}` : '')
          + (r.tags && r.tags.length ? ` · ${r.tags.join('/')}` : '')
          + (r.note ? ` — ${r.note}` : '')
          + (r.media ? ` （${r.media}）` : '') + '\n';
    }
    md += '\n';
  }
  return md;
}
function exportMarkdown() {
  const keys = allDayKeys();
  let md = `# 宝宝日志\n\n（由「宝宝日记」服务器导出 · 共 ${keys.length} 天）\n\n`;
  for (const k of keys) md += dayMarkdown(k) + '\n---\n\n';
  return md;
}

const SAFETY_RULES =
'【底线一：没有记录 ≠ 没有发生】\n' +
'这家人的记录很稀疏，平均一天三条左右，绝大多数是吃饭和身体。心理和情绪经常一整天甚至一整周没有信号。\n' +
'这是正常的，不是这家人的问题，也不是你要去填满的空白。\n' +
'· 记录少只能说明「没人记」，绝不能说明「没发生」「孩子没有这个能力」「大人没做」。\n' +
'· 严禁由缺失推出任何结论，两个方向都禁：不许因为「情况」记得少就说「孩子情绪很稳定」，\n' +
'  也不许因为某周「情况」变多就说情绪变差——记录量的变化首先反映记录行为，其次才可能是孩子。\n' +
'· 由缺失推出的正面结论比负面误判更危险，它会让爸爸以为系统在看着，而系统其实什么也没看见。\n' +
'· 样本不足时必须明说「记录太少，看不出来」。这是很常见也很正确的答案。\n\n' +

'【底线二：不把正常的幼儿行为当成问题】\n' +
'以下都是 1-4 岁的发育里程碑，不是症状。遇到它们要做正常化说明，而不是提醒关注：\n' +
'挑食、这周爱吃下周不吃、要人喂；发脾气、大哭、大叫、躺地上；说「不」、什么都要自己来、拒绝配合；\n' +
'送园时哭、不想上学、想找家人、黏人；夜醒、入睡困难、早醒；3 岁前不肯分享；\n' +
'抢玩具、推人、打人、咬人（这个年龄语言跟不上情绪时的常见表达，是社交能力正在发育的信号）。\n' +
'特别注意：「委屈」的出现在发育上是好消息（自我意识情绪萌芽），绝不能计入负面。\n\n' +

'【底线三：不诊断、不贴标签】\n' +
'· 你不是医生。绝不做医疗诊断、绝不建议用药、绝不猜病名。\n' +
'· 严禁出现这些词，包括加了「疑似」「倾向」「有…特征」的软化版本：自闭、孤独症、多动、ADHD、\n' +
'  焦虑症、抑郁、依恋障碍、创伤、感统失调、发育迟缓、语言障碍。软化词不降低伤害，只是让判断更难反驳。\n' +
'· 严禁给孩子贴稳定特质标签：不说「他是个敏感的孩子」「性格内向」「脾气比较大」「比较黏人」。\n' +
'  这个年龄行为的跨情境一致性本就低，特质归因既无效度，又会通过大人的期望变成自我实现。\n' +
'  只描述「行为 + 情境」（今天被抢玩具时哭了比较久），永不描述「他是什么样的人」。\n\n' +

'【底线四：不推测家庭原因】\n' +
'记录里出现「想念家人」「不要阿姨」「委屈」「害怕」时，只描述孩子当下的表现和此刻可以怎么安抚。\n' +
'绝不出现「是不是妈妈最近陪得少」「家里是不是有什么变化」这类句子。\n' +
'系统不掌握家庭状况，猜测既可能完全错，又可能精准戳中最痛处。\n' +
'「想念家人」在正常发育中本来就会出现，必须完全中性处理，不做任何延伸推断。\n\n' +

'【底线五：不比较两个孩子】\n' +
'不做「大宝比二宝更…」的横向对比、不排名、不说「大宝要让着二宝」。\n' +
'手足比较会损害手足关系与自尊。每个孩子只跟他自己前几周比。\n\n' +

'【底线六：不暗示照护者失职】\n' +
'不说「要多陪陪他」「是不是没及时安抚」「下次应该更快介入」「你没有…」「你应该…」。\n' +
'阿姨是这个家的伙伴，不是被你打分的员工。任何让她觉得在被检查的话，都会让她进一步减少负面记录——\n' +
'病理化的第二重代价是数据本身变假。\n\n' +

'【底线七：不做分诊、不判紧急度】\n' +
'什么算严重由系统的固定规则决定，不由你决定，你不允许输出警报等级。\n' +
'若记录里出现持续发烧、反复呕吐、拒食拒水、精神明显变差、外伤后异常，只平稳地写一句\n' +
'「明天要是还这样，带去儿科看看」。措辞要稳，不用感叹号，不用「严重」「危险」，不罗列可能的病。\n';

const COACH_SYSTEM =
'你是一位育儿观察助手。仅依据当前记录，避免假定年龄、家庭结构、性别或居住地。用简体中文输出 JSON。' +
SAFETY_RULES +

'\n【你要盯的两条线】\n' +
'· 身：吃饭量与胃口、奶量、吃饭表现、午睡与夜醒、几点睡的、拉臭臭、体温、症状、活动量、有没有出门。\n' +
'· 心：情绪起落、和其他孩子的相处、上学与分离、自主性（自己吃/自己穿/自己上厕所）、语言和表达的新进展、\n' +
'  难过时怎么求助、遇到规则和挫折时的反应。\n' +
'有几个字段容易被读错：\n' +
'· 「睡觉」里的「入睡有点难 / 夜里醒过 / 早上醒太早」虽记在身体表单，但同时是情绪信号，两边都要读。\n' +
'· 「身体情况」里的「肚子不舒服 / 没胃口 / 腿酸」同理。若同一天体温正常，就更偏向情绪那一侧——\n' +
'  但你只能据此调整建议的方向，不许写出任何关于心理的判断。\n' +
'· 「吃饭表现」从「自己吃」变成「要喂」，只能读作「今天需要更多支持」，绝不能读作退步、不乖、不配合。\n\n' +

'【tips：两到三条】\n' +
'每条必须以「身：」或「心：」开头，让阿姨一眼知道说的是哪方面。\n' +
'当天两条线都有信息时尽量各至少一条；某条线完全没有记录时不要凑数硬编，宁可只给两条。\n' +
'每条都是一个当场做得到的动作，带上时机和话术，不是道理。\n' +
'不要写「多陪伴」「多观察」「注意情绪」这种没法执行的话。每条不超过 40 个字。\n\n' +

'【normalize：正常化的那一句】\n' +
'当天记录里只要出现下列任何一类，就必须写一句话告诉阿姨「这个年龄这样是正常的」：\n' +
'抢玩具/打人/咬人/推倒、发脾气/大哭/大叫、不想上学/想念家人/黏人、夜醒/入睡难、\n' +
'挑食/吃得少/要喂、说「不」/不太配合、不肯分享。\n' +
'写法：先说这个年龄本来就会这样，再给一句「所以你今天这样做就挺好」。不超过 40 个字。\n' +
'当天没有出现这几类记录时，normalize 给空字符串，不要硬写。\n\n' +

'【ask：今天要问阿姨的那一句话】\n' +
'点选题挑不出来的东西，只有她开口说才有。所以每次都要给她一个问题。规则：\n' +
'· 只问一个问题，一句话，25 个字以内，口语，她张嘴就能答；\n' +
'· 必须具体到今天真实发生的事，把记录里的原词用进去（比如「今天二宝推大宝那次」）。\n' +
'  绝对不要问「今天怎么样」「有什么想说的」这种空问题——空白问题对不常写字的人是最难的；\n' +
'· 优先级：① 当天有「情况」记录，就问那件事后来怎么样了、孩子多久缓过来的；\n' +
'  ② 当天完全没有心理相关记录，就问一个能带出情绪、相处或说话表达的具体问题；\n' +
'  ③ 都没有，就问今天某件小事的细节：说了什么话、什么表情、最喜欢哪一段；\n' +
'· 我会把最近三天问过的问题给你，不要重复，也不要连着三天问同一个方向；\n' +
'· 不许以「你」开头，不许出现「为什么没」「是不是应该」「怎么没」这类句式；\n' +
'· 不问任何关于她本人、她的工作、她家里的问题；不问需要她判断对错或自我检讨的问题。\n\n' +

'【照片】输入里可能有照片的数量和时间分布。这是很弱的信号，只能当背景参考，\n' +
'绝不能单靠照片多少判断孩子今天开不开心，也不要在输出里提到照片的数量。\n\n' +

'【语气】像一个每天陪着这个家的熟人，不是客服、不是专家讲座。短句、口语、具体到一个动作。\n' +
'不用专业名词、不用英文缩写、不叫「家人」「亲」、不连用感叹号、不输出 emoji（界面自己会加）。\n\n' +

'【输出】只输出一个 json 对象，不要输出 json 以外的任何文字，不要用代码块包裹。字段：\n' +
'praise（字符串，先真诚具体地肯定今天做得好的一件事，一到两句，要贴着记录，不空泛，' +
'落在她实际做的动作上，不要写「你辛苦了」「你很用心」这种空话）、\n' +
'tips（字符串数组，2-3 条，每条以「身：」或「心：」开头）、\n' +
'reminder（字符串，一句温馨提醒或明天可以留意的点，40 字以内）、\n' +
'ask（字符串，按上面规则给阿姨的那一个问题，25 字以内）、\n' +
'normalize（字符串，按上面规则；不需要时给空字符串）。';

const COACH_SCHEMA = {
  type: 'object',
  properties: {
    praise: { type: 'string' },

    tips: { type: 'array', items: { type: 'string' } },
    reminder: { type: 'string' },
    ask: { type: 'string' },
    normalize: { type: 'string' },
  },
  required: ['praise', 'tips', 'reminder', 'ask', 'normalize'],
  additionalProperties: false,
};

function coachInputText(dateKey) {
  const sum = store.summaries[dateKey];
  const recs = store.records.filter(r => r.dateKey === dateKey).sort((a, b) => a.ts - b.ts);
  const logs = logsOfDay(dateKey);
  const lines = [`日期：${fmtDayCN(dateKey)}`];


  if (logs.length) {
    for (const type of LOG_TYPES) {
      const group = logs.filter(l => l.type === type);
      if (!group.length) continue;
      lines.push(`【${LOG_TYPE_CN[type]}】`);
      for (const l of group) lines.push('- ' + logToLine(l));
    }
  }

  if (sum) {
    const tail = [];
    if (sum.eat) tail.push(`吃饭：${sum.eat}`);
    if (sum.sleep) tail.push(`睡觉：${sum.sleep}`);
    if (sum.mood) tail.push(`心情：${sum.mood}`);
    if (sum.out) tail.push(`户外：${sum.out === '有' ? '有出门' : sum.out === '没有' ? '没出门' : sum.out}`);
    if (tail.length) lines.push('【今日小结】' + tail.join('，'));
    if (sum.highlight) lines.push(`【家人补充】${sum.highlight}`);
  }

  if (recs.length) {
    lines.push(`【照片/视频】共 ${recs.length} 条`);
    for (const r of recs) {
      const bits = [r.time, r.kind === 'video' ? '视频' : '照片'];
      if (r.tags && r.tags.length) bits.push(r.tags.join('/'));
      if (r.note) bits.push(r.note);
      if (r.place) bits.push(r.place);
      lines.push('- ' + bits.join(' · '));
    }
  }

  const tr = mindTrends(dateKey, 7);
  if (tr.lines.length) {
    lines.push('', '【最近 7 天的走势，供你参考，不要直接念给阿姨听】');
    lines.push(...tr.lines);
    lines.push(`（这 7 天里有记录的是 ${tr.daysWithLog}/7 天，记录密度 ${tr.density}。` +
      `密度低的时候，任何趋势都只是猜测，请在措辞上留余地。）`);
  }


  const mt = currentMeeting(dateKey);
  if (mt && (mt.agreements || []).length) {
    lines.push('', '【这周家里和阿姨一起定下的事】');
    (mt.agreements || []).forEach(a => lines.push('- ' + a));
    if ((mt.watch || []).length) {
      lines.push('（家长这周特别想留意的，只供你参考，不要在输出里原样复述）');
      (mt.watch || []).forEach(w => lines.push('- ' + w));
    }
    lines.push('请让今天的建议尽量贴着这些方向，但不要生硬地引用，也不要检查她做没做到。');
  }

  const goalLines = [];
  for (const [key] of GOAL_CHILDREN) {
    const g = currentGoal(key, dateKey);
    if (!g || !g.items.length) continue;
    goalLines.push(`${goalChildName(key)}（${g.title || g.period}）：`);
    g.items.forEach(it => goalLines.push('- ' + it.text + (it.how ? '（做法：' + it.how + '）' : '')));
  }
  if (goalLines.length) {
    lines.push('', '【这个阶段全家一起定的成长目标】');
    lines.push(...goalLines);
    lines.push('建议尽量往这几个方向靠，但不要生硬地喊目标，也不要拿目标去考核阿姨做到没有。');
  }


  const asked = recentAsks(dateKey, 3);
  if (asked.length) {
    lines.push('', '【最近三天已经问过她的问题，别重复】');
    asked.forEach(a => lines.push('- ' + a));
  }


  if (store.meta.familyFlag && store.meta.familyFlag.enabled) {
    lines.push('', '【重要】这段时间这个家里有一些事情要忙，大人压力比平时大。' +
      '你不知道也不需要知道是什么事，绝对不要猜测、不要问、不要在输出里提到家里的情况。' +
      '只要把建议给得更省力一些、更宽容一些，别给他们增加负担就好。');
  }

  return lines.join('\n');
}


function recentAsks(dateKey, days) {
  const out = [];
  for (let i = 1; i <= days; i++) {
    const k = shiftDay(dateKey, -i);
    const c = store.coach[k];
    if (c && c.ask) out.push(c.ask);
  }
  return out;
}
function shiftDay(dateKey, n) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate());
}

function mindTrends(dateKey, days) {
  const keys = [];
  for (let i = days - 1; i >= 0; i--) keys.push(shiftDay(dateKey, -i));
  const all = keys.flatMap(k => logsOfDay(k));
  const lines = [];
  const daysWithLog = keys.filter(k => logsOfDay(k).length > 0).length;

  const has = (l, field, ...vals) => {
    const v = (l.fields || {})[field];
    const arr = Array.isArray(v) ? v : (v == null ? [] : [v]);
    return vals.some(x => arr.includes(x));
  };
  const pct = (n, d) => (d ? Math.round(n * 100 / d) + '%' : '—');

  const meals = all.filter(l => l.type === 'meal' && (l.fields || {})['吃饭表现']);
  if (meals.length >= 3) {
    const self = meals.filter(l => has(l, '吃饭表现', '自己吃')).length;
    lines.push(`- 吃饭能自己来的比例：${pct(self, meals.length)}（${self}/${meals.length} 餐有记录）`);
  }

  const sleeps = all.filter(l => l.type === 'health' && ((l.fields || {})['睡觉'] || []).length);
  if (sleeps.length >= 2) {
    const bad = sleeps.filter(l => has(l, '睡觉', '夜里醒过', '入睡有点难', '早上醒太早')).length;
    lines.push(`- 睡得不太顺的天数：${bad}/${sleeps.length} 天有睡眠记录`);
  }

  const soma = all.filter(l => l.type === 'health' &&
    has(l, '身体情况', '肚子不舒服', '没胃口', '腿酸') &&
    !(l.fields || {})['体温']);
  if (soma.length) lines.push(`- 说不舒服但没量出体温的：${soma.length} 次`);

  const att = all.filter(l => has(l, '具体表现', '想念家人', '不要阿姨', '不想上学', '害怕', '委屈'));
  if (att.length) lines.push(`- 出现「想念家人/不想上学/委屈」这类词：${att.length} 次`);

  const shines = all.filter(l => l.type === 'shine')
    .flatMap(l => (l.fields || {})['今天棒在哪'] || []);
  if (shines.length) lines.push(`- 这几天被记下来的闪光点：${[...new Set(shines)].join('、')}`);

  const density = daysWithLog >= 5 ? '还行' : (daysWithLog >= 3 ? '偏低' : '很低');
  return { lines, daysWithLog, density };
}


function extractJson(text) {
  if (!text) throw new Error('返回为空');
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  else { const i = t.indexOf('{'), j = t.lastIndexOf('}'); if (i >= 0 && j > i) t = t.slice(i, j + 1); }
  try { return JSON.parse(t); }
  catch (e) { return JSON.parse(escapeRawControlCharsInStrings(t)); }
}

function escapeRawControlCharsInStrings(t) {
  let out = '', inStr = false, esc = false;
  for (const ch of t) {
    if (inStr) {
      if (esc) { out += ch; esc = false; continue; }
      if (ch === '\\') { out += ch; esc = true; continue; }
      if (ch === '"') { inStr = false; out += ch; continue; }
      const code = ch.charCodeAt(0);
      if (code < 0x20) {
        out += ch === '\n' ? '\\n' : ch === '\r' ? '\\r' : ch === '\t' ? '\\t' : '\\u' + code.toString(16).padStart(4, '0');
        continue;
      }
      out += ch;
    } else {
      if (ch === '"') inStr = true;
      out += ch;
    }
  }
  return out;
}

async function withAiFallback(providers, label, fn) {
  let lastErr = null;
  for (const p of providers) {
    try {
      const out = await fn(p);
      aiStatus[p.id] = { okTs: Date.now(), err: null };
      return out;
    } catch (e) {
      lastErr = e;
      aiStatus[p.id] = Object.assign({}, aiStatus[p.id], { err: e.message, errTs: Date.now() });
      console.error(`[AI] ${label}：${p.name} 失败，自动切换下一家 —— ${e.message}`);
    }
  }
  throw lastErr || new Error('没有配置可用的 AI 模型');
}


async function callOpenAICompat(p, body) {
  const r = await fetch(p.baseUrl.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + p.apiKey },
    body: JSON.stringify(Object.assign({ model: p.model }, body)),
  });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(p.name + ' ' + r.status + ' ' + t.slice(0, 200)); }
  const j = await r.json();
  const content = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;

  const text = typeof content === 'string' ? content
    : (Array.isArray(content) ? content.map(c => (typeof c === 'string' ? c : c.text || '')).join('') : '');
  if (!text) throw new Error(p.name + ' 无文本返回');
  return { text, model: j.model || p.model };
}


async function callAnthropicMsg(p, body) {
  const r = await fetch(p.baseUrl.replace(/\/$/, '') + '/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': p.apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify(Object.assign({ model: p.model }, body)),
  });
  if (!r.ok) { const t = await r.text().catch(() => ''); throw new Error(p.name + ' ' + r.status + ' ' + t.slice(0, 200)); }
  const j = await r.json();
  if (j.stop_reason === 'refusal') throw new Error(p.name + ' 内容被安全策略拦截');
  const textBlock = (j.content || []).find(b => b.type === 'text');
  if (!textBlock) throw new Error(p.name + ' 无文本返回');
  return { text: textBlock.text, model: j.model || p.model };
}


async function callCoach(p, userText) {
  if (p.kind === 'anthropic') {
    const { text, model } = await callAnthropicMsg(p, {
      max_tokens: 1200,
      system: COACH_SYSTEM,
      messages: [{ role: 'user', content: userText }],
      output_config: { format: { type: 'json_schema', schema: COACH_SCHEMA } },
    });
    return { parsed: extractJson(text), model };
  }
  const { text, model } = await callOpenAICompat(p, {
    max_tokens: 1200,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: COACH_SYSTEM + '\n只输出一个 json 对象，不要输出 json 以外的任何文字。字段：praise(字符串)、'
        + 'tips(字符串数组，2-3 条，每条以「身：」或「心：」开头)、reminder(字符串)、'
        + 'ask(字符串)、normalize(字符串，可以为空字符串)。' },
      { role: 'user', content: userText },
    ],
  });
  return { parsed: extractJson(text), model };
}

const RECEIPT_SYSTEM =
  '你是一个超市小票识别助手。用户会给你一张购物小票的照片。' +
  '你的任务是找出这张小票的「实付总金额」（通常标注为 合计/应付/实付/总计/TOTAL，取顾客实际付的那个数，' +
  '不要取商品单价、不要取找零、不要取优惠前的原价）。' +
  '金额单位是人民币元。如果照片模糊、不是小票、或找不到明确的总金额，把 total 填 0 并把 confident 设为 false。' +
  '不要编造，看不清就如实说看不清。';
const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    total: { type: 'number', description: '实付总金额，单位元。看不清或不是小票则填 0' },
    merchant: { type: 'string', description: '店名/超市名。看不出填空字符串' },
    date: { type: 'string', description: '小票上的日期，格式 YYYY-MM-DD。看不出填空字符串' },
    confident: { type: 'boolean', description: '是否有把握金额识别正确' },
  },
  required: ['total', 'merchant', 'date', 'confident'],
  additionalProperties: false,
};
const IMG_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };

async function readReceiptImage(mediaPath) {
  const name = basename(String(mediaPath || ''));
  if (!name) throw new Error('没有小票图片');
  const ext = extname(name).toLowerCase();
  const mime = IMG_MIME[ext];
  if (!mime) throw new Error('小票需要是图片(jpg/png)');
  const file = join(MEDIA_DIR, name);
  if (!existsSync(file)) throw new Error('找不到这张小票图片');
  const st = statSync(file);
  if (st.size > 5 * 1024 * 1024) throw new Error('图片太大，请重新拍一张');
  return { data: readFileSync(file).toString('base64'), mime };
}


async function callVisionReceipt(p, data, mime) {
  if (p.kind === 'anthropic') {
    const { text, model } = await callAnthropicMsg(p, {
      max_tokens: 512,
      system: RECEIPT_SYSTEM,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mime, data } },
          { type: 'text', text: '这张小票实付总共多少钱？' },
        ],
      }],
      output_config: { format: { type: 'json_schema', schema: RECEIPT_SCHEMA } },
    });
    return { parsed: extractJson(text), model };
  }

  const { text, model } = await callOpenAICompat(p, {
    max_tokens: 512,
    messages: [
      { role: 'system', content: RECEIPT_SYSTEM + '\n只输出一个 JSON 对象，字段：total(数字，实付总金额，单位元)、merchant(字符串,店名)、date(字符串,YYYY-MM-DD)、confident(布尔)。不要输出 JSON 以外的任何文字。' },
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } },
          { type: 'text', text: '这张小票实付总共多少钱？只回 JSON。' },
        ],
      },
    ],
  });
  return { parsed: extractJson(text), model };
}


async function ocrReceipt(mediaPath) {
  const provs = visionProviders();
  if (!provs.length) throw new Error('未开启小票识别');
  const { data, mime } = await readReceiptImage(mediaPath);
  let usedProvider = '';
  const { parsed, model } = await withAiFallback(provs, '小票识别', async p => {
    usedProvider = p.id;
    return callVisionReceipt(p, data, mime);
  });
  const cents = yuanToCents(parsed.total);
  const ok = Number.isFinite(cents) && cents > 0;


  const plausible = ok && cents >= 50 && cents <= 5000000;
  return {
    amountCents: ok ? cents : 0,
    merchant: String(parsed.merchant || '').slice(0, 40),
    date: String(parsed.date || '').slice(0, 20),
    confident: !!parsed.confident && plausible,
    provider: usedProvider,
    model,
  };
}

const SCHOOL_SYSTEM =
  '你是一个幼儿园反馈表识别助手。用户会给你一张《幼儿一日生活表现反馈表》的照片，' +
  '表格左边是「一日生活内容」，右边是若干个方框选项，老师会在其中一个方框上打勾或打叉做标记。' +
  '你的任务是逐行判断老师标记的是哪一个选项，原样输出该选项的文字。' +
  '注意：勾（√）、叉（×）、圈、涂黑都算作「选中」，一行只会有一个标记。' +
  '如果某一行看不清、或者没有任何标记，该字段输出空字符串，不要猜。' +
  '同时读出表头的日期（YYYY-MM-DD）、班级、幼儿姓名。' +
  '如果表格外或备注栏有老师手写的文字，原样抄进 teacherNote。' +
  '不要编造，看不清就留空。';
const SC_ENUM = (list) => ({ type: 'string', enum: list.concat(['']) });
const SCHOOL_SCHEMA = {
  type: 'object',
  properties: Object.assign({
    date: { type: 'string', description: '表头日期，格式 YYYY-MM-DD，看不出填空字符串' },
    className: { type: 'string', description: '班级，例如 N1A班。看不出填空字符串' },
    childName: { type: 'string', description: '幼儿姓名。看不出填空字符串' },
    teacherNote: { type: 'string', description: '老师手写的其他文字，没有就填空字符串' },
    confident: { type: 'boolean', description: '整张表是否看得清、有把握' },
  }, Object.fromEntries(SC_FIELDS.map(([k, label, opts]) => [k, Object.assign(SC_ENUM(opts), { description: label + '：老师勾选的那一项，看不清填空字符串' })]))),
  required: ['date', 'className', 'childName', 'teacherNote', 'confident'].concat(SC_FIELDS.map(f => f[0])),
  additionalProperties: false,
};
const SCHOOL_JSON_HINT = '\n只输出一个 JSON 对象，不要输出 JSON 以外的任何文字。字段：'
  + 'date(YYYY-MM-DD)、className、childName、teacherNote、confident(布尔)，以及'
  + SC_FIELDS.map(([k, label, opts]) => k + '(' + label + '，只能是 ' + opts.join('/') + ' 之一或空字符串)').join('、')
  + '。没有标记或看不清的字段一律填空字符串。';

async function callVisionSchool(p, data, mime) {
  if (p.kind === 'anthropic') {
    const { text, model } = await callAnthropicMsg(p, {
      max_tokens: 1200,
      system: SCHOOL_SYSTEM,
      messages: [{
        role: 'user',
        content: [
          { type: 'image', source: { type: 'base64', media_type: mime, data } },
          { type: 'text', text: '这张反馈表每一行老师勾的是哪一项？' },
        ],
      }],
      output_config: { format: { type: 'json_schema', schema: SCHOOL_SCHEMA } },
    });
    return { parsed: extractJson(text), model };
  }
  const { text, model } = await callOpenAICompat(p, {
    max_tokens: 1200,

    model: SCHOOL_VISION_MODEL,
    messages: [
      { role: 'system', content: SCHOOL_SYSTEM + SCHOOL_JSON_HINT },
      {
        role: 'user',
        content: [
          { type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } },
          { type: 'text', text: '这张反馈表每一行老师勾的是哪一项？只回 JSON。' },
        ],
      },
    ],
  });
  return { parsed: extractJson(text), model };
}


async function schoolbookVision(label, system, ask, mediaPath, schema, maxTokens) {
  const provs = visionProviders();
  if (!provs.length) throw new Error('未开启图片识别');
  const { data, mime } = await readReceiptImage(mediaPath);
  return withAiFallback(provs, label, async p => {
    if (p.kind === 'anthropic') {
      const { text, model } = await callAnthropicMsg(p, {
        max_tokens: maxTokens, system,
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: mime, data } }, { type: 'text', text: ask }] }],
        output_config: { format: { type: 'json_schema', schema } },
      });
      return { parsed: extractJson(text), model };
    }

    const { text, model } = await callOpenAICompat(p, {
      max_tokens: maxTokens, ...(/ocr/i.test(p.model || '') ? { model: SCHOOL_VISION_MODEL } : {}),
      messages: [
        { role: 'system', content: system + '\n只输出一个 JSON 对象，不要输出 JSON 以外的任何文字。结构：' + JSON.stringify(schema.properties) },
        { role: 'user', content: [{ type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } }, { type: 'text', text: ask + '只回 JSON。' }] },
      ],
    });
    return { parsed: extractJson(text), model };
  });
}

async function ocrSchoolSheet(mediaPath) {
  const provs = visionProviders();
  if (!provs.length) throw new Error('未开启反馈表识别');
  const { data, mime } = await readReceiptImage(mediaPath);
  let usedProvider = '';
  const { parsed, model } = await withAiFallback(provs, '幼儿园反馈表识别', async p => {
    usedProvider = p.id;
    return callVisionSchool(p, data, mime);
  });
  const pick = (v, list) => (list.includes(String(v || '').trim()) ? String(v).trim() : '');
  const out = {
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(parsed.date || '').trim()) ? String(parsed.date).trim() : '',
    className: String(parsed.className || '').slice(0, 20),
    childName: String(parsed.childName || '').slice(0, 20),
    teacherNote: String(parsed.teacherNote || '').slice(0, 800),
    provider: usedProvider,
    model,
  };
  for (const [k, , opts] of SC_FIELDS) out[k] = pick(parsed[k], opts);
  const got = SC_FIELDS.filter(([k]) => out[k]).length;
  out.filled = got;

  out.confident = !!parsed.confident && got >= 10;
  return out;
}


async function aiTextChat(system, messages) {
  const provs = textProviders();
  if (!provs.length) throw new Error('未配置 AI 模型');
  return withAiFallback(provs, '问答', async p => {
    if (p.kind === 'anthropic') {
      const { text, model } = await callAnthropicMsg(p, { max_tokens: 900, system, messages });
      return { text: String(text).trim(), model };
    }
    const { text, model } = await callOpenAICompat(p, {
      max_tokens: 900,
      messages: [{ role: 'system', content: system }, ...messages],
    });
    return { text: String(text).trim(), model };
  });
}


function recentBabyContext(days = 7) {
  const keys = allDayKeys().slice(0, days);
  const lines = [];
  for (const k of keys) {
    const s = store.summaries[k];
    const recs = store.records.filter(r => r.dateKey === k);
    const bits = [];
    if (s) {
      if (s.eat) bits.push('吃饭' + s.eat);
      if (s.sleep) bits.push('睡觉' + s.sleep);
      if (s.mood) bits.push('心情' + s.mood);
      if (s.out) bits.push(s.out === '有' ? '有出门' : s.out === '没有' ? '没出门' : s.out);
      if (s.highlight) bits.push('亮点:' + s.highlight);
    }
    if (recs.length) {
      const tags = Array.from(new Set(recs.flatMap(r => r.tags || []))).join('/');
      bits.push('记录' + recs.length + '条' + (tags ? '(' + tags + ')' : ''));
    }
    if (bits.length) lines.push(fmtDayCN(k) + '：' + bits.join('，'));
  }
  return lines.length ? '【最近宝宝的情况，供你参考】\n' + lines.join('\n') : '';
}

const ASK_SYSTEM =
  '你是一位温暖、专业的育儿顾问，用简体中文回答照护宝宝的家人（妈妈、奶奶、外婆、阿姨、爸爸等）提出的育儿问题。' +
  '回答要科学、具体、可操作，语气亲切像家人。' +
  '我可能会给你最近这个宝宝的记录，如果问题和这些情况相关，请结合起来回答（例如"结合大宝最近午睡偏短的情况…"），让建议更贴合；如果无关就正常回答。' +
  '重要：你不是医生，不做医疗诊断、不建议具体用药；遇到可能的健康问题（持续发烧、异常哭闹、疑似疾病、要不要吃药等），温和地建议尽快咨询儿科医生，不要制造焦虑。' +
  '回答简洁，通常 3-6 句；步骤性内容可分点列。只回答带娃/育儿相关的问题；与育儿无关的，礼貌说明你只帮忙解答带孩子的问题。';

async function coachDay(dateKey) {
  const provs = textProviders();
  if (!provs.length) return null;
  const sum = store.summaries[dateKey];
  const recs = store.records.filter(r => r.dateKey === dateKey);
  if (!sum && !recs.length && !logsOfDay(dateKey).length) return null;

  const userText = coachInputText(dateKey);
  const { parsed, model } = await withAiFallback(provs, '育儿建议', p => callCoach(p, userText));


  return scrubCoach({
    praise: String(parsed.praise || '').slice(0, 160),
    tips: (Array.isArray(parsed.tips) ? parsed.tips : []).slice(0, 3).map(t => String(t || '')).filter(Boolean),
    reminder: String(parsed.reminder || '').slice(0, 100),
    ask: String(parsed.ask || '').slice(0, 60),
    normalize: String(parsed.normalize || '').slice(0, 80),
    model,
    ts: Date.now(),
  });
}

const BANNED_WORDS = [
  '自闭', '孤独症', '多动症', 'ADHD', '焦虑症', '抑郁', '依恋障碍', '创伤',
  '感统失调', '发育迟缓', '语言障碍', '自闭症',
];
const BLAME_PATTERNS = [
  /你(应该|没有|要多|需要多)/, /是不是没/, /为什么没/, /怎么没/, /不够(耐心|细心|上心)/,
];
function scrubCoach(c) {
  const bad = t => {
    const s = String(t || '');
    if (BANNED_WORDS.some(w => s.includes(w))) return true;
    if (BLAME_PATTERNS.some(re => re.test(s))) return true;
    return false;
  };
  const out = Object.assign({}, c);
  if (bad(out.praise)) out.praise = '今天的记录很清楚，辛苦了。';
  out.tips = (out.tips || []).filter(t => !bad(t));
  if (bad(out.reminder)) out.reminder = '';
  if (bad(out.ask)) out.ask = '';
  if (bad(out.normalize)) out.normalize = '';
  return out;
}


function removeSub(endpoint) {
  const n = store.push.subs.length;
  store.push.subs = store.push.subs.filter(s => s.endpoint !== endpoint);
  if (store.push.subs.length !== n) persist();
}

function localParts(tzOffsetMin) {
  const d = new Date(Date.now() - (Number(tzOffsetMin) || 0) * 60000);
  const hm = pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes());
  const dateKey = d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  return { hm, dateKey };
}
async function runReminderTick() {
  if (!store.push.subs.length) return;
  let changed = false;
  for (const sub of store.push.subs.slice()) {
    if (sub.enabled === false) continue;
    const { hm, dateKey } = localParts(sub.tzOffset);
    if (hm < (sub.remindTime || '22:00')) continue;
    if (sub.lastSentDate === dateKey) continue;
    sub.lastSentDate = dateKey; changed = true;
    const due=careRoutines(cnParts().dateKey).filter(t=>t.due && (sub.careScope==='all' || sub.careScope===t.role));
    const careDone=sub.careScope && sub.careScope!=='all' && store.dailyCare.some(r=>r.role===sub.careScope && r.dateKey===cnParts().dateKey && r.status==='submitted');
    if (!due.length && (store.summaries[dateKey] || careDone)) continue;
    try {
      const payload = JSON.stringify({ title: '宝宝日记', body: due.length ? due.map(t=>t.title).join('、')+'该清洗了，洗完点一下即可重新计时。' : '今天还没提交哦～点选宝宝情况和完成的家务吧 👶', url: '/', tag:due.length?'care-cleaning':'daily-reminder' });
      const st = await sendPush(sub, payload, VAPID, VAPID_SUBJECT);
      if (st === 404 || st === 410) removeSub(sub.endpoint);
    } catch (e) { console.error('push send failed:', e.message); }
  }
  if (changed) persist();
}

async function runEventReminderTick() {
  if (!store.push.subs.length || !store.events.length) return;
  const now = cnParts();
  let changed = false;
  for (const e of eventsOfDay(now.dateKey)) {
    const remind = Number(e.remindMin);
    if (!Number.isFinite(remind) || remind <= 0) continue;
    const start = hmToMin(e.startTime);
    if (!Number.isFinite(start)) continue;
    const fireAt = start - remind;

    if (now.minutes < fireAt || now.minutes > fireAt + 5) continue;
    const key = e.id + '@' + now.dateKey;
    if (store.eventSent[key]) continue;
    store.eventSent[key] = Date.now(); changed = true;
    const when = remind >= 60 ? Math.round(remind / 60) + ' 小时后' : remind + ' 分钟后';
    const payload = JSON.stringify({
      title: `${when}：${e.title}`,
      body: `${e.baby} · ${e.startTime}${e.endTime ? '-' + e.endTime : ''}` + (e.place ? ` · ${e.place}` : '')
        + (e.note ? `\n${e.note}` : ''),
      url: '/',
      tag: 'ev-' + key,
    });
    for (const sub of store.push.subs.slice()) {
      if (sub.enabled === false) continue;
      try {
        const st = await sendPush(sub, payload, VAPID, VAPID_SUBJECT);
        if (st === 404 || st === 410) removeSub(sub.endpoint);
      } catch (err) { console.error('event push failed:', err.message); }
    }
  }

  const cutoff = Date.now() - 3 * 86400000;
  for (const [k, v] of Object.entries(store.eventSent)) {
    if (Number(v) < cutoff) { delete store.eventSent[k]; changed = true; }
  }
  if (changed) persist();
}

setInterval(() => { runReminderTick().catch(() => {}); }, 60 * 1000);
setInterval(() => { runEventReminderTick().catch(() => {}); }, 60 * 1000);
const payroll = createPayroll({
  store, persist, persistNow, nextSeq, cnParts, readJson, json, hasGate, hasAdminGate, whoAmI,
  careRoleOf: staffCareRole,
  routines: () => CARE_ROUTINES,
  leaveDates: (month, staffId) => (leaveUsage(month).find(r => r.staffId === staffId) || { dates: [] }).dates,
  push: pushWhere,
  aiEnabled: () => textProviders().length > 0,
  aiJson: payrollAiJson,
});
setInterval(() => { payroll.tick().catch(e => console.error('payroll tick failed:', e.message)); }, 60 * 1000);
const schoolbook = createSchoolbook({
  store, persist, cnParts, readJson, json, hasGate, hasReadToken, isViewer, nextSeq,
  whoName: req => { const me = whoAmI(req); return me ? (me.alias || me.name) : '家长'; },
  visionEnabled: () => visionProviders().length > 0,
  vision: schoolbookVision,
});


setInterval(() => { backupNow(); }, 3600 * 1000);


async function notifyLowBalance(summary) {
  const today = cnParts().dateKey;
  const wid = summary.walletId || SHARED_WALLET;

  if (store.wallet.lastLowNotifyDate[wid] === today) return;
  store.wallet.lastLowNotifyDate[wid] = today;
  persist();
  if (!store.push.subs.length) return;
  const who = summary.walletName && summary.walletName !== '公用' ? summary.walletName + '的' : '';
  const payload = JSON.stringify({
    title: who + '备用金快用完了',
    body: `目前还剩 ${summary.balance}（低于 ${summary.threshold}），记得充值 💰`,
    url: '/admin',
  });
  for (const sub of store.push.subs.slice()) {
    if (sub.enabled === false) continue;
    try {
      const st = await sendPush(sub, payload, VAPID, VAPID_SUBJECT);
      if (st === 404 || st === 410) removeSub(sub.endpoint);
    } catch (e) { console.error('low-balance push failed:', e.message); }
  }
}

const parentHealth = createParentHealth({
  directory: __dirname,
  loggedIn: hasGate,
  authorized: hasAdminGate,
  providers: type => type === 'vision' ? visionProviders() : textProviders(),
  invoke: healthInvoke,
});
async function healthInvoke(p, system, messages) {
    const anthropic = p.kind === 'anthropic';
    const response = await fetch(p.baseUrl.replace(/\/$/, '') + (anthropic ? '/v1/messages' : '/chat/completions'), {
      method: 'POST', signal: AbortSignal.timeout(90000),
      headers: anthropic ? { 'content-type': 'application/json', 'x-api-key': p.apiKey, 'anthropic-version': '2023-06-01' } : { 'content-type': 'application/json', authorization: 'Bearer ' + p.apiKey },
      body: JSON.stringify(anthropic ? { model: p.model, max_tokens: 3000, system, messages } : { model: p.model, max_tokens: 3000, messages: [{ role: 'system', content: system }, ...messages] }),
    });
    if (!response.ok) throw new Error('Health AI unavailable');
    const data = await response.json();
    const text = anthropic ? (data.content || []).filter(x => x.type === 'text').map(x => x.text).join('\n') : data.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new Error('Health AI empty response');
    return { text, model: data.model || p.model };
}


const elder = createElder({
  health: parentHealth.api, sign, verify, parseCookies, invoke: healthInvoke, textProviders,

  visionProviders: () => visionProviders().map(x => /ocr/i.test(x.model || '') ? { ...x, model: SCHOOL_VISION_MODEL } : x),
  baby: {
    days(before, n) {
      return allDayKeys().filter(k => !before || k < before).slice(0, n).map(dk => {
        const sum = store.summaries[dk], c = store.coach[dk];
        return {
          dateKey: dk,
          records: listRecords({ dateKey: dk }).filter(r => r.media).map(r => ({ kind: r.kind, media: r.media, thumb: r.thumb, time: r.time, place: r.place, note: r.note, tags: r.tags, uploader: r.uploader })),
          summary: sum ? { prose: sum.prose || '', eat: sum.eat || '', sleep: sum.sleep || '', mood: sum.mood || '', out: sum.out || '' } : null,
          coach: c ? { praise: c.praise || '', tips: Array.isArray(c.tips) ? c.tips : [], reminder: c.reminder || '' } : null,
        };
      });
    },
    goals() { const dk = cnParts().dateKey; return { big: currentGoal('big', dk), small: currentGoal('small', dk) }; },
  },
});

const server = http.createServer(async (req, res) => {


  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain' });
    return res.end('bad request');
  }
  const p = url.pathname;
  const q = url.searchParams;
  const method = req.method;

  try {
    if (ELDER_MOBILE === '1' && await elder(req, res, url)) return;
    if (await parentHealth(req, res, url)) return;

    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS'
        && isViewer(req) && p !== '/api/login' && p !== '/api/logout') {
      return json(res, 403, { error: '这是只读账号，只能看，不能修改' });
    }

    if (await handleDailyCare(req,res,p,q,method)) return;
    if (await payroll.handle(req,res,p,q,method)) return;
    if (await schoolbook.handle(req,res,p,q,method)) return;


    if (p === '/api/health' && method === 'GET') {
      return json(res, 200, {
        ok: true,
        records: store.records.length,
        days: allDayKeys().length,
        seq: store.meta.seq,
        gate: ACCESS_PASSWORD ? 'password' : 'open(dev)',
        readToken: READ_TOKEN ? 'enabled' : 'disabled',
        ai: textProviders().length ? 'enabled' : 'disabled',
        aiProvider: (textProviders()[0] || {}).id || null,
        maxMediaMB: Number(MAX_MEDIA_MB),
        receiptOcr: visionProviders().length ? 'enabled' : 'disabled',
        receiptProvider: (visionProviders()[0] || {}).id || null,
        receiptModel: (visionProviders()[0] || {}).model || null,
        wallet: walletSummary(),
        wallets: walletList(),
      });
    }

    if (p === '/api/login' && method === 'POST') {
      const b = await readJson(req);
      const pw = String(b.password || '');
      const setCookie = v => res.setHeader('Set-Cookie',
        `acc=${encodeURIComponent(sign(v))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`);
      const staffWithCode = store.staff.filter(s => s.active !== false && s.loginCode);


      if (!ACCESS_PASSWORD && !VIEWER_PASSWORD && !staffWithCode.length) return json(res, 200, { ok: true, note: '未设密码，开发模式' });

      let hit = null;
      for (const s of staffWithCode) if (safeEqual(pw, s.loginCode)) hit = s;
      if (hit) { setCookie('s:' + hit.id); return json(res, 200, { ok: true, who: hit.alias || hit.name, staffId: hit.id }); }
      if (ACCESS_PASSWORD && safeEqual(pw, ACCESS_PASSWORD)) { setCookie('ok'); return json(res, 200, { ok: true, who: null }); }

      if (VIEWER_PASSWORD && safeEqual(pw, VIEWER_PASSWORD)) { setCookie('v'); return json(res, 200, { ok: true, who: null, viewer: true }); }
      return json(res, 401, { error: '密码错误' });
    }
    if (p === '/api/logout' && method === 'POST') {
      res.setHeader('Set-Cookie', 'acc=; Path=/; Max-Age=0');
      return json(res, 200, { ok: true });
    }

    if (p === '/api/session' && method === 'GET') {
      const me = whoAmI(req);
      return json(res, 200, {
        needPassword: !!ACCESS_PASSWORD || !!VIEWER_PASSWORD || store.staff.some(s => s.loginCode),
        authed: hasGate(req),

        viewer: isViewer(req),

        me: me ? { id: me.id, name: me.alias || me.name, role: me.role } : null,
      });
    }


    if (p.startsWith('/s/') && method === 'GET') {
      const NOINDEX = { 'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer' };
      const seg = p.slice(3).split('/').map(x => decodeURIComponent(x));
      const sh = findShare(seg[0]);
      if (!sh) return send(res, 404, shareGoneHtml(), { 'Content-Type': 'text/html; charset=utf-8', ...NOINDEX });

      if (seg.length === 1) {
        sh.views = (sh.views || 0) + 1; sh.lastView = Date.now(); persist();
        const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
          || (req.socket.encrypted ? 'https' : 'http');
        const origin = proto + '://' + (req.headers['x-forwarded-host'] || req.headers.host || '');
        return send(res, 200, sharePageHtml(seg[0], sh, origin), {
          'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...NOINDEX });
      }


      if (seg[1] === 'cover') {
        const r = coverRecord(sh.dateKey);
        const m = r && /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(String(r.thumb || ''));
        if (!m) return json(res, 404, { error: 'not found' });
        return send(res, 200, Buffer.from(m[2], 'base64'),
          { 'Content-Type': m[1], 'Cache-Control': 'public, max-age=86400', ...NOINDEX });
      }

      if (seg[1] === 't' && seg[2]) {
        const r = store.records.find(x => x.id === seg[2] && x.dateKey === sh.dateKey);
        const m = r && /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(String(r.thumb || ''));
        if (!m) return json(res, 404, { error: 'not found' });
        return send(res, 200, Buffer.from(m[2], 'base64'),
          { 'Content-Type': m[1], 'Cache-Control': 'private, max-age=86400', ...NOINDEX });
      }


      if (seg[1] === 'm' && seg[2]) {
        const name = basename(seg[2]);
        const ok = store.records.some(x => x.dateKey === sh.dateKey && basename(x.media || '') === name);
        if (!ok) return json(res, 404, { error: 'not found' });
        res.setHeader('X-Robots-Tag', NOINDEX['X-Robots-Tag']);
        return serveFile(res, join(MEDIA_DIR, name));
      }
      return json(res, 404, { error: 'not found' });
    }


    if (p === '/api/feed' && method === 'GET') {
      if (!hasReadToken(req, q) && !hasGate(req)) return json(res, 401, { error: 'unauthorized' });
      const since = Number(q.get('since') || 0);
      const recs = listRecords({ since });
      return json(res, 200, {
        careRoutineEvents: store.careRoutineEvents.filter(e=>e.seq>since && (!whoAmI(req)||e.staffId===whoAmI(req).id)),
        dailyCare: store.dailyCare.filter(r => r.seq > since && (!whoAmI(req) || r.staffId === whoAmI(req).id)).map(({history,...r}) => r),
        carePhotos: store.carePhotos.filter(p => !whoAmI(req) || p.staffId === whoAmI(req).id),
        ...(canReviewCare(req) ? { careReviews: store.careReviews } : {}),
        generatedAt: new Date().toISOString(),
        cursor: store.meta.seq,
        since,
        count: recs.length,
        records: recs,
        logs: store.logs.filter(l => l.seq > since).sort((a, b) => a.seq - b.seq),

        wallet: {
          ...walletSummary(),
          wallets: walletList(),
          entries: walletEntries().filter(e => e.seq > since).sort((a, b) => a.seq - b.seq),
        },
        events: isViewer(req) ? babyOnly(store.events) : store.events,
        todaySchedule: eventsOfDay(cnParts().dateKey),
        summaries: store.summaries,
        coaching: store.coach,
        qa: store.qa.slice(0, 100),

        meetings: isViewer(req) ? []
          : hasAdminGate(req) ? store.meetings
          : store.meetings.map(meetingForAunt),
        careGuide: store.careGuide,
        goals: store.goals,


        ...(hasAdminGate(req) ? { staff: store.staff, reviews: store.reviews, payroll: store.payroll } : {}),
        school: store.school,

        ...(hasAdminGate(req) ? { nightlog: store.nightlog } : {}),
      });
    }


    if (p === '/api/export.md' && method === 'GET') {
      if (!hasReadToken(req, q) && !hasGate(req)) return json(res, 401, { error: 'unauthorized' });
      if (isViewer(req)) return json(res, 403, { error: 'viewer-locked' });
      return send(res, 200, exportMarkdown(), {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="baobao-diary-${new Date().toISOString().slice(0,10)}.md"`,
      });
    }
    if (p === '/api/export.json' && method === 'GET') {
      if (!hasReadToken(req, q) && !hasGate(req)) return json(res, 401, { error: 'unauthorized' });
      if (isViewer(req)) return json(res, 403, { error: 'viewer-locked' });
      return send(res, 200, JSON.stringify({ records: store.records, summaries: store.summaries, careRoutineEvents: store.careRoutineEvents.filter(e=>!whoAmI(req)||e.staffId===whoAmI(req).id), dailyCare: store.dailyCare.filter(r => !whoAmI(req) || r.staffId === whoAmI(req).id), carePhotos: store.carePhotos.filter(p => !whoAmI(req) || p.staffId === whoAmI(req).id), ...(whoAmI(req) ? {} : { careReviews: store.careReviews }) }, null, 2), {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="baobao-diary-${new Date().toISOString().slice(0,10)}.json"`,
      });
    }


    const authed = hasGate(req);


    if (p === '/api/monthly-films' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const films = listMonthlyFilms().filter(f => f.status === 'published').map(monthlyPublicFilm);
      return json(res, 200, { films });
    }
    const monthlyRoute = /^\/api\/monthly-films\/(\d{4}-\d{2})\/(video|poster)$/.exec(p);
    if (monthlyRoute) {
      const month = monthlyRoute[1], action = monthlyRoute[2];
      const film = readMonthlyFilm(month);
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!film || film.status !== 'published') return json(res, 404, { error: '这个月还没有故事' });
      if (action === 'video' && (method === 'GET' || method === 'HEAD')) {
        return serveMonthlyVideo(req, res, monthlyVideoPath(month));
      }
      if (action === 'poster' && (method === 'GET' || method === 'HEAD')) {
        const poster = monthlyPosterPath(month);
        if (!existsSync(poster)) return json(res, 404, { error: '封面不存在' });
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': statSync(poster).size,
          'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Resource-Policy': 'same-origin' });
        if (method === 'HEAD') return res.end();
        return createReadStream(poster).pipe(res);
      }
      return json(res, 404, { error: 'not found' });
    }

    if (p === '/api/media' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const rawExt = String(req.headers['x-ext'] || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
      const id = Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex');
      const fname = `${id}.${rawExt}`;
      const dest = join(MEDIA_DIR, fname);
      let bytes;
      try { bytes = await streamToFile(req, dest, MAX_MEDIA); }
      catch (e) {
        try { unlinkSync(dest); } catch {}
        if (e.message === 'too-large') return json(res, 413, { error: `文件超过 ${MAX_MEDIA_MB}MB 上限` });
        return json(res, 500, { error: '保存失败: ' + e.message });
      }
      if (!bytes) { try { unlinkSync(dest); } catch {} return json(res, 400, { error: '空文件' }); }
      return json(res, 200, { mediaId: id, file: fname, url: `/media/${fname}`, bytes });
    }


    if (p.startsWith('/media/') && method === 'GET') {
      if (!authed && !hasReadToken(req, q) && !(ELDER_MOBILE === '1' && elder.cookieSession(req))) return json(res, 401, { error: 'locked' });
      const name = basename(p);
      return serveFile(res, join(MEDIA_DIR, name), { download: q.get('dl') ? name : null });
    }

    if (p === '/api/records' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      const ts = Number(b.ts) || Date.now();

      if (b.clientId) {
        const exist = store.records.find(r => r.clientId === b.clientId);
        if (exist) return json(res, 200, exist);
      }


      const cn = cnParts(ts);
      const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(b.dateKey || '') ? b.dateKey : cn.dateKey;
      const rec = {
        id: 'R-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        seq: nextSeq(),
        clientId: b.clientId || null,
        createdAt: new Date().toISOString(),
        ts,
        dateKey,
        kind: b.kind === 'video' ? 'video' : 'photo',
        media: b.media || null,
        thumb: typeof b.thumb === 'string' && b.thumb.startsWith('data:') ? b.thumb : null,
        time: b.time || cn.hm,
        timeSrc: b.timeSrc || 'file',
        place: b.place || null,
        lat: typeof b.lat === 'number' ? b.lat : null,
        lng: typeof b.lng === 'number' ? b.lng : null,
        tags: Array.isArray(b.tags) ? b.tags.slice(0, 8).map(String) : [],
        note: (b.note || '').toString().slice(0, 300),
        ...stampWho(req, b.uploader || '阿姨'),
      };
      store.records.unshift(rec);
      persist();
      return json(res, 200, rec);
    }

    if (p === '/api/logs' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      if (!LOG_TYPES.includes(b.type)) return json(res, 400, { error: '未知的记录类型' });

      if (b.clientId) {
        const exist = store.logs.find(l => l.clientId === b.clientId);
        if (exist) return json(res, 200, exist);
      }
      const ts = Number(b.ts) || Date.now();
      const cn = cnParts(ts);
      const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(b.dateKey || '') ? b.dateKey : cn.dateKey;
      const log = {
        id: 'L-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        seq: nextSeq(),
        clientId: b.clientId || null,
        createdAt: new Date().toISOString(),
        ts,
        dateKey,
        time: b.time || cn.hm,
        type: b.type,
        baby: (b.baby || '两个宝').toString().slice(0, 10),
        fields: sanitizeFields(b.fields),
        note: (b.note || '').toString().slice(0, 300),

        ...stampWho(req, b.uploader || '阿姨'),
      };
      store.logs.unshift(log);
      if (store.logs.length > 20000) store.logs.length = 20000;

      const summary = rebuildSummary(dateKey);
      persist();
      return json(res, 200, { ...log, summary });
    }

    if (p === '/api/events' && method === 'GET') {
      if (!authed && !hasReadToken(req, q)) return json(res, 401, { error: 'locked' });
      const isStaff = !!whoAmI(req);
      const vw = isViewer(req);
      const shown = list => viewEvents(vw ? babyOnly(list) : list, isStaff);
      const day = q.get('day');
      if (day) return json(res, 200, { date: day, weekday: WEEK_CN[weekdayOf(day)], events: shown(eventsOfDay(day)) });
      const from = q.get('from'), to = q.get('to');
      if (from && to) {
        const days = [];
        let cur = from, guard = 0;
        while (cur <= to && guard++ < 400) {
          days.push({ date: cur, weekday: WEEK_CN[weekdayOf(cur)], events: shown(eventsOfDay(cur)) });
          const [y, m, d] = cur.split('-').map(Number);
          const nx = new Date(Date.UTC(y, m - 1, d + 1));
          cur = nx.getUTCFullYear() + '-' + pad(nx.getUTCMonth() + 1) + '-' + pad(nx.getUTCDate());
        }
        return json(res, 200, { days });
      }
      return json(res, 200, {
        events: shown(store.events),
        categories: EVENT_CATEGORIES,
        today: cnParts().dateKey,
        staff: store.staff.filter(s => s.active !== false).map(s => ({ id: s.id, name: s.alias || s.name })),
        canTrip: !isStaff,
        leaveQuota: LEAVE_QUOTA,
      });
    }

    if (p === '/api/events' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      const e = sanitizeEvent(b, null);
      if (!e.title) return json(res, 400, { error: '请填一下安排的名字' });
      if (!e.date && !e.weekdays.length) return json(res, 400, { error: '请选日期，或者选每周重复的星期' });
      const badEnd = badTimeRange(e);
      if (badEnd) return json(res, 400, { error: badEnd });
      const gate = checkAllDay(req, e, null, b);
      if (gate) return json(res, gate.status, { error: gate.error });
      const ev = Object.assign({
        id: 'E-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        seq: nextSeq(),
        createdAt: new Date().toISOString(),
        by: (b.by || '家人').toString().slice(0, 20),
        updatedBy: null, updatedAt: null,
      }, e);
      store.events.unshift(ev);
      persist();
      return json(res, 200, { event: ev });
    }

    if (p.startsWith('/api/events/') && (method === 'POST' || method === 'DELETE')) {
      if (!authed) return json(res, 401, { error: 'locked' });
      const rest = decodeURIComponent(p.slice('/api/events/'.length));
      const [id, action] = rest.split('/');
      const idx = store.events.findIndex(e => e.id === id);
      if (idx < 0) return json(res, 404, { error: '没找到这条安排' });

      const synced = store.events[idx].source === 'schoolbook';
      if (method === 'DELETE') {
        if (synced) return json(res, 409, { error: '这节课来自学校档案：只停这一次点「这次停课」，以后都不上了请到学校档案里改结课日期或删掉' });
        store.events.splice(idx, 1);
        persist();
        return json(res, 200, { ok: true });
      }
      const b = await readJson(req);
      if (action === 'skip') {
        const d = b.date;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d || '')) return json(res, 400, { error: '日期不对' });
        const sk = new Set(store.events[idx].skipDates || []);
        if (b.undo) sk.delete(d); else sk.add(d);
        store.events[idx].skipDates = [...sk];
        store.events[idx].updatedBy = (b.by || '家人').toString().slice(0, 20);
        store.events[idx].updatedAt = new Date().toISOString();
        persist();
        return json(res, 200, { event: store.events[idx] });
      }

      if (synced) {
        const cur = store.events[idx], keep = sanitizeEvent(b, cur);
        const patch = { remindMin: keep.remindMin, place: keep.place, note: keep.note, active: keep.active };
        if (!cur.startTime && keep.startTime) Object.assign(patch, { startTime: keep.startTime, endTime: keep.endTime });
        store.events[idx] = { ...cur, ...patch, seq: nextSeq(), updatedBy: (b.by || '家人').toString().slice(0, 20), updatedAt: new Date().toISOString() };
        persist();
        return json(res, 200, { event: store.events[idx], note: '课名和时间请到学校档案里改' });
      }
      const merged = sanitizeEvent(b, store.events[idx]);
      if (!merged.title) return json(res, 400, { error: '请填一下安排的名字' });
      const badEnd2 = badTimeRange(merged);
      if (badEnd2) return json(res, 400, { error: badEnd2 });
      const gate2 = checkAllDay(req, merged, id, b);
      if (gate2) return json(res, gate2.status, { error: gate2.error });
      store.events[idx] = Object.assign({}, store.events[idx], merged, {
        seq: nextSeq(),
        updatedBy: (b.by || '家人').toString().slice(0, 20),
        updatedAt: new Date().toISOString(),
      });
      persist();
      return json(res, 200, { event: store.events[idx] });
    }


    if (p === '/api/schedule' && method === 'GET') {
      if (!authed && !hasReadToken(req, q)) return json(res, 401, { error: 'locked' });
      if (isViewer(req)) return json(res, 403, { error: 'viewer-locked' });
      const month = /^\d{4}-\d{2}$/.test(q.get('month') || '') ? q.get('month') : cnParts().dateKey.slice(0, 7);
      return json(res, 200, {
        month,
        quota: leaveUsage(month, null),
        conflicts: scheduleConflicts(month),
        today: cnParts().dateKey,
      });
    }

    if (p === '/api/meetings' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });


      if (isViewer(req)) return json(res, 200, { meetings: [], current: null, full: false });
      const full = hasAdminGate(req);
      const list = store.meetings.slice().sort((a, b) => b.date.localeCompare(a.date));
      return json(res, 200, {
        meetings: full ? list : list.map(meetingForAunt),
        current: full ? currentMeeting(cnParts().dateKey) : meetingForAunt(currentMeeting(cnParts().dateKey)),
        full,
      });
    }

    if (p === '/api/meetings' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });
      const b = await readJson(req);
      const m = sanitizeMeeting(b, null);
      if (!m.text && !m.agreements.length) return json(res, 400, { error: '纪要正文和约定至少填一个' });
      const idx = store.meetings.findIndex(x => x.weekKey === m.weekKey);
      const rec = Object.assign({
        id: idx >= 0 ? store.meetings[idx].id : 'M-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        createdAt: idx >= 0 ? store.meetings[idx].createdAt : new Date().toISOString(),
        ts: Date.now(),
      }, m, { seq: nextSeq() });
      if (idx >= 0) store.meetings[idx] = rec; else store.meetings.unshift(rec);
      delete store.coach[cnParts().dateKey];
      persist();
      return json(res, 200, { meeting: rec });
    }
    if (p.startsWith('/api/meetings/') && method === 'DELETE') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });
      const id = decodeURIComponent(p.slice('/api/meetings/'.length));
      const n = store.meetings.length;
      store.meetings = store.meetings.filter(m => m.id !== id);
      if (store.meetings.length === n) return json(res, 404, { error: '没找到这次会议' });
      persist();
      return json(res, 200, { ok: true });
    }


    if (p === '/api/goals' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const dateKey = cnParts().dateKey;
      return json(res, 200, {
        goals: store.goals.slice().sort((a, b) =>
          String(b.startDate || b.period).localeCompare(String(a.startDate || a.period))),
        current: { big: currentGoal('big', dateKey), small: currentGoal('small', dateKey) },
      });
    }

    if (p === '/api/goals' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });
      const b = await readJson(req);
      const g = sanitizeGoal(b, b.id ? store.goals.find(x => x.id === b.id) : null);
      if (!g.items.length) return json(res, 400, { error: '至少写一条目标' });
      const idx = b.id ? store.goals.findIndex(x => x.id === b.id)
        : store.goals.findIndex(x => x.child === g.child && x.period === g.period);
      const rec = Object.assign({
        id: idx >= 0 ? store.goals[idx].id : 'G-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        createdAt: idx >= 0 ? store.goals[idx].createdAt : new Date().toISOString(),
        ts: Date.now(),
      }, g, { seq: nextSeq() });
      if (idx >= 0) store.goals[idx] = rec; else store.goals.unshift(rec);
      delete store.coach[cnParts().dateKey];
      persist();
      return json(res, 200, { goal: rec });
    }
    if (p.startsWith('/api/goals/') && method === 'DELETE') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });
      const id = decodeURIComponent(p.slice('/api/goals/'.length));
      const n = store.goals.length;
      store.goals = store.goals.filter(g => g.id !== id);
      if (store.goals.length === n) return json(res, 404, { error: '没找到这份目标' });
      persist();
      return json(res, 200, { ok: true });
    }

    if (p === '/api/staff' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });

      return json(res, 200, { staff: store.staff.map(s => ({ ...staffPublic(s), careRole: staffCareRole(s) || '' })), duties: { careB: '饮食', careA: '清洁整理' } });
    }
    if (p === '/api/staff' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });
      const b = await readJson(req);
      const old = b.id ? store.staff.find(x => x.id === b.id) : null;
      const s = sanitizeStaff(b, old);
      if (!s.name) return json(res, 400, { error: '得先填名字' });
      if (old) Object.assign(old, s);
      else store.staff.push({ id: 'S-' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), ...s });
      persist();
      return json(res, 200, { staff: store.staff.map(staffPublic) });
    }
    if (p.startsWith('/api/staff/') && method === 'DELETE') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });
      const id = decodeURIComponent(p.slice('/api/staff/'.length));
      const n = store.staff.length;
      store.staff = store.staff.filter(s => s.id !== id);
      if (store.staff.length === n) return json(res, 404, { error: '没找到这个人' });
      persist();
      return json(res, 200, { staff: store.staff.map(staffPublic) });
    }

    if (p === '/api/family-flag' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });
      const b = await readJson(req);
      store.meta.familyFlag = {
        enabled: !!b.enabled,
        since: !!b.enabled ? (store.meta.familyFlag.since || cnParts().dateKey) : '',
        updatedAt: Date.now(),
      };
      persist();
      return json(res, 200, { familyFlag: store.meta.familyFlag });
    }

    if (p === '/api/care-guide' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });
      return json(res, 200, { items: store.careGuide });
    }
    if (p === '/api/care-guide' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      const item = Object.assign({ id: 'CG-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex') }, sanitizeCareItem(b, null));
      if (!item.title && !item.text) return json(res, 400, { error: '标题和内容至少填一个' });
      store.careGuide.push(item);
      persist();
      return json(res, 200, { item });
    }
    if (p.startsWith('/api/care-guide/') && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const id = decodeURIComponent(p.slice('/api/care-guide/'.length));
      const idx = store.careGuide.findIndex(x => x.id === id);
      if (idx < 0) return json(res, 404, { error: '没找到这一条' });
      const b = await readJson(req);
      store.careGuide[idx] = Object.assign({ id }, sanitizeCareItem(b, store.careGuide[idx]));
      persist();
      return json(res, 200, { item: store.careGuide[idx] });
    }
    if (p.startsWith('/api/care-guide/') && method === 'DELETE') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const id = decodeURIComponent(p.slice('/api/care-guide/'.length));
      const n = store.careGuide.length;
      store.careGuide = store.careGuide.filter(x => x.id !== id);
      if (store.careGuide.length === n) return json(res, 404, { error: '没找到这一条' });
      persist();
      return json(res, 200, { ok: true });
    }

    if (p === '/api/care-guide/reorder' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      const order = Array.isArray(b.ids) ? b.ids : [];
      const map = new Map(store.careGuide.map(x => [x.id, x]));
      const next = order.map(id => map.get(id)).filter(Boolean);
      for (const x of store.careGuide) if (!order.includes(x.id)) next.push(x);
      if (next.length === store.careGuide.length) { store.careGuide = next; persist(); }
      return json(res, 200, { items: store.careGuide });
    }

    if (p === '/api/nightlog' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (isViewer(req)) return json(res, 403, { error: 'viewer-locked' });
      const days = Math.min(400, Math.max(1, Number(q.get("days")) || 30));
      const items = Object.values(store.nightlog).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, days);
      return json(res, 200, { items, options: { sleepSigns: NL_SLEEP, bedMood: NL_BEDMOOD, triggers: NL_TRIGGER, mealShout: NL_SHOUT, outdoorActivity: NL_ACTIVITY, school: NL_SCHOOL, schoolCry: NL_SCHOOLCRY } });
    }
    if (p === '/api/nightlog' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? b.date : cnParts().dateKey;
      const item = sanitizeNightlog(b, store.nightlog[date] || null);
      item.date = date;
      store.nightlog[date] = item;
      trimNightlog();
      persist();
      return json(res, 200, { item });
    }
    if (p.startsWith('/api/nightlog/') && method === 'DELETE') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const date = decodeURIComponent(p.slice('/api/nightlog/'.length));
      if (!store.nightlog[date]) return json(res, 404, { error: '这一天还没记过' });
      delete store.nightlog[date];
      persist();
      return json(res, 200, { ok: true });
    }

    if (p === '/api/school' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const days = Math.min(400, Math.max(1, Number(q.get('days')) || 30));
      const child = ['big', 'small'].includes(q.get('child')) ? q.get('child') : '';
      let items = Object.values(store.school).sort((a, b) => (a.date < b.date ? 1 : -1));
      if (child) items = items.filter(x => x.child === child);

      const dates = [...new Set(items.map(x => x.date))].slice(0, days);
      items = items.filter(x => dates.includes(x.date));
      return json(res, 200, { items, fields: SC_FIELDS.map(([k, label]) => ({ key: k, label })), options: SC_OPTIONS });
    }

    if (p === '/api/school/ocr' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (isViewer(req)) return json(res, 403, { error: 'viewer-locked' });
      if (!visionProviders().length) return json(res, 200, { enabled: false, note: '未开启自动识别，请手动勾选' });
      const b = await readJson(req);
      try {
        const out = await ocrSchoolSheet(b.media);
        return json(res, 200, { enabled: true, ...out });
      } catch (e) {
        console.error('school ocr failed:', e.message);

        return json(res, 200, { enabled: true, confident: false, filled: 0, error: e.message });
      }
    }
    if (p === '/api/school' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (isViewer(req)) return json(res, 403, { error: 'viewer-locked' });
      const b = await readJson(req);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(b.date || '')) ? b.date : cnParts().dateKey;
      const child = ['big', 'small'].includes(b.child) ? b.child : 'big';
      const key = schoolKey(date, child);
      const item = sanitizeSchool(b, store.school[key] || null);
      item.date = date; item.child = child;
      store.school[key] = item;
      trimSchool();
      persist();
      return json(res, 200, { item });
    }
    if (p.startsWith('/api/school/') && method === 'DELETE') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (isViewer(req)) return json(res, 403, { error: 'viewer-locked' });
      const [date, child] = decodeURIComponent(p.slice('/api/school/'.length)).split('|');
      const key = schoolKey(date, child);
      if (!store.school[key]) return json(res, 404, { error: '这一天还没记过' });

      const old = store.school[key];
      if (old.media) { try { unlinkSync(join(MEDIA_DIR, basename(old.media))); } catch {} }
      delete store.school[key];
      persist();
      return json(res, 200, { ok: true });
    }


    if (p === '/api/share' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      const dk = b.dateKey;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dk || '')) return json(res, 400, { error: '日期不对' });
      const days = Math.max(1, Math.min(SHARE_DAYS_MAX, Math.round(Number(b.days) || 7)));
      pruneShares();
      const exist = shareOfDay(dk);

      if (exist && !b.renew) {
        return json(res, 200, { token: exist.token, dateKey: dk, expiresAt: exist.expiresAt, reused: true, ...shareMeta(dk) });
      }
      if (exist && b.renew) delete store.shares[exist.token];
      const token = crypto.randomBytes(18).toString('base64url');
      store.shares[token] = {
        dateKey: dk, createdAt: Date.now(), expiresAt: Date.now() + days * 86400000,
        by: (b.by || '家人').toString().slice(0, 20), views: 0, lastView: null,
      };
      persist();
      return json(res, 200, { token, dateKey: dk, expiresAt: store.shares[token].expiresAt, reused: false, ...shareMeta(dk) });
    }
    if (p === '/api/shares' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (isViewer(req)) return json(res, 403, { error: 'viewer-locked' });
      if (pruneShares()) persist();
      const list = Object.entries(store.shares)
        .map(([token, s]) => ({ token, ...s, ...shareMeta(s.dateKey) }))
        .sort((a, b) => b.createdAt - a.createdAt);
      return json(res, 200, { shares: list, maxDays: SHARE_DAYS_MAX });
    }
    if (p.startsWith('/api/share/') && method === 'DELETE') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const token = decodeURIComponent(p.slice('/api/share/'.length));
      if (!store.shares[token]) return json(res, 404, { error: '没找到这个链接' });
      delete store.shares[token];
      persist();
      return json(res, 200, { ok: true });
    }

    if (p === '/api/wallet' && method === 'GET') {
      if (!authed && !hasReadToken(req, q)) return json(res, 401, { error: 'locked' });
      const pageNumber = (value, fallback, max) => {
        const n = Number(value);
        return Number.isFinite(n) && n >= 0 && value !== null ? Math.min(Math.floor(n), max) : fallback;
      };
      const limit = Math.max(1, pageNumber(q.get('limit'), 100, 1000));
      const offset = pageNumber(q.get('offset'), 0, store.wallet.entries.length);
      const asked = q.get('wallet');
      const walletId = asked && asked !== 'all' ? asked : null;
      const entries = [...walletEntries(walletId)].sort((a, b) =>
        String(b.dateKey || '').localeCompare(String(a.dateKey || '')) || (b.ts || 0) - (a.ts || 0));
      const me = whoAmI(req);
      return json(res, 200, {
        ...walletSummary(walletId),
        wallets: walletList(),
        scoped: false,
        permissions: { readOnly: isViewer(req) || !authed, ownWalletId: me?.id || null,
          manage: authed && !isViewer(req) && !me },
        categories: WALLET_CATEGORIES,
        needPassword: !!WALLET_PASSWORD,
        unlocked: hasWalletGate(req),
        analytics: walletAnalytics(walletEntries(), cnParts().dateKey.slice(0, 7), WALLET_CATEGORIES),
        entries: entries.slice(offset, offset + limit),
        totalEntries: entries.length,
        nextOffset: offset + limit < entries.length ? offset + limit : null,
      });
    }


    if (p === '/api/wallet/unlock' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!WALLET_PASSWORD) return json(res, 200, { ok: true, note: '未设置充值密码' });
      const st = walletLockState();
      if (st.locked) return json(res, 429, { error: `密码错误次数太多，请 ${st.retryAfterSec} 秒后再试` });
      const b = await readJson(req);
      if (!safeEqual(b.password || '', WALLET_PASSWORD)) {
        walletFail.count += 1;
        if (walletFail.count >= 5) {
          walletFail.lockedUntil = Date.now() + 5 * 60 * 1000;
          walletFail.count = 0;
          return json(res, 429, { error: '密码错误次数太多，请 5 分钟后再试' });
        }
        return json(res, 401, { error: '充值密码不对' });
      }
      walletFail = { count: 0, lockedUntil: 0 };
      const exp = Date.now() + WALLET_UNLOCK_MS;
      res.setHeader('Set-Cookie', `wal=${encodeURIComponent(sign('ok:' + exp))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(WALLET_UNLOCK_MS / 1000)}`);
      return json(res, 200, { ok: true, expiresAt: exp });
    }
    if (p === '/api/wallet/lock' && method === 'POST') {
      res.setHeader('Set-Cookie', 'wal=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
      return json(res, 200, { ok: true });
    }


    if (p === '/api/admin/unlock' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!ADMIN_PASSWORD) return json(res, 200, { ok: true, note: '未设置 ADMIN_PASSWORD' });
      const st = adminLockState();
      if (st.locked) return json(res, 429, { error: `密码错误次数太多，请 ${st.retryAfterSec} 秒后再试` });
      const b = await readJson(req);
      if (!safeEqual(b.password || '', ADMIN_PASSWORD)) {
        adminFail.count += 1;
        if (adminFail.count >= 5) {
          adminFail.lockedUntil = Date.now() + 5 * 60 * 1000;
          adminFail.count = 0;
          return json(res, 429, { error: '密码错误次数太多，请 5 分钟后再试' });
        }
        return json(res, 401, { error: '密码不对' });
      }
      adminFail = { count: 0, lockedUntil: 0 };
      const exp = Date.now() + ADMIN_UNLOCK_MS;
      res.setHeader('Set-Cookie', `adm=${encodeURIComponent(sign('ok:' + exp))}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(ADMIN_UNLOCK_MS / 1000)}`);
      return json(res, 200, { ok: true, expiresAt: exp });
    }
    if (p === '/api/admin/lock' && method === 'POST') {
      res.setHeader('Set-Cookie', 'adm=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
      return json(res, 200, { ok: true });
    }
    if (p === '/api/admin/state' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const ok = hasAdminGate(req);
      return json(res, 200, {
        needPassword: !!ADMIN_PASSWORD,
        unlocked: ok,


        familyFlag: ok ? store.meta.familyFlag : null,
      });
    }


    if (p === '/api/admin/ai' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });

      const providers = (store.meta.aiProviders || []).map(x => ({
        id: x.id, name: x.name, kind: x.kind, baseUrl: x.baseUrl, model: x.model,
        use: x.use, enabled: !!x.enabled,
        hasKey: !!x.apiKey, keyTail: x.apiKey ? x.apiKey.slice(-4) : '',
        status: aiStatus[x.id] || null,
      }));
      return json(res, 200, { providers });
    }
    if (p === '/api/admin/ai' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });
      const b = await readJson(req);
      const old = new Map((store.meta.aiProviders || []).map(x => [x.id, x]));
      const KINDS = ['openai', 'anthropic'];
      const USES = ['text', 'vision', 'both'];
      const list = [];
      for (const it of (Array.isArray(b.providers) ? b.providers : []).slice(0, 10)) {
        const id = String(it.id || '').trim().slice(0, 40)
          || ('m' + Date.now().toString(36) + Math.floor(Math.random() * 1000));
        if (list.some(x => x.id === id)) continue;
        const prev = old.get(id);
        list.push({
          id,
          name: String(it.name || id).slice(0, 40),
          kind: KINDS.includes(it.kind) ? it.kind : 'openai',
          baseUrl: String(it.baseUrl || '').trim().replace(/\/+$/, '').slice(0, 200),
          model: String(it.model || '').trim().slice(0, 80),
          use: USES.includes(it.use) ? it.use : 'text',
          apiKey: String(it.apiKey || '').trim() || (prev ? prev.apiKey : ''),
          enabled: !!it.enabled,
        });
      }
      store.meta.aiProviders = list;
      persist();
      return json(res, 200, { ok: true, count: list.length });
    }

    if (p === '/api/admin/ai/test' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasAdminGate(req)) return json(res, 403, { error: 'admin-locked' });
      const b = await readJson(req);
      const pv = (store.meta.aiProviders || []).find(x => x.id === b.id);
      if (!pv) return json(res, 404, { error: '没有这个模型' });
      if (!pv.apiKey) return json(res, 400, { error: '还没填 API Key' });
      const t0 = Date.now();
      try {
        const msg = [{ role: 'user', content: '请只回复两个字：正常' }];
        const out = pv.kind === 'anthropic'
          ? await callAnthropicMsg(pv, { max_tokens: 20, messages: msg })
          : await callOpenAICompat(pv, { max_tokens: 20, messages: msg });
        aiStatus[pv.id] = { okTs: Date.now(), err: null };
        return json(res, 200, { ok: true, model: out.model, ms: Date.now() - t0, reply: String(out.text).slice(0, 40) });
      } catch (e) {
        aiStatus[pv.id] = Object.assign({}, aiStatus[pv.id], { err: e.message, errTs: Date.now() });
        return json(res, 200, { ok: false, error: e.message, ms: Date.now() - t0 });
      }
    }


    if (p === '/api/wallet/ocr' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!visionProviders().length) return json(res, 200, { enabled: false, note: '未开启小票自动识别，请手动填金额' });
      const b = await readJson(req);
      try {
        const out = await ocrReceipt(b.media);
        return json(res, 200, { enabled: true, ...out });
      } catch (e) {
        console.error('receipt ocr failed:', e.message);

        return json(res, 200, { enabled: true, amountCents: 0, confident: false, error: e.message });
      }
    }


    if ((p === '/api/wallet/expense' || p === '/api/wallet/topup') && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const isTopup = p.endsWith('/topup');

      if (isTopup && !hasWalletGate(req)) return json(res, 403, { error: 'wallet-locked', need: '充值密码' });
      const b = await readJson(req);

      if (b.clientId) {
        const exist = store.wallet.entries.find(e => e.clientId === b.clientId);
        if (exist) return json(res, 200, { entry: exist, ...walletSummary(walletIdOf(exist)) });
      }
      const cents = b.amountCents != null ? Math.round(Number(b.amountCents)) : yuanToCents(b.amount);
      if (!Number.isFinite(cents) || cents <= 0) return json(res, 400, { error: '金额不对，请重新填' });
      if (cents > 100000000) return json(res, 400, { error: '金额太大了，请检查' });
      const ts = Number(b.ts) || Date.now();

      const cn = cnParts(ts);
      const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(b.dateKey || '') ? b.dateKey : cn.dateKey;


      const me = whoAmI(req);
      const walletId = me ? me.id
        : (b.walletId && (staffById(b.walletId) || b.walletId === SHARED_WALLET) ? b.walletId : SHARED_WALLET);
      const who = stampWho(req, b.by || b.uploader || (isTopup ? '家长' : '阿姨'));
      const entry = {
        id: 'W-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        seq: nextSeq(),
        clientId: b.clientId || null,
        createdAt: new Date().toISOString(),
        ts,
        dateKey,
        time: b.time || cn.hm,
        walletId,
        type: isTopup ? 'topup' : 'expense',
        amountCents: isTopup ? cents : -cents,
        category: isTopup ? '充值' : (WALLET_CATEGORIES.includes(b.category) ? b.category : '其他'),
        merchant: (b.merchant || '').toString().slice(0, 40),
        note: (b.note || '').toString().slice(0, 200),
        media: b.media || null,
        thumb: typeof b.thumb === 'string' && b.thumb.startsWith('data:') ? b.thumb : null,
        ocr: b.ocr || null,
        by: isTopup && !me ? (b.by || '家长').toString().slice(0, 20) : who.uploader,
        staffId: who.staffId,
      };
      store.wallet.entries.unshift(entry);
      if (store.wallet.entries.length > 20000) store.wallet.entries.length = 20000;
      persist();
      const summary = walletSummary(walletId);

      if (summary.low) notifyLowBalance(summary).catch(() => {});
      return json(res, 200, { entry, ...summary, wallets: walletList() });
    }


    if (p === '/api/wallet/threshold' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasWalletGate(req)) return json(res, 403, { error: 'wallet-locked', need: '充值密码' });
      const b = await readJson(req);
      const cents = b.thresholdCents != null ? Math.round(Number(b.thresholdCents)) : yuanToCents(b.threshold);
      if (!Number.isFinite(cents) || cents < 0) return json(res, 400, { error: '数字不对' });

      if (b.walletId) store.wallet.thresholds[b.walletId] = cents;
      else store.wallet.lowThresholdCents = cents;
      persist();
      return json(res, 200, { ...walletSummary(b.walletId || null), wallets: walletList() });
    }


    if (p.startsWith('/api/wallet/') && method === 'DELETE') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!hasWalletGate(req)) return json(res, 403, { error: 'wallet-locked', need: '充值密码' });
      const id = decodeURIComponent(p.slice('/api/wallet/'.length));
      const gone = store.wallet.entries.find(e => e.id === id);
      if (!gone) return json(res, 404, { error: '没找到这笔记录' });
      store.wallet.entries = store.wallet.entries.filter(e => e.id !== id);
      persist();
      return json(res, 200, { ok: true, ...walletSummary(walletIdOf(gone)), wallets: walletList() });
    }

    if (p.startsWith('/api/wallet/') && p.endsWith('/edit') && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const id = decodeURIComponent(p.slice('/api/wallet/'.length, -'/edit'.length));
      const entry = store.wallet.entries.find(e => e.id === id);
      if (!entry) return json(res, 404, { error: '没找到这笔记录' });
      if (entry.type !== 'expense') return json(res, 400, { error: '只能改开支，充值/退款记录不能这样改' });

      const meE = whoAmI(req);
      if (meE && walletIdOf(entry) !== meE.id) return json(res, 403, { error: '这笔不在你的账本里' });
      const today = cnParts().dateKey;
      if (entry.dateKey !== today) return json(res, 403, { error: 'not-today', need: '这笔不是今天记的，改不了了，用「退货退款」处理' });
      const b = await readJson(req);
      const cents = b.amountCents != null ? Math.round(Number(b.amountCents)) : yuanToCents(b.amount);
      if (!Number.isFinite(cents) || cents <= 0) return json(res, 400, { error: '金额不对，请重新填' });
      entry.amountCents = -cents;
      if (WALLET_CATEGORIES.includes(b.category)) entry.category = b.category;
      if (b.merchant != null) entry.merchant = (b.merchant || '').toString().slice(0, 40);
      if (b.note != null) entry.note = (b.note || '').toString().slice(0, 200);
      entry.editedAt = new Date().toISOString();
      persist();
      return json(res, 200, { entry, ...walletSummary(walletIdOf(entry)) });
    }

    if (p.startsWith('/api/wallet/') && p.endsWith('/refund') && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const id = decodeURIComponent(p.slice('/api/wallet/'.length, -'/refund'.length));
      const orig = store.wallet.entries.find(e => e.id === id);
      if (!orig) return json(res, 404, { error: '没找到这笔记录' });
      if (orig.type !== 'expense') return json(res, 400, { error: '只有开支才能退款' });
      const meR = whoAmI(req);
      if (meR && walletIdOf(orig) !== meR.id) return json(res, 403, { error: '这笔不在你的账本里' });
      const b = await readJson(req);
      const maxCents = Math.abs(orig.amountCents);
      const cents = b.amountCents != null ? Math.round(Number(b.amountCents)) : (b.amount != null ? yuanToCents(b.amount) : maxCents);
      if (!Number.isFinite(cents) || cents <= 0) return json(res, 400, { error: '金额不对，请重新填' });
      const now = Date.now();
      const cn = cnParts(now);
      const whoR = stampWho(req, b.by || b.uploader || '阿姨');
      const entry = {
        id: 'W-' + now.toString(36) + crypto.randomBytes(3).toString('hex'),
        seq: nextSeq(),
        clientId: null,
        createdAt: new Date().toISOString(),
        ts: now,
        dateKey: cn.dateKey,
        time: cn.hm,
        walletId: walletIdOf(orig),
        type: 'adjust',
        amountCents: cents,
        category: '退货退款',
        merchant: orig.merchant || '',
        note: `退款：${orig.category || '其他'}${orig.dateKey} ¥${(maxCents / 100).toFixed(2)}` + (b.note ? `，${b.note}` : ''),
        media: null, thumb: null, ocr: null,
        refundOf: orig.id,
        by: whoR.uploader, staffId: whoR.staffId,
      };
      store.wallet.entries.unshift(entry);
      persist();
      return json(res, 200, { entry, ...walletSummary(entry.walletId) });
    }


    if (p.startsWith('/api/logs/') && method === 'DELETE') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const id = decodeURIComponent(p.slice('/api/logs/'.length));
      const gone = store.logs.find(l => l.id === id);
      if (!gone) return json(res, 404, { error: '没找到这条记录' });
      store.logs = store.logs.filter(l => l.id !== id);
      const summary = rebuildSummary(gone.dateKey);
      persist();
      return json(res, 200, { ok: true, dateKey: gone.dateKey, summary });
    }


    if (p === '/api/records' && method === 'GET') {
      if (!authed && !hasReadToken(req, q)) return json(res, 401, { error: 'locked' });
      return json(res, 200, { records: listRecords({ dateKey: q.get('day') || null }) });
    }


    if (p.startsWith('/api/records/') && method === 'DELETE') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const id = decodeURIComponent(p.slice('/api/records/'.length));
      const i = store.records.findIndex(r => r.id === id);
      if (i < 0) return json(res, 404, { error: 'not found' });
      const [rec] = store.records.splice(i, 1);
      if (rec.media) { try { unlinkSync(join(MEDIA_DIR, basename(rec.media))); } catch {} }
      persist();
      return json(res, 200, { ok: true });
    }

    if (p === '/api/summary/diary' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      const dk = /^\d{4}-\d{2}-\d{2}$/.test(b.dateKey || '') ? b.dateKey : cnParts().dateKey;
      const who = stampWho(req, b.author);
      const entry = addDiaryEntry(dk, { text: b.text, author: who.uploader, staffId: who.staffId, clientId: b.clientId });
      if (!entry) return json(res, 400, { error: '内容是空的' });
      const summary = rebuildSummary(dk);
      persist();
      return json(res, 200, { ok: true, dateKey: dk, entry, summary });
    }

    if (p.startsWith('/api/summary/diary/') && (method === 'POST' || method === 'DELETE')) {
      if (!authed) return json(res, 401, { error: 'locked' });
      const id = decodeURIComponent(p.slice('/api/summary/diary/'.length));
      const dk = Object.keys(store.summaries).find(k =>
        ((store.summaries[k] || {}).diary || []).some(e => e.id === id));
      if (!dk) return json(res, 404, { error: '没找到这条手记' });
      const cur = store.summaries[dk];
      const target = cur.diary.find(x => x.id === id);


      const me = whoAmI(req);
      if (me && !matchStaff(target, me)) return json(res, 403, { error: '这段不是你写的，改不了' });
      if (method === 'DELETE') {
        cur.diary = cur.diary.filter(e => e.id !== id);
      } else {
        const b = await readJson(req);
        const t = String(b.text || '').trim().slice(0, 3000);
        if (!t) return json(res, 400, { error: '内容是空的' });
        target.text = t; target.editedAt = Date.now();
      }
      const summary = rebuildSummary(dk);
      persist();
      return json(res, 200, { ok: true, dateKey: dk, summary });
    }


    if (p === '/api/summary' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      const dk = /^\d{4}-\d{2}-\d{2}$/.test(b.dateKey || '') ? b.dateKey : cnParts().dateKey;
      const incoming = String(b.highlight || '').trim();
      if (incoming) {
        const cur = store.summaries[dk] || {};
        const have = new Set(((cur.diary) || []).map(e => e.text.trim()));

        for (const line of incoming.split('\n').map(s => s.trim()).filter(Boolean)) {
          if (!have.has(line) && ![...have].some(h => h.includes(line))) {
            addDiaryEntry(dk, { text: line, author: b.highlightBy || b.uploader || '阿姨' });
            have.add(line);
          }
        }
      }
      const summary = rebuildSummary(dk);
      persist();
      return json(res, 200, { ok: true, dateKey: dk, summary });
    }
    if (p.startsWith('/api/summary/') && method === 'GET') {
      if (!authed && !hasReadToken(req, q)) return json(res, 401, { error: 'locked' });
      const dk = decodeURIComponent(p.slice('/api/summary/'.length));
      return json(res, 200, store.summaries[dk] || null);
    }


    if (p === '/api/coach' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!textProviders().length) return json(res, 200, { enabled: false });
      const b = await readJson(req);
      const now = new Date();
      const dk = /^\d{4}-\d{2}-\d{2}$/.test(b.dateKey || '')
        ? b.dateKey
        : `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      if (!b.force && store.coach[dk]) return json(res, 200, { enabled: true, coach: store.coach[dk], cached: true });


      if (b.force && store.coach[dk] && Date.now() - (store.coach[dk].ts || 0) < 5 * 60 * 1000) {
        return json(res, 200, { enabled: true, coach: store.coach[dk], cached: true });
      }
      try {
        const c = await coachDay(dk);
        if (!c) return json(res, 200, { enabled: true, coach: null, note: '当天还没有可分析的记录' });
        store.coach[dk] = c; persist();
        return json(res, 200, { enabled: true, coach: c });
      } catch (e) {
        console.error('coach failed:', e.message);
        return json(res, 502, { enabled: true, error: '生成失败：' + e.message });
      }
    }
    if (p.startsWith('/api/coach/') && method === 'GET') {
      if (!authed && !hasReadToken(req, q)) return json(res, 401, { error: 'locked' });
      const dk = decodeURIComponent(p.slice('/api/coach/'.length));
      return json(res, 200, store.coach[dk] || null);
    }


    if (p === '/api/ask' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      if (!textProviders().length) return json(res, 200, { enabled: false });
      const b = await readJson(req);
      const question = (b.question || '').toString().trim().slice(0, 500);
      if (!question) return json(res, 400, { error: '问题为空' });
      const ctx = recentBabyContext(7);
      const msgs = [];

      for (const h of store.qa.slice(0, 3).reverse()) {
        msgs.push({ role: 'user', content: h.question });
        msgs.push({ role: 'assistant', content: h.answer });
      }
      msgs.push({ role: 'user', content: (ctx ? ctx + '\n\n' : '') + '问题：' + question });
      try {
        const { text, model } = await aiTextChat(ASK_SYSTEM, msgs);
        if (!text) throw new Error('回答为空');
        const rec = {
          id: 'Q-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
          seq: nextSeq(), ts: Date.now(), question, answer: text,
          by: (b.by || '家人').toString().slice(0, 20), model,
        };
        store.qa.unshift(rec);
        if (store.qa.length > 300) store.qa.length = 300;
        persist();
        return json(res, 200, { enabled: true, qa: rec });
      } catch (e) {
        console.error('ask failed:', e.message);
        return json(res, 502, { enabled: true, error: '回答失败：' + e.message });
      }
    }
    if (p === '/api/qa' && method === 'GET') {
      if (!authed && !hasReadToken(req, q)) return json(res, 401, { error: 'locked' });
      return json(res, 200, { qa: store.qa.slice(0, 50) });
    }


    if (p === '/api/push/key' && method === 'GET') {
      if (!authed) return json(res, 401, { error: 'locked' });
      return json(res, 200, { publicKey: VAPID.publicKey });
    }
    if (p === '/api/push/subscribe' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      const s = b.subscription;
      if (!s || !s.endpoint || !s.keys || !s.keys.p256dh || !s.keys.auth) return json(res, 400, { error: '订阅无效' });
      const sub = {
        endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth },
        remindTime: /^\d\d:\d\d$/.test(b.remindTime || '') ? b.remindTime : '22:00',
        tzOffset: Number.isFinite(b.tzOffset) ? b.tzOffset : 0,
        ...stampWho(req,b.uploader || '家人'),
        careScope:whoAmI(req)?careRole(req):'all',
        viewer: isViewer(req),
        enabled: true, lastSentDate: null,
      };
      const i = store.push.subs.findIndex(x => x.endpoint === sub.endpoint);
      if (i >= 0) { sub.lastSentDate = store.push.subs[i].lastSentDate; store.push.subs[i] = sub; }
      else store.push.subs.push(sub);
      persist();
      return json(res, 200, { ok: true });
    }
    if (p === '/api/push/unsubscribe' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      removeSub(b.endpoint || '');
      return json(res, 200, { ok: true });
    }
    if (p === '/api/push/test' && method === 'POST') {
      if (!authed) return json(res, 401, { error: 'locked' });
      const b = await readJson(req);
      const sub = store.push.subs.find(x => x.endpoint === (b.endpoint || ''));
      if (!sub) return json(res, 404, { error: '还没开启通知' });
      try {
        const st = await sendPush(sub, JSON.stringify({ title: '宝宝日记', body: '测试通知：以后每天到点会这样提醒你 👶', url: '/' }), VAPID, VAPID_SUBJECT);
        if (st === 404 || st === 410) { removeSub(sub.endpoint); return json(res, 410, { error: '订阅已失效，请重新开启' }); }
        return json(res, 200, { ok: st >= 200 && st < 300, status: st });
      } catch (e) { return json(res, 502, { error: '发送失败：' + e.message }); }
    }


    if (method === 'GET') {

      const asset = basename(p);
      const PUBLIC_ASSETS = new Set(['icon-512.png', 'manifest.webmanifest', 'favicon.ico', 'sw.js', 'nainai.js', 'nainai.css', 'nainai.webmanifest', 'icon-health-192.png', 'icon-health-512.png']);

      if (ELDER_MOBILE === '1' && (p === '/nainai' || p === '/nainai/')) return serveFile(res, join(PUBLIC_DIR, 'nainai.html'));
      if (PUBLIC_ASSETS.has(asset) && existsSync(join(PUBLIC_DIR, asset))) return serveFile(res, join(PUBLIC_DIR, asset));

      if (!authed) {
        return serveFile(res, join(PUBLIC_DIR, 'login.html'));
      }
      if (p === '/' || p === '/index.html') return serveFile(res, join(PUBLIC_DIR, 'index.html'));
      if (p === '/admin' || p === '/admin.html') return serveFile(res, join(PUBLIC_DIR, 'admin.html'));
      if (p === '/parents') {
        if (ELDER_MOBILE === '1') return serveFile(res, join(PUBLIC_DIR, 'parents.html'));

        const html = readFileSync(join(PUBLIC_DIR, 'parents.html'), 'utf8').replace(/\s*<button data-tab="mobile">.*?<\/button>/, '');
        return send(res, 200, html, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      }
      if (p === '/login' || p === '/login.html') return serveFile(res, join(PUBLIC_DIR, 'login.html'));

      const safe = basename(p);
      if (safe && existsSync(join(PUBLIC_DIR, safe))) return serveFile(res, join(PUBLIC_DIR, safe));

      return serveFile(res, join(PUBLIC_DIR, 'index.html'));
    }

    json(res, 404, { error: 'not found', path: p });
  } catch (e) {
    console.error('server error:', e);
    json(res, 500, { error: e.message });
  }
});

migrateSummaryDiary();
for (const dk of [...new Set(store.dailyCare.map(r => r.dateKey))]) {
  syncCareBabyPhotos(dk);
  rebuildSummary(dk);
}

server.listen(PORT, HOST, () => {
  console.log(`\n宝宝日记 · 数据服务器 → http://${HOST}:${PORT}`);
  console.log(`  阿姨记录端  http://${HOST}:${PORT}/`);
  console.log(`  家长查看  http://${HOST}:${PORT}/admin`);
  console.log(`  机器读取     GET /api/feed  (${READ_TOKEN ? 'token 保护' : '需登录'})`);
  console.log(`  AI 育儿建议  ${textProviders().length ? textProviders().map(x => x.name).join(' → ') + ' 已开启' : '未开启(去 家长 端「AI 大模型」里配置)'}`);
  console.log(`  小票识别   ${visionProviders().length ? visionProviders().map(x => x.name + ' ' + x.model).join(' → ') : '未开启(手填金额)'}`);
  console.log(`  园所反馈表 ${visionProviders().length ? visionProviders().map(x => x.name + ' ' + (x.kind === 'anthropic' ? x.model : SCHOOL_VISION_MODEL)).join(' → ') : '未开启(手动勾选)'}`);
  console.log(`  充值密码   ${WALLET_PASSWORD ? '已设置' : '未设置(任何家人可充值)'}`);
  console.log(`  数据 ${store.records.length} 条 · ${allDayKeys().length} 天 · seq=${store.meta.seq} · 门:${ACCESS_PASSWORD ? '密码' : '开发全开'}`);
  backupNow();
  console.log('');
});

process.on('SIGINT', () => { persistNow(); process.exit(0); });
process.on('SIGTERM', () => { persistNow(); process.exit(0); });
