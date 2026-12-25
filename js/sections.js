import {
  MODULES,
  PHASE_META,
  PITFALLS,
  PRINCIPLES,
  RHYTHM_GROUPS,
  ROADMAP_PHASES,
} from './data.js';
import {
  computeInsights,
  computeStats,
  escapeHTML,
  getPeriodKeys,
  loadState,
  updateState,
} from './storage.js';

const MODULE_MAP = new Map(MODULES.map((m) => [m.id, m]));
const TOOL_LABELS = {
  judgment: '判断日志',
  belief: '观念拆解',
  solitude: '周日白纸复盘',
  business: '生意账本计算器',
  field: '市场与访谈',
  study: '30天题库与书单',
};

let activeModuleFilter = 'all';
let searchQuery = '';
let activeCheckinGroup = 'daily';
let sectionsBound = false;
const todayNoteDrafts = new Map();

function getBucketKey(groupId) {
  if (groupId === 'daily') return 'day';
  if (groupId === 'weekly') return 'week';
  return 'month';
}

function renderLegacyHeroStats(state) {
  const container = document.getElementById('hero-stats');
  if (!container) return;

  const stats = computeStats(state);
  const dueHint = stats.dueJudgments > 0 ? '待回测判断（已到期）' : '待回测判断';

  container.innerHTML = `
    <div class="stat-item">
      <div class="stat-value">${stats.principlesCount}</div>
      <div class="stat-label">条方法论 · 4 大模块</div>
    </div>
    <div class="stat-item">
      <div class="stat-value">${stats.rhythmDone} / ${stats.rhythmTotal}</div>
      <div class="stat-label">当前节奏打卡</div>
    </div>
    <div class="stat-item">
      <div class="stat-value">${stats.dueJudgments}</div>
      <div class="stat-label">${escapeHTML(dueHint)}</div>
    </div>
    <div class="stat-item">
      <div class="stat-value">${stats.beliefsCount + stats.businessCount}</div>
      <div class="stat-label">已拆解观念 / 生意</div>
    </div>
  `;
}

function renderPhaseBar(insights) {
  const bar = document.getElementById('workspace-phase-bar');
  if (!bar) return;

  const activeMeta =
    PHASE_META.find((p) => p.id === insights.currentPhase) || PHASE_META[0];
  const options = PHASE_META.map(
    (p) =>
      `<option value="${p.id}"${p.id === insights.currentPhase ? ' selected' : ''}>${escapeHTML(p.short)}</option>`,
  ).join('');

  bar.innerHTML = `
    <div class="phase-bar-meta">
      <span class="phase-day-badge">第 ${insights.dayNumber} 天</span>
      <select id="workspace-phase-select" class="select select-sm" aria-label="切换当前成长阶段">
        ${options}
      </select>
      <span class="phase-focus-text">${escapeHTML(activeMeta.focus)}</span>
    </div>
    <button type="button" class="btn-ghost btn-sm" data-switch-view="guide">查看手册</button>
  `;
}

function renderDueReviewBanner(state, dayKey) {
  const banner = document.getElementById('due-review-banner');
  if (!banner) return;

  const dueJudgments = (Array.isArray(state.judgments) ? state.judgments : [])
    .filter((j) => j.status !== 'reviewed' && j.reviewDueAt && j.reviewDueAt <= dayKey)
    .sort((a, b) => String(a.reviewDueAt).localeCompare(String(b.reviewDueAt)));

  if (!dueJudgments.length) {
    banner.hidden = true;
    banner.innerHTML = '';
    return;
  }

  const firstDue = dueJudgments[0];
  const titleText = firstDue.title || '未命名判断';

  banner.hidden = false;
  banner.innerHTML = `
    <div class="due-banner-copy">
      <strong>有 ${dueJudgments.length} 条判断到期可回测</strong>
      <span>最早到期：${escapeHTML(titleText)}（${escapeHTML(firstDue.reviewDueAt)}）</span>
    </div>
    <button type="button" class="btn-primary btn-sm" data-open-review="${escapeHTML(firstDue.id)}">立即回测 →</button>
  `;
}

