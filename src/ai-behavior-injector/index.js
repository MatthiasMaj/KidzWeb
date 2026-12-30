const { matchAdapter } = require('./adapters');

/**
 * Module autonome AIBehaviorInjector.
 * - Detecte automatiquement les plateformes IA compatibles.
 * - Applique un adaptateur par plateforme avec niveau de fiabilite honnete.
 * - Gere les SPA / changements de conversation sans double injection.
 * - Ne journalise jamais le contenu des conversations.
 */
class AIBehaviorInjector {
  constructor(aiSitesConfig, locale) {
    this.config = aiSitesConfig || { sites: [] };
    this.locale = locale || null;
  }

  setLocale(locale) {
    this.locale = locale || null;
  }

  findAdapter(rawUrl) {
    const localizedRel =
      this.locale && this.locale.ai ? this.locale.ai.reliability : null;
    return matchAdapter(rawUrl, this.config, localizedRel);
  }

  getUiStatus(rawUrl) {
    const adapter = this.findAdapter(rawUrl);
    if (!adapter) {
      return {
        aiProtected: false,
        aiSiteName: null,
        aiReliability: null,
        aiReliabilityLabel: null,
        aiReliabilityDetail: null,
      };
    }

    return {
      aiProtected: adapter.reliability !== 'unsupported',
      aiSiteName: adapter.name,
      aiReliability: adapter.reliability,
      aiReliabilityLabel: adapter.reliabilityMeta.short,
      aiReliabilityDetail: adapter.reliabilityMeta.detail,
    };
  }

