const path = require('path');
const { pathToFileURL } = require('url');
const {
  app,
  BrowserWindow,
  WebContentsView,
  session,
  Menu,
  ipcMain,
} = require('electron');

const {
  loadRules,
  isAllowedWebProtocol,
  getUrlProtocol,
  matchesBlockedAuth,
  rewriteSafeSearch,
  rewriteGoogleAiModeQuery,
} = require('./rules-loader');
const { updateRulesCache } = require('./rules-updater');
const { AIBehaviorInjector } = require('./ai-behavior-injector');
const {
  getVideoRedirectOrBlock,
  applyVideoRequestHeaders,
  applyVideoSafeToWebContents,
} = require('./video-safe');
const { loadLocale } = require('./i18n');

const TAB_BAR_HEIGHT = 36;
const NAV_BAR_HEIGHT = 56;
const TOP_CHROME_HEIGHT = TAB_BAR_HEIGHT + NAV_BAR_HEIGHT;
const MAX_TABS = 12;

const HOME_URL = pathToFileURL(path.join(__dirname, 'ui', 'home.html')).toString();
const BLOCKED_BASE_URL = pathToFileURL(
  path.join(__dirname, 'ui', 'blocked.html')
).toString();

// Force Cloudflare for Families (DoH) pour bloquer les contenus adultes des le niveau DNS
const FAMILY_DOH_SERVER = 'https://family.cloudflare-dns.com/dns-query';

let rules = loadRules();
let locale = loadLocale('en');
const aiInjector = new AIBehaviorInjector(rules.aiSites, locale);

let mainWindow = null;
let guestSession = null;
let nextTabId = 1;
let activeTabId = null;
let boundsTimers = [];
const tabs = [];

function buildHomeUrl() {
  const url = new URL(HOME_URL);
  url.searchParams.set('lang', locale.code);
  return url.toString();
}

function buildBlockedUrl(reason, domain) {
  const url = new URL(BLOCKED_BASE_URL);
  url.searchParams.set('reason', reason || 'auth');
  url.searchParams.set('lang', locale.code);
  if (domain) url.searchParams.set('domain', domain);
  return url.toString();
}

function isInternalUrl(rawUrl) {
  return rawUrl.startsWith(HOME_URL) || rawUrl.startsWith(BLOCKED_BASE_URL);
}

function normalizeUserInput(input) {
  const trimmed = (input || '').trim();
  if (!trimmed) return buildHomeUrl();

  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }

  if (!/\s/.test(trimmed) && trimmed.includes('.')) {
    return 'https://' + trimmed;
  }

  const searchBase = locale.defaultSearchUrl || rules.safeSearch.defaultSearchUrl;
  return searchBase + encodeURIComponent(trimmed);
}

function getTabById(tabId) {
  return tabs.find((t) => t.id === tabId) || null;
}

function getActiveTab() {
  return getTabById(activeTabId);
}

function getTabByWebContentsId(wcId) {
  return (
    tabs.find((t) => !t.view.webContents.isDestroyed() && t.view.webContents.id === wcId) ||
    null
  );
}

function lockDownShortcuts(webContents) {
  webContents.on('before-input-event', (event, input) => {
    const key = (input.key || '').toLowerCase();
    const ctrlOrMeta = input.control || input.meta;

    // Raccourcis d'onglets autorises
    if (input.type === 'keyDown' && ctrlOrMeta && !input.shift && key === 't') {
      event.preventDefault();
      createTab(buildHomeUrl());
      return;
    }
    if (input.type === 'keyDown' && ctrlOrMeta && !input.shift && key === 'w') {
      event.preventDefault();
      if (activeTabId !== null) closeTab(activeTabId);
      return;
    }

    // Bloque les raccourcis DevTools, vue source et ouverture de fenetres privees
    const isDevTools =
      key === 'f12' || (ctrlOrMeta && input.shift && ['i', 'j', 'c'].includes(key));
    const isViewSource = ctrlOrMeta && key === 'u';
    const isNewPrivate = ctrlOrMeta && input.shift && key === 'n';

    if (isDevTools || isViewSource || isNewPrivate) {
      event.preventDefault();
    }
  });
}

