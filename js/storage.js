import {
  INTERVIEW_TYPES,
  READING_LIST,
  RHYTHM_GROUPS,
  ROADMAP_PHASES,
  THIRTY_DAY_QUESTIONS,
} from './data.js';

export const STORAGE_KEY = 'cognitive_os_v1';

const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const INTERVIEW_TYPE_MAP = new Map(INTERVIEW_TYPES.map((t) => [t.id, t]));
const VALID_INTERVIEW_TYPE_IDS = new Set(INTERVIEW_TYPES.map((t) => t.id));

export function escapeHTML(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toLocalDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseDateKey(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() === year &&
      date.getMonth() === month - 1 &&
      date.getDate() === day
    ) {
      return date;
    }
    return null;
  }
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})T/.exec(trimmed);
  if (isoMatch) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
    }
  }
  return null;
}

function extractDateKey(value) {
  const date = parseDateKey(value);
  return date ? toLocalDateKey(date) : '';
}

function shiftDays(date, days) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function diffCalendarDays(fromDate, toDate) {
  const fromUtc = Date.UTC(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const toUtc = Date.UTC(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
  return Math.floor((toUtc - fromUtc) / 86400000);
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function clampPhase(value) {
  const num = Number(value);
  if (num === 2) return 2;
  if (num === 3) return 3;
  return 1;
}

export function getPeriodKeys(now = new Date()) {
  const local = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayKey = toLocalDateKey(local);
  const monthKey = `${local.getFullYear()}-${pad2(local.getMonth() + 1)}`;

  // ISO week calculation using local calendar date so week flips on Monday locally
  const isoDay = local.getDay() === 0 ? 7 : local.getDay();
  const thursday = new Date(local.getFullYear(), local.getMonth(), local.getDate() + (4 - isoDay));
  const yearStart = new Date(thursday.getFullYear(), 0, 1);
  const weekNum = Math.ceil((((thursday - yearStart) / 86400000) + 1) / 7);
  const weekKey = `${thursday.getFullYear()}-W${pad2(weekNum)}`;

  return { dayKey, weekKey, monthKey };
}

function createEmptyState(now = new Date()) {
  return {
    version: 2,
    profile: {
      startedAt: toLocalDateKey(now),
      currentPhase: 1,
    },
    rhythmChecks: {
      day: {},
      week: {},
      month: {},
    },
    roadmapChecks: {},
    judgments: [],
    beliefs: [],
    solitudeLogs: [],
    businesses: [],
    marketTests: [],
    interviews: [],
    questionNotes: {},
    readingProgress: {},
  };
}

function createSeededState(now = new Date()) {
  const predictedDate = shiftDays(now, -65);
  const dueDate = shiftDays(now, -5);
  const sampleCreated = toLocalDateKey(now);

  return {
    ...createEmptyState(now),
    judgments: [
      {
        id: 'sample-judgment-1',
        title: '示例：楼下新开的网红咖啡店撑不到 6 个月',
        category: '行业',
        thesis: '主打拍照打卡和开业 9.9 元补贴，补贴退坡后复购跟不上高房租。',
        reasoning:
          '工作日早上观察 20 分钟，只有少量学生领券进店，周边写字楼白领基本仍买隔壁便利店或熟客老店。按月租 1.8 万和 3 名店员估算，毛利很难覆盖低价单量。',
        predictedAt: toLocalDateKey(predictedDate),
        reviewDueAt: toLocalDateKey(dueDate),
        status: 'pending',
        outcome: '',
        accuracy: '',
        biases: [],
        reviewNote: '',
        reviewedAt: '',
        isSample: true,
      },
    ],
    beliefs: [
      {
        id: 'sample-belief-1',
        belief: '勤劳致富',
        conditions: '当投入的时间能沉淀为可复用技能、客户资产或高毛利杠杆时，多做确实能拉大收益。',
        counterexample: '在高度同质化、可替代性强的低价岗位上，单纯拼时长只会换来体力透支与被压价。',
        upgraded: '方向选对、带杠杆的勤劳才能致富；无门槛重复劳动通常只能换取维持生存的工资。',
        createdAt: sampleCreated,
        isSample: true,
      },
    ],
    businesses: [
      {
        id: 'sample-business-1',
        name: '示例：楼下活了十年的早餐店',
        rent: 6000,
        labor: 10000,
        utilities: 2200,
        avgPrice: 12,
        marginPct: 58,
        daysOpen: 30,
        dailyOrders: 140,
        notes: '出餐快、熟客多、品类精简低损耗。隔壁那家开业半年倒闭，主要输在品类杂导致出餐慢且外卖扣点吃光利润。',
        createdAt: sampleCreated,
        isSample: true,
      },
    ],
    marketTests: [
      {
        id: 'sample-market-1',
        date: sampleCreated,
        title: '示例：整理一份岗位求职/效率模板挂平台测试',
        channel: '有偿咨询/模板',
        cost: 0,
        hours: 4,
        revenue: 58,
        feedback: '发布 3 天收到 12 个收藏、2 位陌生人私信询问细节，并成交 2 单 29 元基础模板。',
        expectedValue: '原本以为精致排版和底层方法论框架最值钱。',
        marketPaid: '买家实际只愿为“拿来就能改的面试话术清单”和省时间的结果买单。',
        gapNote: '自以为稀缺的专业理论在市场里溢价很低，把高频痛点做成直接可用的交付物反而更容易成交。',
        createdAt: sampleCreated,
        isSample: true,
      },
    ],
    interviews: [
      {
        id: 'sample-interview-1',
        date: sampleCreated,
        typeId: 'older10',
        personLabel: '示例：和部门大 10 岁的老同事喝咖啡聊职业路径',
        keyTakeaway: '决定十年前途的往往不是每天加班有多狠，而是三十岁前有没有搭起能跨公司带走的业务壁垒或信任资产。',
        surprise: '对方最后悔的不是某次没谈下高薪 offer，而是早年为了眼前多 20% 奖金留在萎缩业务线拖了四年。',
        actionItem: '本月把过去两年的项目复盘成可迁移的方法论案例，同时留意行业增量部门的招人标准。',
        createdAt: sampleCreated,
        isSample: true,
      },
    ],
  };
}

function asPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function normalizeStringArrayMap(obj) {
  if (!asPlainObject(obj)) return {};
  const result = {};
  for (const [k, v] of Object.entries(obj)) {
    if (Array.isArray(v)) {
      result[k] = v.filter((item) => typeof item === 'string');
    }
  }
  return result;
}

function normalizeState(raw, now = new Date()) {
  if (!asPlainObject(raw)) return null;
  const base = createEmptyState(now);

  if (asPlainObject(raw.profile)) {
    const validStart = extractDateKey(raw.profile.startedAt);
    base.profile = {
      startedAt: validStart || toLocalDateKey(now),
      currentPhase: clampPhase(raw.profile.currentPhase),
    };
  }

  const rhythm = asPlainObject(raw.rhythmChecks) ? raw.rhythmChecks : {};
  base.rhythmChecks = {
    day: normalizeStringArrayMap(rhythm.day),
    week: normalizeStringArrayMap(rhythm.week),
    month: normalizeStringArrayMap(rhythm.month),
  };

  if (asPlainObject(raw.roadmapChecks)) {
    for (const [k, v] of Object.entries(raw.roadmapChecks)) {
      base.roadmapChecks[k] = Boolean(v);
    }
  }

  base.judgments = Array.isArray(raw.judgments)
    ? raw.judgments.filter(asPlainObject).map((item, idx) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `judgment-${Date.now()}-${idx}`,
        title: String(item.title ?? ''),
        category: String(item.category ?? '选择'),
        thesis: String(item.thesis ?? ''),
        reasoning: String(item.reasoning ?? ''),
        predictedAt: String(item.predictedAt ?? ''),
        reviewDueAt: String(item.reviewDueAt ?? ''),
        status: item.status === 'reviewed' ? 'reviewed' : 'pending',
        outcome: String(item.outcome ?? ''),
        accuracy: String(item.accuracy ?? ''),
        biases: Array.isArray(item.biases) ? item.biases.map(String) : [],
        reviewNote: String(item.reviewNote ?? ''),
        reviewedAt: String(item.reviewedAt ?? ''),
        isSample: Boolean(item.isSample),
      }))
    : [];

  base.beliefs = Array.isArray(raw.beliefs)
    ? raw.beliefs.filter(asPlainObject).map((item, idx) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `belief-${Date.now()}-${idx}`,
        belief: String(item.belief ?? ''),
        conditions: String(item.conditions ?? ''),
        counterexample: String(item.counterexample ?? ''),
        upgraded: String(item.upgraded ?? ''),
        createdAt: String(item.createdAt ?? ''),
        isSample: Boolean(item.isSample),
      }))
    : [];

  base.solitudeLogs = Array.isArray(raw.solitudeLogs)
    ? raw.solitudeLogs.filter(asPlainObject).map((item, idx) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `solitude-${Date.now()}-${idx}`,
        date: String(item.date ?? ''),
        topic: String(item.topic ?? ''),
        objective: String(item.objective ?? ''),
        imagined: String(item.imagined ?? ''),
        boundary: String(item.boundary ?? ''),
        nextStep: String(item.nextStep ?? ''),
        durationMinutes: Number.isFinite(Number(item.durationMinutes)) ? Number(item.durationMinutes) : 120,
        createdAt: String(item.createdAt ?? ''),
        isSample: Boolean(item.isSample),
      }))
    : [];

  base.businesses = Array.isArray(raw.businesses)
    ? raw.businesses.filter(asPlainObject).map((item, idx) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `business-${Date.now()}-${idx}`,
        name: String(item.name ?? ''),
        rent: Number.isFinite(Number(item.rent)) ? Number(item.rent) : 0,
        labor: Number.isFinite(Number(item.labor)) ? Number(item.labor) : 0,
        utilities: Number.isFinite(Number(item.utilities)) ? Number(item.utilities) : 0,
        avgPrice: Number.isFinite(Number(item.avgPrice)) ? Number(item.avgPrice) : 0,
        marginPct: Number.isFinite(Number(item.marginPct)) ? Number(item.marginPct) : 0,
        daysOpen: Number.isFinite(Number(item.daysOpen)) && Number(item.daysOpen) > 0 ? Number(item.daysOpen) : 30,
        dailyOrders: Number.isFinite(Number(item.dailyOrders)) ? Number(item.dailyOrders) : 0,
        notes: String(item.notes ?? ''),
        createdAt: String(item.createdAt ?? ''),
        isSample: Boolean(item.isSample),
      }))
    : [];

  base.marketTests = Array.isArray(raw.marketTests)
    ? raw.marketTests.filter(asPlainObject).map((item, idx) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `market-${Date.now()}-${idx}`,
        date: String(item.date ?? ''),
        title: String(item.title ?? ''),
        channel: String(item.channel ?? '其他实战'),
        cost: Number.isFinite(Number(item.cost)) ? Math.max(0, Number(item.cost)) : 0,
        hours: Number.isFinite(Number(item.hours)) ? Math.max(0, Number(item.hours)) : 0,
        revenue: Number.isFinite(Number(item.revenue)) ? Math.max(0, Number(item.revenue)) : 0,
        feedback: String(item.feedback ?? ''),
        expectedValue: String(item.expectedValue ?? ''),
        marketPaid: String(item.marketPaid ?? ''),
        gapNote: String(item.gapNote ?? ''),
        createdAt: String(item.createdAt ?? ''),
        isSample: Boolean(item.isSample),
      }))
    : [];

  base.interviews = Array.isArray(raw.interviews)
    ? raw.interviews.filter(asPlainObject).map((item, idx) => ({
        id: typeof item.id === 'string' && item.id ? item.id : `interview-${Date.now()}-${idx}`,
        date: String(item.date ?? ''),
        typeId: VALID_INTERVIEW_TYPE_IDS.has(item.typeId) ? item.typeId : 'older10',
        personLabel: String(item.personLabel ?? ''),
        keyTakeaway: String(item.keyTakeaway ?? ''),
        surprise: String(item.surprise ?? ''),
        actionItem: String(item.actionItem ?? ''),
        createdAt: String(item.createdAt ?? ''),
        isSample: Boolean(item.isSample),
      }))
    : [];

  if (asPlainObject(raw.questionNotes)) {
    for (const [k, v] of Object.entries(raw.questionNotes)) {
      if (asPlainObject(v)) {
        const rawScore = v.lastScore;
        const hasScore =
          rawScore !== null &&
          rawScore !== undefined &&
          rawScore !== '' &&
          Number.isFinite(Number(rawScore));
        base.questionNotes[k] = {
          note: String(v.note ?? ''),
          done: Boolean(v.done),
          updatedAt: String(v.updatedAt ?? ''),
          analyzed: Boolean(v.analyzed),
          unlocked: Boolean(v.unlocked),
          lastScore: hasScore ? Math.max(0, Math.min(100, Math.round(Number(rawScore)))) : null,
        };
      }
    }
  }

  if (asPlainObject(raw.readingProgress)) {
    for (const [k, v] of Object.entries(raw.readingProgress)) {
      if (v === 'unread' || v === 'reading' || v === 'done') {
        base.readingProgress[k] = v;
      }
    }
  }

  return base;
}

function getStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadState() {
  const storage = getStorage();
  if (!storage) return createSeededState();

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return createSeededState();
    const parsed = JSON.parse(raw);
    const normalized = normalizeState(parsed);
    return normalized || createSeededState();
  } catch {
    return createSeededState();
  }
}

export function saveState(state) {
  const normalized = normalizeState(state) || createEmptyState();
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota or privacy-mode storage errors while still notifying in-memory listeners
    }
  }
  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('cognitive-os:change', { detail: { state: normalized } }));
  }
  return normalized;
}

export function updateState(mutator) {
  const current = loadState();
  const draft = JSON.parse(JSON.stringify(current));
  const result = mutator(draft);
  return saveState(result && typeof result === 'object' ? result : draft);
}

export function resetState() {
  return saveState(createEmptyState());
}

export function exportStateJSON() {
  return JSON.stringify(loadState(), null, 2);
}

export function importStateJSON(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, message: '文件内容为空，请选择有效的 JSON 备份文件。' };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, message: 'JSON 格式解析失败，请确认文件未被修改或损坏。' };
  }

  if (!asPlainObject(parsed)) {
    return { ok: false, message: '备份结构无效：根节点必须是对象。' };
  }

  if (parsed.version !== 1 && parsed.version !== 2) {
    return {
      ok: false,
      message: `不支持的备份版本（收到：${String(parsed.version)}，需要：1 或 2）。`,
    };
  }

  const arrayKeys = [
    'judgments',
    'beliefs',
    'solitudeLogs',
    'businesses',
    'marketTests',
    'interviews',
  ];
  for (const key of arrayKeys) {
    if (key in parsed && !Array.isArray(parsed[key])) {
      return { ok: false, message: `备份字段 "${key}" 格式错误，应为数组。` };
    }
  }

  const objectKeys = [
    'profile',
    'rhythmChecks',
    'roadmapChecks',
    'questionNotes',
    'readingProgress',
  ];
  for (const key of objectKeys) {
    if (key in parsed && !asPlainObject(parsed[key])) {
      return { ok: false, message: `备份字段 "${key}" 格式错误，应为对象。` };
    }
  }

  const normalized = normalizeState(parsed);
  if (!normalized) {
    return { ok: false, message: '备份数据校验未通过。' };
  }

  saveState(normalized);
  return { ok: true, message: '备份导入成功，所有本地记录已更新。' };
}