function renderTodayFocusCard(state, insights, keys) {
  const card = document.getElementById('today-focus-card');
  if (!card) return;

  // Preserve in-progress note text when re-rendering on unrelated updates (e.g. rhythm check)
  const existingTextarea = card.querySelector('#today-question-note');
  const shouldRestoreFocus =
    existingTextarea && document.activeElement === existingTextarea;
  const activeQid = existingTextarea?.dataset.questionId || '';
  if (existingTextarea && activeQid) {
    todayNoteDrafts.set(activeQid, existingTextarea.value);
  }

  const q = insights.todayQuestion;
  const allQuestionsDone = Object.values(state.questionNotes || {}).filter((n) => n?.done).length >= 30;
  let questionHTML = '';
  if (q) {
    const savedEntry = state.questionNotes?.[q.id];
    const draftVal = todayNoteDrafts.has(q.id)
      ? todayNoteDrafts.get(q.id)
      : savedEntry?.note || '';

    questionHTML = `
      <div class="today-question-box">
        <div class="entry-header">
          <div>
            <div class="field-label">今日一题（#1 切身利益）</div>
            <div class="today-question-meta">Day ${q.day} · ${escapeHTML(q.category)}${allQuestionsDone ? ' · 全部 30 题已完成，循环复习' : ''}</div>
          </div>
          <button type="button" class="btn-ghost btn-sm" data-tool="study">去完整题库</button>
        </div>
        <p class="today-question-text">${escapeHTML(q.question)}</p>
        <p class="today-question-meta">${escapeHTML(q.angle)}</p>
        <div class="today-note-row">
          <textarea id="today-question-note" class="textarea" rows="2" data-question-id="${escapeHTML(q.id)}" placeholder="写下 3 条关键影响变量或你的初步结论…">${escapeHTML(draftVal)}</textarea>
          <div class="today-note-actions">
            <button type="button" class="btn-secondary btn-sm" data-save-today-question="${escapeHTML(q.id)}">保存并标记已研究</button>
            <button type="button" class="btn-primary btn-sm" data-analyze-today-question="${escapeHTML(q.id)}">分析并看参考框架</button>
          </div>
        </div>
      </div>
    `;
  }

  const currentGroup =
    RHYTHM_GROUPS.find((g) => g.id === activeCheckinGroup) || RHYTHM_GROUPS[0];
  const bucket = getBucketKey(currentGroup.id);
  const periodKey = keys[`${bucket}Key`];
  const checkedSet = new Set(state.rhythmChecks?.[bucket]?.[periodKey] || []);
  const done = currentGroup.items.filter((item) => checkedSet.has(item.id)).length;
  const total = currentGroup.items.length;

  const switcherHTML = RHYTHM_GROUPS.map((group) => {
    const isActive = group.id === currentGroup.id;
    const shortLabel = group.id === 'daily' ? '日' : group.id === 'weekly' ? '周' : '月';
    return `<button type="button" class="chip${isActive ? ' is-active' : ''}" data-checkin-group="${escapeHTML(group.id)}" aria-pressed="${isActive ? 'true' : 'false'}">${shortLabel}</button>`;
  }).join('');

  const itemsHTML = currentGroup.items
    .map(
      (item) => `
        <label class="today-checkin-item checkbox-row">
          <input type="checkbox" class="rhythm-check" data-rhythm-bucket="${bucket}" data-rhythm-item="${escapeHTML(item.id)}"${checkedSet.has(item.id) ? ' checked' : ''}>
          <span>${escapeHTML(item.title)}</span>
        </label>
      `,
    )
    .join('');

  card.innerHTML = `
    ${questionHTML}
    <div class="today-checkins">
      <div class="entry-header">
        <div>
          <div class="field-label">当前周期最小打卡</div>
          <span class="today-question-meta">${escapeHTML(currentGroup.title)} · 已完成 ${done} / ${total}</span>
        </div>
        <div class="today-checkin-tabs" role="group" aria-label="切换打卡周期">
          ${switcherHTML}
        </div>
      </div>
      <div class="today-checkin-list">
        ${itemsHTML}
      </div>
    </div>
  `;

  if (shouldRestoreFocus && q && activeQid === q.id) {
    const nextTextarea = card.querySelector('#today-question-note');
    if (nextTextarea) {
      nextTextarea.focus();
      const len = nextTextarea.value.length;
      nextTextarea.setSelectionRange(len, len);
    }
  }
}

