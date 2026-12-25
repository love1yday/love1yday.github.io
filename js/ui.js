import { MODULES, PRINCIPLES, SHIELD_QUESTIONS, THIRTY_DAY_QUESTIONS } from './data.js';
import {
  escapeHTML,
  exportNotebookMarkdown,
  exportStateJSON,
  getPeriodKeys,
  importStateJSON,
  loadState,
  resetState,
} from './storage.js';
import {
  clearGistConfig,
  loadGistConfig,
  pullStateFromGist,
  pushStateToGist,
} from './sync.js';

const COLOR_SCHEME_KEY = 'color-scheme';
const MAX_TOASTS = 3;
const TOAST_DURATION_MS = 3200;

const GUIDE_SECTION_IDS = new Set([
  'modules',
  'principles',
  'roadmap',
  'rhythm',
  'pitfalls',
  'guide-top',
]);
const WORKSPACE_SECTION_IDS = new Set(['workspace-top', 'toolkit']);

const QUICK_MODE_PLACEHOLDERS = {
  judgment: '30 秒速记判断：例如“某行业半年内会因补贴退坡洗牌”（自动 +60 天回测）…',
  belief: '输入一句你想拆解的固有观念：例如“吃亏是福 / 多个朋友多条路”…',
  field: '记下一次市场测试或访谈线索：例如“上架 29 元求职模板 / 约聊前辈”…',
  shield: '写下刚让你愤怒、困惑或想立刻表态的事，交给 10 秒防弹衣过筛…',
};

const WORKBENCH_TOOLS = [
  { key: 'judgment', title: '判断日志', meta: '预判与 +60 天回测 · #11 / #7', keywords: 'judgment 预判 回测 偏差 日志' },
  { key: 'belief', title: '观念拆解', meta: '反面论证与重审观念 · #5 / #9', keywords: 'belief 观念 反例 前提' },
  { key: 'solitude', title: '周日白纸复盘', meta: '断网独处三栏拆解 · #13', keywords: 'solitude 独处 白纸 复盘 计时器' },
  { key: 'business', title: '生意账本', meta: '房租人工毛利与保本线 · #6', keywords: 'business 生意 账本 计算器 保本' },
  { key: 'field', title: '市场与访谈', meta: '真实付费检验与跨代际访谈 · #4 / #10 / #15', keywords: 'field 市场 检验 访谈 跨代际 高手' },
  { key: 'study', title: '30天题库与书单', meta: '切身利益问题 · 四门学科 · 传记模板', keywords: 'study 题库 书单 传记 30天 逻辑 经济 心理 历史' },
];

const MODULE_MAP = new Map(MODULES.map((m) => [m.id, m]));

let uiBound = false;
let currentView = 'workspace';
let quickMode = 'judgment';
let toggleThemeFn = null;
let refreshActiveNavFn = null;
let refreshScrollProgressFn = null;
let openBackupHydrateFn = null;
let openCmdPaletteFn = null;

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function scrollToId(id) {
  const target = id ? document.getElementById(id) : null;
  if (!target) return;
  target.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: 'start',
  });
}

export function showToast(message) {
  const region = document.getElementById('toast-region');
  if (!region || !message) return;

  while (region.children.length >= MAX_TOASTS) {
    region.firstElementChild?.remove();
  }

  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = String(message);
  region.appendChild(toast);

  window.setTimeout(() => {
    toast.remove();
  }, TOAST_DURATION_MS);
}

export function activateTab(tabsContainerId, tabId, { scroll = true } = {}) {
  const container =
    typeof tabsContainerId === 'string'
      ? document.getElementById(tabsContainerId)
      : tabsContainerId;
  if (!container) return;

  const tablist = container.querySelector('[role="tablist"], [focusgroup*="tablist"]');
  if (!tablist) return;

  const tabs = Array.from(tablist.querySelectorAll('button[role="tab"], button[data-panel]'));
  const selected = tabs.find((tab) => tab.id === tabId);
  if (!selected) return;

  for (const tab of tabs) {
    const isSelected = tab === selected;
    tab.setAttribute('aria-selected', isSelected ? 'true' : 'false');
    tab.toggleAttribute('focusgroupstart', isSelected);

    const panelId = tab.dataset.panel;
    const panel = panelId ? document.getElementById(panelId) : null;
    if (panel) {
      if (isSelected) {
        panel.hidden = false;
        panel.setAttribute('tabindex', '0');
      } else {
        panel.hidden = 'until-found';
        panel.removeAttribute('tabindex');
      }
    }
  }

  if (scroll) {
    try {
      selected.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
        container: 'nearest',
      });
    } catch {
      selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
}

export function getActiveView() {
  return currentView;
}

