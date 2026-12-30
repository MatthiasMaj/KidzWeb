function getMatchingVideoPlatform(rawUrl, videoSafeConfig) {
  if (!videoSafeConfig) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  const host = parsed.hostname.toLowerCase();
  for (const [id, platform] of Object.entries(videoSafeConfig)) {
    const matched = (platform.hosts || []).some(
      (h) => host === h || host.endsWith('.' + h)
    );
    if (matched) {
      return { id, platform, parsed };
    }
  }
  return null;
}

function getVideoRedirectOrBlock(rawUrl, videoSafeConfig) {
  const match = getMatchingVideoPlatform(rawUrl, videoSafeConfig);
  if (!match) return null;

  const { id, platform, parsed } = match;

  // Bloque certaines categories sensibles (ex: Twitch)
  if (Array.isArray(platform.blockedPathPrefixes)) {
    const pathLower = parsed.pathname.toLowerCase();
    const blocked = platform.blockedPathPrefixes.some((prefix) =>
      pathLower.startsWith(prefix.toLowerCase())
    );
    if (blocked) {
      return {
        action: 'block',
        reason: 'video',
        domain: parsed.hostname.toLowerCase(),
      };
    }
  }

  // Transforme YouTube Shorts en lecteur video classique (evite le scroll infini)
  if (id === 'youtube' && platform.redirectShorts) {
    const shortsMatch = parsed.pathname.match(/^\/shorts\/([^/?#]+)/);
    if (shortsMatch && shortsMatch[1]) {
      const watchUrl = new URL('/watch', parsed.origin);
      watchUrl.searchParams.set('v', shortsMatch[1]);
      return {
        action: 'redirect',
        url: watchUrl.toString(),
      };
    }
    if (parsed.pathname === '/shorts' || parsed.pathname === '/shorts/') {
      return {
        action: 'redirect',
        url: parsed.origin + '/',
      };
    }
  }

  return null;
}

function applyVideoRequestHeaders(rawUrl, requestHeaders, videoSafeConfig) {
  const match = getMatchingVideoPlatform(rawUrl, videoSafeConfig);
  if (!match) return requestHeaders;

  const { platform } = match;
  const nextHeaders = { ...requestHeaders };

  if (platform.restrictHeader && platform.restrictHeader.name) {
    nextHeaders[platform.restrictHeader.name] = platform.restrictHeader.value;
  }

  if (platform.forceCookie && platform.forceCookie.name) {
    const cookieKey = platform.forceCookie.name;
    const cookieVal = platform.forceCookie.value;
    const existing = nextHeaders.Cookie || nextHeaders.cookie || '';
    const pairRegex = new RegExp(`(^|;\\s*)${cookieKey}=[^;]*`, 'i');
    const updatedCookie = pairRegex.test(existing)
      ? existing.replace(pairRegex, `$1${cookieKey}=${cookieVal}`)
      : existing
        ? `${existing}; ${cookieKey}=${cookieVal}`
        : `${cookieKey}=${cookieVal}`;

    delete nextHeaders.cookie;
    nextHeaders.Cookie = updatedCookie;
  }

  return nextHeaders;
}

function buildVideoSafeScript(platformId, platform, videoLocale) {
  const selectors = platform.hideSelectors || [];
  const badgeText =
    (videoLocale && (videoLocale[platformId] || videoLocale.default)) ||
    platform.badgeText ||
    'Protected video mode';
  const cfg = JSON.stringify({
    platformId,
    css: selectors.length
      ? `${selectors.join(', ')} { display: none !important; }`
      : '',
    badgeText,
  });

  return `
(() => {
  const CFG = ${cfg};
  if (window.__kidSafeVideoId === CFG.platformId) return;
  window.__kidSafeVideoId = CFG.platformId;

  if (CFG.css && !document.getElementById('__kid_safe_video_css')) {
    const style = document.createElement('style');
    style.id = '__kid_safe_video_css';
    style.textContent = CFG.css;
    (document.head || document.documentElement).appendChild(style);
  }

  function showBadge() {
    if (!document.documentElement || document.getElementById('__kid_safe_video_badge')) return;
    const badge = document.createElement('div');
    badge.id = '__kid_safe_video_badge';
    badge.textContent = CFG.badgeText;
    badge.style.cssText = [
      'position:fixed',
      'bottom:12px',
      'left:12px',
      'z-index:2147483647',
      'background:#0f766e',
      'color:#ffffff',
      'font-family:system-ui,-apple-system,sans-serif',
      'font-size:12px',
      'font-weight:600',
      'padding:6px 10px',
      'border-radius:999px',
      'box-shadow:0 2px 8px rgba(0,0,0,0.2)',
      'pointer-events:none',
      'opacity:0.9',
    ].join(';');
    document.documentElement.appendChild(badge);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showBadge, { once: true });
  } else {
    showBadge();
  }
})();
`;
}

function applyVideoSafeToWebContents(
  webContents,
  rawUrl,
  videoSafeConfig,
  videoLocale
) {
  if (!webContents || webContents.isDestroyed()) return;
  const match = getMatchingVideoPlatform(rawUrl, videoSafeConfig);
  if (!match) return;

  const script = buildVideoSafeScript(match.id, match.platform, videoLocale);
  webContents.executeJavaScript(script, true).catch(() => {
    // Ignore si la navigation a change pendant l'injection
  });
}

module.exports = {
  getMatchingVideoPlatform,
  getVideoRedirectOrBlock,
  applyVideoRequestHeaders,
  buildVideoSafeScript,
  applyVideoSafeToWebContents,
};