function renderCognitiveHealthCard(insights) {
  const card = document.getElementById('cognitive-health-card');
  if (!card) return;

  const accuracyText =
    insights.accuracyPct !== null ? `${insights.accuracyPct}%` : '—';
  const accuracySub =
    insights.reviewedDecided > 0
      ? `准确 ${insights.strictAccurate} · 部分 ${insights.partialAccurate}`
      : '复盘后自动计算';

  const biasHTML = insights.topBiases.length
    ? `<div class="bias-list">
        ${insights.topBiases
          .map(
            (b) => `
              <div class="bias-row">
                <span class="bias-label">${escapeHTML(b.tag)}</span>
                <div class="bias-bar-track" aria-hidden="true">
                  <div class="bias-bar-fill" style="width: ${b.pct}%;"></div>
                </div>
                <span class="bias-count">${b.count} 次</span>
              </div>
            `,
          )
          .join('')}
      </div>`
    : `<p class="empty-state health-empty">复盘 1 条判断并贴上偏差标签后自动生成排行</p>`;

  const heatmapCellsHTML = insights.heatmap
    .map(
      (cell) =>
        `<span class="heatmap-cell" data-level="${cell.level}" title="${escapeHTML(cell.label)}"></span>`,
    )
    .join('');

  const activeTotal84 = insights.heatmap.filter((c) => c.count > 0).length;

  card.innerHTML = `
    <div class="entry-header">
      <div>
        <div class="field-label">认知体检面板</div>
        <span class="today-question-meta">近 14 天活跃 ${insights.activeDaysLast14} 天</span>
      </div>
    </div>
    <div class="health-kpis">
      <div class="health-kpi">
        <div class="stat-value">${escapeHTML(accuracyText)}</div>
        <div class="stat-label">判断准确率</div>
        <div class="today-question-meta">${escapeHTML(accuracySub)}</div>
      </div>
      <div class="health-kpi">
        <div class="stat-value">${insights.reviewedCount} / ${insights.pendingCount}</div>
        <div class="stat-label">已复盘 / 待回测</div>
        <div class="today-question-meta">${insights.dueCount > 0 ? `${insights.dueCount} 条已到期` : '暂无逾期'}</div>
      </div>
      <div class="health-kpi">
        <div class="stat-value">${insights.activeWeekStreak} 周</div>
        <div class="stat-label">连续活跃周</div>
        <div class="today-question-meta">近 12 周活跃 ${activeTotal84} 天</div>
      </div>
    </div>
    <div class="bias-section">
      <div class="field-label">高频认知偏差排行</div>
      ${biasHTML}
    </div>
    <div class="heatmap-section">
      <div class="heatmap-header">
        <span class="field-label">近 12 周认知复利热力图</span>
        <span class="heatmap-legend" aria-hidden="true">
          <span>少</span>
          <span class="heatmap-legend-cells">
            <span class="heatmap-cell" data-level="0"></span>
            <span class="heatmap-cell" data-level="1"></span>
            <span class="heatmap-cell" data-level="2"></span>
            <span class="heatmap-cell" data-level="3"></span>
          </span>
          <span>多</span>
        </span>
      </div>
      <div class="heatmap-scroll">
        <div class="heatmap-grid" role="img" aria-label="近 12 周共 84 天认知复利热力图，其中 ${activeTotal84} 天有记录">
          ${heatmapCellsHTML}
        </div>
      </div>
    </div>
  `;
}

export function renderWorkspaceTop(state = loadState()) {
  const keys = getPeriodKeys();
  const insights = computeInsights(state);

  renderPhaseBar(insights);
  renderDueReviewBanner(state, keys.dayKey);
  renderTodayFocusCard(state, insights, keys);
  renderCognitiveHealthCard(insights);
  renderLegacyHeroStats(state);
  syncSectionCheckboxes(state);
}

export function renderHeroStats() {
  renderWorkspaceTop();
}