export function setActiveView(viewName, { scroll = true, hash = null } = {}) {
  const nextView = viewName === 'guide' ? 'guide' : 'workspace';
  currentView = nextView;

  const wsView = document.getElementById('view-workspace');
  const guideView = document.getElementById('view-guide');
  if (wsView) wsView.hidden = nextView !== 'workspace';
  if (guideView) guideView.hidden = nextView !== 'guide';

  const wsBtn = document.getElementById('nav-view-workspace');
  const guideBtn = document.getElementById('nav-view-guide');
  wsBtn?.setAttribute('aria-pressed', nextView === 'workspace' ? 'true' : 'false');
  guideBtn?.setAttribute('aria-pressed', nextView === 'guide' ? 'true' : 'false');

  const targetId = hash ? String(hash).replace(/^#/, '') : '';

  window.requestAnimationFrame(() => {
    if (targetId) {
      scrollToId(targetId);
    } else if (scroll) {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }
    refreshActiveNavFn?.();
    refreshScrollProgressFn?.();
  });
}

export function openCommandPalette() {
  openCmdPaletteFn?.();
}

function getSystemScheme() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getRenderedScheme(meta) {
  if (meta.content === 'dark') return 'dark';
  if (meta.content === 'light') return 'light';
  return getSystemScheme();
}

function applyStoredSchemeToMeta(meta) {
  let stored = null;
  try {
    stored = localStorage.getItem(COLOR_SCHEME_KEY);
  } catch {
    stored = null;
  }
  meta.content = stored === 'light' || stored === 'dark' ? stored : 'light dark';
}

function initThemeToggle() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const toggleBtn = document.getElementById('theme-toggle');
  if (!meta) return;

  toggleThemeFn = () => {
    const target = getRenderedScheme(meta) === 'dark' ? 'light' : 'dark';
    const system = getSystemScheme();

    if (target === system) {
      try {
        localStorage.removeItem(COLOR_SCHEME_KEY);
      } catch {
        // Ignore blocked storage; still apply to meta
      }
      meta.content = 'light dark';
    } else {
      try {
        localStorage.setItem(COLOR_SCHEME_KEY, target);
      } catch {
        // Ignore blocked storage; still apply to meta
      }
      meta.content = target;
    }
  };

  if (toggleBtn) {
    toggleBtn.addEventListener('click', toggleThemeFn);
  }

  window.addEventListener('storage', (event) => {
    if (event.key === COLOR_SCHEME_KEY || event.key === null) {
      applyStoredSchemeToMeta(meta);
    }
  });
}

function initViewSwitcher() {
  const initialHash = window.location.hash.replace(/^#/, '');
  if (GUIDE_SECTION_IDS.has(initialHash)) {
    setActiveView('guide', { scroll: false, hash: initialHash });
  } else {
    setActiveView('workspace', {
      scroll: false,
      hash: WORKSPACE_SECTION_IDS.has(initialHash) && initialHash !== 'workspace-top'
        ? initialHash
        : null,
    });
  }

  document.addEventListener('click', (event) => {
    const switchBtn = event.target.closest('[data-switch-view], .view-switch-btn[data-view]');
    if (switchBtn) {
      const targetView = switchBtn.dataset.switchView || switchBtn.dataset.view;
      if (targetView === 'workspace' || targetView === 'guide') {
        event.preventDefault();
        setActiveView(targetView, { scroll: true });
      }
      return;
    }

    const logoLink = event.target.closest('a.site-logo[href="#top"]');
    if (logoLink) {
      event.preventDefault();
      setActiveView('workspace', { scroll: true });
      return;
    }

    const topLink = event.target.closest('footer a[href="#top"]');
    if (topLink) {
      event.preventDefault();
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
      refreshActiveNavFn?.();
      return;
    }

    const subnavLink = event.target.closest('.guide-subnav a[href^="#"]');
    if (subnavLink) {
      const targetId = subnavLink.getAttribute('href').slice(1);
      if (GUIDE_SECTION_IDS.has(targetId)) {
        event.preventDefault();
        setActiveView('guide', { scroll: false, hash: targetId });
      }
    }
  });

  window.addEventListener('hashchange', () => {
    const id = window.location.hash.replace(/^#/, '');
    if (GUIDE_SECTION_IDS.has(id)) {
      setActiveView('guide', { scroll: false, hash: id });
    } else if (WORKSPACE_SECTION_IDS.has(id)) {
      setActiveView('workspace', { scroll: false, hash: id });
    } else if (!id || id === 'top') {
      refreshActiveNavFn?.();
    }
  });
}

function initQuickCapture({ onQuickCapture } = {}) {
  const form = document.getElementById('quick-capture-form');
  const input = document.getElementById('quick-capture-input');
  if (!form || !input) return;

  const setMode = (nextMode) => {
    if (!Object.hasOwn(QUICK_MODE_PLACEHOLDERS, nextMode)) return;
    quickMode = nextMode;
    for (const chip of form.querySelectorAll('[data-quick-mode]')) {
      const active = chip.dataset.quickMode === nextMode;
      chip.classList.toggle('is-active', active);
      chip.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    input.placeholder = QUICK_MODE_PLACEHOLDERS[nextMode];
  };

  setMode(quickMode);

  form.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-quick-mode]');
    if (!chip || !form.contains(chip)) return;
    setMode(chip.dataset.quickMode);
    input.focus();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = input.value.trim();
    if (!text) {
      showToast('先写一句话再速记（10 个字也够）');
      input.focus();
      return;
    }
    onQuickCapture?.(quickMode, text);
    input.value = '';
  });
}

