import { SHIELD_QUESTIONS } from './data.js';
import {
  escapeHTML,
  exportNotebookMarkdown,
  exportStateJSON,
  getPeriodKeys,
  importStateJSON,
  loadState,
  resetState,
} from './storage.js';

const COLOR_SCHEME_KEY = 'color-scheme';
const MAX_TOASTS = 3;
const TOAST_DURATION_MS = 3200;

let uiBound = false;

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

  if (toggleBtn) {
    toggleBtn.addEventListener('click', () => {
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
    });
  }

  window.addEventListener('storage', (event) => {
    if (event.key === COLOR_SCHEME_KEY || event.key === null) {
      applyStoredSchemeToMeta(meta);
    }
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
  const syncTopClear = () => {
    if (window.scrollY < 160) {
      setActive(null);
      return true;
    }
    return false;
  };

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          visibleRatios.set(entry.target, entry.intersectionRatio);
        } else {
          visibleRatios.delete(entry.target);
        }
      }
      if (syncTopClear()) return;
      let bestSection = null;
      let bestRatio = 0;
      for (const [section, ratio] of visibleRatios.entries()) {
        if (ratio > bestRatio) {
          bestRatio = ratio;
          bestSection = section;
        }
      }
      if (bestSection) {
        setActive(sectionMap.get(bestSection));
      }
    },
    { rootMargin: '-18% 0px -62% 0px', threshold: [0, 0.25, 0.5, 0.75] },
  );

  for (const section of sectionMap.keys()) {
    observer.observe(section);
  }

  window.addEventListener('scroll', syncTopClear, { passive: true });
  window.addEventListener('hashchange', () => {
    if (!window.location.hash || window.location.hash === '#top') {
      setActive(null);
    }
  });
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
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      bar.style.transform = 'scaleX(0)';
      return;
    }
    const scrollable = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
    bar.style.transform = `scaleX(${ratio})`;
  };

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

function initDialogs({ onDraftToJudgment, onDraftToSolitude } = {}) {
  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('button[command="show-modal"][commandfor]');
      if (!trigger) return;
      const targetId = trigger.getAttribute('commandfor');
      const dialog = targetId ? document.getElementById(targetId) : null;
      if (dialog && typeof dialog.showModal === 'function' && !dialog.open) {
        dialog.showModal();
      }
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

  exportMdBtn?.addEventListener('click', () => {
    const { dayKey } = getPeriodKeys();
    const content = exportNotebookMarkdown(loadState());
    downloadTextFile(
      `cognitive-os-notes-${dayKey}.md`,
      content,
      'text/markdown;charset=utf-8',
    );
    showToast(`已导出 Markdown 笔记：cognitive-os-notes-${dayKey}.md`);
  });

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
}

export function initUI({ onDraftToJudgment, onDraftToSolitude } = {}) {
  if (uiBound) return;
  uiBound = true;

  initThemeToggle();
  initResponsiveNavbar();
  initScrollProgressFallback();
  initTabsGroup('roadmap-tabs');
  initTabsGroup('toolkit-tabs');
  initScrollFadeFallback();
  initDialogs({ onDraftToJudgment, onDraftToSolitude });
}