function renderModules(onNavigateToTool, onOpenShield) {
  const grid = document.getElementById('modules-grid');
  if (!grid) return;

  grid.innerHTML = MODULES.map((mod) => {
    const tags = mod.principles
      .map(
        (id) =>
          `<button type="button" class="module-tag" data-jump-principle="${id}">#${id}</button>`,
      )
      .join('');

    const ctaAttrs =
      mod.cta.action === 'shield'
        ? 'data-action="shield"'
        : `data-tool="${escapeHTML(mod.cta.tool)}"`;

    return `
      <article class="module-card">
        <div class="module-num">MODULE ${escapeHTML(mod.num)}</div>
        <h3 class="module-title">${escapeHTML(mod.title)}</h3>
        <div class="module-tags" aria-label="包含原则编号">${tags}</div>
        <p class="module-meta"><strong>本质：</strong>${escapeHTML(mod.essence)}</p>
        <p class="module-how"><strong>怎么落：</strong>${escapeHTML(mod.how)}</p>
        <div class="module-action">
          <button type="button" class="btn-secondary btn-sm" ${ctaAttrs}>${escapeHTML(mod.cta.label)}</button>
        </div>
      </article>
    `;
  }).join('');

  grid.addEventListener('click', (event) => {
    const ctaBtn = event.target.closest('button[data-action], button[data-tool]');
    if (ctaBtn) {
      if (ctaBtn.dataset.action === 'shield') {
        onOpenShield?.();
      } else if (ctaBtn.dataset.tool) {
        onNavigateToTool?.(ctaBtn.dataset.tool);
      }
      return;
    }

    const tagBtn = event.target.closest('button[data-jump-principle]');
    if (tagBtn) {
      const targetId = Number(tagBtn.dataset.jumpPrinciple);
      const principle = PRINCIPLES.find((p) => p.id === targetId);
      if (!principle) return;

      const searchInput = document.getElementById('principle-search');
      if (searchInput && searchInput.value) {
        searchInput.value = '';
        searchQuery = '';
      }
      filterPrinciplesByModule('all');

      const detail = document.querySelector(`#principles-list details[data-id="${targetId}"]`);
      if (detail) {
        detail.open = true;
        detail.scrollIntoView({ behavior: 'smooth', block: 'center' });
        syncToggleAllState();
      }
    }
  });
}

function renderPrincipleFilters() {
  const bar = document.getElementById('principle-filters');
  if (!bar) return;

  const buttons = [
    { id: 'all', label: `全部 (${PRINCIPLES.length})` },
    ...MODULES.map((m) => ({
      id: m.id,
      label: `${m.shortTitle} (${m.principles.length})`,
    })),
  ];

  bar.innerHTML = buttons
    .map(
      (btn) =>
        `<button type="button" class="chip${btn.id === activeModuleFilter ? ' is-active' : ''}" data-module="${escapeHTML(btn.id)}" aria-pressed="${btn.id === activeModuleFilter ? 'true' : 'false'}">${escapeHTML(btn.label)}</button>`,
    )
    .join('');

  bar.addEventListener('click', (event) => {
    const chip = event.target.closest('button[data-module]');
    if (!chip) return;
    filterPrinciplesByModule(chip.dataset.module);
  });
}

function renderPrinciplesList(onNavigateToTool) {
  const list = document.getElementById('principles-list');
  if (!list) return;

  list.innerHTML = PRINCIPLES.map((p) => {
    const mod = MODULE_MAP.get(p.moduleId);
    const numStr = `#${String(p.id).padStart(2, '0')}`;
    const toolBtn = p.toolTab
      ? `<button type="button" class="btn-ghost btn-sm" data-tool="${escapeHTML(p.toolTab)}">前往「${escapeHTML(TOOL_LABELS[p.toolTab] || p.toolTab)}」实操 →</button>`
      : '';

    return `
      <details class="principle-item" data-id="${p.id}" data-module="${escapeHTML(p.moduleId)}">
        <summary>
          <span class="principle-summary-content">
            <span class="principle-num">${numStr}</span>
            <span class="principle-title">${escapeHTML(p.title)}</span>
            <span class="principle-badge">${escapeHTML(mod ? mod.shortTitle : '')}</span>
          </span>
        </summary>
        <div class="principle-body">
          <blockquote class="principle-quote">${escapeHTML(p.fullText)}</blockquote>
          <div class="principle-meta-grid">
            <div class="principle-block">
              <strong>触发场景</strong>
              <p>${escapeHTML(p.trigger)}</p>
            </div>
            <div class="principle-block">
              <strong>最小动作</strong>
              <p>${escapeHTML(p.action)}</p>
            </div>
            <div class="principle-block">
              <strong>典型例子</strong>
              <p>${escapeHTML(p.example)}</p>
            </div>
          </div>
          ${
            toolBtn
              ? `<div class="principle-footer">${toolBtn}</div>`
              : ''
          }
        </div>
      </details>
    `;
  }).join('');

  list.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-tool]');
    if (!btn) return;
    onNavigateToTool?.(btn.dataset.tool);
  });
}

function getVisiblePrincipleItems() {
  return Array.from(document.querySelectorAll('#principles-list details.principle-item')).filter(
    (el) => !el.hidden,
  );
}