function initResponsiveNavbar() {
  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
  }

  const header = document.getElementById('site-header');
  const inner = header?.querySelector('.header-inner');
  const menu = document.getElementById('site-menu');
  if (!header || !inner || !menu) return;

  let isWide = header.classList.contains('is-wide');
  let isMeasuring = false;
  let lastHeaderWidth = 0;
  let rafId = 0;

  const isMenuOpen = () => {
    try {
      return menu.matches(':popover-open');
    } catch {
      return menu.classList.contains(':popover-open');
    }
  };

  const measure = (force = false) => {
    if (isMeasuring) return;
    const currentWidth = header.clientWidth;
    if (!force && !isWide && currentWidth <= lastHeaderWidth) {
      lastHeaderWidth = currentWidth;
      return;
    }

    isMeasuring = true;
    const wasOpen = !isWide && isMenuOpen();

    try {
      header.classList.add('is-measuring', 'is-wide');
      // A top-layer popover ignores `position: static`, which would exclude nav links from scrollWidth
      if (wasOpen && menu.hasAttribute('popover')) {
        menu.removeAttribute('popover');
      }
      const fits = inner.scrollWidth <= inner.clientWidth;
      header.classList.toggle('is-wide', fits);

      if (fits) {
        if (menu.hasAttribute('popover')) {
          menu.removeAttribute('popover');
        }
      } else {
        if (menu.getAttribute('popover') !== 'auto') {
          menu.setAttribute('popover', 'auto');
        }
        if (wasOpen && typeof menu.showPopover === 'function') {
          try {
            menu.showPopover();
          } catch {
            // Ignore if polyfill is still initializing
          }
        }
      }

      isWide = fits;
      lastHeaderWidth = header.clientWidth;
    } finally {
      isMeasuring = false;
    }

    if (rafId) {
      window.cancelAnimationFrame(rafId);
    }
    rafId = window.requestAnimationFrame(() => {
      header.classList.remove('is-measuring');
      rafId = 0;
    });
  };

  menu.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]');
    if (!link) return;
    const id = link.getAttribute('href').slice(1);

    if (GUIDE_SECTION_IDS.has(id)) {
      event.preventDefault();
      setActiveView('guide', { scroll: false, hash: id });
    } else if (WORKSPACE_SECTION_IDS.has(id)) {
      event.preventDefault();
      setActiveView('workspace', { scroll: false, hash: id });
    }

    if (!header.classList.contains('is-wide') && typeof menu.hidePopover === 'function') {
      try {
        menu.hidePopover();
      } catch {
        // Ignore if already closed or polyfill not loaded
      }
    }
  });

  if (typeof ResizeObserver === 'function') {
    const headerObserver = new ResizeObserver(() => {
      if (!isMeasuring) measure(false);
    });
    headerObserver.observe(header);

    const menuObserver = new ResizeObserver(() => {
      // Only re-measure inline link changes; popover open/close in collapsed mode must not trigger layout re-measure
      if (!isWide || isMeasuring || isMenuOpen()) return;
      measure(true);
    });
    menuObserver.observe(menu);
  } else {
    window.addEventListener('resize', () => measure(true), { passive: true });
  }

  measure(true);
  document.fonts?.ready?.then(() => measure(true)).catch(() => {});

  initActiveNavTracking(menu);
}

function initActiveNavTracking(menu) {
  if (typeof IntersectionObserver !== 'function') return;
  const links = Array.from(menu.querySelectorAll('a[href^="#"]'));
  const sectionMap = new Map();

  for (const link of links) {
    const id = link.getAttribute('href').slice(1);
    const section = id ? document.getElementById(id) : null;
    if (section) {
      sectionMap.set(section, link);
    }
  }

  if (!sectionMap.size) return;

  const setActive = (activeLink) => {
    for (const link of links) {
      if (activeLink && link === activeLink) {
        link.setAttribute('aria-current', 'true');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  };

  const visibleRatios = new Map();

  const pickBestVisibleLink = () => {
    let bestSection = null;
    let bestRatio = 0;
    for (const [section, ratio] of visibleRatios.entries()) {
      if (section.closest('.app-view')?.hidden) continue;
      if (ratio > bestRatio) {
        bestRatio = ratio;
        bestSection = section;
      }
    }
    return bestSection ? sectionMap.get(bestSection) : null;
  };

  const syncTopClear = () => {
    if (window.scrollY < 160) {
      setActive(null);
      return true;
    }
    return false;
  };

  refreshActiveNavFn = () => {
    for (const section of Array.from(visibleRatios.keys())) {
      if (section.closest('.app-view')?.hidden) {
        visibleRatios.delete(section);
      }
    }
    if (syncTopClear()) return;
    setActive(pickBestVisibleLink());
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && !entry.target.closest('.app-view')?.hidden) {
          visibleRatios.set(entry.target, entry.intersectionRatio);
        } else {
          visibleRatios.delete(entry.target);
        }
      }
      if (syncTopClear()) return;
      setActive(pickBestVisibleLink());
    },
    { rootMargin: '-18% 0px -62% 0px', threshold: [0, 0.25, 0.5, 0.75] },
  );

  for (const section of sectionMap.keys()) {
    observer.observe(section);
  }

  window.addEventListener('scroll', () => {
    if (!syncTopClear()) {
      const next = pickBestVisibleLink();
      if (next) setActive(next);
    }
  }, { passive: true });

  document.addEventListener('click', (event) => {
    if (event.target.closest('a[href="#top"]')) {
      setActive(null);
    }
  });
  syncTopClear();
}