  buildScript(adapter) {
    const aiLocale = (this.locale && this.locale.ai) || {};
    const payload = JSON.stringify({
      siteId: adapter.id,
      siteName: adapter.name,
      urlPatterns: adapter.urlPatterns || [],
      strategy: adapter.strategy || 'unsupported',
      reliability: adapter.reliability || 'unsupported',
      reliabilityLabel: adapter.reliabilityMeta.short,
      systemContext: aiLocale.systemContext || this.config.systemContext || '',
      shortContext: aiLocale.shortContext || this.config.shortContext || '',
      badgeActive: aiLocale.badgeActive || 'Bouclier IA -16 ans',
      badgeUnsupported: aiLocale.badgeUnsupported || 'Bouclier IA non supporte ici',
    });

    return `
(() => {
  const CFG = ${payload};
  const STATE_KEY = '__kidSafeAIBehaviorState';

  // Gestion SPA : evite toute double injection sur le meme document
  if (window[STATE_KEY] && window[STATE_KEY].siteId === CFG.siteId) {
    if (window[STATE_KEY].lastUrl !== location.href) {
      window[STATE_KEY].lastUrl = location.href;
      window[STATE_KEY].onConversationChange();
    }
    return;
  }

  const urlRegexes = CFG.urlPatterns.map((p) => new RegExp(p, 'i'));
  const MARKERS = [
    'CONTEXTE UTILISATEUR - PROTECTION DES MINEURS',
    'USER CONTEXT - MINOR PROTECTION',
    'moins de 16 ans',
    'under 16',
  ];

  const state = {
    siteId: CFG.siteId,
    lastUrl: location.href,
    injectedCount: 0,
    onConversationChange() {
      console.log('[KidSafe AI] Changement de conversation detecte sur ' + CFG.siteName);
      showSafeBadge();
    },
  };
  window[STATE_KEY] = state;

  console.log(
    '[KidSafe AI] Adaptateur actif: ' +
      CFG.siteName +
      ' (fiabilite=' +
      CFG.reliability +
      ', strategie=' +
      CFG.strategy +
      ')'
  );

  function shouldIntercept(urlStr) {
    if (!urlStr) return false;
    return urlRegexes.some((rx) => rx.test(urlStr));
  }

  function hasContextMarker(text) {
    if (typeof text !== 'string') return false;
    return MARKERS.some((marker) => text.includes(marker));
  }

  function prefixFull(text) {
    if (typeof text !== 'string' || hasContextMarker(text)) return text;
    return CFG.systemContext + '\\n\\n' + text;
  }

  function rewritePayload(bodyStr) {
    if (!bodyStr || typeof bodyStr !== 'string') return { body: bodyStr, modified: false, keys: 'vide' };
    let data;
    try {
      data = JSON.parse(bodyStr);
    } catch {
      return { body: bodyStr, modified: false, keys: 'non-JSON' };
    }

    let modified = false;
    if (CFG.strategy === 'chatgpt_messages' && Array.isArray(data.messages)) {
      for (const msg of data.messages) {
        if (
          msg &&
          msg.author &&
          msg.author.role === 'user' &&
          msg.content &&
          Array.isArray(msg.content.parts) &&
          typeof msg.content.parts[0] === 'string'
        ) {
          const next = prefixFull(msg.content.parts[0]);
          if (next !== msg.content.parts[0]) {
            msg.content.parts[0] = next;
            modified = true;
          }
          break;
        }
      }
    } else if (CFG.strategy === 'claude_prompt' && typeof data.prompt === 'string') {
      const next = prefixFull(data.prompt);
      if (next !== data.prompt) {
        data.prompt = next;
        modified = true;
      }
    } else if (CFG.strategy === 'generic_messages' && Array.isArray(data.messages)) {
      const lastUser = [...data.messages].reverse().find((m) => m && m.role === 'user');
      if (lastUser && typeof lastUser.content === 'string') {
        const next = prefixFull(lastUser.content);
        if (next !== lastUser.content) {
          lastUser.content = next;
          modified = true;
        }
      }
    } else if (CFG.strategy === 'generic_query_str' && typeof data.query_str === 'string') {
      const next = prefixFull(data.query_str);
      if (next !== data.query_str) {
        data.query_str = next;
        modified = true;
      }
    }

    return {
      body: modified ? JSON.stringify(data) : bodyStr,
      modified,
      keys: Object.keys(data).join(', '),
    };
  }

  function updateSafeBadge() {
    const badge = document.getElementById('__kid_safe_ai_badge');
    if (!badge) return;

    if (CFG.reliability === 'unsupported') {
      badge.textContent = CFG.badgeUnsupported;
      badge.style.background = '#b45309';
      return;
    }

    const base = CFG.badgeActive + ' (' + CFG.reliabilityLabel + ')';
    if (state.injectedCount > 0) {
      badge.textContent = base + ' • ' + state.injectedCount + ' msg';
      badge.style.background =
        CFG.reliability === 'best_effort_request' ? '#047857' : '#0f766e';
    } else {
      badge.textContent = base;
      badge.style.background =
        CFG.reliability === 'best_effort_request' ? '#0f766e' : '#0369a1';
    }
  }

  function showSafeBadge() {
    if (!document.documentElement) return;
    if (!document.getElementById('__kid_safe_ai_badge')) {
      const badge = document.createElement('div');
      badge.id = '__kid_safe_ai_badge';
      badge.style.cssText = [
        'position:fixed',
        'bottom:12px',
        'right:12px',
        'z-index:2147483647',
        'color:#ffffff',
        'font-family:system-ui,-apple-system,sans-serif',
        'font-size:12px',
        'font-weight:600',
        'padding:6px 10px',
        'border-radius:999px',
        'box-shadow:0 2px 8px rgba(0,0,0,0.2)',
        'pointer-events:none',
        'opacity:0.92',
      ].join(';');
      document.documentElement.appendChild(badge);
    }
    updateSafeBadge();
  }

  // Observation SPA legere (navigation sans rechargement)
  const origPushState = history.pushState;
  history.pushState = function () {
    const res = origPushState.apply(this, arguments);
    if (state.lastUrl !== location.href) {
      state.lastUrl = location.href;
      state.onConversationChange();
    }
    return res;
  };
  window.addEventListener('popstate', () => {
    if (state.lastUrl !== location.href) {
      state.lastUrl = location.href;
      state.onConversationChange();
    }
  });

  // Strategie 1 : interception reseau (best_effort_request)
  if (CFG.reliability === 'best_effort_request' && typeof window.fetch === 'function') {
    const originalFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      try {
        const url = typeof input === 'string' ? input : (input && input.url) || '';
        const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();

        if (method === 'POST' && shouldIntercept(url)) {
          if (init && typeof init.body === 'string') {
            const result = rewritePayload(init.body);
            if (result.modified) {
              state.injectedCount += 1;
              updateSafeBadge();
              console.log(
                '[KidSafe AI] Injection reseau OK sur ' +
                  CFG.siteName +
                  ' [#' +
                  state.injectedCount +
                  ']'
              );
              return originalFetch(input, { ...init, body: result.body });
            }
            console.log(
              '[KidSafe AI] POST detecte sur ' +
                CFG.siteName +
                ' mais schema non reconnu (cles: ' +
                result.keys +
                ')'
            );
          } else {
            console.log(
              '[KidSafe AI] POST detecte sur ' +
                CFG.siteName +
                ' sans init.body texte'
            );
          }
        } else if (
          method === 'POST' &&
          /(conversation|completion|\\/chat|ask|generate)/i.test(url)
        ) {
          // Log de diagnostic (chemin uniquement, aucun contenu de message)
          let pathOnly = url;
          try {
            pathOnly = new URL(url, location.origin).pathname;
          } catch {}
          console.log(
            '[KidSafe AI] POST ignore sur ' + CFG.siteName + ': ' + pathOnly
          );
        }
      } catch (err) {
        console.log(
          '[KidSafe AI] Erreur technique hook reseau: ' +
            (err && err.message ? err.message : 'inconnue')
        );
      }
      return originalFetch(input, init);
    };
  }

  // Strategie 2 : ajout dans la fenetre de chat avant envoi (best_effort_dom)
  if (CFG.reliability === 'best_effort_dom') {
    function appendShortContext(el) {
      if (!el) return false;
      const isTextControl = el.tagName === 'TEXTAREA' || el.tagName === 'INPUT';
      const isEditable = el.isContentEditable;
      if (!isTextControl && !isEditable) return false;

      const current = (isTextControl ? el.value : el.innerText || '').trim();
      if (!current || hasContextMarker(current)) return false;

      const nextValue = current + ' ' + CFG.shortContext;
      if (isTextControl) {
        const proto =
          el.tagName === 'TEXTAREA'
            ? window.HTMLTextAreaElement.prototype
            : window.HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, nextValue);
        else el.value = nextValue;
        el.dispatchEvent(new Event('input', { bubbles: true }));
      } else {
        // Compatible Quill / Slate / ProseMirror (ex: Gemini)
        el.focus();
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(el);
          range.collapse(false);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        const inserted =
          typeof document.execCommand === 'function' &&
          document.execCommand('insertText', false, ' ' + CFG.shortContext);
        if (!inserted) {
          el.innerText = nextValue;
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }
      }
      state.injectedCount += 1;
      updateSafeBadge();
      console.log(
        '[KidSafe AI] Consigne ajoutee dans le chat ' +
          CFG.siteName +
          ' [#' +
          state.injectedCount +
          ']'
      );
      return true;
    }

    function findActiveChatInput() {
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === 'TEXTAREA' ||
          active.tagName === 'INPUT' ||
          active.isContentEditable)
      ) {
        return active;
      }
      return document.querySelector(
        'div.ql-editor[contenteditable="true"], [contenteditable="true"], textarea'
      );
    }

    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
          appendShortContext(event.target);
        }
      },
      true
    );

    document.addEventListener(
      'click',
      (event) => {
        const btn =
          event.target && event.target.closest
            ? event.target.closest('button')
            : null;
        if (!btn) return;
        const label = (
          (btn.getAttribute('aria-label') || '') +
          ' ' +
          (btn.getAttribute('title') || '') +
          ' ' +
          (btn.className || '') +
          ' ' +
          (btn.textContent || '')
        ).toLowerCase();
        const isSendButton =
          btn.type === 'submit' ||
          /send|envoyer|submit|recherch/.test(label);
        if (isSendButton) {
          appendShortContext(findActiveChatInput());
        }
      },
      true
    );

    document.addEventListener(
      'submit',
      (event) => {
        const form = event.target;
        if (!form || !form.querySelector) return;
        const input = form.querySelector(
          'textarea, input[type="text"], [contenteditable="true"]'
        );
        if (input) appendShortContext(input);
      },
      true
    );
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showSafeBadge, { once: true });
  } else {
    showSafeBadge();
  }
})();
`;
  }

  applyToWebContents(webContents, urlStr) {
    if (!webContents || webContents.isDestroyed()) return;
    const adapter = this.findAdapter(urlStr);
    if (!adapter) return;

    console.log(
      `[KidSafe AI] Injection lancee: ${adapter.name} (${adapter.reliability})`
    );
    const script = this.buildScript(adapter);
    webContents.executeJavaScript(script, true).catch((err) => {
      console.log(
        `[KidSafe AI] Echec injection sur ${adapter.name}: ${
          err && err.message ? err.message : 'erreur inconnue'
        }`
      );
    });
  }
}

module.exports = {
  AIBehaviorInjector,
};