function syncToggleAllState() {
  const toggleBtn = document.getElementById('principles-toggle-all');
  if (!toggleBtn) return;

  const visible = getVisiblePrincipleItems();
  const allOpen = visible.length > 0 && visible.every((el) => el.open);
  toggleBtn.setAttribute('aria-expanded', allOpen ? 'true' : 'false');
}

function toggleAllVisiblePrinciples() {
  const visible = getVisiblePrincipleItems();
  if (!visible.length) return;
  const shouldOpen = !visible.every((el) => el.open);
  for (const el of visible) {
    el.open = shouldOpen;
  }
  syncToggleAllState();
}

function applyPrincipleFilters() {
  const items = document.querySelectorAll('#principles-list details.principle-item');
  const empty = document.getElementById('principles-empty');
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const numericQuery = normalizedQuery.replace(/^#/, '');

  let visibleCount = 0;
  for (const item of items) {
    const id = Number(item.dataset.id);
    const modId = item.dataset.module;
    const matchModule = activeModuleFilter === 'all' || modId === activeModuleFilter;

    let matchQuery = true;
    if (normalizedQuery) {
      const p = PRINCIPLES.find((entry) => entry.id === id);
      const haystack = p
        ? `${p.id} #${p.id} ${String(p.id).padStart(2, '0')} ${p.title} ${p.fullText} ${p.trigger} ${p.action} ${p.example}`.toLowerCase()
        : '';
      const exactNum = /^\d+$/.test(numericQuery) && id === Number(numericQuery);
      matchQuery = exactNum || haystack.includes(normalizedQuery);
    }

    const show = matchModule && matchQuery;
    item.hidden = !show;
    if (show) visibleCount += 1;
  }

  if (empty) {
    empty.hidden = visibleCount > 0;
  }
  syncToggleAllState();
}

export function filterPrinciplesByModule(moduleId) {
  activeModuleFilter = moduleId || 'all';
  const chips = document.querySelectorAll('#principle-filters button[data-module]');
  for (const chip of chips) {
    const isActive = chip.dataset.module === activeModuleFilter;
    chip.classList.toggle('is-active', isActive);
    chip.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  }
  applyPrincipleFilters();
}

function wirePrinciplesControls() {
  const searchInput = document.getElementById('principle-search');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value;
      applyPrincipleFilters();
    });
  }

  const list = document.getElementById('principles-list');
  const toggleBtn = document.getElementById('principles-toggle-all');
  if (list) {
    // Capture phase because <details> toggle event does not bubble
    list.addEventListener('toggle', syncToggleAllState, true);

    if (toggleBtn && 'commandForElement' in HTMLButtonElement.prototype) {
      list.addEventListener('command', (event) => {
        if (event.command === '--toggle-all') {
          toggleAllVisiblePrinciples();
        }
      });
    } else if (toggleBtn) {
      toggleBtn.addEventListener('click', toggleAllVisiblePrinciples);
    }
  }
}

function renderMilestonesHTML(milestones, roadmapChecks) {
  if (!milestones?.length) return '';
  return `
    <div class="milestone-list">
      <div class="field-label">阶段里程碑勾选</div>
      ${milestones
        .map(
          (ms) => `
            <label class="milestone-item checkbox-row">
              <input type="checkbox" class="rhythm-check" data-milestone-id="${escapeHTML(ms.id)}"${roadmapChecks?.[ms.id] ? ' checked' : ''}>
              <span>${escapeHTML(ms.text)}</span>
            </label>
          `,
        )
        .join('')}
    </div>
  `;
}