function initScrollProgressFallback() {
  if (typeof CSS !== 'undefined' && CSS.supports('animation-timeline', 'scroll()')) {
    return;
  }
  const bar = document.getElementById('scroll-progress');
  if (!bar) return;

  const update = () => {
    if (prefersReducedMotion()) {
      bar.style.transform = 'scaleX(0)';
      return;
    }
    const scrollable = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
    bar.style.transform = `scaleX(${ratio})`;
  };

  refreshScrollProgressFn = update;
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
}

function initTabsGroup(containerId) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const tablist = container.querySelector('[role="tablist"], [focusgroup*="tablist"]');
  if (!tablist) return;

  const tabs = Array.from(tablist.querySelectorAll('button[role="tab"], button[data-panel]'));
  if (!tabs.length) return;

  const supportsFocusGroup = Object.hasOwn(HTMLElement.prototype, 'focusGroup');

  tablist.addEventListener('click', (event) => {
    const tab = event.target.closest('button[role="tab"], button[data-panel]');
    if (!tab || !tablist.contains(tab)) return;
    activateTab(container, tab.id);
  });

  if (!supportsFocusGroup) {
    tablist.addEventListener('keydown', (event) => {
      const current = event.target.closest('button[role="tab"], button[data-panel]');
      if (!current || !tablist.contains(current)) return;

      const idx = tabs.indexOf(current);
      if (idx === -1) return;

      let nextIdx = -1;
      if (event.key === 'ArrowRight') {
        nextIdx = (idx + 1) % tabs.length;
      } else if (event.key === 'ArrowLeft') {
        nextIdx = (idx - 1 + tabs.length) % tabs.length;
      } else if (event.key === 'Home') {
        nextIdx = 0;
      } else if (event.key === 'End') {
        nextIdx = tabs.length - 1;
      } else {
        return;
      }

      event.preventDefault();
      const nextTab = tabs[nextIdx];
      activateTab(container, nextTab.id);
      nextTab.focus();
    });
  }

  for (const tab of tabs) {
    const panelId = tab.dataset.panel;
    const panel = panelId ? document.getElementById(panelId) : null;
    if (!panel) continue;

    panel.addEventListener('beforematch', () => {
      const ownerTabId = panel.getAttribute('aria-labelledby') || tab.id;
      activateTab(container, ownerTabId);
    });
  }
}

function initScrollFadeFallback() {
  if (typeof CSS !== 'undefined' && CSS.supports('animation-timeline', 'scroll()')) {
    return;
  }
  if (typeof IntersectionObserver !== 'function') return;

  for (const scroller of document.querySelectorAll('.scroller')) {
    const first = scroller.firstElementChild;
    const last = scroller.lastElementChild;
    if (!first || !last) continue;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, intersectionRatio } of entries) {
          if (target === first) {
            scroller.classList.toggle('more-start', intersectionRatio < 1);
          }
          if (target === last) {
            scroller.classList.toggle('more-end', intersectionRatio < 1);
          }
        }
      },
      { root: scroller, threshold: 1, rootMargin: '1px' },
    );

    observer.observe(first);
    observer.observe(last);
  }
}

function downloadTextFile(filename, content, mimeType) {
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

function exportMarkdownAction() {
  const { dayKey } = getPeriodKeys();
  const content = exportNotebookMarkdown(loadState());
  downloadTextFile(
    `cognitive-os-notes-${dayKey}.md`,
    content,
    'text/markdown;charset=utf-8',
  );
  showToast(`已导出 Markdown 笔记：cognitive-os-notes-${dayKey}.md`);
}

function openModalDialog(dialogId) {
  const dialog = document.getElementById(dialogId);
  if (!dialog) return;
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) {
      dialog.showModal();
    }
  } else {
    dialog.setAttribute('open', '');
  }
}

function initShieldChecklist() {
  const checklist = document.getElementById('shield-checklist');
  if (!checklist) return;

  checklist.innerHTML = SHIELD_QUESTIONS.map(
    (item) => `
      <div class="shield-card">
        <div class="shield-q-num">步骤 ${escapeHTML(item.num)} · ${escapeHTML(item.principles)}</div>
        <div class="shield-q-title">${escapeHTML(item.title)}</div>
        <p>${escapeHTML(item.prompt)}</p>
        <p class="shield-q-hint">${escapeHTML(item.hint)}</p>
        <label class="shield-check-label">
          <input type="checkbox" data-shield-check="${escapeHTML(item.id)}">
          <span>${escapeHTML(item.checkLabel)}</span>
        </label>
      </div>
    `,
  ).join('');
}

function buildShieldDraftText() {
  const eventInput = document.getElementById('shield-event-input');
  const rawEvent = eventInput?.value.trim() || '';
  const checkedBoxes = Array.from(
    document.querySelectorAll('#shield-checklist input[type="checkbox"]:checked'),
  );

  const lines = [];
  if (rawEvent) {
    lines.push(rawEvent);
  }
  if (checkedBoxes.length) {
    const labels = checkedBoxes.map((cb) => {
      const q = SHIELD_QUESTIONS.find((item) => item.id === cb.dataset.shieldCheck);
      return q ? `[已过筛] ${q.title}` : '';
    }).filter(Boolean);
    if (labels.length) {
      lines.push(labels.join('；'));
    }
  }
  return lines.join('\n');
}

