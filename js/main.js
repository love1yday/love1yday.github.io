import { STORAGE_KEY, loadState } from './storage.js';
import { initSections, renderHeroStats } from './sections.js';
import { initUI, activateTab, showToast } from './ui.js';
import {
  initToolkit,
  prefillJudgmentDraft,
  prefillSolitudeDraft,
  renderToolkit,
} from './toolkit.js';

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
  const tabId = `tab-tool-${toolKey}`;
  activateTab('toolkit-tabs', tabId);
  scrollToSection('toolkit');
}

function openShieldDialog() {
  const dialog = document.getElementById('shield-dialog');
  if (!dialog) return;
  if (typeof dialog.showModal === 'function') {
    if (!dialog.open) {
      dialog.showModal();
    }
  } else {
    dialog.setAttribute('open', '');
  }
}

function bootstrap() {
  initUI({
    onDraftToJudgment(text) {
      navigateToTool('judgment');
      prefillJudgmentDraft(text);
    },
    onDraftToSolitude(text) {
      navigateToTool('solitude');
      prefillSolitudeDraft(text);
    },
  });

  initSections({
    onNavigateToTool: navigateToTool,
    onOpenShield: openShieldDialog,
  });

  initToolkit({
    activateToolTab(toolKey) {
      if (!toolKey) return;
      activateTab('toolkit-tabs', `tab-tool-${toolKey}`);
    },
  });

  window.addEventListener('cognitive-os:change', () => {
    renderHeroStats();
  });

  window.addEventListener('cognitive-os:reload', () => {
    renderHeroStats();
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
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
