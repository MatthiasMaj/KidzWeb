const tabsList = document.getElementById('tabs-list');
const btnNewTab = document.getElementById('btn-new-tab');
const btnBack = document.getElementById('btn-back');
const btnForward = document.getElementById('btn-forward');
const btnReload = document.getElementById('btn-reload');
const btnHome = document.getElementById('btn-home');
const addressForm = document.getElementById('address-form');
const addressInput = document.getElementById('address-input');
const aiPill = document.getElementById('ai-pill');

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
    titleSpan.textContent = tab.loading ? 'Chargement...' : tab.title;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'tab-close';
    closeBtn.type = 'button';
    closeBtn.title = 'Fermer l\'onglet (Ctrl+W)';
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
    aiPill.textContent = `IA -16 ans (${state.aiSiteName})${suffix}`;
    aiPill.title = state.aiReliabilityDetail || '';
    aiPill.dataset.reliability = state.aiReliability || 'unsupported';
    aiPill.classList.remove('hidden');
  } else {
    aiPill.classList.add('hidden');
  }
});