function resetShieldInputs() {
  const eventInput = document.getElementById('shield-event-input');
  if (eventInput) eventInput.value = '';
  for (const cb of document.querySelectorAll('#shield-checklist input[type="checkbox"]')) {
    cb.checked = false;
  }
}

function formatSyncedTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(iso).slice(0, 16).replace('T', ' ');
  }
}

function initGistSyncUI() {
  const tokenInput = document.getElementById('gist-token-input');
  const gistIdInput = document.getElementById('gist-id-input');
  const pushBtn = document.getElementById('gist-push-btn');
  const pullBtn = document.getElementById('gist-pull-btn');
  const clearBtn = document.getElementById('gist-clear-btn');
  const statusEl = document.getElementById('gist-sync-status');

  if (!tokenInput || !gistIdInput || !pushBtn || !pullBtn || !clearBtn || !statusEl) return;

  const setStatus = (text, tone = '') => {
    statusEl.textContent = text;
    statusEl.classList.toggle('is-ok', tone === 'ok');
    statusEl.classList.toggle('is-error', tone === 'error');
  };

  const setBusy = (busy) => {
    pushBtn.disabled = busy;
    pullBtn.disabled = busy;
    clearBtn.disabled = busy;
  };

  const hydrate = () => {
    const cfg = loadGistConfig();
    tokenInput.value = cfg.token || '';
    gistIdInput.value = cfg.gistId || '';
    if (cfg.lastSyncedAt) {
      const formatted = formatSyncedTime(cfg.lastSyncedAt);
      setStatus(formatted ? `上次同步：${formatted}` : '已配置私有 Gist 同步', 'ok');
    } else if (cfg.token && cfg.gistId) {
      setStatus('已保存凭证，可随时上传或拉取');
    } else {
      setStatus('尚未配置云同步（完全可选）');
    }
  };

  openBackupHydrateFn = hydrate;
  hydrate();

  pushBtn.addEventListener('click', async () => {
    const token = tokenInput.value.trim();
    const gistId = gistIdInput.value.trim();
    if (!token) {
      setStatus('请先填入拥有 gist 权限的 GitHub Token。', 'error');
      tokenInput.focus();
      return;
    }

    setBusy(true);
    setStatus('正在上传到私有 Gist…');
    try {
      const result = await pushStateToGist({ token, gistId });
      if (result?.ok) {
        if (result.gistId) {
          gistIdInput.value = result.gistId;
        }
        const formatted = formatSyncedTime(result.lastSyncedAt);
        setStatus(
          formatted ? `${result.message || '上传成功'}（${formatted}）` : (result.message || '上传成功'),
          'ok',
        );
        showToast('已同步到私有 GitHub Gist');
      } else {
        const msg = result?.message || '上传失败，请检查网络或 Token 权限。';
        setStatus(msg, 'error');
        showToast(msg);
      }
    } catch {
      setStatus('上传失败，请检查网络连接后重试。', 'error');
      showToast('云同步上传失败');
    } finally {
      setBusy(false);
    }
  });

  pullBtn.addEventListener('click', async () => {
    const token = tokenInput.value.trim();
    const gistId = gistIdInput.value.trim();
    if (!gistId) {
      setStatus('请先填入要拉取的 Gist ID。', 'error');
      gistIdInput.focus();
      return;
    }
    if (!token) {
      setStatus('请先填入拥有 gist 权限的 GitHub Token。', 'error');
      tokenInput.focus();
      return;
    }

    setBusy(true);
    setStatus('正在从私有 Gist 拉取…');
    try {
      const result = await pullStateFromGist({ token, gistId });
      if (result?.ok) {
        const formatted = formatSyncedTime(result.lastSyncedAt);
        setStatus(
          formatted ? `${result.message || '拉取成功'}（${formatted}）` : (result.message || '拉取成功'),
          'ok',
        );
        window.dispatchEvent(new CustomEvent('cognitive-os:reload'));
        showToast('已从私有 GitHub Gist 拉取并更新本地记录');
      } else {
        const msg = result?.message || '拉取失败，请检查 Gist ID 或 Token 权限。';
        setStatus(msg, 'error');
        showToast(msg);
      }
    } catch {
      setStatus('拉取失败，请检查网络连接后重试。', 'error');
      showToast('云同步拉取失败');
    } finally {
      setBusy(false);
    }
  });

  clearBtn.addEventListener('click', () => {
    clearGistConfig();
    tokenInput.value = '';
    gistIdInput.value = '';
    setStatus('已清除本机保存的 Gist 凭证（不影响本地练习记录）。');
    showToast('已清除本机 Gist 凭证');
  });
}