function updateBoundsForTab(tab) {
  if (!mainWindow || mainWindow.isDestroyed() || !tab || tab.view.webContents.isDestroyed()) return;
  const { width, height } = mainWindow.getContentBounds();
  tab.view.setBounds({
    x: 0,
    y: TOP_CHROME_HEIGHT,
    width: Math.max(0, width),
    height: Math.max(0, height - TOP_CHROME_HEIGHT),
  });
}

function updateAllTabBounds() {
  for (const tab of tabs) {
    updateBoundsForTab(tab);
  }
}

// Sur Linux (X11/Wayland), getContentBounds() peut retourner l'ancienne taille
// juste au moment de maximize / enter-full-screen : on recalcule en differe aussi.
function scheduleUpdateAllTabBounds() {
  for (const timer of boundsTimers) clearTimeout(timer);
  boundsTimers = [];
  updateAllTabBounds();
  boundsTimers.push(setTimeout(updateAllTabBounds, 60));
  boundsTimers.push(setTimeout(updateAllTabBounds, 200));
  boundsTimers.push(setTimeout(updateAllTabBounds, 400));
}

function getTabDisplayTitle(tab) {
  const wc = tab.view.webContents;
  if (wc.isDestroyed()) return locale.tabs.newTab;
  const currentUrl = wc.getURL();
  if (!currentUrl || currentUrl.startsWith(HOME_URL)) return locale.tabs.home;
  if (currentUrl.startsWith(BLOCKED_BASE_URL)) return locale.tabs.blocked;
  const title = (wc.getTitle() || '').trim();
  if (title) return title;
  try {
    return new URL(currentUrl).hostname;
  } catch {
    return locale.tabs.newTab;
  }
}

function sendTabsState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('tabs-state', {
    activeTabId,
    tabs: tabs.map((tab) => {
      const wc = tab.view.webContents;
      const currentUrl = wc.isDestroyed() ? '' : wc.getURL();
      return {
        id: tab.id,
        title: getTabDisplayTitle(tab),
        active: tab.id === activeTabId,
        loading: wc.isDestroyed() ? false : wc.isLoading(),
        isBlocked: currentUrl.startsWith(BLOCKED_BASE_URL),
      };
    }),
  });
}

function sendNavState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const tab = getActiveTab();
  if (!tab || tab.view.webContents.isDestroyed()) return;

  const wc = tab.view.webContents;
  const currentUrl = wc.getURL();
  const displayUrl = isInternalUrl(currentUrl) ? '' : currentUrl;
  const aiStatus = aiInjector.getUiStatus(currentUrl);

  mainWindow.webContents.send('nav-state', {
    url: displayUrl,
    isHome: currentUrl.startsWith(HOME_URL),
    isBlocked: currentUrl.startsWith(BLOCKED_BASE_URL),
    canGoBack: wc.navigationHistory.canGoBack(),
    canGoForward: wc.navigationHistory.canGoForward(),
    loading: wc.isLoading(),
    ...aiStatus,
  });
}

function navigateTab(tab, targetUrl) {
  if (!tab || tab.view.webContents.isDestroyed()) return;

  if (!isInternalUrl(targetUrl) && !isAllowedWebProtocol(targetUrl)) {
    console.log(
      `[KidSafe Block] External protocol blocked: ${getUrlProtocol(targetUrl)}`
    );
    return;
  }

  const authMatch = matchesBlockedAuth(targetUrl, rules.blockedAuth);
  if (authMatch) {
    tab.view.webContents.loadURL(buildBlockedUrl('auth', authMatch.domain));
    return;
  }

  const videoRule = getVideoRedirectOrBlock(targetUrl, rules.videoSafe);
  if (videoRule) {
    if (videoRule.action === 'block') {
      tab.view.webContents.loadURL(
        buildBlockedUrl(videoRule.reason, videoRule.domain)
      );
      return;
    }
    if (videoRule.action === 'redirect') {
      tab.view.webContents.loadURL(videoRule.url);
      return;
    }
  }

  const googleAiUrl = rewriteGoogleAiModeQuery(
    targetUrl,
    rules.aiSites,
    locale.ai.shortContext
  );
  if (googleAiUrl) {
    console.log('[KidSafe AI] Contexte -16 ans ajoute a Google Mode IA (navigation)');
    tab.view.webContents.loadURL(googleAiUrl);
    return;
  }

  const rewritten = rewriteSafeSearch(targetUrl, rules.safeSearch);
  tab.view.webContents.loadURL(rewritten || targetUrl);
}