export function computeStats(state = loadState(), now = new Date()) {
  const { dayKey, weekKey, monthKey } = getPeriodKeys(now);
  const keyMap = { day: dayKey, week: weekKey, month: monthKey };

  let rhythmDone = 0;
  let rhythmTotal = 0;
  for (const group of RHYTHM_GROUPS) {
    const bucketKey = group.id === 'daily' ? 'day' : group.id === 'weekly' ? 'week' : 'month';
    const checked = new Set(state.rhythmChecks?.[bucketKey]?.[keyMap[bucketKey]] || []);
    rhythmTotal += group.items.length;
    for (const item of group.items) {
      if (checked.has(item.id)) rhythmDone += 1;
    }
  }

  const judgments = Array.isArray(state.judgments) ? state.judgments : [];
  const dueJudgments = judgments.filter(
    (j) => j.status !== 'reviewed' && j.reviewDueAt && j.reviewDueAt <= dayKey,
  ).length;

  let booksTotal = 0;
  let booksDone = 0;
  for (const disc of READING_LIST) {
    for (const book of disc.books) {
      booksTotal += 1;
      if (state.readingProgress?.[book.id] === 'done') booksDone += 1;
    }
  }

  let roadmapTotal = 0;
  let roadmapDone = 0;
  for (const phase of ROADMAP_PHASES) {
    for (const ms of phase.milestones || []) {
      roadmapTotal += 1;
      if (state.roadmapChecks?.[ms.id]) roadmapDone += 1;
    }
  }

  const questionsDone = Object.values(state.questionNotes || {}).filter((n) => n?.done).length;

  return {
    principlesCount: 15,
    rhythmDone,
    rhythmTotal,
    dueJudgments,
    totalJudgments: judgments.length,
    beliefsCount: (state.beliefs || []).length,
    solitudeCount: (state.solitudeLogs || []).length,
    businessCount: (state.businesses || []).length,
    marketCount: (state.marketTests || []).length,
    interviewCount: (state.interviews || []).length,
    booksDone,
    booksTotal,
    roadmapDone,
    roadmapTotal,
    questionsDone,
  };
}