function initPWAInstallPrompt() {
  const installRow = document.getElementById('pwa-install-row');
  const installBtn = document.getElementById('pwa-install-btn');
  if (!installRow || !installBtn) return;

  let deferredInstallPrompt = null;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    installRow.hidden = false;
  });

  installBtn.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    installBtn.disabled = true;
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice?.outcome === 'accepted') {
        showToast('正在安装「认知工作台」应用');
      }
    } catch {
      // Ignore canceled or unsupported prompt calls
    } finally {
      deferredInstallPrompt = null;
      installBtn.disabled = false;
      installRow.hidden = true;
    }
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    installRow.hidden = true;
    showToast('已安装「认知工作台」，可从桌面或主屏幕打开');
  });
}

function initCommandPalette({
  onQuickCapture,
  onNavigateToTool,
  onNavigateToGuide,
  onJumpToPrinciple,
  onJumpToQuestion,
} = {}) {
  const dialog = document.getElementById('cmd-dialog');
  const input = document.getElementById('cmd-input');
  const resultsEl = document.getElementById('cmd-results');
  if (!dialog || !input || !resultsEl) return;

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-controls', 'cmd-results');
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-autocomplete', 'list');

  const quickActions = [
    {
      group: '快捷操作',
      title: '新增判断（自动 +60 天）',
      meta: '打开判断日志并开始记录',
      tag: '操作',
      keywords: 'judgment 判断 新增 回测 60',
      run() {
        onNavigateToTool?.('judgment');
        window.requestAnimationFrame(() => {
          document.getElementById('judgment-title')?.focus({ preventScroll: true });
        });
      },
    },
    {
      group: '快捷操作',
      title: '打开 10 秒思维防弹衣',
      meta: '先分事实 / 观点 / 情绪，再倒推利益',
      tag: '开关',
      keywords: 'shield 防弹衣 10秒 情绪 利益',
      run() {
        window.requestAnimationFrame(() => {
          openModalDialog('shield-dialog');
          document.getElementById('shield-event-input')?.focus();
        });
      },
    },
    {
      group: '快捷操作',
      title: '切换深色 / 浅色主题',
      meta: '在深色与浅色外观间切换',
      tag: '外观',
      keywords: 'theme dark light 深色 浅色 主题 夜间',
      run() {
        toggleThemeFn?.();
      },
    },
    {
      group: '快捷操作',
      title: '打开备份与云同步',
      meta: 'JSON / Markdown 导出与私有 GitHub Gist',
      tag: '数据',
      keywords: 'backup gist sync 备份 同步 导入 导出 重置',
      run() {
        openBackupHydrateFn?.();
        window.requestAnimationFrame(() => openModalDialog('backup-dialog'));
      },
    },
    {
      group: '快捷操作',
      title: '进入方法论手册',
      meta: '四大模块 · 15 条清单 · 6 个月路线 · 避坑指南',
      tag: '视图',
      keywords: 'guide 手册 方法论 模块 路线 避坑',
      run() {
        onNavigateToGuide?.('guide-top');
      },
    },
    {
      group: '快捷操作',
      title: '返回今日工作台',
      meta: '速记 · 今日一题 · 认知体检与六件工具',
      tag: '视图',
      keywords: 'workspace 工作台 首页 今日',
      run() {
        setActiveView('workspace', { scroll: true });
      },
    },
    {
      group: '快捷操作',
      title: '导出 Markdown 笔记',
      meta: '生成本地 .md 存档文件',
      tag: '导出',
      keywords: 'markdown md export 导出 笔记 存档',
      run() {
        exportMarkdownAction();
      },
    },
  ];

  const toolItems = WORKBENCH_TOOLS.map((tool) => ({
    group: '工作台工具',
    title: tool.title,
    meta: tool.meta,
    tag: '工具',
    keywords: tool.keywords,
    run() {
      onNavigateToTool?.(tool.key);
    },
  }));

  const principleItems = PRINCIPLES.map((p) => {
    const mod = MODULE_MAP.get(p.moduleId);
    const numStr = `#${String(p.id).padStart(2, '0')}`;
    return {
      group: '15 条认知原则',
      title: `${numStr} ${p.title}`,
      meta: `${mod ? mod.shortTitle : ''} · ${p.trigger}`.trim(),
      tag: '原则',
      keywords: `${p.id} #${p.id} ${numStr} ${p.title} ${p.fullText} ${p.trigger} ${p.action} ${p.example} ${mod?.title || ''}`,
      run() {
        onJumpToPrinciple?.(p.id);
      },
    };
  });

  const questionItems = THIRTY_DAY_QUESTIONS.map((q) => ({
    group: '30 天切身利益题库',
    title: `DAY ${String(q.day).padStart(2, '0')} · ${q.question}`,
    meta: `${q.category} · ${q.angle}`,
    tag: '题库',
    keywords: `day ${q.day} d${q.day} ${q.category} ${q.question} ${q.angle}`,
    run() {
      onJumpToQuestion?.(q.id);
    },
  }));

  const allStaticItems = [...quickActions, ...toolItems, ...principleItems, ...questionItems];

  let visibleItems = [];
  let activeIndex = 0;

  const updateActiveHighlight = () => {
    const buttons = resultsEl.querySelectorAll('.cmd-item');
    buttons.forEach((btn, idx) => {
      const isActive = idx === activeIndex;
      btn.classList.toggle('is-active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      if (isActive) {
        input.setAttribute('aria-activedescendant', btn.id);
        btn.scrollIntoView({ block: 'nearest' });
      }
    });
    if (!buttons.length) {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const renderResults = () => {
    const rawQuery = input.value.trim();
    const query = rawQuery.toLowerCase();

    let matches = query
      ? allStaticItems.filter((item) => {
          const hay = `${item.title} ${item.meta} ${item.tag} ${item.keywords}`.toLowerCase();
          return hay.includes(query);
        })
      : allStaticItems;

    const captureItem = rawQuery
      ? {
          group: '一句话速记',
          title: `一句话速记为判断：“${rawQuery}”`,
          meta: '立即写入判断日志，自动设定 +60 天回测提醒',
          tag: '+60天',
          run() {
            onQuickCapture?.('judgment', rawQuery);
          },
        }
      : null;

    if (captureItem) {
      matches = matches.length ? [...matches, captureItem] : [captureItem];
    }

    visibleItems = matches;
    if (activeIndex >= visibleItems.length) {
      activeIndex = 0;
    }

    if (!visibleItems.length) {
      resultsEl.innerHTML = '<p class="cmd-empty">没有找到匹配的命令、原则或问题。</p>';
      input.removeAttribute('aria-activedescendant');
      return;
    }

    const grouped = new Map();
    visibleItems.forEach((item, idx) => {
      if (!grouped.has(item.group)) {
        grouped.set(item.group, []);
      }
      grouped.get(item.group).push({ item, idx });
    });

    const htmlParts = [];
    for (const [groupName, entries] of grouped.entries()) {
      htmlParts.push(`<div class="cmd-group-label" role="presentation">${escapeHTML(groupName)}</div>`);
      for (const { item, idx } of entries) {
        const isActive = idx === activeIndex;
        htmlParts.push(`
          <button
            type="button"
            id="cmd-opt-${idx}"
            class="cmd-item${isActive ? ' is-active' : ''}"
            role="option"
            aria-selected="${isActive ? 'true' : 'false'}"
            data-cmd-index="${idx}"
          >
            <span class="cmd-item-main">
              <span class="cmd-item-title">${escapeHTML(item.title)}</span>
              <span class="cmd-item-meta">${escapeHTML(item.meta)}</span>
            </span>
            <span class="cmd-item-tag">${escapeHTML(item.tag)}</span>
          </button>
        `);
      }
    }

    resultsEl.innerHTML = htmlParts.join('');
    updateActiveHighlight();
  };

  let suppressEnterKeyup = false;
  let suppressEnterTimer = 0;

  const armSuppressEnterKeyup = () => {
    suppressEnterKeyup = true;
    if (suppressEnterTimer) {
      window.clearTimeout(suppressEnterTimer);
    }
    suppressEnterTimer = window.setTimeout(() => {
      suppressEnterKeyup = false;
      suppressEnterTimer = 0;
    }, 450);
  };

  const executeItem = (idx) => {
    const item = visibleItems[idx];
    if (!item) return;
    input.blur();
    if (dialog.open) {
      dialog.close();
    }
    item.run?.();
  };

  const resetAndRender = () => {
    input.value = '';
    activeIndex = 0;
    renderResults();
  };

  openCmdPaletteFn = () => {
    resetAndRender();
    openModalDialog('cmd-dialog');
    window.requestAnimationFrame(() => input.focus());
  };

  document.getElementById('open-cmd-btn')?.addEventListener('click', () => {
    resetAndRender();
  });

  dialog.addEventListener('close', () => {
    resetAndRender();
  });

  input.addEventListener('input', () => {
    activeIndex = 0;
    renderResults();
  });

  input.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (!visibleItems.length) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      activeIndex = (activeIndex + 1) % visibleItems.length;
      updateActiveHighlight();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      activeIndex = (activeIndex - 1 + visibleItems.length) % visibleItems.length;
      updateActiveHighlight();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      armSuppressEnterKeyup();
      executeItem(activeIndex);
    }
  });

  resultsEl.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key !== 'Enter') return;
    const btn = event.target.closest('[data-cmd-index]');
    if (!btn) return;
    const idx = Number(btn.dataset.cmdIndex);
    if (Number.isInteger(idx)) {
      event.preventDefault();
      event.stopPropagation();
      armSuppressEnterKeyup();
      executeItem(idx);
    }
  });

  resultsEl.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-cmd-index]');
    if (!btn) return;
    const idx = Number(btn.dataset.cmdIndex);
    if (Number.isInteger(idx)) {
      executeItem(idx);
    }
  });

  document.addEventListener(
    'keyup',
    (event) => {
      if (suppressEnterKeyup && event.key === 'Enter') {
        suppressEnterKeyup = false;
        if (suppressEnterTimer) {
          window.clearTimeout(suppressEnterTimer);
          suppressEnterTimer = 0;
        }
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true,
  );

  document.addEventListener('keydown', (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (dialog.open) {
        dialog.close();
      } else {
        openCmdPaletteFn?.();
      }
    }
  });

  renderResults();
}