function selectTab(tabId) {
  const target = getTabById(tabId);
  if (!target) return;

  activeTabId = target.id;
  for (const tab of tabs) {
    const isActive = tab.id === activeTabId;
    tab.view.setVisible(isActive);
    if (isActive) {
      updateBoundsForTab(tab);
    }
  }
  sendTabsState();
  sendNavState();
}

function createTab(initialUrl = HOME_URL, switchTo = true) {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  if (tabs.length >= MAX_TABS) {
    if (initialUrl && initialUrl !== HOME_URL) {
      navigateTab(getActiveTab(), initialUrl);
    }
    return getActiveTab();
  }

  const view = new WebContentsView({
    webPreferences: {
      session: guestSession,
      preload: path.join(__dirname, 'preload-guest.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false,
      safeDialogs: true,
    },
  });

  const tab = {
    id: nextTabId++,
    view,
  };

  tabs.push(tab);
  mainWindow.contentView.addChildView(view);
  updateBoundsForTab(tab);
  view.setVisible(false);

  const wc = view.webContents;
  lockDownShortcuts(wc);

  // Empeche les popups OAuth et les protocoles externes (discord:, steam:, mailto:, etc.)
  wc.setWindowOpenHandler(({ url }) => {
    if (url && isAllowedWebProtocol(url)) {
      const authMatch = matchesBlockedAuth(url, rules.blockedAuth);
      if (authMatch) {
        wc.loadURL(buildBlockedUrl('auth', authMatch.domain));
      } else {
        createTab(url, true);
      }
    } else if (url) {
      console.log(
        `[KidSafe Block] External popup protocol blocked: ${getUrlProtocol(url)}`
      );
    }
    return { action: 'deny' };
  });

  // Bloque toute tentative de navigation vers un protocole externe
  wc.on('will-navigate', (event, url) => {
    if (!isInternalUrl(url) && !isAllowedWebProtocol(url)) {
      event.preventDefault();
      console.log(
        `[KidSafe Block] External navigation blocked: ${getUrlProtocol(url)}`
      );
    }
  });

  const refreshIfActive = () => {
    sendTabsState();
    if (tab.id === activeTabId) sendNavState();
  };

  wc.on('did-start-loading', refreshIfActive);
  wc.on('did-stop-loading', refreshIfActive);
  wc.on('page-title-updated', refreshIfActive);
  wc.on('did-navigate', (_event, url) => {
    refreshIfActive();
    aiInjector.applyToWebContents(wc, url);
    applyVideoSafeToWebContents(wc, url, rules.videoSafe, locale.video);
  });
  wc.on('did-navigate-in-page', (_event, url) => {
    refreshIfActive();
    aiInjector.applyToWebContents(wc, url);
    applyVideoSafeToWebContents(wc, url, rules.videoSafe, locale.video);
  });
  wc.on('dom-ready', () => {
    const currentUrl = wc.getURL();
    aiInjector.applyToWebContents(wc, currentUrl);
    applyVideoSafeToWebContents(wc, currentUrl, rules.videoSafe, locale.video);
  });

  wc.on('context-menu', (event) => {
    event.preventDefault();
  });

  // Remonte les logs techniques du bouclier IA dans le terminal (sans exposer d'IPC a la page)
  wc.on('console-message', (_event, _level, message) => {
    if (typeof message === 'string' && message.startsWith('[KidSafe AI]')) {
      console.log(message);
    }
  });

  navigateTab(tab, initialUrl || buildHomeUrl());

  if (switchTo || activeTabId === null) {
    selectTab(tab.id);
  } else {
    sendTabsState();
  }

  return tab;
}

function closeTab(tabId) {
  const index = tabs.findIndex((t) => t.id === tabId);
  if (index === -1) return;

  // Garde toujours au moins un onglet ouvert
  if (tabs.length === 1) {
    tabs[0].view.webContents.loadURL(buildHomeUrl());
    sendTabsState();
    sendNavState();
    return;
  }

  const [removed] = tabs.splice(index, 1);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.contentView.removeChildView(removed.view);
  }
  if (!removed.view.webContents.isDestroyed()) {
    removed.view.webContents.close();
  }

  if (activeTabId === tabId) {
    const nextTab = tabs[Math.min(index, tabs.length - 1)];
    selectTab(nextTab.id);
  } else {
    sendTabsState();
  }
}

