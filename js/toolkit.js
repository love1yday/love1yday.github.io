import {
  BELIEF_PRESETS,
  BIAS_TAGS,
  BIOGRAPHY_TEMPLATE,
  BUSINESS_PRESETS,
  INTERVIEW_TYPES,
  MARKET_CHANNELS,
  READING_LIST,
  THIRTY_DAY_QUESTIONS,
} from './data.js';
import {
  MIN_NOTE_CHARS,
  analyzeQuestionNote,
  buildAICritiquePrompt,
} from './analyzer.js';
import { QUESTION_GUIDES } from './question-guides.js';
import {
  escapeHTML,
  getPeriodKeys,
  loadState,
  updateState,
} from './storage.js';
import { showToast } from './ui.js';

const JUDGMENT_CATEGORIES = ['行业', '公司', '人物', '选择', '宏观'];
const ACCURACY_OPTIONS = ['基本准确', '部分准确', '判断偏差', '完全看反', '尚无定论'];
const QUESTION_CATEGORIES = ['全部', '职场薪酬', '房价资产', '商业行业', '人性合作'];
const SOLITUDE_DURATIONS = [120, 60, 25];

let toolkitBound = false;
let activateToolTabCb = null;
let onQuestionToJudgmentCb = null;

// UI view states kept local to preserve focus & filter context
let judgmentFilter = 'all';
let reviewDateManuallyEdited = false;
const openReviewIds = new Set();

let editingBeliefId = null;

let questionCategoryFilter = '全部';
const openQuestionNoteIds = new Set();
const shortWarningQIds = new Set();
const noteTimers = new Map();

let fieldSubtab = 'market';
let activeInterviewTypeId = INTERVIEW_TYPES[0]?.id || 'older10';

const solitudeTimer = {
  durationMinutes: 120,
  remainingSeconds: 120 * 60,
  running: false,
  intervalId: null,
  endAt: null,
};

let businessDraft = createBusinessDraft(BUSINESS_PRESETS[0]);