function addActivity(map, rawDate, amount = 1) {
  if (!amount || amount <= 0) return;
  const key = extractDateKey(rawDate);
  if (!key) return;
  map.set(key, (map.get(key) || 0) + amount);
}

export function computeInsights(state = loadState(), now = new Date()) {
  const localToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayKey = toLocalDateKey(localToday);

  const startedDate = parseDateKey(state.profile?.startedAt) || localToday;
  const dayNumber = Math.max(1, diffCalendarDays(startedDate, localToday) + 1);
  const currentPhase = clampPhase(state.profile?.currentPhase);

  const judgments = Array.isArray(state.judgments) ? state.judgments : [];
  const reviewed = judgments.filter((j) => j.status === 'reviewed');
  const pending = judgments.filter((j) => j.status !== 'reviewed');

  const reviewedCount = reviewed.length;
  const pendingCount = pending.length;
  const dueCount = pending.filter((j) => j.reviewDueAt && j.reviewDueAt <= dayKey).length;

  const strictAccurate = reviewed.filter((j) => j.accuracy === '基本准确').length;
  const partialAccurate = reviewed.filter((j) => j.accuracy === '部分准确').length;
  const accurateCount = strictAccurate + partialAccurate;
  const reviewedDecided = reviewed.filter(
    (j) => j.accuracy && j.accuracy !== '尚无定论',
  ).length;
  const accuracyPct =
    reviewedDecided > 0
      ? Math.round(((strictAccurate + partialAccurate * 0.5) / reviewedDecided) * 100)
      : null;

  const biasCounts = new Map();
  for (const j of reviewed) {
    const tags = Array.isArray(j.biases) ? j.biases : [];
    const uniqueTags = new Set(tags.map((t) => String(t ?? '').trim()).filter(Boolean));
    for (const tag of uniqueTags) {
      biasCounts.set(tag, (biasCounts.get(tag) || 0) + 1);
    }
  }
  const topBiases = Array.from(biasCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
    .slice(0, 5)
    .map(([tag, count]) => ({
      tag,
      count,
      pct: reviewedCount > 0 ? Math.round((count / reviewedCount) * 100) : 0,
    }));

  // Aggregate activity counts per local YYYY-MM-DD
  const activityByDate = new Map();
  const activeWeeks = new Set();

  const dayRhythm = asPlainObject(state.rhythmChecks?.day) ? state.rhythmChecks.day : {};
  for (const [dateStr, items] of Object.entries(dayRhythm)) {
    if (Array.isArray(items) && items.length > 0) {
      addActivity(activityByDate, dateStr, items.length);
    }
  }

  const weekRhythm = asPlainObject(state.rhythmChecks?.week) ? state.rhythmChecks.week : {};
  for (const [wk, items] of Object.entries(weekRhythm)) {
    if (Array.isArray(items) && items.length > 0) {
      activeWeeks.add(wk);
    }
  }

  for (const j of judgments) {
    addActivity(activityByDate, j.predictedAt, 1);
    if (j.status === 'reviewed') {
      addActivity(activityByDate, j.reviewedAt, 1);
    }
  }

  for (const b of Array.isArray(state.beliefs) ? state.beliefs : []) {
    addActivity(activityByDate, b.createdAt, 1);
  }

  for (const s of Array.isArray(state.solitudeLogs) ? state.solitudeLogs : []) {
    addActivity(activityByDate, extractDateKey(s.date) ? s.date : s.createdAt, 1);
  }

  for (const biz of Array.isArray(state.businesses) ? state.businesses : []) {
    addActivity(activityByDate, biz.createdAt, 1);
  }

  const marketTests = Array.isArray(state.marketTests) ? state.marketTests : [];
  for (const m of marketTests) {
    addActivity(activityByDate, extractDateKey(m.date) ? m.date : m.createdAt, 1);
  }

  for (const iv of Array.isArray(state.interviews) ? state.interviews : []) {
    addActivity(activityByDate, extractDateKey(iv.date) ? iv.date : iv.createdAt, 1);
  }

  if (asPlainObject(state.questionNotes)) {
    for (const entry of Object.values(state.questionNotes)) {
      if (entry && (entry.done || String(entry.note ?? '').trim())) {
        addActivity(activityByDate, entry.updatedAt, 1);
      }
    }
  }

  for (const [dateStr, count] of activityByDate.entries()) {
    if (count > 0) {
      const dateObj = parseDateKey(dateStr);
      if (dateObj) {
        activeWeeks.add(getPeriodKeys(dateObj).weekKey);
      }
    }
  }

  // 84-element heatmap (12 weeks x 7 days ending at today, oldest -> today)
  const heatmap = [];
  for (let offset = -83; offset <= 0; offset += 1) {
    const d = shiftDays(localToday, offset);
    const key = toLocalDateKey(d);
    const count = activityByDate.get(key) || 0;
    const level = count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : 3;
    heatmap.push({
      dateKey: key,
      count,
      level,
      label: `${key}：${count} 项活动`,
    });
  }

  let activeDaysLast14 = 0;
  for (let offset = -13; offset <= 0; offset += 1) {
    const key = toLocalDateKey(shiftDays(localToday, offset));
    if ((activityByDate.get(key) || 0) > 0) {
      activeDaysLast14 += 1;
    }
  }

  // Consecutive ISO weeks ending with current or previous week
  let activeWeekStreak = 0;
  let cursor = localToday;
  if (!activeWeeks.has(getPeriodKeys(cursor).weekKey)) {
    cursor = shiftDays(cursor, -7);
  }
  while (activeWeekStreak < 520 && activeWeeks.has(getPeriodKeys(cursor).weekKey)) {
    activeWeekStreak += 1;
    cursor = shiftDays(cursor, -7);
  }

  const sortedQuestions = [...THIRTY_DAY_QUESTIONS].sort((a, b) => a.day - b.day);
  const firstUndone = sortedQuestions.find((q) => !state.questionNotes?.[q.id]?.done);
  const todayQuestion =
    firstUndone || sortedQuestions[(dayNumber - 1) % sortedQuestions.length] || null;

  let totalCost = 0;
  let totalRevenue = 0;
  let totalHours = 0;
  for (const m of marketTests) {
    const cost = Number(m.cost);
    const revenue = Number(m.revenue);
    const hours = Number(m.hours);
    if (Number.isFinite(cost)) totalCost += cost;
    if (Number.isFinite(revenue)) totalRevenue += revenue;
    if (Number.isFinite(hours)) totalHours += hours;
  }
  totalCost = round2(totalCost);
  totalRevenue = round2(totalRevenue);
  totalHours = round2(totalHours);

  return {
    dayNumber,
    currentPhase,
    reviewedCount,
    pendingCount,
    dueCount,
    strictAccurate,
    partialAccurate,
    accurateCount,
    reviewedDecided,
    accuracyPct,
    topBiases,
    heatmap,
    activeDaysLast14,
    activeWeekStreak,
    todayQuestion,
    marketTotals: {
      count: marketTests.length,
      totalCost,
      totalRevenue,
      netProfit: round2(totalRevenue - totalCost),
      totalHours,
    },
  };
}

function formatStatusLabel(status) {
  if (status === 'done') return '已读完';
  if (status === 'reading') return '在读';
  return '未开始';
}

export function exportNotebookMarkdown(state = loadState()) {
  const { dayKey } = getPeriodKeys();
  const lines = [
    '# 个人认知成长笔记本',
    '',
    `> 导出日期：${dayKey}`,
    '> 数据来源：本地浏览器（零上传）',
    '',
    '---',
    '',
    '## 一、《判断日志》（#11 + 心理学回测）',
    '',
  ];

  if (!state.judgments.length) {
    lines.push('_暂无判断记录。_', '');
  } else {
    state.judgments.forEach((j, idx) => {
      const statusText = j.status === 'reviewed' ? '已复盘' : j.reviewDueAt <= dayKey ? '到期可回测' : '待回测';
      lines.push(`### ${idx + 1}. ${j.title}（${j.category} · ${statusText}）`);
      lines.push(`- **预判日期**：${j.predictedAt || '-'} ｜ **回测日期**：${j.reviewDueAt || '-'}`);
      lines.push(`- **核心判断**：${j.thesis || '-'}`);
      lines.push(`- **支持理由**：${j.reasoning || '-'}`);
      if (j.status === 'reviewed') {
        lines.push(`- **实际结果**：${j.outcome || '-'}`);
        lines.push(`- **准确度**：${j.accuracy || '-'}`);
        lines.push(`- **认知偏差标签**：${j.biases.length ? j.biases.join('、') : '无'}`);
        lines.push(`- **复盘总结**：${j.reviewNote || '-'}`);
      }
      lines.push('');
    });
  }

  lines.push('---', '', '## 二、《观念拆解》（#5 + #9）', '');
  if (!state.beliefs.length) {
    lines.push('_暂无观念拆解记录。_', '');
  } else {
    state.beliefs.forEach((b, idx) => {
      lines.push(`### ${idx + 1}. ${b.belief}`);
      lines.push(`- **成立前提与边界**：${b.conditions || '-'}`);
      lines.push(`- **反例与证伪条件**：${b.counterexample || '-'}`);
      lines.push(`- **升级后的表述**：${b.upgraded || '-'}`);
      lines.push('');
    });
  }

  lines.push('---', '', '## 三、《周日白纸复盘》（#13）', '');
  if (!state.solitudeLogs.length) {
    lines.push('_暂无独处复盘记录。_', '');
  } else {
    state.solitudeLogs.forEach((s, idx) => {
      lines.push(`### ${idx + 1}. ${s.date || '-'} · ${s.topic || '未命名主题'}（${s.durationMinutes} 分钟）`);
      lines.push(`- **客观存在的困难**：${s.objective || '-'}`);
      lines.push(`- **自己想象出来的困难**：${s.imagined || '-'}`);
      lines.push(`- **为顾及别人感受硬造的困难**：${s.boundary || '-'}`);
      lines.push(`- **下一步唯一最小行动**：${s.nextStep || '-'}`);
      lines.push('');
    });
  }

  lines.push('---', '', '## 四、《真实生意账本》（#6）', '');
  if (!state.businesses.length) {
    lines.push('_暂无生意测算案例。_', '');
  } else {
    state.businesses.forEach((biz, idx) => {
      const fixed = biz.rent + biz.labor + biz.utilities;
      const unitGross = biz.avgPrice * (biz.marginPct / 100);
      const beMonthly = unitGross > 0 ? Math.ceil(fixed / unitGross) : null;
      const beDaily = beMonthly !== null && biz.daysOpen > 0 ? Math.ceil(beMonthly / biz.daysOpen) : null;
      const monthlyProfit = unitGross * biz.dailyOrders * biz.daysOpen - fixed;
      lines.push(`### ${idx + 1}. ${biz.name}`);
      lines.push(
        `- **固定成本**：月租 ${biz.rent} 元 + 人工 ${biz.labor} 元 + 水电杂费 ${biz.utilities} 元 = **${fixed} 元/月**`,
      );
      lines.push(`- **客单价 / 毛利率**：${biz.avgPrice} 元 / ${biz.marginPct}%（每单毛利 ${unitGross.toFixed(2)} 元）`);
      lines.push(
        `- **保本线**：${beMonthly !== null ? `月均 ${beMonthly} 单 / 日均 ${beDaily} 单` : '毛利参数无效，无法计算'}`,
      );
      if (biz.dailyOrders > 0) {
        lines.push(`- **按日均 ${biz.dailyOrders} 单测算净利**：${Math.round(monthlyProfit)} 元/月`);
      }
      if (biz.notes) {
        lines.push(`- **观察对比**：${biz.notes}`);
      }
      lines.push('');
    });
  }

  lines.push('---', '', '## 五、《30 天切身问题研究笔记》（#1）', '');
  const notedQuestions = THIRTY_DAY_QUESTIONS.filter((q) => {
    const entry = state.questionNotes?.[q.id];
    return entry && (entry.done || entry.note.trim());
  });
  if (!notedQuestions.length) {
    lines.push('_暂无问题研究笔记。_', '');
  } else {
    notedQuestions.forEach((q) => {
      const entry = state.questionNotes[q.id];
      const scoreSuffix =
        entry.lastScore !== null && entry.lastScore !== undefined
          ? ` · 结构体检 ${entry.lastScore} 分`
          : '';
      lines.push(`### Day ${q.day} · ${q.question}（${q.category}${entry.done ? ' · 已研究' : ''}${scoreSuffix}）`);
      lines.push(entry.note.trim() ? entry.note.trim() : '_已标记完成，暂无文字笔记。_');
      lines.push('');
    });
  }

  lines.push('---', '', '## 六、《四门学科阅读进度》（#7）', '');
  READING_LIST.forEach((disc) => {
    lines.push(`### ${disc.discipline}（${disc.timeline}）`);
    disc.books.forEach((book) => {
      const status = state.readingProgress?.[book.id] || 'unread';
      lines.push(`- [${status === 'done' ? 'x' : ' '}] ${book.title}（${book.author}）— **${formatStatusLabel(status)}**`);
    });
    lines.push('');
  });

  lines.push('---', '', '## 七、《市场检验账本》（#15）', '');
  const marketTests = Array.isArray(state.marketTests) ? state.marketTests : [];
  if (!marketTests.length) {
    lines.push('_暂无市场检验记录。_', '');
  } else {
    marketTests.forEach((m, idx) => {
      const cost = Number(m.cost) || 0;
      const revenue = Number(m.revenue) || 0;
      const hours = Number(m.hours) || 0;
      const net = round2(revenue - cost);
      lines.push(`### ${idx + 1}. ${m.title}（${m.channel || '其他实战'} · ${m.date || '-'}）`);
      lines.push(`- **投入与回报**：成本 ${cost} 元 ｜ 工时 ${hours} 小时 ｜ 收入 ${revenue} 元 ｜ **净收益 ${net} 元**`);
      if (m.expectedValue) lines.push(`- **我以为最值钱**：${m.expectedValue}`);
      if (m.marketPaid) lines.push(`- **市场真买单 / 拒绝**：${m.marketPaid}`);
      if (m.feedback) lines.push(`- **原始反馈**：${m.feedback}`);
      if (m.gapNote) lines.push(`- **认知落差复盘**：${m.gapNote}`);
      lines.push('');
    });
  }

  lines.push('---', '', '## 八、《跨代际 / 高手访谈录》（#4 / #10）', '');
  const interviews = Array.isArray(state.interviews) ? state.interviews : [];
  if (!interviews.length) {
    lines.push('_暂无访谈记录。_', '');
  } else {
    interviews.forEach((iv, idx) => {
      const meta = INTERVIEW_TYPE_MAP.get(iv.typeId);
      const typeLabel = meta ? `${meta.label}（${meta.principleRef}）` : iv.typeId || '访谈';
      lines.push(`### ${idx + 1}. ${iv.personLabel || '未命名对象'}（${typeLabel} · ${iv.date || '-'}）`);
      lines.push(`- **最颠覆认知的一句话**：${iv.keyTakeaway || '-'}`);
      lines.push(`- **放弃 / 后悔 / 新趋势**：${iv.surprise || '-'}`);
      lines.push(`- **立刻调整的行动**：${iv.actionItem || '-'}`);
      lines.push('');
    });
  }

  return lines.join('\n');
}