function configureGuestSession() {
  // Partition sans prefixe "persist:" => session 100% ephemere en memoire
  guestSession = session.fromPartition('kid-safe-ephemeral');

  // Retire le token "Electron/x.y.z" du User-Agent pour eviter les blocages de compatibilite (ex: ChatGPT)
  const cleanUserAgent = app.userAgentFallback
    .replace(/\s*Electron\/[^\s]+/i, '')
    .replace(/\s*kid-safe-browser\/[^\s]+/i, '');
  guestSession.setUserAgent(cleanUserAgent);

  // Refuse toutes les permissions sensibles (camera, micro, geoloc, notifications...)
  guestSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(false);
  });

  // Bloque les telechargements par defaut
  guestSession.on('will-download', (_event, item) => {
    item.cancel();
  });

  // Filtrage reseau : protocoles externes + blocage login/signup/OAuth + SafeSearch force
  guestSession.webRequest.onBeforeRequest((details, callback) => {
    const { url, resourceType, webContentsId } = details;

    if (
      isInternalUrl(url) ||
      url.startsWith('data:') ||
      url.startsWith('blob:') ||
      url.startsWith('about:')
    ) {
      callback({});
      return;
    }

    if (!isAllowedWebProtocol(url)) {
      console.log(
        `[KidSafe Block] Request protocol blocked: ${getUrlProtocol(url)}`
      );
      callback({ cancel: true });
      return;
    }

    const authMatch = matchesBlockedAuth(url, rules.blockedAuth);
    if (authMatch) {
      const isSsoDomainRule = authMatch.rule !== 'auth-path';
      if (resourceType === 'mainFrame') {
        console.log(`[KidSafe Block] mainFrame ${authMatch.rule}: ${url}`);
        const targetTab = getTabByWebContentsId(webContentsId) || getActiveTab();
        setImmediate(() => {
          if (targetTab && !targetTab.view.webContents.isDestroyed()) {
            targetTab.view.webContents.loadURL(
              buildBlockedUrl('auth', authMatch.domain)
            );
          }
        });
        callback({ cancel: true });
        return;
      }

      if (isSsoDomainRule && resourceType === 'subFrame') {
        console.log(`[KidSafe Block] subFrame SSO ${authMatch.rule}: ${url}`);
        callback({ cancel: true });
        return;
      }
    }

    if (resourceType === 'mainFrame') {
      const videoRule = getVideoRedirectOrBlock(url, rules.videoSafe);
      if (videoRule) {
        if (videoRule.action === 'block') {
          console.log(`[KidSafe Block] mainFrame video-category: ${url}`);
          const targetTab = getTabByWebContentsId(webContentsId) || getActiveTab();
          setImmediate(() => {
            if (targetTab && !targetTab.view.webContents.isDestroyed()) {
              targetTab.view.webContents.loadURL(
                buildBlockedUrl(videoRule.reason, videoRule.domain)
              );
            }
          });
          callback({ cancel: true });
          return;
        }
        if (videoRule.action === 'redirect' && videoRule.url !== url) {
          callback({ redirectURL: videoRule.url });
          return;
        }
      }

      const googleAiUrl = rewriteGoogleAiModeQuery(
        url,
        rules.aiSites,
        locale.ai.shortContext
      );
      if (googleAiUrl && googleAiUrl !== url) {
        console.log('[KidSafe AI] Contexte -16 ans ajoute a Google Mode IA (requete initiale)');
        callback({ redirectURL: googleAiUrl });
        return;
      }

      const safeUrl = rewriteSafeSearch(url, rules.safeSearch);
      if (safeUrl && safeUrl !== url) {
        callback({ redirectURL: safeUrl });
        return;
      }
    }

    callback({});
  });

  // Force YouTube en mode restreint strict + Dailymotion filtre famille via en-tetes HTTP
  guestSession.webRequest.onBeforeSendHeaders((details, callback) => {
    const requestHeaders = applyVideoRequestHeaders(
      details.url,
      details.requestHeaders,
      rules.videoSafe
    );
    callback({ requestHeaders });
  });
}