function renderRoadmapPhase(phase, roadmapChecks) {
  const bodyBlocks = [];

  if (phase.cards?.length) {
    bodyBlocks.push(`
      <div class="phase-cards">
        ${phase.cards
          .map(
            (card) => `
              <article class="phase-card">
                <div class="entry-header">
                  <h3>${escapeHTML(card.title)}</h3>
                  <span class="principle-badge">${escapeHTML(card.principles)}</span>
                </div>
                <p>${escapeHTML(card.body)}</p>
                ${
                  card.points?.length
                    ? `<ul class="book-list">${card.points.map((pt) => `<li>${escapeHTML(pt)}</li>`).join('')}</ul>`
                    : ''
                }
                ${
                  card.tool
                    ? `<div class="module-action"><button type="button" class="btn-secondary btn-sm" ${card.tool === 'shield' ? 'data-action="shield"' : `data-tool="${escapeHTML(card.tool)}"`}>${escapeHTML(card.toolLabel)}</button></div>`
                    : ''
                }
              </article>
            `,
          )
          .join('')}
      </div>
    `);
  }

  if (phase.disciplines?.length) {
    bodyBlocks.push(`
      <div class="phase-cards">
        ${phase.disciplines
          .map(
            (disc) => `
              <article class="discipline-block phase-card">
                <div class="entry-header">
                  <div>
                    <div class="module-num">${escapeHTML(disc.timeline)}</div>
                    <h3>${escapeHTML(disc.name)}</h3>
                  </div>
                  <span class="principle-badge">${escapeHTML(disc.principles)}</span>
                </div>
                <p>${escapeHTML(disc.summary)}</p>
                <div class="concept-chips">
                  ${disc.concepts.map((c) => `<span class="module-tag">${escapeHTML(c)}</span>`).join('')}
                </div>
                <ul class="book-list">
                  ${disc.books.map((book) => `<li>${escapeHTML(book)}</li>`).join('')}
                </ul>
                <p class="module-how"><strong>实操：</strong>${escapeHTML(disc.practice)}</p>
                ${
                  disc.tool
                    ? `<div class="module-action"><button type="button" class="btn-secondary btn-sm" data-tool="${escapeHTML(disc.tool)}">${escapeHTML(disc.toolLabel)}</button></div>`
                    : ''
                }
              </article>
            `,
          )
          .join('')}
      </div>
    `);
  }

  if (phase.interviews?.length) {
    bodyBlocks.push(`
      <div class="interview-list">
        <h3>每月 1 次刻意社交 · 3 个原话提问清单（#4 / #10）</h3>
        <div class="template-grid">
          ${phase.interviews
            .map(
              (item) => `
                <article class="template-cell">
                  <div class="entry-header">
                    <strong>${escapeHTML(item.target)}</strong>
                    <span class="principle-badge">${escapeHTML(item.principle)}</span>
                  </div>
                  <p>${escapeHTML(item.question)}</p>
                </article>
              `,
            )
            .join('')}
        </div>
      </div>
    `);
  }

  return `
    <div class="roadmap-grid">
      <div class="phase-banner">
        <div>
          <div class="module-num">${escapeHTML(phase.subtitle)}</div>
          <h3 class="phase-title">${escapeHTML(phase.title)}</h3>
        </div>
        <p class="phase-goal">${escapeHTML(phase.goal)}</p>
      </div>
      ${bodyBlocks.join('')}
      ${renderMilestonesHTML(phase.milestones, roadmapChecks)}
    </div>
  `;
}

function renderRoadmap(onNavigateToTool, onOpenShield) {
  const state = loadState();
  for (const phase of ROADMAP_PHASES) {
    const container = document.getElementById(`${phase.id}-content`);
    if (!container) continue;
    container.innerHTML = renderRoadmapPhase(phase, state.roadmapChecks);

    container.addEventListener('change', (event) => {
      const checkbox = event.target.closest('input[data-milestone-id]');
      if (!checkbox) return;
      const msId = checkbox.dataset.milestoneId;
      updateState((draft) => {
        draft.roadmapChecks[msId] = checkbox.checked;
      });
    });

    container.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-tool], button[data-action]');
      if (!btn) return;
      if (btn.dataset.action === 'shield') {
        onOpenShield?.();
      } else if (btn.dataset.tool) {
        onNavigateToTool?.(btn.dataset.tool);
      }
    });
  }
}

function updateRhythmProgressUI(state) {
  const keys = getPeriodKeys();
  const info = document.getElementById('rhythm-period-info');
  if (info) {
    info.textContent = `当前周期：今日 ${keys.dayKey} · 本周 ${keys.weekKey} · 本月 ${keys.monthKey}（勾选按日/周/月自动归档，零压力不惩罚）`;
  }

  for (const group of RHYTHM_GROUPS) {
    const bucket = getBucketKey(group.id);
    const periodKey = keys[`${bucket}Key`];
    const checked = new Set(state.rhythmChecks?.[bucket]?.[periodKey] || []);
    const col = document.querySelector(`#rhythm-grid [data-rhythm-group="${group.id}"]`);
    if (!col) continue;

    let done = 0;
    for (const item of group.items) {
      const isChecked = checked.has(item.id);
      if (isChecked) done += 1;
      const input = col.querySelector(`input[data-rhythm-item="${item.id}"]`);
      if (input && input.checked !== isChecked) {
        input.checked = isChecked;
      }
    }

    const total = group.items.length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const bar = col.querySelector('.rhythm-progress-bar');
    if (bar) {
      bar.style.width = `${pct}%`;
    }
    const label = col.querySelector('[data-rhythm-count]');
    if (label) {
      label.textContent = `已完成 ${done} / ${total}`;
    }
  }
}

