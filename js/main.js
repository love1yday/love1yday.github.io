import { STORAGE_KEY, getPeriodKeys, loadState, updateState } from './storage.js';
import {
  filterPrinciplesByModule,
  initSections,
  renderWorkspaceTop,
} from './sections.js';
import { activateTab, initUI, setActiveView, showToast } from './ui.js';
import {
  initToolkit,
  openAndAnalyzeQuestion,
  openJudgmentReview,
  openQuestionById,
  prefillBeliefDraft,
  prefillFieldDraft,
  prefillJudgmentDraft,
  prefillSolitudeDraft,
  renderToolkit,
  resetToolkitUIState,
} from './toolkit.js';

function pad2(n) {
  return String(n).padStart(2, '0');
}

function addDaysKey(dateKey, days) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
  const base = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date();
  base.setDate(base.getDate() + days);
  return `${base.getFullYear()}-${pad2(base.getMonth() + 1)}-${pad2(base.getDate())}`;
}

function scrollToSection(id) {
  const target = document.getElementById(id);
  if (!target) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  target.scrollIntoView({
    behavior: reducedMotion ? 'auto' : 'smooth',
    block: 'start',
  });
}

function navigateToTool(toolKey) {
  if (!toolKey) return;
  setActiveView('workspace', { scroll: false });
  activateTab('toolkit-tabs', `tab-tool-${toolKey}`, { scroll: false });
  window.requestAnimationFrame(() => scrollToSection('toolkit'));
}

function navigateToGuide(sectionId) {
  setActiveView('guide', { scroll: false });
  const targetId = sectionId || 'guide-top';
  window.requestAnimationFrame(() => scrollToSection(targetId));
}

function openShieldDialog(prefillText = '') {
  const dialog = document.getElementById('shield-dialog');
  if (!dialog) return;
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) {
      dialog.showModal();
    }
  } else {
    dialog.setAttribute('open', '');
  }

  if (prefillText) {
    const input = document.getElementById('shield-event-input');
    if (input) {
      input.value = prefillText;
      window.requestAnimationFrame(() => input.focus({ preventScroll: true }));
    }
  }
}

function jumpToPrinciple(principleId) {
  const idNum = Number(principleId);
  if (!Number.isFinite(idNum)) return;

  setActiveView('guide', { scroll: false });

  const searchInput = document.getElementById('principle-search');
  if (searchInput && searchInput.value) {
    searchInput.value = '';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
  }

  filterPrinciplesByModule('all');

  window.requestAnimationFrame(() => {
    const detail = document.querySelector(`#principles-list details[data-id="${idNum}"]`);
    if (detail) {
      detail.open = true;
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      detail.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'center',
      });
      detail.querySelector('summary')?.focus({ preventScroll: true });
    } else {
      scrollToSection('principles');
    }
  });
}

function jumpToQuestion(qId) {
  if (!qId) return;
  setActiveView('workspace', { scroll: false });
  activateTab('toolkit-tabs', 'tab-tool-study', { scroll: false });
  window.requestAnimationFrame(() => {
    openQuestionById(qId);
  });
}

function handleAnalyzeTodayQuestion(qId) {
  if (!qId) return;
  setActiveView('workspace', { scroll: false });
  activateTab('toolkit-tabs', 'tab-tool-study', { scroll: false });
  window.requestAnimationFrame(() => {
    openAndAnalyzeQuestion(qId);
  });
}

function handleOpenJudgmentReview(id) {
  if (!id) return;
  setActiveView('workspace', { scroll: false });
  activateTab('toolkit-tabs', 'tab-tool-judgment', { scroll: false });
  window.requestAnimationFrame(() => {
    openJudgmentReview(id);
  });
}

function handleQuickCapture(mode, text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return;

  if (mode === 'judgment') {
    const today = getPeriodKeys().dayKey;
    const due = addDaysKey(today, 60);
    const title = trimmed.length > 36 ? trimmed.slice(0, 36) : trimmed;

    updateState((draft) => {
      draft.judgments.unshift({
        id: `judgment-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        title,
        category: '选择',
        thesis: trimmed,
        reasoning: '',
        predictedAt: today,
        reviewDueAt: due,
        status: 'pending',
        outcome: '',
        accuracy: '',
        biases: [],
        reviewNote: '',
        reviewedAt: '',
        isSample: false,
      });
    });

    window.dispatchEvent(new CustomEvent('cognitive-os:judgment-added'));
    showToast('已速记为判断（60 天后回测）');
    return;
  }

  if (mode === 'belief') {
    navigateToTool('belief');
    window.requestAnimationFrame(() => prefillBeliefDraft(trimmed));
    return;
  }

  if (mode === 'field') {
    navigateToTool('field');
    window.requestAnimationFrame(() => prefillFieldDraft(trimmed));
    return;
  }

  if (mode === 'shield') {
    openShieldDialog(trimmed);
  }
}

function registerServiceWorker() {
  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1')
  ) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }
}

function bootstrap() {
  initUI({
    onDraftToJudgment(text) {
      navigateToTool('judgment');
      window.requestAnimationFrame(() => prefillJudgmentDraft(text));
    },
    onDraftToSolitude(text) {
      navigateToTool('solitude');
      window.requestAnimationFrame(() => prefillSolitudeDraft(text));
    },
    onQuickCapture: handleQuickCapture,
    onNavigateToTool: navigateToTool,
    onNavigateToGuide: navigateToGuide,
    onJumpToPrinciple: jumpToPrinciple,
    onJumpToQuestion: jumpToQuestion,
  });

  initSections({
    onNavigateToTool: navigateToTool,
    onOpenShield: () => openShieldDialog(),
    onOpenJudgmentReview: handleOpenJudgmentReview,
    onSwitchView: (view) => setActiveView(view, { scroll: true }),
    onAnalyzeTodayQuestion: handleAnalyzeTodayQuestion,
  });

  initToolkit({
    activateToolTab(toolKey) {
      if (!toolKey) return;
      setActiveView('workspace', { scroll: false });
      activateTab('toolkit-tabs', `tab-tool-${toolKey}`, { scroll: false });
    },
    onQuestionToJudgment(payload) {
      navigateToTool('judgment');
      window.requestAnimationFrame(() => prefillJudgmentDraft(payload));
    },
  });

  window.addEventListener('cognitive-os:change', () => {
    renderWorkspaceTop();
  });

  window.addEventListener('cognitive-os:reload', () => {
    renderWorkspaceTop();
    resetToolkitUIState();
    renderToolkit();
  });

  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      const latest = loadState();
      window.dispatchEvent(new CustomEvent('cognitive-os:change', { detail: { state: latest } }));
      renderToolkit();
      if (event.key === STORAGE_KEY) {
        showToast('已同步其他标签页中的本地数据变更');
      }
    }
  });

  registerServiceWorker();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