function createWindow() {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 720,
    minHeight: 500,
    title: 'KidzWeb',
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload-ui.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: false,
    },
  });

  lockDownShortcuts(mainWindow.webContents);
  mainWindow.on('resize', scheduleUpdateAllTabBounds);
  mainWindow.on('maximize', scheduleUpdateAllTabBounds);
  mainWindow.on('unmaximize', scheduleUpdateAllTabBounds);
  mainWindow.on('enter-full-screen', scheduleUpdateAllTabBounds);
  mainWindow.on('leave-full-screen', scheduleUpdateAllTabBounds);
  mainWindow.on('show', scheduleUpdateAllTabBounds);

  mainWindow.loadFile(path.join(__dirname, 'ui', 'index.html'));
  mainWindow.webContents.once('did-finish-load', () => {
    createTab(buildHomeUrl(), true);
  });
}

// IPC minimal pour les onglets et la barre de navigation
ipcMain.handle('ui:get-i18n', () => locale);
ipcMain.on('ui:navigate', (_event, input) => {
  const tab = getActiveTab();
  if (tab) navigateTab(tab, normalizeUserInput(input));
});
ipcMain.on('ui:go-back', () => {
  const tab = getActiveTab();
  if (tab && tab.view.webContents.navigationHistory.canGoBack()) {
    tab.view.webContents.navigationHistory.goBack();
  }
});
ipcMain.on('ui:go-forward', () => {
  const tab = getActiveTab();
  if (tab && tab.view.webContents.navigationHistory.canGoForward()) {
    tab.view.webContents.navigationHistory.goForward();
  }
});
ipcMain.on('ui:reload', () => {
  const tab = getActiveTab();
  if (tab) tab.view.webContents.reload();
});
ipcMain.on('ui:go-home', () => {
  const tab = getActiveTab();
  if (tab) tab.view.webContents.loadURL(buildHomeUrl());
});
ipcMain.on('ui:new-tab', (_event, url) => {
  createTab(url || buildHomeUrl(), true);
});
ipcMain.on('ui:select-tab', (_event, tabId) => {
  selectTab(Number(tabId));
});
ipcMain.on('ui:close-tab', (_event, tabId) => {
  closeTab(Number(tabId));
});

function setupAutoUpdater() {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('update-available', (info) => {
      console.log(`[KidzWeb Update] Version ${info.version} disponible.`);
    });
    autoUpdater.on('update-downloaded', (info) => {
      console.log(
        `[KidzWeb Update] Version ${info.version} prete (installee a la fermeture).`
      );
    });
    autoUpdater.on('error', (err) => {
      console.log(
        `[KidzWeb Update] Verification ignoree: ${
          err && err.message ? err.message : 'hors-ligne'
        }`
      );
    });
    autoUpdater.checkForUpdates().catch(() => {});
  } catch (err) {
    console.log(
      `[KidzWeb Update] Module indisponible: ${
        err && err.message ? err.message : 'erreur'
      }`
    );
  }
}

function refreshRulesInBackground() {
  const cacheDir = path.join(app.getPath('userData'), 'rules-cache');
  // Charge immediatement le cache existant (avec fallback sur les regles integrees)
  rules = loadRules({ cacheDir });
  aiInjector.config = rules.aiSites;

  // Rafraichit en arriere-plan sans jamais bloquer le demarrage
  updateRulesCache(cacheDir)
    .then(({ updated }) => {
      if (updated.length > 0) {
        rules = loadRules({ cacheDir });
        aiInjector.config = rules.aiSites;
        console.log(`[KidzWeb Rules] Regles mises a jour: ${updated.join(', ')}`);
      }
    })
    .catch(() => {
      // Silencieux si hors-ligne
    });
}

app.whenReady().then(() => {
  // Detecte automatiquement la langue du systeme (FR / EN)
  locale = loadLocale(app.getLocale());
  aiInjector.setLocale(locale);
  console.log(`[KidzWeb] Langue active : ${locale.code} (${locale.name})`);

  refreshRulesInBackground();
  setupAutoUpdater();

  // Active le DNS filtrant famille en dur (DNS over HTTPS)
  app.configureHostResolver({
    secureDnsMode: 'secure',
    secureDnsServers: [FAMILY_DOH_SERVER],
  });

  configureGuestSession();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', async () => {
  if (guestSession) {
    try {
      await guestSession.clearStorageData();
      await guestSession.clearCache();
    } catch {
      // Nettoyage best-effort avant fermeture
    }
  }
});

app.on('window-all-closed', () => {
  app.quit();
});