function initDialogs({
  onDraftToJudgment,
  onDraftToSolitude,
  onQuickCapture,
  onNavigateToTool,
  onNavigateToGuide,
  onJumpToPrinciple,
  onJumpToQuestion,
} = {}) {
  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('button[command="show-modal"][commandfor]');
      if (!trigger) return;
      const targetId = trigger.getAttribute('commandfor');
      if (targetId) openModalDialog(targetId);
    });
  }

  if (!('closedBy' in HTMLDialogElement.prototype)) {
    const isOutside = (event, dialog) => {
      const rect = dialog.getBoundingClientRect();
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      );
    };

    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (event) => {
        pressedOutside = isOutside(event, dialog);
      });
      dialog.addEventListener('pointerup', (event) => {
        if (pressedOutside && isOutside(event, dialog) && dialog.open) {
          dialog.close();
        }
        pressedOutside = false;
      });
    }
  }

  const backupDialog = document.getElementById('backup-dialog');
  const resetConfirmBox = document.getElementById('reset-confirm-box');
  const resetDataBtn = document.getElementById('reset-data-btn');
  const resetConfirmYes = document.getElementById('reset-confirm-yes');
  const resetConfirmCancel = document.getElementById('reset-confirm-cancel');

  const hideResetConfirm = () => {
    if (!resetConfirmBox) return;
    resetConfirmBox.classList.remove('is-visible');
    resetConfirmBox.setAttribute('aria-hidden', 'true');
  };

  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
      if (dialog === backupDialog) {
        hideResetConfirm();
      }
    });
  }

  document.addEventListener('click', (event) => {
    if (event.target.closest('button[commandfor="backup-dialog"]')) {
      openBackupHydrateFn?.();
    }
  });

  initShieldChecklist();

  const shieldDialog = document.getElementById('shield-dialog');
  const toJudgmentBtn = document.getElementById('shield-to-judgment-btn');
  const toSolitudeBtn = document.getElementById('shield-to-solitude-btn');

  toJudgmentBtn?.addEventListener('click', () => {
    const text = buildShieldDraftText();
    shieldDialog?.close();
    resetShieldInputs();
    onDraftToJudgment?.(text);
    showToast('已转入《判断日志》，可继续补充理由并设定回测日期');
  });

  toSolitudeBtn?.addEventListener('click', () => {
    const text = buildShieldDraftText();
    shieldDialog?.close();
    resetShieldInputs();
    onDraftToSolitude?.(text);
    showToast('已转入《周日白纸复盘》，拆开事实与情绪再行动');
  });

  const exportJsonBtn = document.getElementById('export-json-btn');
  const exportMdBtn = document.getElementById('export-md-btn');
  const importJsonBtn = document.getElementById('import-json-btn');
  const importJsonInput = document.getElementById('import-json-input');

  exportJsonBtn?.addEventListener('click', () => {
    const { dayKey } = getPeriodKeys();
    const content = exportStateJSON();
    downloadTextFile(
      `cognitive-os-backup-${dayKey}.json`,
      content,
      'application/json;charset=utf-8',
    );
    showToast(`已导出 JSON 备份：cognitive-os-backup-${dayKey}.json`);
  });

  exportMdBtn?.addEventListener('click', exportMarkdownAction);

  importJsonBtn?.addEventListener('click', () => {
    importJsonInput?.click();
  });

  importJsonInput?.addEventListener('change', async () => {
    const file = importJsonInput.files?.[0];
    importJsonInput.value = '';
    if (!file) return;

    try {
      const raw = await file.text();
      const result = importStateJSON(raw);
      showToast(result.message);
      if (result.ok) {
        window.dispatchEvent(new CustomEvent('cognitive-os:reload'));
        backupDialog?.close();
      }
    } catch {
      showToast('读取备份文件失败，请重试。');
    }
  });

  resetDataBtn?.addEventListener('click', () => {
    if (!resetConfirmBox) return;
    resetConfirmBox.classList.add('is-visible');
    resetConfirmBox.setAttribute('aria-hidden', 'false');
    resetConfirmCancel?.focus();
  });

  resetConfirmCancel?.addEventListener('click', () => {
    hideResetConfirm();
    resetDataBtn?.focus();
  });

  resetConfirmYes?.addEventListener('click', () => {
    resetState();
    hideResetConfirm();
    backupDialog?.close();
    window.dispatchEvent(new CustomEvent('cognitive-os:reload'));
    showToast('已清空所有本地练习记录');
  });

  initGistSyncUI();
  initPWAInstallPrompt();
  initCommandPalette({
    onQuickCapture,
    onNavigateToTool,
    onNavigateToGuide,
    onJumpToPrinciple,
    onJumpToQuestion,
  });
}

export function initUI({
  onDraftToJudgment,
  onDraftToSolitude,
  onQuickCapture,
  onNavigateToTool,
  onNavigateToGuide,
  onJumpToPrinciple,
  onJumpToQuestion,
} = {}) {
  if (uiBound) return;
  uiBound = true;

  initThemeToggle();
  initScrollProgressFallback();
  initTabsGroup('roadmap-tabs');
  initTabsGroup('toolkit-tabs');
  initScrollFadeFallback();
  initViewSwitcher();
  initQuickCapture({ onQuickCapture });
  initResponsiveNavbar();
  initDialogs({
    onDraftToJudgment,
    onDraftToSolitude,
    onQuickCapture,
    onNavigateToTool,
    onNavigateToGuide,
    onJumpToPrinciple,
    onJumpToQuestion,
  });
}
