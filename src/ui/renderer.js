const tabsList = document.getElementById('tabs-list');
const btnNewTab = document.getElementById('btn-new-tab');
const btnBack = document.getElementById('btn-back');
const btnForward = document.getElementById('btn-forward');
const btnReload = document.getElementById('btn-reload');
const btnHome = document.getElementById('btn-home');
const addressForm = document.getElementById('address-form');
const addressInput = document.getElementById('address-input');
const shieldBadge = document.querySelector('.shield');
const aiPill = document.getElementById('ai-pill');

let i18n = {
  tabs: { loading: 'Loading...', closeTitle: 'Close tab (Ctrl+W)', newTabTitle: 'New tab (Ctrl+T)' },
  toolbar: {
    backTitle: 'Back',
    forwardTitle: 'Forward',
    reloadTitle: 'Reload',
    homeTitle: 'Home',
    shield: 'Shield on',
    shieldTitle: 'Protected browsing',
    addressPlaceholder: 'Search something or type an address...',
  },
  ai: { pillPrefix: 'AI <16' },
};

function applyStaticLabels() {
  btnNewTab.title = i18n.tabs.newTabTitle;
  btnBack.title = i18n.toolbar.backTitle;
  btnForward.title = i18n.toolbar.forwardTitle;
  btnReload.title = i18n.toolbar.reloadTitle;
  btnHome.title = i18n.toolbar.homeTitle;
  addressInput.placeholder = i18n.toolbar.addressPlaceholder;
  if (shieldBadge) {
    shieldBadge.textContent = i18n.toolbar.shield;
    shieldBadge.title = i18n.toolbar.shieldTitle;
  }
}

window.kidBrowser.getI18n().then((loaded) => {
  if (loaded) {
    i18n = loaded;
    applyStaticLabels();
  }
});

btnNewTab.addEventListener('click', () => window.kidBrowser.newTab());
btnBack.addEventListener('click', () => window.kidBrowser.goBack());
btnForward.addEventListener('click', () => window.kidBrowser.goForward());
btnReload.addEventListener('click', () => window.kidBrowser.reload());
btnHome.addEventListener('click', () => window.kidBrowser.goHome());

addressForm.addEventListener('submit', (event) => {
  event.preventDefault();
  window.kidBrowser.navigate(addressInput.value);
  addressInput.blur();
});

window.kidBrowser.onTabsState((state) => {
  tabsList.textContent = '';
  for (const tab of state.tabs || []) {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.active ? ' active' : '') + (tab.isBlocked ? ' blocked' : '');
    el.title = tab.title;

    const titleSpan = document.createElement('span');
    titleSpan.className = 'tab-title';
    titleSpan.textContent = tab.loading ? i18n.tabs.loading : tab.title;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'tab-close';
    closeBtn.type = 'button';
    closeBtn.title = i18n.tabs.closeTitle;
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      window.kidBrowser.closeTab(tab.id);
    });

    el.addEventListener('click', () => {
      window.kidBrowser.selectTab(tab.id);
    });

    el.appendChild(titleSpan);
    el.appendChild(closeBtn);
    tabsList.appendChild(el);
  }
});

window.kidBrowser.onNavState((state) => {
  btnBack.disabled = !state.canGoBack;
  btnForward.disabled = !state.canGoForward;

  if (document.activeElement !== addressInput) {
    addressInput.value = state.url || '';
  }

  if (state.aiSiteName) {
    const suffix = state.aiReliabilityLabel
      ? ` • ${state.aiReliabilityLabel}`
      : '';
    aiPill.textContent = `${i18n.ai.pillPrefix} (${state.aiSiteName})${suffix}`;
    aiPill.title = state.aiReliabilityDetail || '';
    aiPill.dataset.reliability = state.aiReliability || 'unsupported';
    aiPill.classList.remove('hidden');
  } else {
    aiPill.classList.add('hidden');
  }
});