function renderRhythm() {
  const info = document.getElementById('rhythm-period-info');
  const grid = document.getElementById('rhythm-grid');
  if (!grid) return;

  const keys = getPeriodKeys();
  const state = loadState();

  if (info) {
    info.textContent = `当前周期：今日 ${keys.dayKey} · 本周 ${keys.weekKey} · 本月 ${keys.monthKey}（勾选按日/周/月自动归档，零压力不惩罚）`;
  }

  grid.innerHTML = RHYTHM_GROUPS.map((group) => {
    const bucket = getBucketKey(group.id);
    const periodKey = keys[`${bucket}Key`];
    const checkedSet = new Set(state.rhythmChecks?.[bucket]?.[periodKey] || []);
    const done = group.items.filter((item) => checkedSet.has(item.id)).length;
    const total = group.items.length;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;

    return `
      <article class="rhythm-column" data-rhythm-group="${escapeHTML(group.id)}">
        <div class="rhythm-header">
          <div>
            <h3 class="rhythm-title">${escapeHTML(group.title)}</h3>
            <p class="rhythm-item-meta">${escapeHTML(group.duration)}</p>
          </div>
          <span class="rhythm-time">${escapeHTML(group.periodLabel)}</span>
        </div>
        <div class="rhythm-progress" aria-hidden="true">
          <div class="rhythm-progress-bar" style="width: ${pct}%;"></div>
        </div>
        <span class="rhythm-item-meta" data-rhythm-count>已完成 ${done} / ${total}</span>
        <div class="rhythm-list">
          ${group.items
            .map(
              (item) => `
                <label class="rhythm-item">
                  <input type="checkbox" class="rhythm-check" data-rhythm-bucket="${bucket}" data-rhythm-item="${escapeHTML(item.id)}"${checkedSet.has(item.id) ? ' checked' : ''}>
                  <span class="rhythm-item-text">
                    <span class="rhythm-item-title">${escapeHTML(item.title)}</span>
                    <span class="rhythm-item-meta">${escapeHTML(item.meta)}</span>
                  </span>
                </label>
              `,
            )
            .join('')}
        </div>
      </article>
    `;
  }).join('');

  grid.addEventListener('change', (event) => {
    const checkbox = event.target.closest('input[data-rhythm-item]');
    if (!checkbox) return;
    toggleRhythmItem(checkbox.dataset.rhythmBucket, checkbox.dataset.rhythmItem, checkbox.checked);
  });
}

function toggleRhythmItem(bucket, itemId, isChecked) {
  if (!bucket || !itemId) return;
  const latestKeys = getPeriodKeys();
  const periodKey = latestKeys[`${bucket}Key`];

  updateState((draft) => {
    const currentList = new Set(draft.rhythmChecks[bucket][periodKey] || []);
    if (isChecked) {
      currentList.add(itemId);
    } else {
      currentList.delete(itemId);
    }
    draft.rhythmChecks[bucket][periodKey] = Array.from(currentList);
  });
}

function renderPitfalls() {
  const grid = document.getElementById('pitfalls-grid');
  if (!grid) return;

  grid.innerHTML = PITFALLS.map(
    (pitfall) => `
      <article class="pitfall-card">
        <div class="pitfall-num">误区 ${escapeHTML(pitfall.num)}</div>
        <h3 class="pitfall-title">${escapeHTML(pitfall.title)}</h3>
        <p class="pitfall-body">${escapeHTML(pitfall.body)}</p>
        <p class="pitfall-remedy"><strong>纠偏：</strong>${escapeHTML(pitfall.remedy)}</p>
      </article>
    `,
  ).join('');
}

function syncSectionCheckboxes(state) {
  for (const input of document.querySelectorAll('input[data-milestone-id]')) {
    const nextVal = Boolean(state.roadmapChecks?.[input.dataset.milestoneId]);
    if (input.checked !== nextVal) {
      input.checked = nextVal;
    }
  }
  updateRhythmProgressUI(state);
}