function createBusinessDraft(preset) {
  return {
    name: preset?.name || '',
    rent: preset?.rent ?? 6000,
    labor: preset?.labor ?? 10000,
    utilities: preset?.utilities ?? 2200,
    avgPrice: preset?.avgPrice ?? 12,
    marginPct: preset?.marginPct ?? 58,
    daysOpen: preset?.daysOpen ?? 30,
    dailyOrders: preset?.dailyOrders ?? 120,
    notes: preset?.notes || '',
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function makeId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function todayKey() {
  return getPeriodKeys().dayKey;
}

function parseDateKey(dateKey) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function addDaysToKey(dateKey, days) {
  const parsed = parseDateKey(dateKey);
  const base = parsed
    ? new Date(parsed.year, parsed.month - 1, parsed.day)
    : new Date();
  base.setDate(base.getDate() + days);
  return `${base.getFullYear()}-${pad2(base.getMonth() + 1)}-${pad2(base.getDate())}`;
}

function diffDaysFromToday(dateKey) {
  const target = parseDateKey(dateKey);
  const now = parseDateKey(todayKey());
  if (!target || !now) return null;
  const targetUtc = Date.UTC(target.year, target.month - 1, target.day);
  const nowUtc = Date.UTC(now.year, now.month - 1, now.day);
  return Math.round((targetUtc - nowUtc) / 86400000);
}

function formatTimer(totalSeconds) {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}`;
}

function formatYuan(value, decimals = 0) {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('zh-CN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${value < 0 ? '-' : ''}¥${formatted}`;
}

function icsEscape(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildJudgmentICS(item) {
  const dueKey = item.reviewDueAt || addDaysToKey(todayKey(), 60);
  const dtStart = dueKey.replaceAll('-', '');
  const dtEnd = addDaysToKey(dueKey, 1).replaceAll('-', '');
  const now = new Date();
  const dtStamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;
  const summary = `判断回测：${item.title}`;
  const descLines = [
    `核心判断：${item.thesis || '-'}`,
    `支持理由：${item.reasoning || '-'}`,
    `预判日期：${item.predictedAt || '-'}`,
    '打开「认知操作系统 -> 判断日志」完成回测并贴认知偏差标签。',
  ];

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Cognitive OS//Judgment Review//ZH',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${icsEscape(item.id)}@love1yday.github.io`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART;VALUE=DATE:${dtStart}`,
    `DTEND;VALUE=DATE:${dtEnd}`,
    `SUMMARY:${icsEscape(summary)}`,
    `DESCRIPTION:${icsEscape(descLines.join('\n'))}`,
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape(summary)}`,
    'TRIGGER:PT9H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

function escapeSelectorValue(value) {
  const str = String(value ?? '');
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(str);
  }
  return str.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function scrollSmoothOrAuto(el, block = 'center') {
  if (!el) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block });
}

async function copyToClipboard(text, successMessage = '已复制传记四栏 Markdown 模板') {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      showToast(successMessage);
      return;
    }
  } catch {
    // Fall through to legacy textarea selection copy
  }

  const fallback = document.createElement('textarea');
  fallback.value = text;
  fallback.setAttribute('readonly', '');
  fallback.style.position = 'fixed';
  fallback.style.inset = '-9999px auto auto -9999px';
  document.body.appendChild(fallback);
  fallback.select();
  try {
    document.execCommand('copy');
    showToast(successMessage);
  } catch {
    showToast('自动复制失败，请手动选中内容复制');
  } finally {
    fallback.remove();
  }
}

/* ==========================================================================
   Tool 1: 《判断日志》（#11 + #7 心理学回测）
   ========================================================================== */

function getJudgmentBucket(item, today) {
  if (item.status === 'reviewed') return 'reviewed';
  if (item.reviewDueAt && item.reviewDueAt <= today) return 'due';
  return 'pending';
}

function renderJudgmentBadge(item, today) {
  if (item.status === 'reviewed') {
    return '<span class="status-badge is-done">已复盘</span>';
  }
  if (!item.reviewDueAt) {
    return '<span class="status-badge is-pending">待回测</span>';
  }
  const days = diffDaysFromToday(item.reviewDueAt);
  if (item.reviewDueAt <= today || (days !== null && days <= 0)) {
    const overdue = days !== null ? Math.abs(days) : 0;
    const text = overdue === 0 ? '今天到期，请回测' : `已到期 ${overdue} 天，请回测`;
    return `<span class="status-badge is-due">${escapeHTML(text)}</span>`;
  }
  return `<span class="status-badge is-pending">还有 ${days} 天回测</span>`;
}

function renderJudgmentCard(item, today) {
  const isOpen = openReviewIds.has(item.id);
  const selectedBiases = new Set(item.biases || []);
  const badgeHtml = renderJudgmentBadge(item, today);
  const sampleTag = item.isSample ? '<span class="module-tag">示例</span>' : '';

  const reviewSummary =
    item.status === 'reviewed'
      ? `
        <div class="entry-body" style="padding-block-start: var(--space-3); border-block-start: 1px dashed var(--border);">
          <p><strong>实际结果：</strong>${escapeHTML(item.outcome || '未填写')}</p>
          <p><strong>准确度：</strong>${escapeHTML(item.accuracy || '未评级')}${item.reviewedAt ? ` · 复盘于 ${escapeHTML(item.reviewedAt)}` : ''}</p>
          ${
            item.biases?.length
              ? `<p><strong>认知偏差：</strong>${item.biases.map((b) => `<span class="module-tag">${escapeHTML(b)}</span>`).join(' ')}</p>`
              : ''
          }
          ${item.reviewNote ? `<p><strong>复盘总结：</strong>${escapeHTML(item.reviewNote)}</p>` : ''}
        </div>
      `
      : '';

  const reviewForm = isOpen
    ? `
      <form class="tool-form" data-judgment-review-form="${escapeHTML(item.id)}" style="margin-block-start: var(--space-2);">
        <div class="field">
          <label class="field-label" for="j-outcome-${escapeHTML(item.id)}">实际发生了什么</label>
          <textarea id="j-outcome-${escapeHTML(item.id)}" name="outcome" class="textarea" rows="2" placeholder="尽量写客观事实与数据，而非事后找补…">${escapeHTML(item.outcome)}</textarea>
        </div>
        <div class="field-grid">
          <div class="field">
            <label class="field-label" for="j-accuracy-${escapeHTML(item.id)}">准确度自评</label>
            <select id="j-accuracy-${escapeHTML(item.id)}" name="accuracy" class="select">
              <option value="">请选择</option>
              ${ACCURACY_OPTIONS.map(
                (opt) => `<option value="${escapeHTML(opt)}"${item.accuracy === opt ? ' selected' : ''}>${escapeHTML(opt)}</option>`,
              ).join('')}
            </select>
          </div>
          <div class="field">
            <span class="field-label">贴认知偏差标签（多选，#7 心理学回测）</span>
            <div class="preset-row">
              ${BIAS_TAGS.map(
                (tag) => `
                  <label class="chip${selectedBiases.has(tag) ? ' is-active' : ''}">
                    <input type="checkbox" class="sr-only" name="biases" value="${escapeHTML(tag)}"${selectedBiases.has(tag) ? ' checked' : ''}>
                    <span>${escapeHTML(tag)}</span>
                  </label>
                `,
              ).join('')}
            </div>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="j-note-${escapeHTML(item.id)}">复盘总结与下次校准</label>
          <textarea id="j-note-${escapeHTML(item.id)}" name="reviewNote" class="textarea" rows="2" placeholder="当初漏看了哪条关键变量？下次做同类判断先检查什么？">${escapeHTML(item.reviewNote)}</textarea>
        </div>
        <div class="entry-actions">
          <button type="submit" class="btn-primary btn-sm">保存复盘</button>
          <button type="button" class="btn-ghost btn-sm" data-judgment-toggle-review="${escapeHTML(item.id)}">收起</button>
        </div>
      </form>
    `
    : '';

  return `
    <article class="entry-card" data-judgment-id="${escapeHTML(item.id)}">
      <div class="entry-header">
        <div>
          <h4 class="entry-title">${escapeHTML(item.title)}</h4>
          <div class="entry-meta">
            ${badgeHtml}
            <span>${escapeHTML(item.category || '选择')}</span>
            <span>预判 ${escapeHTML(item.predictedAt || '-')}</span>
            <span>回测 ${escapeHTML(item.reviewDueAt || '-')}</span>
            ${sampleTag}
          </div>
        </div>
        <div class="entry-actions">
          <button type="button" class="btn-secondary btn-sm" data-judgment-toggle-review="${escapeHTML(item.id)}">
            ${isOpen ? '收起复盘' : item.status === 'reviewed' ? '编辑复盘' : '回测复盘'}
          </button>
          <button type="button" class="btn-ghost btn-sm" data-judgment-ics="${escapeHTML(item.id)}">导出日历提醒 (.ics)</button>
          <button type="button" class="btn-danger btn-sm" data-judgment-delete="${escapeHTML(item.id)}">删除</button>
        </div>
      </div>
      <div class="entry-body">
        <p><strong>核心判断：</strong>${escapeHTML(item.thesis)}</p>
        ${item.reasoning ? `<p><strong>支持理由：</strong>${escapeHTML(item.reasoning)}</p>` : ''}
      </div>
      ${reviewSummary}
      ${reviewForm}
    </article>
  `;
}

function renderJudgmentList() {
  const filtersEl = document.getElementById('judgment-filters');
  const listEl = document.getElementById('judgment-list');
  if (!filtersEl || !listEl) return;

  const state = loadState();
  const today = todayKey();
  const all = state.judgments || [];

  const counts = { all: all.length, pending: 0, due: 0, reviewed: 0 };
  for (const item of all) {
    counts[getJudgmentBucket(item, today)] += 1;
  }

  const filterDefs = [
    { key: 'all', label: `全部 (${counts.all})` },
    { key: 'due', label: `到期可回测 (${counts.due})` },
    { key: 'pending', label: `待回测 (${counts.pending})` },
    { key: 'reviewed', label: `已复盘 (${counts.reviewed})` },
  ];

  filtersEl.innerHTML = filterDefs
    .map(
      (f) => `
        <button type="button" class="chip${judgmentFilter === f.key ? ' is-active' : ''}" aria-pressed="${judgmentFilter === f.key ? 'true' : 'false'}" data-judgment-filter="${f.key}">
          ${escapeHTML(f.label)}
        </button>
      `,
    )
    .join('');

  const bucketRank = { due: 0, pending: 1, reviewed: 2 };
  const filtered = all
    .filter((item) => judgmentFilter === 'all' || getJudgmentBucket(item, today) === judgmentFilter)
    .slice()
    .sort((a, b) => {
      const ra = bucketRank[getJudgmentBucket(a, today)];
      const rb = bucketRank[getJudgmentBucket(b, today)];
      if (ra !== rb) return ra - rb;
      if (ra === 2) return (b.reviewedAt || b.predictedAt || '').localeCompare(a.reviewedAt || a.predictedAt || '');
      return (a.reviewDueAt || '').localeCompare(b.reviewDueAt || '');
    });

  if (!filtered.length) {
    listEl.innerHTML = '<p class="empty-state">当前筛选下暂无判断记录。先写下一条真实判断，两个月后再来检验。</p>';
    return;
  }

  listEl.innerHTML = filtered.map((item) => renderJudgmentCard(item, today)).join('');
}

function renderJudgmentTool() {
  const root = document.getElementById('tool-judgment-root');
  if (!root) return;

  const today = todayKey();
  const defaultDue = addDaysToKey(today, 60);

  root.innerHTML = `
    <div class="tool-layout">
      <div class="tool-header">
        <h3>《判断日志》</h3>
        <p class="tool-intro">对应原则 #11 与 #7（心理学回测）。事后诸葛亮是认知进化的头号敌人：先白纸黑字写下判断与理由，两个月后用事实校准，并标出可能影响自己的认知偏差。</p>
      </div>
      <form id="judgment-form" class="tool-form">
        <div class="field-grid">
          <div class="field">
            <label class="field-label" for="judgment-title">标题 / 判断对象（行业、公司、人或事件）</label>
            <input id="judgment-title" name="title" class="input" type="text" required placeholder="例如：A 公司新业务下半年难以盈利">
          </div>
          <div class="field">
            <label class="field-label" for="judgment-category">分类</label>
            <select id="judgment-category" name="category" class="select">
              ${JUDGMENT_CATEGORIES.map((cat) => `<option value="${escapeHTML(cat)}">${escapeHTML(cat)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="judgment-thesis">我的核心判断（越可证伪越好）</label>
          <textarea id="judgment-thesis" name="thesis" class="textarea" rows="2" required placeholder="写明方向、条件或大致时间窗口，避免模棱两可的正确废话…"></textarea>
        </div>
        <div class="field">
          <label class="field-label" for="judgment-reasoning">支持理由与关键假设</label>
          <textarea id="judgment-reasoning" name="reasoning" class="textarea" rows="2" placeholder="有哪些客观事实支撑？哪个前提一旦不成立，我的判断就会推翻？"></textarea>
        </div>
        <div class="field-grid">
          <div class="field">
            <label class="field-label" for="judgment-predicted-at">预判日期</label>
            <input id="judgment-predicted-at" name="predictedAt" class="input" type="date" value="${escapeHTML(today)}">
          </div>
          <div class="field">
            <label class="field-label" for="judgment-due-at">回测日期（默认 +60 天）</label>
            <input id="judgment-due-at" name="reviewDueAt" class="input" type="date" value="${escapeHTML(defaultDue)}">
          </div>
        </div>
        <div class="entry-actions">
          <button type="submit" class="btn-primary">保存判断记录</button>
          <button type="reset" class="btn-ghost" id="judgment-reset-btn">清空草稿</button>
        </div>
      </form>
      <div id="judgment-filters" class="preset-row" role="group" aria-label="按回测状态筛选"></div>
      <div id="judgment-list" class="tool-list"></div>
    </div>
  `;

  renderJudgmentList();
}

function bindJudgmentEvents() {
  const root = document.getElementById('tool-judgment-root');
  if (!root) return;

  root.addEventListener('change', (event) => {
    const target = event.target;
    if (target.id === 'judgment-predicted-at' && !reviewDateManuallyEdited && target.value) {
      const dueInput = document.getElementById('judgment-due-at');
      if (dueInput) dueInput.value = addDaysToKey(target.value, 60);
      return;
    }
    if (target.id === 'judgment-due-at') {
      reviewDateManuallyEdited = true;
      return;
    }
    if (target.name === 'biases' && target.closest('[data-judgment-review-form]')) {
      target.closest('.chip')?.classList.toggle('is-active', target.checked);
    }
  });

  root.addEventListener('reset', (event) => {
    if (event.target.id === 'judgment-form') {
      reviewDateManuallyEdited = false;
      window.requestAnimationFrame(() => {
        const predicted = document.getElementById('judgment-predicted-at');
        const due = document.getElementById('judgment-due-at');
        const today = todayKey();
        if (predicted) predicted.value = today;
        if (due) due.value = addDaysToKey(today, 60);
      });
    }
  });

  root.addEventListener('submit', (event) => {
    const form = event.target;
    if (form.id === 'judgment-form') {
      event.preventDefault();
      const data = new FormData(form);
      const title = String(data.get('title') || '').trim();
      const thesis = String(data.get('thesis') || '').trim();
      if (!title || !thesis) {
        showToast('请至少填写标题和核心判断');
        return;
      }

      const today = todayKey();
      const predictedAt = String(data.get('predictedAt') || today);
      const reviewDueAt = String(data.get('reviewDueAt') || addDaysToKey(predictedAt, 60));

      const entry = {
        id: makeId('judgment'),
        title,
        category: String(data.get('category') || '选择'),
        thesis,
        reasoning: String(data.get('reasoning') || '').trim(),
        predictedAt,
        reviewDueAt,
        status: 'pending',
        outcome: '',
        accuracy: '',
        biases: [],
        reviewNote: '',
        reviewedAt: '',
        isSample: false,
      };

      updateState((draft) => {
        draft.judgments.unshift(entry);
      });

      form.reset();
      reviewDateManuallyEdited = false;
      renderJudgmentList();
      showToast('已保存预判，记得导出 .ics 或两个月后回测');
      return;
    }

    const reviewFormId = form.dataset.judgmentReviewForm;
    if (reviewFormId) {
      event.preventDefault();
      const data = new FormData(form);
      const outcome = String(data.get('outcome') || '').trim();
      const accuracy = String(data.get('accuracy') || '');
      const reviewNote = String(data.get('reviewNote') || '').trim();
      const biases = data.getAll('biases').map(String);

      updateState((draft) => {
        const target = draft.judgments.find((item) => item.id === reviewFormId);
        if (!target) return;
        target.outcome = outcome;
        target.accuracy = accuracy;
        target.biases = biases;
        target.reviewNote = reviewNote;
        target.status = 'reviewed';
        target.reviewedAt = todayKey();
      });

      openReviewIds.delete(reviewFormId);
      renderJudgmentList();
      showToast('复盘已保存，已完成一次认知校准');
    }
  });

  root.addEventListener('click', (event) => {
    const filterBtn = event.target.closest('[data-judgment-filter]');
    if (filterBtn) {
      judgmentFilter = filterBtn.dataset.judgmentFilter;
      renderJudgmentList();
      return;
    }

    const toggleBtn = event.target.closest('[data-judgment-toggle-review]');
    if (toggleBtn) {
      const id = toggleBtn.dataset.judgmentToggleReview;
      if (openReviewIds.has(id)) {
        openReviewIds.delete(id);
      } else {
        openReviewIds.add(id);
      }
      renderJudgmentList();
      return;
    }

    const icsBtn = event.target.closest('[data-judgment-ics]');
    if (icsBtn) {
      const id = icsBtn.dataset.judgmentIcs;
      const item = loadState().judgments.find((j) => j.id === id);
      if (!item) return;
      const ics = buildJudgmentICS(item);
      downloadFile(
        `judgment-review-${item.reviewDueAt || todayKey()}.ics`,
        ics,
        'text/calendar;charset=utf-8',
      );
      showToast('已导出回测日历提醒 (.ics)');
      return;
    }

    const deleteBtn = event.target.closest('[data-judgment-delete]');
    if (deleteBtn) {
      const id = deleteBtn.dataset.judgmentDelete;
      updateState((draft) => {
        draft.judgments = draft.judgments.filter((j) => j.id !== id);
      });
      openReviewIds.delete(id);
      renderJudgmentList();
      showToast('已删除该条判断记录');
    }
  });

  window.addEventListener('cognitive-os:judgment-added', () => {
    renderJudgmentList();
  });
}

/* ==========================================================================
   Tool 2: 《观念拆解》（#5 + #9）
   ========================================================================== */

function renderBeliefList() {
  const listEl = document.getElementById('belief-list');
  if (!listEl) return;

  const beliefs = loadState().beliefs || [];
  if (editingBeliefId && !beliefs.some((b) => b.id === editingBeliefId)) {
    editingBeliefId = null;
    updateBeliefFormMode();
  }
  if (!beliefs.length) {
    listEl.innerHTML = '<p class="empty-state">暂无观念拆解记录。点上方预设词条或填入一句你深信不疑的话开始拆解。</p>';
    return;
  }

  listEl.innerHTML = beliefs
    .map(
      (item) => `
        <article class="entry-card" data-belief-id="${escapeHTML(item.id)}">
          <div class="entry-header">
            <div>
              <h4 class="entry-title">「${escapeHTML(item.belief)}」</h4>
              <div class="entry-meta">
                <span>记录于 ${escapeHTML(item.createdAt || '-')}</span>
                ${item.isSample ? '<span class="module-tag">示例</span>' : ''}
              </div>
            </div>
            <div class="entry-actions">
              <button type="button" class="btn-secondary btn-sm" data-belief-edit="${escapeHTML(item.id)}">编辑</button>
              <button type="button" class="btn-danger btn-sm" data-belief-delete="${escapeHTML(item.id)}">删除</button>
            </div>
          </div>
          <div class="field-grid">
            <div class="entry-body">
              <p class="field-label">成立前提与边界</p>
              <p>${escapeHTML(item.conditions || '未填写')}</p>
            </div>
            <div class="entry-body">
              <p class="field-label">反例与证伪条件</p>
              <p>${escapeHTML(item.counterexample || '未填写')}</p>
            </div>
          </div>
          <p class="calc-note"><strong>升级表述：</strong>${escapeHTML(item.upgraded || '未填写')}</p>
        </article>
      `,
    )
    .join('');
}

function updateBeliefFormMode() {
  const submitBtn = document.getElementById('belief-submit-btn');
  const cancelBtn = document.getElementById('belief-cancel-edit-btn');
  if (submitBtn) submitBtn.textContent = editingBeliefId ? '更新拆解' : '保存拆解';
  if (cancelBtn) cancelBtn.hidden = !editingBeliefId;
}

function fillBeliefForm(values) {
  const fields = {
    'belief-text': values.belief || '',
    'belief-conditions': values.conditions || '',
    'belief-counterexample': values.counterexample || '',
    'belief-upgraded': values.upgraded || '',
  };
  for (const [id, val] of Object.entries(fields)) {
    const el = document.getElementById(id);
    if (el) el.value = val;
  }
}

function renderBeliefTool() {
  const root = document.getElementById('tool-belief-root');
  if (!root) return;

  root.innerHTML = `
    <div class="tool-layout">
      <div class="tool-header">
        <h3>《观念拆解》</h3>
        <p class="tool-intro">对应原则 #5（反面论证）与 #9（重审固有观念）。把一句你深信不疑的话拆成「成立前提」「反例与证伪」「升级表述」，避免用错地方。</p>
      </div>
      <div class="preset-row" role="group" aria-label="快速填入常见观念">
        <span class="field-label">常见预设：</span>
        ${BELIEF_PRESETS.map(
          (p) => `<button type="button" class="chip" data-belief-preset="${escapeHTML(p.id)}">${escapeHTML(p.belief)}</button>`,
        ).join('')}
      </div>
      <form id="belief-form" class="tool-form">
        <div class="field">
          <label class="field-label" for="belief-text">我过去深信的观念</label>
          <input id="belief-text" name="belief" class="input" type="text" required placeholder="例如：吃亏是福 / 多个朋友多条路">
        </div>
        <div class="field-grid">
          <div class="field">
            <label class="field-label" for="belief-conditions">成立前提与边界</label>
            <textarea id="belief-conditions" name="conditions" class="textarea" rows="3" placeholder="这句话在什么对象、环境或规则下才真正成立？"></textarea>
          </div>
          <div class="field">
            <label class="field-label" for="belief-counterexample">反例与证伪条件（什么情况下会害了我？）</label>
            <textarea id="belief-counterexample" name="counterexample" class="textarea" rows="3" placeholder="有哪些真实反例？盲目信奉这句话会付出什么代价？"></textarea>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="belief-upgraded">升级后的更准确表述</label>
          <textarea id="belief-upgraded" name="upgraded" class="textarea" rows="2" placeholder="加上边界条件后，重新写一句可指导行动的判断…"></textarea>
        </div>
        <div class="entry-actions">
          <button type="submit" id="belief-submit-btn" class="btn-primary">保存拆解</button>
          <button type="button" id="belief-cancel-edit-btn" class="btn-ghost" hidden>取消编辑</button>
        </div>
      </form>
      <div id="belief-list" class="tool-list"></div>
    </div>
  `;

  updateBeliefFormMode();
  renderBeliefList();
}

function bindBeliefEvents() {
  const root = document.getElementById('tool-belief-root');
  if (!root) return;

  root.addEventListener('click', (event) => {
    const presetBtn = event.target.closest('[data-belief-preset]');
    if (presetBtn) {
      const preset = BELIEF_PRESETS.find((p) => p.id === presetBtn.dataset.beliefPreset);
      if (!preset) return;
      editingBeliefId = null;
      updateBeliefFormMode();
      fillBeliefForm(preset);
      document.getElementById('belief-conditions')?.focus();
      showToast(`已填入「${preset.belief}」预设，可按自身经历改写`);
      return;
    }

    if (event.target.closest('#belief-cancel-edit-btn')) {
      editingBeliefId = null;
      document.getElementById('belief-form')?.reset();
      updateBeliefFormMode();
      return;
    }

    const editBtn = event.target.closest('[data-belief-edit]');
    if (editBtn) {
      const id = editBtn.dataset.beliefEdit;
      const item = loadState().beliefs.find((b) => b.id === id);
      if (!item) return;
      editingBeliefId = item.id;
      updateBeliefFormMode();
      fillBeliefForm(item);
      document.getElementById('belief-text')?.focus();
      return;
    }

    const deleteBtn = event.target.closest('[data-belief-delete]');
    if (deleteBtn) {
      const id = deleteBtn.dataset.beliefDelete;
      updateState((draft) => {
        draft.beliefs = draft.beliefs.filter((b) => b.id !== id);
      });
      if (editingBeliefId === id) {
        editingBeliefId = null;
        document.getElementById('belief-form')?.reset();
        updateBeliefFormMode();
      }
      renderBeliefList();
      showToast('已删除该条观念拆解');
    }
  });

  root.addEventListener('submit', (event) => {
    if (event.target.id !== 'belief-form') return;
    event.preventDefault();
    const form = event.target;
    const data = new FormData(form);
    const belief = String(data.get('belief') || '').trim();
    if (!belief) {
      showToast('请填写要拆解的观念');
      return;
    }

    const payload = {
      belief,
      conditions: String(data.get('conditions') || '').trim(),
      counterexample: String(data.get('counterexample') || '').trim(),
      upgraded: String(data.get('upgraded') || '').trim(),
    };

    if (editingBeliefId) {
      let updated = false;
      updateState((draft) => {
        const target = draft.beliefs.find((b) => b.id === editingBeliefId);
        if (target) {
          Object.assign(target, payload);
          updated = true;
        } else {
          draft.beliefs.unshift({
            id: makeId('belief'),
            ...payload,
            createdAt: todayKey(),
            isSample: false,
          });
        }
      });
      editingBeliefId = null;
      showToast(updated ? '已更新观念拆解' : '原记录已移除，已作为新拆解保存');
    } else {
      updateState((draft) => {
        draft.beliefs.unshift({
          id: makeId('belief'),
          ...payload,
          createdAt: todayKey(),
          isSample: false,
        });
      });
      showToast('已保存新的观念拆解');
    }

    form.reset();
    updateBeliefFormMode();
    renderBeliefList();
  });
}

/* ==========================================================================
   Tool 3: 《周日白纸复盘》（#13）
   ========================================================================== */

function stopSolitudeInterval() {
  if (solitudeTimer.intervalId !== null) {
    window.clearInterval(solitudeTimer.intervalId);
    solitudeTimer.intervalId = null;
  }
  solitudeTimer.running = false;
  solitudeTimer.endAt = null;
}

function updateSolitudeTimerUI() {
  const display = document.getElementById('solitude-timer-display');
  const toggleBtn = document.getElementById('solitude-timer-toggle');
  if (display) {
    display.textContent = formatTimer(solitudeTimer.remainingSeconds);
  }
  if (toggleBtn) {
    toggleBtn.textContent = solitudeTimer.running ? '暂停' : '开始';
  }
  for (const chip of document.querySelectorAll('[data-solitude-duration]')) {
    const mins = Number(chip.dataset.solitudeDuration);
    const active = mins === solitudeTimer.durationMinutes;
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-pressed', active ? 'true' : 'false');
  }
}

function startSolitudeTimer() {
  if (solitudeTimer.running) return;
  if (solitudeTimer.remainingSeconds <= 0) {
    solitudeTimer.remainingSeconds = solitudeTimer.durationMinutes * 60;
  }
  solitudeTimer.running = true;
  solitudeTimer.endAt = Date.now() + solitudeTimer.remainingSeconds * 1000;
  solitudeTimer.intervalId = window.setInterval(() => {
    const left = Math.ceil((solitudeTimer.endAt - Date.now()) / 1000);
    if (left <= 0) {
      solitudeTimer.remainingSeconds = 0;
      stopSolitudeInterval();
      updateSolitudeTimerUI();
      showToast('独处计时结束：收起白纸，锁定唯一最小行动');
      return;
    }
    solitudeTimer.remainingSeconds = left;
    updateSolitudeTimerUI();
  }, 500);
  updateSolitudeTimerUI();
}

function renderSolitudeLogs() {
  const wrap = document.getElementById('solitude-logs-wrap');
  if (!wrap) return;

  const logs = loadState().solitudeLogs || [];
  if (!logs.length) {
    wrap.innerHTML = '<p class="empty-state">暂无独处复盘存档。关掉手机和音乐，先安静写下本周最头疼的事。</p>';
    return;
  }

  wrap.innerHTML = `
    <details class="principle-item" open>
      <summary>
        <span class="principle-summary-content">
          <span class="principle-num">存档</span>
          <span class="principle-title">已保存的独处复盘（${logs.length} 条）</span>
        </span>
      </summary>
      <div class="tool-list" style="padding-block: var(--space-4);">
        ${logs
          .map(
            (log) => `
              <article class="entry-card" data-solitude-id="${escapeHTML(log.id)}">
                <div class="entry-header">
                  <div>
                    <h4 class="entry-title">${escapeHTML(log.topic || '未命名复盘')}</h4>
                    <div class="entry-meta">
                      <span>${escapeHTML(log.date || '-')}</span>
                      <span>专注 ${escapeHTML(log.durationMinutes)} 分钟</span>
                    </div>
                  </div>
                  <div class="entry-actions">
                    <button type="button" class="btn-danger btn-sm" data-solitude-delete="${escapeHTML(log.id)}">删除</button>
                  </div>
                </div>
                <div class="solitude-columns">
                  <div class="solitude-col">
                    <span class="field-label">客观困难</span>
                    <p class="entry-body">${escapeHTML(log.objective || '—')}</p>
                  </div>
                  <div class="solitude-col">
                    <span class="field-label">想象的困难</span>
                    <p class="entry-body">${escapeHTML(log.imagined || '—')}</p>
                  </div>
                  <div class="solitude-col">
                    <span class="field-label">硬造的困难</span>
                    <p class="entry-body">${escapeHTML(log.boundary || '—')}</p>
                  </div>
                </div>
                ${log.nextStep ? `<p class="calc-note"><strong>下一步唯一最小行动：</strong>${escapeHTML(log.nextStep)}</p>` : ''}
              </article>
            `,
          )
          .join('')}
      </div>
    </details>
  `;
}

function renderSolitudeTool() {
  const root = document.getElementById('tool-solitude-root');
  if (!root) return;

  const today = todayKey();
  root.innerHTML = `
    <div class="tool-layout">
      <div class="tool-header">
        <h3>《周日白纸复盘》</h3>
        <p class="tool-intro">对应原则 #13。不看手机、不听音乐，把最近最头疼的事摊开到三栏里：客观问题找方案，想象问题停反刍，边界问题学会拒绝。</p>
      </div>
      <div class="solitude-timer" aria-label="安静独处计时器">
        <div>
          <p class="field-label">断网独处计时</p>
          <div id="solitude-timer-display" class="timer-display">${formatTimer(solitudeTimer.remainingSeconds)}</div>
        </div>
        <div class="timer-controls">
          <div class="preset-row" role="group" aria-label="选择独处时长">
            ${SOLITUDE_DURATIONS.map(
              (mins) => `
                <button type="button" class="chip${solitudeTimer.durationMinutes === mins ? ' is-active' : ''}" aria-pressed="${solitudeTimer.durationMinutes === mins ? 'true' : 'false'}" data-solitude-duration="${mins}">
                  ${mins} 分钟
                </button>
              `,
            ).join('')}
          </div>
          <button type="button" id="solitude-timer-toggle" class="btn-primary btn-sm">${solitudeTimer.running ? '暂停' : '开始'}</button>
          <button type="button" id="solitude-timer-reset" class="btn-ghost btn-sm">重置</button>
        </div>
      </div>
      <form id="solitude-form" class="tool-form">
        <div class="field-grid">
          <div class="field">
            <label class="field-label" for="solitude-date">日期</label>
            <input id="solitude-date" name="date" class="input" type="date" value="${escapeHTML(today)}">
          </div>
          <div class="field">
            <label class="field-label" for="solitude-topic">最近最头疼的事情 / 主题</label>
            <input id="solitude-topic" name="topic" class="input" type="text" required placeholder="例如：年底是否要换工作 / 和合伙人沟通分工">
          </div>
        </div>
        <div class="solitude-columns">
          <div class="solitude-col field">
            <label class="field-label" for="solitude-objective">1. 客观存在的困难</label>
            <textarea id="solitude-objective" name="objective" class="textarea" rows="5" placeholder="需要真实资源、时间或具体方案解决的部分…"></textarea>
          </div>
          <div class="solitude-col field">
            <label class="field-label" for="solitude-imagined">2. 自己想象出来的困难</label>
            <textarea id="solitude-imagined" name="imagined" class="textarea" rows="5" placeholder="还没发生却提前内耗的假设——写出来并停下反刍…"></textarea>
          </div>
          <div class="solitude-col field">
            <label class="field-label" for="solitude-boundary">3. 为顾及别人感受硬造的困难</label>
            <textarea id="solitude-boundary" name="boundary" class="textarea" rows="5" placeholder="因为不敢拒绝或怕别人失望而揽下来的负担——设定边界…"></textarea>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="solitude-next-step">下一步唯一最小行动</label>
          <input id="solitude-next-step" name="nextStep" class="input" type="text" placeholder="今天或明天 15 分钟内就能做完的第一小步…">
        </div>
        <div class="entry-actions">
          <button type="submit" class="btn-primary">保存本次复盘</button>
        </div>
      </form>
      <div id="solitude-logs-wrap"></div>
    </div>
  `;

  updateSolitudeTimerUI();
  renderSolitudeLogs();
}

function bindSolitudeEvents() {
  const root = document.getElementById('tool-solitude-root');
  if (!root) return;

  root.addEventListener('click', (event) => {
    const durBtn = event.target.closest('[data-solitude-duration]');
    if (durBtn) {
      const mins = Number(durBtn.dataset.solitudeDuration);
      stopSolitudeInterval();
      solitudeTimer.durationMinutes = mins;
      solitudeTimer.remainingSeconds = mins * 60;
      updateSolitudeTimerUI();
      return;
    }

    if (event.target.closest('#solitude-timer-toggle')) {
      if (solitudeTimer.running) {
        if (solitudeTimer.endAt) {
          solitudeTimer.remainingSeconds = Math.max(0, Math.ceil((solitudeTimer.endAt - Date.now()) / 1000));
        }
        stopSolitudeInterval();
        updateSolitudeTimerUI();
      } else {
        startSolitudeTimer();
      }
      return;
    }

    if (event.target.closest('#solitude-timer-reset')) {
      stopSolitudeInterval();
      solitudeTimer.remainingSeconds = solitudeTimer.durationMinutes * 60;
      updateSolitudeTimerUI();
      return;
    }

    const deleteBtn = event.target.closest('[data-solitude-delete]');
    if (deleteBtn) {
      const id = deleteBtn.dataset.solitudeDelete;
      updateState((draft) => {
        draft.solitudeLogs = draft.solitudeLogs.filter((s) => s.id !== id);
      });
      renderSolitudeLogs();
      showToast('已删除该条独处复盘');
    }
  });

  root.addEventListener('submit', (event) => {
    if (event.target.id !== 'solitude-form') return;
    event.preventDefault();
    const form = event.target;
    const data = new FormData(form);
    const topic = String(data.get('topic') || '').trim();
    if (!topic) {
      showToast('请先写下复盘主题');
      return;
    }

    const entry = {
      id: makeId('solitude'),
      date: String(data.get('date') || todayKey()),
      topic,
      objective: String(data.get('objective') || '').trim(),
      imagined: String(data.get('imagined') || '').trim(),
      boundary: String(data.get('boundary') || '').trim(),
      nextStep: String(data.get('nextStep') || '').trim(),
      durationMinutes: solitudeTimer.durationMinutes,
      createdAt: todayKey(),
      isSample: false,
    };

    updateState((draft) => {
      draft.solitudeLogs.unshift(entry);
    });

    form.reset();
    const dateInput = document.getElementById('solitude-date');
    if (dateInput) dateInput.value = todayKey();
    renderSolitudeLogs();
    showToast('已保存本次白纸复盘');
  });
}

/* ==========================================================================
   Tool 4: 《真实生意账本计算器》（#6）
   ========================================================================== */

function computeBusinessMetrics(d) {
  const rent = Number(d.rent) || 0;
  const labor = Number(d.labor) || 0;
  const utilities = Number(d.utilities) || 0;
  const avgPrice = Number(d.avgPrice);
  const marginPct = Number(d.marginPct);
  const daysOpen = Number(d.daysOpen);
  const dailyOrders = Number(d.dailyOrders) || 0;

  const fixedCost = Math.max(0, rent) + Math.max(0, labor) + Math.max(0, utilities);

  if (!Number.isFinite(avgPrice) || avgPrice <= 0) {
    return { valid: false, reason: '客单价必须大于 0 元，才能计算毛利与保本线。', fixedCost };
  }
  if (!Number.isFinite(marginPct) || marginPct <= 0 || marginPct > 100) {
    return { valid: false, reason: '毛利率需在 0%～100% 之间（且大于 0%），否则每单无法贡献固定成本。', fixedCost };
  }
  if (!Number.isFinite(daysOpen) || daysOpen <= 0 || daysOpen > 31) {
    return { valid: false, reason: '每月营业天数需在 1～31 天之间。', fixedCost };
  }

  const unitGross = avgPrice * (marginPct / 100);
  const breakevenMonthly = Math.ceil(fixedCost / unitGross);
  const breakevenDaily = Math.ceil(breakevenMonthly / daysOpen);

  const safeDailyOrders = Math.max(0, dailyOrders);
  const estMonthlyRevenue = safeDailyOrders * daysOpen * avgPrice;
  const estMonthlyGross = safeDailyOrders * daysOpen * unitGross;
  const estMonthlyProfit = estMonthlyGross - fixedCost;

  const ratioPct =
    breakevenDaily > 0
      ? Math.round((safeDailyOrders / breakevenDaily) * 100)
      : safeDailyOrders > 0
        ? 100
        : 0;

  // Sensitivity 1: avgPrice drops 10%
  const lowerPriceUnitGross = avgPrice * 0.9 * (marginPct / 100);
  const lowerPriceDailyBE =
    lowerPriceUnitGross > 0 ? Math.ceil(fixedCost / lowerPriceUnitGross / daysOpen) : null;
  const deltaLowerPrice = lowerPriceDailyBE !== null ? lowerPriceDailyBE - breakevenDaily : null;

  // Sensitivity 2: margin drops 5 percentage points
  const lowerMargin = marginPct - 5;
  const lowerMarginDailyBE =
    lowerMargin > 0 ? Math.ceil(fixedCost / (avgPrice * (lowerMargin / 100)) / daysOpen) : null;

  return {
    valid: true,
    fixedCost,
    unitGross,
    breakevenMonthly,
    breakevenDaily,
    safeDailyOrders,
    estMonthlyRevenue,
    estMonthlyProfit,
    ratioPct,
    deltaLowerPrice,
    lowerPrice: avgPrice * 0.9,
    lowerMarginDailyBE,
    lowerMargin,
  };
}

function updateBusinessOutputs() {
  const m = computeBusinessMetrics(businessDraft);
  const setOut = (key, text, colorVar = '') => {
    const el = document.querySelector(`[data-calc-out="${key}"]`);
    if (!el) return;
    el.textContent = text;
    if (colorVar) {
      el.style.color = colorVar;
    } else {
      el.style.color = '';
    }
  };

  setOut('fixedCost', formatYuan(m.fixedCost));

  const fill = document.getElementById('breakeven-fill');
  if (!m.valid) {
    setOut('unitGross', '—');
    setOut('breakevenMonthly', '—');
    setOut('breakevenDaily', '—');
    setOut('estMonthlyRevenue', '—');
    setOut('estMonthlyProfit', '—');
    setOut('meterLabel', '参数待修正');
    setOut('sensitivity', m.reason);
    if (fill) {
      fill.style.width = '0%';
      fill.style.backgroundColor = 'var(--danger)';
    }
    return;
  }

  setOut('unitGross', formatYuan(m.unitGross, 2));
  setOut('breakevenMonthly', `${m.breakevenMonthly.toLocaleString('zh-CN')} 单`);
  setOut('breakevenDaily', `${m.breakevenDaily.toLocaleString('zh-CN')} 单/天`);
  setOut('estMonthlyRevenue', formatYuan(m.estMonthlyRevenue));
  const profitPrefix = m.estMonthlyProfit > 0 ? '+' : '';
  setOut(
    'estMonthlyProfit',
    `${profitPrefix}${formatYuan(Math.round(m.estMonthlyProfit))}`,
    m.estMonthlyProfit >= 0 ? 'var(--jade)' : 'var(--danger)',
  );

  const gap = m.safeDailyOrders - m.breakevenDaily;
  const clampedPct = Math.min(100, Math.max(0, m.ratioPct));
  if (fill) {
    fill.style.width = `${clampedPct}%`;
    fill.style.backgroundColor = gap >= 0 ? 'var(--jade)' : 'var(--accent)';
  }
  setOut(
    'meterLabel',
    gap >= 0
      ? `预计单量达保本线的 ${m.ratioPct}%（安全边际 +${gap} 单/天）`
      : `预计单量为保本线的 ${m.ratioPct}%（距离保本还差 ${Math.abs(gap)} 单/天）`,
  );

  const sensParts = [];
  if (m.deltaLowerPrice !== null) {
    sensParts.push(
      `若客单价下降 10%（至 ${formatYuan(m.lowerPrice, 1)}），日均需多卖 ${m.deltaLowerPrice} 单才能保本`,
    );
  }
  if (m.lowerMarginDailyBE !== null) {
    sensParts.push(
      `若毛利率下降 5 个百分点（至 ${m.lowerMargin}%），日均保本升至 ${m.lowerMarginDailyBE} 单`,
    );
  }
  setOut(
    'sensitivity',
    sensParts.length ? `敏感度提示：${sensParts.join('；')}。` : '敏感度提示：当前毛利过薄，微小波动即可导致亏损。',
  );
}

function fillBusinessInputs(data) {
  businessDraft = {
    name: data.name || '',
    rent: Number(data.rent) || 0,
    labor: Number(data.labor) || 0,
    utilities: Number(data.utilities) || 0,
    avgPrice: Number(data.avgPrice) || 0,
    marginPct: Number(data.marginPct) || 0,
    daysOpen: Number(data.daysOpen) || 30,
    dailyOrders: Number(data.dailyOrders) || 0,
    notes: data.notes || '',
  };

  const map = {
    'biz-name': businessDraft.name,
    'biz-rent': businessDraft.rent,
    'biz-labor': businessDraft.labor,
    'biz-utilities': businessDraft.utilities,
    'biz-avg-price': businessDraft.avgPrice,
    'biz-margin-pct': businessDraft.marginPct,
    'biz-days-open': businessDraft.daysOpen,
    'biz-daily-orders': businessDraft.dailyOrders,
    'biz-notes': businessDraft.notes,
  };
  for (const [id, val] of Object.entries(map)) {
    const el = document.getElementById(id);
    if (el) el.value = String(val);
  }
  updateBusinessOutputs();
}

function renderBusinessList() {
  const listEl = document.getElementById('business-list');
  if (!listEl) return;

  const list = loadState().businesses || [];
  if (!list.length) {
    listEl.innerHTML = '<p class="empty-state">暂无保存的生意账本案例。试试点击预设，或算一家你家楼下的真实小店。</p>';
    return;
  }

  listEl.innerHTML = list
    .map((biz) => {
      const m = computeBusinessMetrics(biz);
      const profitText = m.valid
        ? `${m.estMonthlyProfit > 0 ? '+' : ''}${formatYuan(Math.round(m.estMonthlyProfit))}/月`
        : '参数无效';
      const profitColor = m.valid ? (m.estMonthlyProfit >= 0 ? 'var(--jade)' : 'var(--danger)') : 'var(--text-muted)';
      return `
        <article class="entry-card" data-biz-id="${escapeHTML(biz.id)}">
          <div class="entry-header">
            <div>
              <h4 class="entry-title">${escapeHTML(biz.name)}</h4>
              <div class="entry-meta">
                <span>固定成本 ${escapeHTML(formatYuan(m.fixedCost))}/月</span>
                <span>保本 ${m.valid ? `${escapeHTML(m.breakevenDaily)} 单/天` : '—'}</span>
                <span style="color: ${profitColor}; font-weight: 600;">预计净利 ${escapeHTML(profitText)}</span>
                ${biz.isSample ? '<span class="module-tag">示例</span>' : ''}
              </div>
            </div>
            <div class="entry-actions">
              <button type="button" class="btn-secondary btn-sm" data-biz-load="${escapeHTML(biz.id)}">载入对比</button>
              <button type="button" class="btn-danger btn-sm" data-biz-delete="${escapeHTML(biz.id)}">删除</button>
            </div>
          </div>
          ${biz.notes ? `<p class="entry-body">${escapeHTML(biz.notes)}</p>` : ''}
        </article>
      `;
    })
    .join('');
}

function renderBusinessTool() {
  const root = document.getElementById('tool-business-root');
  if (!root) return;

  root.innerHTML = `
    <div class="tool-layout">
      <div class="tool-header">
        <h3>《真实生意账本计算器》</h3>
        <p class="tool-intro">对应原则 #6。少看教你暴富的短视频，动手把楼下小店的房租、人工、毛利率和保本线算一遍，再看为什么隔壁半年倒闭而它活了十年。</p>
      </div>
      <div class="preset-row" role="group" aria-label="生意参考预设">
        <span class="field-label">一键套用样本：</span>
        ${BUSINESS_PRESETS.map(
          (p) => `<button type="button" class="chip" data-biz-preset="${escapeHTML(p.id)}">${escapeHTML(p.name)}</button>`,
        ).join('')}
      </div>
      <div class="calc-grid">
        <form id="business-form" class="calc-inputs">
          <div class="field">
            <label class="field-label" for="biz-name">生意名称</label>
            <input id="biz-name" name="name" class="input" type="text" value="${escapeHTML(businessDraft.name)}" required placeholder="例如：小区门口早餐铺">
          </div>
          <div class="field-grid">
            <div class="field">
              <label class="field-label" for="biz-rent">月房租（元）</label>
              <input id="biz-rent" name="rent" class="input" type="number" min="0" step="100" value="${escapeHTML(businessDraft.rent)}">
            </div>
            <div class="field">
              <label class="field-label" for="biz-labor">月人工总成本（元）</label>
              <input id="biz-labor" name="labor" class="input" type="number" min="0" step="100" value="${escapeHTML(businessDraft.labor)}">
            </div>
            <div class="field">
              <label class="field-label" for="biz-utilities">月水电杂费（元）</label>
              <input id="biz-utilities" name="utilities" class="input" type="number" min="0" step="100" value="${escapeHTML(businessDraft.utilities)}">
            </div>
            <div class="field">
              <label class="field-label" for="biz-days-open">每月营业天数</label>
              <input id="biz-days-open" name="daysOpen" class="input" type="number" min="1" max="31" step="1" value="${escapeHTML(businessDraft.daysOpen)}">
            </div>
            <div class="field">
              <label class="field-label" for="biz-avg-price">客单价（元）</label>
              <input id="biz-avg-price" name="avgPrice" class="input" type="number" min="0" step="any" value="${escapeHTML(businessDraft.avgPrice)}">
            </div>
            <div class="field">
              <label class="field-label" for="biz-margin-pct">毛利率（%）</label>
              <input id="biz-margin-pct" name="marginPct" class="input" type="number" min="0" max="100" step="any" value="${escapeHTML(businessDraft.marginPct)}">
            </div>
          </div>
          <div class="field">
            <label class="field-label" for="biz-daily-orders">预计日均客流 / 单量</label>
            <input id="biz-daily-orders" name="dailyOrders" class="input" type="number" min="0" step="any" value="${escapeHTML(businessDraft.dailyOrders)}">
          </div>
          <div class="field">
            <label class="field-label" for="biz-notes">对比观察（为什么隔壁倒闭了，这家能活十年？）</label>
            <textarea id="biz-notes" name="notes" class="textarea" rows="2" placeholder="记下你观察到的复购、损耗、动线或出餐速度差异…">${escapeHTML(businessDraft.notes)}</textarea>
          </div>
          <div class="entry-actions">
            <button type="submit" class="btn-primary">保存此生意案例</button>
          </div>
        </form>

        <div class="calc-results">
          <div class="kpi-grid">
            <div class="kpi-card">
              <span class="kpi-label">月固定成本</span>
              <span class="kpi-value" data-calc-out="fixedCost">—</span>
              <span class="kpi-sub">房租 + 人工 + 水电杂费</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">每单毛利额</span>
              <span class="kpi-value" data-calc-out="unitGross">—</span>
              <span class="kpi-sub">客单价 × 毛利率</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">月保本单量</span>
              <span class="kpi-value" data-calc-out="breakevenMonthly">—</span>
              <span class="kpi-sub">固定成本 ÷ 每单毛利</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">日均保本单量</span>
              <span class="kpi-value" data-calc-out="breakevenDaily">—</span>
              <span class="kpi-sub">每天最低要卖出</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">预计月营收</span>
              <span class="kpi-value" data-calc-out="estMonthlyRevenue">—</span>
              <span class="kpi-sub">不含损耗与促销补贴</span>
            </div>
            <div class="kpi-card">
              <span class="kpi-label">预计月净利润</span>
              <span class="kpi-value" data-calc-out="estMonthlyProfit">—</span>
              <span class="kpi-sub">税前粗估现金利润</span>
            </div>
          </div>
          <div class="field">
            <span class="field-label" data-calc-out="meterLabel">盈亏平衡对比</span>
            <div class="breakeven-meter" aria-hidden="true">
              <div id="breakeven-fill" class="breakeven-fill" style="width: 0%;"></div>
            </div>
          </div>
          <p class="calc-note" data-calc-out="sensitivity"></p>
        </div>
      </div>
      <div id="business-list" class="tool-list"></div>
    </div>
  `;

  updateBusinessOutputs();
  renderBusinessList();
}

function bindBusinessEvents() {
  const root = document.getElementById('tool-business-root');
  if (!root) return;

  root.addEventListener('input', (event) => {
    const el = event.target;
    if (!el.closest('#business-form') || !el.name) return;
    if (el.type === 'number') {
      businessDraft[el.name] = el.value === '' ? NaN : Number(el.value);
    } else {
      businessDraft[el.name] = el.value;
    }
    updateBusinessOutputs();
  });

  root.addEventListener('click', (event) => {
    const presetBtn = event.target.closest('[data-biz-preset]');
    if (presetBtn) {
      const preset = BUSINESS_PRESETS.find((p) => p.id === presetBtn.dataset.bizPreset);
      if (!preset) return;
      fillBusinessInputs(preset);
      showToast(`已载入「${preset.name}」参数`);
      return;
    }

    const loadBtn = event.target.closest('[data-biz-load]');
    if (loadBtn) {
      const biz = loadState().businesses.find((b) => b.id === loadBtn.dataset.bizLoad);
      if (!biz) return;
      fillBusinessInputs(biz);
      document.getElementById('biz-name')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast(`已载入「${biz.name}」供对比`);
      return;
    }

    const delBtn = event.target.closest('[data-biz-delete]');
    if (delBtn) {
      const id = delBtn.dataset.bizDelete;
      updateState((draft) => {
        draft.businesses = draft.businesses.filter((b) => b.id !== id);
      });
      renderBusinessList();
      showToast('已删除该生意账本案例');
    }
  });

  root.addEventListener('submit', (event) => {
    if (event.target.id !== 'business-form') return;
    event.preventDefault();
    const form = event.target;
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    if (!name) {
      showToast('请先填写生意名称');
      return;
    }

    const entry = {
      id: makeId('biz'),
      name,
      rent: Math.max(0, Number(data.get('rent')) || 0),
      labor: Math.max(0, Number(data.get('labor')) || 0),
      utilities: Math.max(0, Number(data.get('utilities')) || 0),
      avgPrice: Math.max(0, Number(data.get('avgPrice')) || 0),
      marginPct: Number(data.get('marginPct')) || 0,
      daysOpen: Math.min(31, Math.max(1, Number(data.get('daysOpen')) || 30)),
      dailyOrders: Math.max(0, Number(data.get('dailyOrders')) || 0),
      notes: String(data.get('notes') || '').trim(),
      createdAt: todayKey(),
      isSample: false,
    };

    updateState((draft) => {
      draft.businesses.unshift(entry);
    });

    renderBusinessList();
    showToast(`已保存「${name}」账本案例`);
  });
}

/* ==========================================================================
   Tool 5: 《30 天问题库 · 四门学科书单 · 传记模板》（#1、#3、#7）
   ========================================================================== */

function renderQuestionGuideHTML(guide) {
  if (!guide) return '';
  return `
    <div class="q-guide-box">
      <div class="q-guide-block">
        <h5 class="q-analysis-subtitle">核心因果框架</h5>
        <p class="q-guide-framework">${escapeHTML(guide.coreFramework)}</p>
      </div>
      <div class="q-guide-block">
        <h5 class="q-analysis-subtitle">常见思维误区</h5>
        <ul class="q-guide-list">
          ${(guide.commonTraps || []).map((t) => `<li>${escapeHTML(t)}</li>`).join('')}
        </ul>
      </div>
      <div class="q-guide-block">
        <h5 class="q-analysis-subtitle">反面追问（再想深一层）</h5>
        <ul class="q-followup-list">
          ${(guide.followUps || []).map((f) => `<li>${escapeHTML(f)}</li>`).join('')}
        </ul>
      </div>
    </div>
  `;
}

function renderQuestionAnalysisPanel(q, entry) {
  const showAnalyzed = Boolean(entry.analyzed);
  const showUnlocked = Boolean(entry.unlocked);
  if (!showAnalyzed && !showUnlocked) return '';

  const guide = QUESTION_GUIDES[q.id] || null;
  const actionsHTML = `
    <div class="q-analysis-actions">
      <button type="button" class="btn-primary btn-sm" data-q-to-judgment="${escapeHTML(q.id)}">转成 60 天验证判断 →</button>
      <button type="button" class="btn-secondary btn-sm" data-q-copy-prompt="${escapeHTML(q.id)}">复制 AI 审稿 Prompt</button>
    </div>
    <p class="q-honest-note">本地规则诊断帮你查变量盲区与情绪词；如需逐句逻辑推演，可点「复制 AI 审稿 Prompt」交给常用 AI。</p>
  `;

  if (showAnalyzed) {
    const analysis = analyzeQuestionNote(q, entry.note);
    if (analysis.valid) {
      const checkIcon = (status) => (status === 'pass' ? '✓' : status === 'warn' ? '!' : '×');
      const dimChipsHTML = [
        ...analysis.coveredDimensions.map(
          (d) => `<span class="q-dim-chip is-hit" title="已触及关键词：${escapeHTML(d.matchedKeywords.slice(0, 4).join('、'))}">✓ ${escapeHTML(d.label)}</span>`,
        ),
        ...analysis.missingDimensions.map(
          (d) => `<span class="q-dim-chip is-miss">! 待补：${escapeHTML(d.label)}</span>`,
        ),
      ].join('');

      const missingNotesHTML = analysis.missingDimensions.length
        ? `
          <div class="q-analysis-block">
            <h5 class="q-analysis-subtitle">遗漏变量为什么重要</h5>
            <ul class="q-missing-notes">
              ${analysis.missingDimensions
                .map((d) => `<li><strong>${escapeHTML(d.label)}：</strong>${escapeHTML(d.why)}</li>`)
                .join('')}
            </ul>
          </div>
        `
        : '';

      const checksHTML = analysis.checks
        .map(
          (c) => `
            <div class="q-check-row">
              <span class="q-check-status is-${escapeHTML(c.status)}" aria-hidden="true">${checkIcon(c.status)}</span>
              <div class="q-check-body">
                <div class="q-check-label">${escapeHTML(c.label)}</div>
                <div class="q-check-detail">${escapeHTML(c.detail)}</div>
              </div>
              <span class="q-check-pts">${c.points} / ${c.max}</span>
            </div>
          `,
        )
        .join('');

      const suggestionsHTML = analysis.suggestions.length
        ? `
          <div class="q-analysis-block">
            <h5 class="q-analysis-subtitle">优先打磨建议</h5>
            <ul class="q-suggestions">
              ${analysis.suggestions.map((s) => `<li>${escapeHTML(s)}</li>`).join('')}
            </ul>
          </div>
        `
        : '';

      return `
        <div class="q-analysis-panel" data-q-analysis="${escapeHTML(q.id)}">
          <div class="q-analysis-head">
            <div class="q-score-display">
              <span class="q-score-num">${analysis.score}</span>
              <span class="q-score-unit">/ 100 分</span>
              <span class="q-score-pill ${escapeHTML(analysis.tierClass)}">${escapeHTML(analysis.tier)}</span>
            </div>
            <span class="q-analysis-meta">${analysis.charCount} 字 · 变量 ${analysis.coveredDimensions.length}/${analysis.coveredDimensions.length + analysis.missingDimensions.length}</span>
          </div>
          <div class="q-analysis-block">
            <h5 class="q-analysis-subtitle">关键变量覆盖度（50 分）</h5>
            <div class="q-dim-list">${dimChipsHTML}</div>
          </div>
          ${missingNotesHTML}
          <div class="q-analysis-block">
            <h5 class="q-analysis-subtitle">四维认知检查（50 分）</h5>
            <div class="q-check-list">${checksHTML}</div>
          </div>
          ${suggestionsHTML}
          ${renderQuestionGuideHTML(analysis.guide)}
          ${actionsHTML}
        </div>
      `;
    }
  }

  return `
    <div class="q-analysis-panel" data-q-analysis="${escapeHTML(q.id)}">
      <p class="q-skip-note">已跳过自检直接解锁参考框架；补写至少 ${MIN_NOTE_CHARS} 字笔记后，可随时点「分析并解锁框架」进行结构体检。</p>
      ${renderQuestionGuideHTML(guide)}
      ${actionsHTML}
    </div>
  `;
}

function renderStudyQuestionsSection() {
  const wrap = document.getElementById('study-questions-section');
  if (!wrap) return;

  const state = loadState();
  const notes = state.questionNotes || {};
  const doneCount = THIRTY_DAY_QUESTIONS.filter((q) => notes[q.id]?.done).length;

  const filtered = THIRTY_DAY_QUESTIONS.filter(
    (q) => questionCategoryFilter === '全部' || q.category === questionCategoryFilter,
  );

  wrap.innerHTML = `
    <div class="tool-header">
      <div class="entry-header">
        <h3>30 天 #1 切身利益问题库</h3>
        <span class="entry-meta">已研究 ${doneCount} / ${THIRTY_DAY_QUESTIONS.length}</span>
      </div>
      <p class="tool-intro">每天花 30 分钟先写下自己的独立判断，再点「分析并解锁框架」查变量盲区、情绪词与参考因果模型。</p>
    </div>
    <div class="preset-row" role="group" aria-label="按问题类别筛选">
      ${QUESTION_CATEGORIES.map((cat) => {
        const count =
          cat === '全部'
            ? THIRTY_DAY_QUESTIONS.length
            : THIRTY_DAY_QUESTIONS.filter((q) => q.category === cat).length;
        const active = questionCategoryFilter === cat;
        return `
          <button type="button" class="chip${active ? ' is-active' : ''}" aria-pressed="${active ? 'true' : 'false'}" data-q-cat="${escapeHTML(cat)}">
            ${escapeHTML(cat)} (${count})
          </button>
        `;
      }).join('')}
    </div>
    <div class="question-grid">
      ${filtered
        .map((q) => {
          const entry = notes[q.id] || {
            note: '',
            done: false,
            updatedAt: '',
            analyzed: false,
            unlocked: false,
            lastScore: null,
          };
          const isOpen = openQuestionNoteIds.has(q.id);
          const showShortWarn =
            shortWarningQIds.has(q.id) && !entry.analyzed && !entry.unlocked;
          const hasScore = entry.analyzed && entry.lastScore !== null && entry.lastScore !== undefined;
          const scoreCls =
            entry.lastScore >= 65 ? 'is-done' : entry.lastScore >= 45 ? 'is-mid' : 'is-pending';
          const scorePill = hasScore
            ? `<span class="q-score-pill ${scoreCls}">体检 ${entry.lastScore} 分</span>`
            : '';
          const analyzeLabel = entry.analyzed ? '重新分析' : '分析并解锁框架';
          const summaryLabel =
            entry.analyzed || entry.unlocked
              ? '展开笔记与分析报告'
              : entry.note?.trim()
                ? '展开/编辑笔记（已有记录）'
                : '写研究笔记';

          return `
            <article class="question-card" data-q-id="${escapeHTML(q.id)}">
              <div class="entry-header">
                <span class="question-cat">DAY ${String(q.day).padStart(2, '0')} · ${escapeHTML(q.category)}</span>
                <div class="q-header-right">
                  ${scorePill}
                  <label class="checkbox-row" style="font-size: var(--text-xs);">
                    <input type="checkbox" data-q-done="${escapeHTML(q.id)}"${entry.done ? ' checked' : ''}>
                    <span>已研究</span>
                  </label>
                </div>
              </div>
              <p class="question-text">${escapeHTML(q.question)}</p>
              <p class="tool-intro"><strong>研究切入点：</strong>${escapeHTML(q.angle)}</p>
              <details${isOpen ? ' open' : ''} data-q-details="${escapeHTML(q.id)}">
                <summary class="btn-ghost btn-sm" style="display: inline-flex; padding-inline: 0.4rem;">
                  ${summaryLabel}
                </summary>
                <div class="field" style="margin-block-start: 0.5rem;">
                  <textarea class="textarea" rows="3" data-q-note="${escapeHTML(q.id)}" placeholder="先写出你认为的核心变量、数据/案例支撑、反面条件和行动启发（至少 ${MIN_NOTE_CHARS} 字）…">${escapeHTML(entry.note)}</textarea>
                  <div class="entry-actions" style="justify-content: space-between; align-items: center;">
                    <span class="entry-meta" data-q-saved="${escapeHTML(q.id)}">${entry.updatedAt ? `已保存 · ${escapeHTML(entry.updatedAt)}` : '自动保存在本地'}</span>
                    <div class="q-actions-group">
                      <button type="button" class="btn-secondary btn-sm" data-q-save="${escapeHTML(q.id)}">保存笔记</button>
                      <button type="button" class="btn-primary btn-sm" data-q-analyze="${escapeHTML(q.id)}">${analyzeLabel}</button>
                    </div>
                  </div>
                </div>
                ${
                  showShortWarn
                    ? `
                      <div class="q-short-warn" role="status">
                        <p>请先写下至少 ${MIN_NOTE_CHARS} 字独立思考再触发诊断，防止先看答案不思考。</p>
                        <button type="button" class="btn-ghost btn-sm" data-q-unlock="${escapeHTML(q.id)}">跳过思考直接看框架</button>
                      </div>
                    `
                    : ''
                }
                ${renderQuestionAnalysisPanel(q, entry)}
              </details>
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

function renderStudyReadingSection() {
  const wrap = document.getElementById('study-reading-section');
  if (!wrap) return;

  const progress = loadState().readingProgress || {};

  wrap.innerHTML = `
    <div class="tool-header">
      <h3>四门学科书单与进度追踪（#7）</h3>
      <p class="tool-intro">一次只主攻一门，读完立刻配一个真实小动作，防止陷入「看书很爽」的输入幻觉。</p>
    </div>
    <div class="reading-grid">
      ${READING_LIST.map(
        (disc) => `
          <article class="reading-card">
            <div class="entry-header">
              <div>
                <h4 class="entry-title">${escapeHTML(disc.discipline)}</h4>
                <div class="entry-meta">
                  <span>${escapeHTML(disc.timeline)}</span>
                  <span>${escapeHTML(disc.principles)}</span>
                </div>
              </div>
            </div>
            <p class="entry-body">${escapeHTML(disc.purpose)}</p>
            <div class="concept-chips">
              ${disc.concepts.map((c) => `<span class="module-tag">${escapeHTML(c)}</span>`).join('')}
            </div>
            <div>
              ${disc.books
                .map((book) => {
                  const status = progress[book.id] || 'unread';
                  return `
                    <div class="reading-book">
                      <div>
                        <strong>${escapeHTML(book.title)}</strong>
                        <span class="entry-meta"> · ${escapeHTML(book.author)}</span>
                        <div class="entry-meta">${escapeHTML(book.focus)}</div>
                      </div>
                      <select class="select" style="inline-size: auto; min-block-size: 2rem; padding: 0.2rem 0.5rem; font-size: var(--text-xs);" aria-label="${escapeHTML(book.title)} 阅读状态" data-book-status="${escapeHTML(book.id)}">
                        <option value="unread"${status === 'unread' ? ' selected' : ''}>未开始</option>
                        <option value="reading"${status === 'reading' ? ' selected' : ''}>在读</option>
                        <option value="done"${status === 'done' ? ' selected' : ''}>已读完</option>
                      </select>
                    </div>
                  `;
                })
                .join('')}
            </div>
            <p class="calc-note"><strong>配套实操：</strong>${escapeHTML(disc.practice)}</p>
          </article>
        `,
      ).join('')}
    </div>
  `;
}

function renderStudyBioSection() {
  const wrap = document.getElementById('study-bio-section');
  if (!wrap) return;

  wrap.innerHTML = `
    <div class="tool-header">
      <div class="entry-header">
        <h3>${escapeHTML(BIOGRAPHY_TEMPLATE.title)}（#3）</h3>
        <button type="button" id="copy-bio-template-btn" class="btn-secondary btn-sm">复制 Markdown 模板</button>
      </div>
      <p class="tool-intro">读人物传记不要只看传奇故事，带这四栏模板边读边填，看透时代周期与人性底色。</p>
    </div>
    <div class="template-grid">
      ${BIOGRAPHY_TEMPLATE.fields
        .map(
          (f) => `
            <div class="template-cell">
              <strong>${escapeHTML(f.label)}</strong>
              <span>${escapeHTML(f.desc)}</span>
            </div>
          `,
        )
        .join('')}
    </div>
    <pre class="bio-template-box"><code>${escapeHTML(BIOGRAPHY_TEMPLATE.markdown)}</code></pre>
  `;
}

function renderStudyTool() {
  const root = document.getElementById('tool-study-root');
  if (!root) return;

  root.innerHTML = `
    <div class="tool-layout">
      <div id="study-questions-section" class="tool-layout"></div>
      <div id="study-reading-section" class="tool-layout" style="padding-block-start: var(--space-4); border-block-start: 1px solid var(--border);"></div>
      <div id="study-bio-section" class="tool-layout" style="padding-block-start: var(--space-4); border-block-start: 1px solid var(--border);"></div>
    </div>
  `;

  renderStudyQuestionsSection();
  renderStudyReadingSection();
  renderStudyBioSection();
}

function bindStudyEvents() {
  const root = document.getElementById('tool-study-root');
  if (!root) return;

  const findByAttr = (attr, value) => {
    const safeVal = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(value) : value;
    return root.querySelector(`[${attr}="${safeVal}"]`);
  };

  const persistQuestionNote = (qId, text, withToast = false) => {
    const today = todayKey();
    updateState((draft) => {
      const prev = draft.questionNotes[qId] || {
        note: '',
        done: false,
        updatedAt: '',
        analyzed: false,
        unlocked: false,
        lastScore: null,
      };
      draft.questionNotes[qId] = {
        ...prev,
        note: text,
        updatedAt: today,
      };
    });
    const label = findByAttr('data-q-saved', qId);
    if (label) label.textContent = `已保存 · ${today}`;
    if (withToast) showToast('已保存研究笔记');
  };

  const runQuestionAnalysis = (qId, rawNote) => {
    const q = THIRTY_DAY_QUESTIONS.find((item) => item.id === qId);
    if (!q) return;

    const analysis = analyzeQuestionNote(q, rawNote);
    const today = todayKey();

    if (!analysis.valid) {
      shortWarningQIds.add(qId);
      openQuestionNoteIds.add(qId);
      updateState((draft) => {
        const prev = draft.questionNotes[qId] || {
          note: '',
          done: false,
          updatedAt: '',
          analyzed: false,
          unlocked: false,
          lastScore: null,
        };
        draft.questionNotes[qId] = {
          ...prev,
          note: rawNote,
          updatedAt: today,
        };
      });
      renderStudyQuestionsSection();
      showToast(`请先写下至少 ${MIN_NOTE_CHARS} 字思考再分析`);
      return;
    }

    shortWarningQIds.delete(qId);
    openQuestionNoteIds.add(qId);
    updateState((draft) => {
      const prev = draft.questionNotes[qId] || {
        note: '',
        done: false,
        updatedAt: '',
        analyzed: false,
        unlocked: false,
        lastScore: null,
      };
      draft.questionNotes[qId] = {
        ...prev,
        note: rawNote,
        done: true,
        updatedAt: today,
        analyzed: true,
        unlocked: true,
        lastScore: analysis.score,
      };
    });
    renderStudyQuestionsSection();
    showToast(`体检完成：${analysis.score} 分（${analysis.tier}），已解锁参考框架`);
  };

  root.addEventListener('input', (event) => {
    const textarea = event.target.closest('[data-q-note]');
    if (!textarea) return;
    const qId = textarea.dataset.qNote;
    const label = findByAttr('data-q-saved', qId);
    if (label) label.textContent = '保存中…';
    if (noteTimers.has(qId)) {
      window.clearTimeout(noteTimers.get(qId));
    }
    const timer = window.setTimeout(() => {
      noteTimers.delete(qId);
      persistQuestionNote(qId, textarea.value, false);
    }, 500);
    noteTimers.set(qId, timer);
  });

  root.addEventListener('click', (event) => {
    const catBtn = event.target.closest('[data-q-cat]');
    if (catBtn) {
      questionCategoryFilter = catBtn.dataset.qCat;
      renderStudyQuestionsSection();
      return;
    }

    const saveBtn = event.target.closest('[data-q-save]');
    if (saveBtn) {
      const qId = saveBtn.dataset.qSave;
      if (noteTimers.has(qId)) {
        window.clearTimeout(noteTimers.get(qId));
        noteTimers.delete(qId);
      }
      const textarea = findByAttr('data-q-note', qId);
      persistQuestionNote(qId, textarea ? textarea.value : '', true);
      return;
    }

    const analyzeBtn = event.target.closest('[data-q-analyze]');
    if (analyzeBtn) {
      const qId = analyzeBtn.dataset.qAnalyze;
      if (noteTimers.has(qId)) {
        window.clearTimeout(noteTimers.get(qId));
        noteTimers.delete(qId);
      }
      const textarea = findByAttr('data-q-note', qId);
      const rawNote = textarea
        ? textarea.value
        : String(loadState().questionNotes?.[qId]?.note || '');
      runQuestionAnalysis(qId, rawNote);
      return;
    }

    const unlockBtn = event.target.closest('[data-q-unlock]');
    if (unlockBtn) {
      const qId = unlockBtn.dataset.qUnlock;
      shortWarningQIds.delete(qId);
      openQuestionNoteIds.add(qId);
      const today = todayKey();
      updateState((draft) => {
        const prev = draft.questionNotes[qId] || {
          note: '',
          done: false,
          updatedAt: '',
          analyzed: false,
          unlocked: false,
          lastScore: null,
        };
        draft.questionNotes[qId] = {
          ...prev,
          unlocked: true,
          updatedAt: prev.updatedAt || today,
        };
      });
      renderStudyQuestionsSection();
      showToast('已解锁本题参考框架');
      return;
    }

    const toJudgmentBtn = event.target.closest('[data-q-to-judgment]');
    if (toJudgmentBtn) {
      const qId = toJudgmentBtn.dataset.qToJudgment;
      const q = THIRTY_DAY_QUESTIONS.find((item) => item.id === qId);
      if (!q) return;
      const guide = QUESTION_GUIDES[qId];
      const entry = loadState().questionNotes?.[qId] || {};
      const payload = {
        title: `Day ${q.day} · ${q.question}`,
        thesis: guide?.judgmentPrompt || q.question,
        reasoning: String(entry.note || '').trim() || `研究切入点：${q.angle}`,
      };
      onQuestionToJudgmentCb?.(payload);
      showToast('已带入判断日志，请完善具体验证指标后保存');
      return;
    }

    const copyPromptBtn = event.target.closest('[data-q-copy-prompt]');
    if (copyPromptBtn) {
      const qId = copyPromptBtn.dataset.qCopyPrompt;
      const q = THIRTY_DAY_QUESTIONS.find((item) => item.id === qId);
      if (!q) return;
      const textarea = findByAttr('data-q-note', qId);
      const noteText = textarea
        ? textarea.value
        : String(loadState().questionNotes?.[qId]?.note || '');
      const analysis = analyzeQuestionNote(q, noteText);
      const prompt = buildAICritiquePrompt(q, noteText, analysis);
      copyToClipboard(prompt, '已复制 AI 深度审稿 Prompt，可直接粘贴给任意 AI');
      return;
    }

    if (event.target.closest('#copy-bio-template-btn')) {
      copyToClipboard(BIOGRAPHY_TEMPLATE.markdown);
    }
  });

  root.addEventListener('change', (event) => {
    const doneCb = event.target.closest('[data-q-done]');
    if (doneCb) {
      const qId = doneCb.dataset.qDone;
      if (noteTimers.has(qId)) {
        window.clearTimeout(noteTimers.get(qId));
        noteTimers.delete(qId);
        const textarea = findByAttr('data-q-note', qId);
        if (textarea) persistQuestionNote(qId, textarea.value, false);
      }
      const today = todayKey();
      updateState((draft) => {
        const prev = draft.questionNotes[qId] || {
          note: '',
          done: false,
          updatedAt: '',
          analyzed: false,
          unlocked: false,
          lastScore: null,
        };
        draft.questionNotes[qId] = {
          ...prev,
          done: doneCb.checked,
          updatedAt: today,
        };
      });
      renderStudyQuestionsSection();
      return;
    }

    const bookSelect = event.target.closest('[data-book-status]');
    if (bookSelect) {
      const bookId = bookSelect.dataset.bookStatus;
      const val = bookSelect.value;
      updateState((draft) => {
        draft.readingProgress[bookId] = val;
      });
      showToast('已更新阅读进度');
    }
  });

  root.addEventListener(
    'toggle',
    (event) => {
      const details = event.target;
      if (details.tagName !== 'DETAILS' || !details.dataset.qDetails) return;
      const id = details.dataset.qDetails;
      if (details.open) {
        openQuestionNoteIds.add(id);
      } else {
        openQuestionNoteIds.delete(id);
      }
    },
    true,
  );
}

/* ==========================================================================
   Tool 6: 《市场检验与访谈录》（#4 / #10 / #15）
   ========================================================================== */

const INTERVIEW_TYPE_MAP = new Map(INTERVIEW_TYPES.map((t) => [t.id, t]));

function getActiveInterviewType() {
  return INTERVIEW_TYPE_MAP.get(activeInterviewTypeId) || INTERVIEW_TYPES[0];
}

function renderMarketList() {
  const listEl = document.getElementById('market-list');
  const summaryEl = document.getElementById('market-summary-grid');
  if (!listEl) return;

  const tests = loadState().marketTests || [];
  let totalCost = 0;
  let totalRevenue = 0;
  let totalHours = 0;
  for (const item of tests) {
    totalCost += Number.isFinite(Number(item.cost)) ? Math.max(0, Number(item.cost)) : 0;
    totalRevenue += Number.isFinite(Number(item.revenue)) ? Math.max(0, Number(item.revenue)) : 0;
    totalHours += Number.isFinite(Number(item.hours)) ? Math.max(0, Number(item.hours)) : 0;
  }
  const netProfit = totalRevenue - totalCost;
  const avgHourly = totalHours > 0 && Number.isFinite(netProfit / totalHours) ? netProfit / totalHours : null;

  if (summaryEl) {
    const netColor = netProfit >= 0 ? 'var(--jade)' : 'var(--danger)';
    const netPrefix = netProfit > 0 ? '+' : '';
    summaryEl.innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">累计检验次数</span>
        <span class="kpi-value">${tests.length}</span>
        <span class="kpi-sub">原则 #15 实战反馈</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">总投入成本</span>
        <span class="kpi-value">${escapeHTML(formatYuan(totalCost))}</span>
        <span class="kpi-sub">总投入 ${escapeHTML(Number(totalHours.toFixed(1)))} 小时</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">总真实收入</span>
        <span class="kpi-value">${escapeHTML(formatYuan(totalRevenue))}</span>
        <span class="kpi-sub">陌生人真实付费</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">净收益 / 回报</span>
        <span class="kpi-value" style="color: ${netColor};">${escapeHTML(`${netPrefix}${formatYuan(netProfit)}`)}</span>
        <span class="kpi-sub">${avgHourly !== null ? `平均时薪 ${escapeHTML(formatYuan(avgHourly, 0))}/时` : '填入工时后显示时薪'}</span>
      </div>
    `;
  }

  if (!tests.length) {
    listEl.innerHTML = '<p class="empty-state">暂无市场检验记录。先定一个低成本、可交付的小闭环，看看市场愿为什么掏钱。</p>';
    return;
  }

  listEl.innerHTML = tests
    .map((item) => {
      const cost = Number.isFinite(Number(item.cost)) ? Math.max(0, Number(item.cost)) : 0;
      const revenue = Number.isFinite(Number(item.revenue)) ? Math.max(0, Number(item.revenue)) : 0;
      const hours = Number.isFinite(Number(item.hours)) ? Math.max(0, Number(item.hours)) : 0;
      const net = revenue - cost;
      const hourly = hours > 0 && Number.isFinite(net / hours) ? net / hours : null;
      const netColor = net >= 0 ? 'var(--jade)' : 'var(--danger)';
      const netText = `${net > 0 ? '+' : ''}${formatYuan(net)}`;
      const paidText = item.marketPaid || item.feedback || '未填写';

      return `
        <article class="entry-card" data-market-id="${escapeHTML(item.id)}">
          <div class="entry-header">
            <div>
              <h4 class="entry-title">${escapeHTML(item.title || '未命名市场测试')}</h4>
              <div class="entry-meta">
                <span>${escapeHTML(item.date || '-')}</span>
                <span class="module-tag">${escapeHTML(item.channel || '其他实战')}</span>
                <span>成本 ${escapeHTML(formatYuan(cost))}</span>
                <span>收入 ${escapeHTML(formatYuan(revenue))}</span>
                <span style="color: ${netColor}; font-weight: 600;">净收益 ${escapeHTML(netText)}</span>
                <span>工时 ${escapeHTML(hours)}h${hourly !== null ? ` · 时薪 ${escapeHTML(formatYuan(hourly, 0))}/h` : ''}</span>
                ${item.isSample ? '<span class="module-tag">示例</span>' : ''}
              </div>
            </div>
            <div class="entry-actions">
              <button type="button" class="btn-danger btn-sm" data-market-delete="${escapeHTML(item.id)}">删除</button>
            </div>
          </div>
          <div class="market-gap-grid">
            <div class="entry-body">
              <p class="field-label">我以为最值钱的能力</p>
              <p>${escapeHTML(item.expectedValue || '未填写')}</p>
            </div>
            <div class="entry-body">
              <p class="field-label">市场真正愿意付钱 / 拒绝反馈</p>
              <p>${escapeHTML(paidText)}</p>
            </div>
          </div>
          ${item.gapNote ? `<p class="calc-note"><strong>认知落差复盘：</strong>${escapeHTML(item.gapNote)}</p>` : ''}
        </article>
      `;
    })
    .join('');
}

function renderMarketPanel() {
  const today = todayKey();
  return `
    <div id="field-market-panel" class="tool-layout">
      <div id="market-summary-grid" class="field-summary-grid"></div>
      <form id="market-form" class="tool-form">
        <div class="field-grid">
          <div class="field">
            <label class="field-label" for="market-title">测试项目标题</label>
            <input id="market-title" name="title" class="input" type="text" required placeholder="例如：闲鱼出闲置 / 卖一份 29 元模板">
          </div>
          <div class="field">
            <label class="field-label" for="market-channel">渠道</label>
            <select id="market-channel" name="channel" class="select">
              ${MARKET_CHANNELS.map((ch) => `<option value="${escapeHTML(ch)}">${escapeHTML(ch)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field-grid">
          <div class="field">
            <label class="field-label" for="market-date">日期</label>
            <input id="market-date" name="date" class="input" type="date" value="${escapeHTML(today)}">
          </div>
          <div class="field">
            <label class="field-label" for="market-cost">投入成本（元）</label>
            <input id="market-cost" name="cost" class="input" type="number" min="0" step="any" value="0">
          </div>
          <div class="field">
            <label class="field-label" for="market-hours">投入工时（小时）</label>
            <input id="market-hours" name="hours" class="input" type="number" min="0" step="any" value="0">
          </div>
          <div class="field">
            <label class="field-label" for="market-revenue">真实收入（元）</label>
            <input id="market-revenue" name="revenue" class="input" type="number" min="0" step="any" value="0">
          </div>
        </div>
        <div class="market-gap-grid">
          <div class="field">
            <label class="field-label" for="market-expected">我以为最值钱的能力</label>
            <textarea id="market-expected" name="expectedValue" class="textarea" rows="2" placeholder="动手前觉得对方会因为什么买单？"></textarea>
          </div>
          <div class="field">
            <label class="field-label" for="market-paid">市场真正愿意付钱 / 拒绝反馈</label>
            <textarea id="market-paid" name="marketPaid" class="textarea" rows="2" placeholder="真实下单、砍价、私信追问或被拒绝的原话…"></textarea>
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="market-gap">认知落差复盘</label>
          <textarea id="market-gap" name="gapNote" class="textarea" rows="2" placeholder="预期与真实反馈最大的反差在哪里？下一次怎么改？"></textarea>
        </div>
        <div class="entry-actions">
          <button type="submit" class="btn-primary">保存市场检验</button>
        </div>
      </form>
      <div id="market-list" class="tool-list"></div>
    </div>
  `;
}

function renderInterviewPromptsBox() {
  const box = document.getElementById('interview-prompts-box');
  if (!box) return;
  const activeType = getActiveInterviewType();
  if (!activeType) return;

  box.innerHTML = `
    <div class="entry-header">
      <div>
        <div class="field-label">${escapeHTML(activeType.label)} · 推荐提问清单（${escapeHTML(activeType.principleRef)}）</div>
        <p class="tool-intro">${escapeHTML(activeType.focus)}</p>
      </div>
      <button type="button" id="copy-interview-prompts-btn" class="btn-secondary btn-sm">复制提问清单</button>
    </div>
    <ol class="interview-prompts-list">
      ${activeType.questions.map((q) => `<li>${escapeHTML(q)}</li>`).join('')}
    </ol>
  `;
}

function renderInterviewList() {
  const listEl = document.getElementById('interview-list');
  const summaryEl = document.getElementById('interview-summary-grid');
  if (!listEl) return;

  const interviews = loadState().interviews || [];
  if (summaryEl) {
    const counts = new Map();
    for (const item of interviews) {
      counts.set(item.typeId, (counts.get(item.typeId) || 0) + 1);
    }
    summaryEl.innerHTML = `
      <div class="kpi-card">
        <span class="kpi-label">累计访谈次数</span>
        <span class="kpi-value">${interviews.length}</span>
        <span class="kpi-sub">原则 #4 / #10</span>
      </div>
      ${INTERVIEW_TYPES.map(
        (t) => `
          <div class="kpi-card">
            <span class="kpi-label">${escapeHTML(t.label)}</span>
            <span class="kpi-value">${counts.get(t.id) || 0}</span>
            <span class="kpi-sub">${escapeHTML(t.badge)}</span>
          </div>
        `,
      ).join('')}
    `;
  }

  if (!interviews.length) {
    listEl.innerHTML = '<p class="empty-state">暂无访谈记录。选定一类对象，带着上方原话问题去约一杯咖啡或发一段私信。</p>';
    return;
  }

  listEl.innerHTML = interviews
    .map((item) => {
      const t = INTERVIEW_TYPE_MAP.get(item.typeId) || INTERVIEW_TYPES[0];
      return `
        <article class="entry-card" data-interview-id="${escapeHTML(item.id)}">
          <div class="entry-header">
            <div>
              <h4 class="entry-title">${escapeHTML(item.personLabel || '未命名访谈对象')}</h4>
              <div class="entry-meta">
                <span>${escapeHTML(item.date || '-')}</span>
                <span class="module-tag">${escapeHTML(t ? `${t.label} · ${t.principleRef}` : '访谈')}</span>
                ${item.isSample ? '<span class="module-tag">示例</span>' : ''}
              </div>
            </div>
            <div class="entry-actions">
              <button type="button" class="btn-danger btn-sm" data-interview-delete="${escapeHTML(item.id)}">删除</button>
            </div>
          </div>
          <div class="entry-body">
            <p><strong>最颠覆我认知的一句话：</strong>${escapeHTML(item.keyTakeaway || '未填写')}</p>
            ${item.surprise ? `<p><strong>放弃 / 后悔或新趋势：</strong>${escapeHTML(item.surprise)}</p>` : ''}
            ${item.actionItem ? `<p><strong>我要立刻调整的行动：</strong>${escapeHTML(item.actionItem)}</p>` : ''}
          </div>
        </article>
      `;
    })
    .join('');
}

function renderInterviewPanel() {
  const today = todayKey();
  const activeType = getActiveInterviewType();

  return `
    <div id="field-interview-panel" class="tool-layout">
      <div id="interview-summary-grid" class="field-summary-grid"></div>
      <div class="interview-type-grid" role="group" aria-label="选择访谈对象类型">
        ${INTERVIEW_TYPES.map((t) => {
          const isActive = t.id === activeType?.id;
          return `
            <button type="button" class="interview-type-card${isActive ? ' is-active' : ''}" data-interview-type="${escapeHTML(t.id)}" aria-pressed="${isActive ? 'true' : 'false'}">
              <span class="principle-badge">${escapeHTML(t.badge)}</span>
              <strong>${escapeHTML(t.label)}</strong>
              <span class="entry-meta">${escapeHTML(t.focus)}</span>
            </button>
          `;
        }).join('')}
      </div>
      <div id="interview-prompts-box" class="interview-prompts-box"></div>
      <form id="interview-form" class="tool-form">
        <div class="field-grid">
          <div class="field">
            <label class="field-label" for="interview-date">访谈日期</label>
            <input id="interview-date" name="date" class="input" type="date" value="${escapeHTML(today)}">
          </div>
          <div class="field">
            <label class="field-label" for="interview-person">访谈对象备注</label>
            <input id="interview-person" name="personLabel" class="input" type="text" required placeholder="例如：行业前辈李哥 / 刚毕业的表弟">
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="interview-takeaway">最颠覆我认知的一句话</label>
          <textarea id="interview-takeaway" name="keyTakeaway" class="textarea" rows="2" required placeholder="尽量记原话或最核心的洞察…"></textarea>
        </div>
        <div class="field">
          <label class="field-label" for="interview-surprise">他提到的放弃 / 后悔或新趋势</label>
          <textarea id="interview-surprise" name="surprise" class="textarea" rows="2" placeholder="对方主动拒绝的诱惑、踩过的代价，或正在取代旧习惯的新方式…"></textarea>
        </div>
        <div class="field">
          <label class="field-label" for="interview-action">我要立刻调整的行动</label>
          <textarea id="interview-action" name="actionItem" class="textarea" rows="2" placeholder="听完这次访谈，本周内要改变的一个真实动作…"></textarea>
        </div>
        <div class="entry-actions">
          <button type="submit" class="btn-primary">保存访谈记录</button>
        </div>
      </form>
      <div id="interview-list" class="tool-list"></div>
    </div>
  `;
}

function renderFieldTool() {
  const root = document.getElementById('tool-field-root');
  if (!root) return;

  root.innerHTML = `
    <div class="tool-layout">
      <div class="tool-header">
        <h3>《市场检验与访谈录》</h3>
        <p class="tool-intro">对应原则 #4、#10 与 #15。读书和推演终究是纸面练习：每月用一次真实交易拿到付费反馈，再约聊一位不同代际或行业高手校验认知盲区。</p>
      </div>
      <div class="field-subtabs" role="group" aria-label="切换市场检验与访谈记录">
        <button type="button" class="chip${fieldSubtab === 'market' ? ' is-active' : ''}" data-field-subtab="market" aria-pressed="${fieldSubtab === 'market' ? 'true' : 'false'}">市场检验账本 (#15)</button>
        <button type="button" class="chip${fieldSubtab === 'interview' ? ' is-active' : ''}" data-field-subtab="interview" aria-pressed="${fieldSubtab === 'interview' ? 'true' : 'false'}">跨代际 / 高手访谈录 (#4 / #10)</button>
      </div>
      ${fieldSubtab === 'market' ? renderMarketPanel() : renderInterviewPanel()}
    </div>
  `;

  if (fieldSubtab === 'market') {
    renderMarketList();
  } else {
    renderInterviewPromptsBox();
    renderInterviewList();
  }
}

function bindFieldEvents() {
  const root = document.getElementById('tool-field-root');
  if (!root) return;

  root.addEventListener('click', (event) => {
    const subtabBtn = event.target.closest('[data-field-subtab]');
    if (subtabBtn) {
      const next = subtabBtn.dataset.fieldSubtab === 'interview' ? 'interview' : 'market';
      if (next !== fieldSubtab) {
        fieldSubtab = next;
        renderFieldTool();
      }
      return;
    }

    const typeBtn = event.target.closest('[data-interview-type]');
    if (typeBtn) {
      const typeId = typeBtn.dataset.interviewType;
      if (!INTERVIEW_TYPE_MAP.has(typeId)) return;
      activeInterviewTypeId = typeId;
      for (const btn of root.querySelectorAll('[data-interview-type]')) {
        const active = btn.dataset.interviewType === typeId;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
      renderInterviewPromptsBox();
      return;
    }

    if (event.target.closest('#copy-interview-prompts-btn')) {
      const activeType = getActiveInterviewType();
      if (!activeType) return;
      const text = [
        `# ${activeType.label}提问清单（${activeType.principleRef}）`,
        '',
        ...activeType.questions.map((q, idx) => `${idx + 1}. ${q}`),
      ].join('\n');
      copyToClipboard(text, `已复制「${activeType.label}」提问清单`);
      return;
    }

    const delMarketBtn = event.target.closest('[data-market-delete]');
    if (delMarketBtn) {
      const id = delMarketBtn.dataset.marketDelete;
      updateState((draft) => {
        draft.marketTests = (draft.marketTests || []).filter((item) => item.id !== id);
      });
      renderMarketList();
      showToast('已删除该条市场检验记录');
      return;
    }

    const delInterviewBtn = event.target.closest('[data-interview-delete]');
    if (delInterviewBtn) {
      const id = delInterviewBtn.dataset.interviewDelete;
      updateState((draft) => {
        draft.interviews = (draft.interviews || []).filter((item) => item.id !== id);
      });
      renderInterviewList();
      showToast('已删除该条访谈记录');
    }
  });

  root.addEventListener('submit', (event) => {
    const form = event.target;
    if (form.id === 'market-form') {
      event.preventDefault();
      const data = new FormData(form);
      const title = String(data.get('title') || '').trim();
      if (!title) {
        showToast('请先填写测试项目标题');
        return;
      }

      const today = todayKey();
      const costRaw = Number(data.get('cost'));
      const hoursRaw = Number(data.get('hours'));
      const revenueRaw = Number(data.get('revenue'));
      const expectedValue = String(data.get('expectedValue') || '').trim();
      const marketPaid = String(data.get('marketPaid') || '').trim();
      const gapNote = String(data.get('gapNote') || '').trim();

      const entry = {
        id: makeId('market'),
        date: String(data.get('date') || today),
        title,
        channel: String(data.get('channel') || MARKET_CHANNELS[0] || '其他实战'),
        cost: Number.isFinite(costRaw) ? Math.max(0, costRaw) : 0,
        hours: Number.isFinite(hoursRaw) ? Math.max(0, hoursRaw) : 0,
        revenue: Number.isFinite(revenueRaw) ? Math.max(0, revenueRaw) : 0,
        feedback: marketPaid,
        expectedValue,
        marketPaid,
        gapNote,
        createdAt: today,
        isSample: false,
      };

      updateState((draft) => {
        if (!Array.isArray(draft.marketTests)) draft.marketTests = [];
        draft.marketTests.unshift(entry);
      });

      form.reset();
      const dateInput = document.getElementById('market-date');
      if (dateInput) dateInput.value = todayKey();
      renderMarketList();
      showToast('已保存市场检验记录');
      return;
    }

    if (form.id === 'interview-form') {
      event.preventDefault();
      const data = new FormData(form);
      const personLabel = String(data.get('personLabel') || '').trim();
      const keyTakeaway = String(data.get('keyTakeaway') || '').trim();
      if (!personLabel || !keyTakeaway) {
        showToast('请填写访谈对象和最颠覆认知的一句话');
        return;
      }

      const today = todayKey();
      const activeType = getActiveInterviewType();
      const entry = {
        id: makeId('interview'),
        date: String(data.get('date') || today),
        typeId: activeType?.id || 'older10',
        personLabel,
        keyTakeaway,
        surprise: String(data.get('surprise') || '').trim(),
        actionItem: String(data.get('actionItem') || '').trim(),
        createdAt: today,
        isSample: false,
      };

      updateState((draft) => {
        if (!Array.isArray(draft.interviews)) draft.interviews = [];
        draft.interviews.unshift(entry);
      });

      form.reset();
      const dateInput = document.getElementById('interview-date');
      if (dateInput) dateInput.value = todayKey();
      renderInterviewList();
      showToast('已保存访谈记录');
    }
  });
}

/* ==========================================================================
   Public API
   ========================================================================== */

export function prefillJudgmentDraft(payload) {
  activateToolTabCb?.('judgment');
  const titleEl = document.getElementById('judgment-title');
  const thesisEl = document.getElementById('judgment-thesis');
  const reasoningEl = document.getElementById('judgment-reasoning');
  if (!titleEl || !thesisEl) return;

  if (payload && typeof payload === 'object') {
    if (payload.title !== undefined) {
      titleEl.value = String(payload.title || '').trim();
    }
    if (payload.thesis !== undefined) {
      thesisEl.value = String(payload.thesis || '').trim();
    }
    if (reasoningEl && payload.reasoning !== undefined) {
      reasoningEl.value = String(payload.reasoning || '').trim();
    }
    scrollSmoothOrAuto(thesisEl, 'center');
    window.requestAnimationFrame(() => thesisEl.focus({ preventScroll: true }));
    return;
  }

  const trimmed = String(payload || '').trim();
  if (trimmed) {
    const firstLine = trimmed.split(/\r?\n/)[0].slice(0, 42);
    if (!titleEl.value.trim()) {
      titleEl.value = firstLine;
    }
    thesisEl.value = trimmed;
  }
  thesisEl.focus();
}

export function prefillSolitudeDraft(text) {
  activateToolTabCb?.('solitude');
  const topicEl = document.getElementById('solitude-topic');
  const imaginedEl = document.getElementById('solitude-imagined');
  if (!topicEl || !imaginedEl) return;

  const trimmed = String(text || '').trim();
  if (trimmed) {
    const firstLine = trimmed.split(/\r?\n/)[0].slice(0, 42);
    if (!topicEl.value.trim()) {
      topicEl.value = firstLine;
    }
    imaginedEl.value = imaginedEl.value.trim()
      ? `${imaginedEl.value.trim()}\n${trimmed}`
      : trimmed;
  }
  topicEl.focus();
}

export function prefillBeliefDraft(text) {
  activateToolTabCb?.('belief');
  editingBeliefId = null;
  updateBeliefFormMode();

  const textEl = document.getElementById('belief-text');
  const conditionsEl = document.getElementById('belief-conditions');
  if (!textEl) return;

  const trimmed = String(text || '').trim();
  if (trimmed) {
    textEl.value = trimmed;
  }

  scrollSmoothOrAuto(textEl, 'center');
  const focusTarget = trimmed ? (conditionsEl || textEl) : textEl;
  window.requestAnimationFrame(() => focusTarget.focus({ preventScroll: true }));
}

export function prefillFieldDraft(text, subtab = 'market') {
  activateToolTabCb?.('field');
  fieldSubtab = subtab === 'interview' ? 'interview' : 'market';
  renderFieldTool();

  const trimmed = String(text || '').trim();
  if (fieldSubtab === 'interview') {
    const personEl = document.getElementById('interview-person');
    const takeawayEl = document.getElementById('interview-takeaway');
    if (personEl && trimmed) personEl.value = trimmed;
    if (personEl) scrollSmoothOrAuto(personEl, 'center');
    const focusTarget = trimmed ? (takeawayEl || personEl) : personEl;
    window.requestAnimationFrame(() => focusTarget?.focus({ preventScroll: true }));
  } else {
    const titleEl = document.getElementById('market-title');
    const expectedEl = document.getElementById('market-expected');
    if (titleEl && trimmed) titleEl.value = trimmed;
    if (titleEl) scrollSmoothOrAuto(titleEl, 'center');
    const focusTarget = trimmed ? (expectedEl || titleEl) : titleEl;
    window.requestAnimationFrame(() => focusTarget?.focus({ preventScroll: true }));
  }
}

export function openJudgmentReview(id) {
  if (!id) return;
  judgmentFilter = 'all';
  openReviewIds.add(id);
  renderJudgmentList();

  const safeId = escapeSelectorValue(id);
  const card = document.querySelector(`#judgment-list [data-judgment-id="${safeId}"]`);
  if (card) {
    scrollSmoothOrAuto(card, 'center');
  }
  const textarea = document.getElementById(`j-outcome-${id}`);
  if (textarea) {
    window.requestAnimationFrame(() => textarea.focus({ preventScroll: true }));
  }
}

export function openQuestionById(qId) {
  if (!qId) return;
  questionCategoryFilter = '全部';
  openQuestionNoteIds.add(qId);
  renderStudyQuestionsSection();

  const safeId = escapeSelectorValue(qId);
  const card = document.querySelector(`#study-questions-section [data-q-id="${safeId}"]`);
  if (card) {
    scrollSmoothOrAuto(card, 'center');
  }
  const textarea = document.querySelector(`#study-questions-section [data-q-note="${safeId}"]`);
  if (textarea) {
    window.requestAnimationFrame(() => textarea.focus({ preventScroll: true }));
  }
}

export function openAndAnalyzeQuestion(qId) {
  if (!qId) return;
  const q = THIRTY_DAY_QUESTIONS.find((item) => item.id === qId);
  if (!q) return;

  questionCategoryFilter = '全部';
  openQuestionNoteIds.add(qId);

  const state = loadState();
  const entry = state.questionNotes?.[qId] || {
    note: '',
    done: false,
    updatedAt: '',
    analyzed: false,
    unlocked: false,
    lastScore: null,
  };
  const analysis = analyzeQuestionNote(q, entry.note);
  const today = todayKey();

  if (!analysis.valid) {
    shortWarningQIds.add(qId);
    renderStudyQuestionsSection();
    showToast(`请先写下至少 ${MIN_NOTE_CHARS} 字思考再分析`);
  } else {
    shortWarningQIds.delete(qId);
    updateState((draft) => {
      const prev = draft.questionNotes[qId] || entry;
      draft.questionNotes[qId] = {
        ...prev,
        done: true,
        updatedAt: today,
        analyzed: true,
        unlocked: true,
        lastScore: analysis.score,
      };
    });
    renderStudyQuestionsSection();
    showToast(`体检完成：${analysis.score} 分（${analysis.tier}），已解锁参考框架`);
  }

  const safeId = escapeSelectorValue(qId);
  const target =
    document.querySelector(`#study-questions-section [data-q-analysis="${safeId}"]`) ||
    document.querySelector(`#study-questions-section [data-q-id="${safeId}"]`);
  if (target) {
    scrollSmoothOrAuto(target, 'center');
  }
}

export function resetToolkitUIState() {
  judgmentFilter = 'all';
  reviewDateManuallyEdited = false;
  openReviewIds.clear();
  editingBeliefId = null;
  questionCategoryFilter = '全部';
  openQuestionNoteIds.clear();
  shortWarningQIds.clear();
  for (const timer of noteTimers.values()) {
    window.clearTimeout(timer);
  }
  noteTimers.clear();
  fieldSubtab = 'market';
  activeInterviewTypeId = INTERVIEW_TYPES[0]?.id || 'older10';
  stopSolitudeInterval();
  solitudeTimer.durationMinutes = 120;
  solitudeTimer.remainingSeconds = 120 * 60;
  businessDraft = createBusinessDraft(BUSINESS_PRESETS[0]);
}

export function renderToolkit() {
  renderJudgmentTool();
  renderBeliefTool();
  renderSolitudeTool();
  renderBusinessTool();
  renderFieldTool();
  renderStudyTool();
}

export function initToolkit({ activateToolTab, onQuestionToJudgment } = {}) {
  if (typeof activateToolTab === 'function') {
    activateToolTabCb = activateToolTab;
  }
  if (typeof onQuestionToJudgment === 'function') {
    onQuestionToJudgmentCb = onQuestionToJudgment;
  }
  if (!toolkitBound) {
    toolkitBound = true;
    bindJudgmentEvents();
    bindBeliefEvents();
    bindSolitudeEvents();
    bindBusinessEvents();
    bindFieldEvents();
    bindStudyEvents();
    window.addEventListener('cognitive-os:reload', () => {
      resetToolkitUIState();
    });
  }
  renderToolkit();
}