function wireWorkspaceListeners({
  onNavigateToTool,
  onOpenJudgmentReview,
  onSwitchView,
  onAnalyzeTodayQuestion,
} = {}) {
  const phaseBar = document.getElementById('workspace-phase-bar');
  if (phaseBar) {
    phaseBar.addEventListener('change', (event) => {
      const select = event.target.closest('#workspace-phase-select');
      if (!select) return;
      const nextPhase = Number(select.value);
      if (nextPhase !== 1 && nextPhase !== 2 && nextPhase !== 3) return;
      updateState((draft) => {
        draft.profile.currentPhase = nextPhase;
      });
    });

    phaseBar.addEventListener('click', (event) => {
      const switchBtn = event.target.closest('button[data-switch-view]');
      if (!switchBtn) return;
      onSwitchView?.(switchBtn.dataset.switchView);
    });
  }

  const dueBanner = document.getElementById('due-review-banner');
  if (dueBanner) {
    dueBanner.addEventListener('click', (event) => {
      const btn = event.target.closest('button[data-open-review]');
      if (!btn) return;
      onOpenJudgmentReview?.(btn.dataset.openReview);
    });
  }

  const todayCard = document.getElementById('today-focus-card');
  if (todayCard) {
    todayCard.addEventListener('input', (event) => {
      const textarea = event.target.closest('#today-question-note');
      if (!textarea) return;
      const qId = textarea.dataset.questionId;
      if (qId) {
        todayNoteDrafts.set(qId, textarea.value);
      }
    });

    todayCard.addEventListener('change', (event) => {
      const checkbox = event.target.closest('input[data-rhythm-item]');
      if (!checkbox) return;
      toggleRhythmItem(
        checkbox.dataset.rhythmBucket,
        checkbox.dataset.rhythmItem,
        checkbox.checked,
      );
    });

    todayCard.addEventListener('click', (event) => {
      const toolBtn = event.target.closest('button[data-tool]');
      if (toolBtn) {
        onNavigateToTool?.(toolBtn.dataset.tool);
        return;
      }

      const periodBtn = event.target.closest('button[data-checkin-group]');
      if (periodBtn) {
        activeCheckinGroup = periodBtn.dataset.checkinGroup;
        const state = loadState();
        renderTodayFocusCard(state, computeInsights(state), getPeriodKeys());
        return;
      }

      const analyzeBtn = event.target.closest('button[data-analyze-today-question]');
      if (analyzeBtn) {
        const qId = analyzeBtn.dataset.analyzeTodayQuestion;
        const textarea = todayCard.querySelector('#today-question-note');
        const noteText = textarea ? textarea.value : '';
        todayNoteDrafts.delete(qId);
        const { dayKey } = getPeriodKeys();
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
            note: noteText,
            updatedAt: dayKey,
          };
        });
        onAnalyzeTodayQuestion?.(qId, noteText);
        return;
      }

      const saveBtn = event.target.closest('button[data-save-today-question]');
      if (saveBtn) {
        const qId = saveBtn.dataset.saveTodayQuestion;
        const textarea = todayCard.querySelector('#today-question-note');
        const noteText = textarea ? textarea.value : '';
        todayNoteDrafts.delete(qId);
        const { dayKey } = getPeriodKeys();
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
            note: noteText,
            done: true,
            updatedAt: dayKey,
          };
        });
      }
    });
  }
}

export function initSections({
  onNavigateToTool,
  onOpenShield,
  onOpenJudgmentReview,
  onSwitchView,
  onAnalyzeTodayQuestion,
} = {}) {
  if (sectionsBound) return;
  sectionsBound = true;

  renderModules(onNavigateToTool, onOpenShield);
  renderPrincipleFilters();
  renderPrinciplesList(onNavigateToTool);
  wirePrinciplesControls();
  renderRoadmap(onNavigateToTool, onOpenShield);
  renderRhythm();
  renderPitfalls();
  wireWorkspaceListeners({
    onNavigateToTool,
    onOpenJudgmentReview,
    onSwitchView,
    onAnalyzeTodayQuestion,
  });
  renderWorkspaceTop();

  window.addEventListener('cognitive-os:change', (event) => {
    const nextState = event.detail?.state || loadState();
    renderWorkspaceTop(nextState);
  });

  window.addEventListener('cognitive-os:reload', () => {
    todayNoteDrafts.clear();
    renderWorkspaceTop(loadState());
  });
}
