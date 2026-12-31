const fs = require('fs');
const path = require('path');
const { validateRuleSchema } = require('./rules-updater');

const RULES_DIR = path.join(__dirname, '..', 'rules');

function readJson(filename, cacheDir) {
  if (cacheDir) {
    const cachedPath = path.join(cacheDir, filename);
    if (fs.existsSync(cachedPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(cachedPath, 'utf-8'));
        if (validateRuleSchema(filename, parsed)) {
          return parsed;
        }
      } catch {
        // Fallback automatique sur les regles integrees si le cache est corrompu
      }
    }
  }

  const filePath = path.join(RULES_DIR, filename);
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function loadRules(options = {}) {
  const cacheDir = options.cacheDir || null;
  const blockedAuth = readJson('blocked-auth.json', cacheDir);
  const aiSites = readJson('ai-sites.json', cacheDir);
  const safeSearch = readJson('safesearch.json', cacheDir);
  const videoSafe = readJson('video-safe.json', cacheDir);

  const compiledPathPatterns = (blockedAuth.blockedPathPatterns || []).map(
    (pattern) => new RegExp(pattern, 'i')
  );

  return {
    blockedAuth: {
      ...blockedAuth,
      compiledPathPatterns,
    },
    aiSites,
    safeSearch,
    videoSafe,
  };
}

function isAllowlisted(hostname, allowlistDomains) {
  const host = hostname.toLowerCase();
  return allowlistDomains.some((d) => {
    const domain = d.toLowerCase();
    return host === domain || host.endsWith('.' + domain);
  });
}

function isAllowedWebProtocol(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function getUrlProtocol(rawUrl) {
  try {
    return new URL(rawUrl).protocol;
  } catch {
    return 'invalid:';
  }
}

function matchesBlockedAuth(rawUrl, blockedAuth) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const hostAndPath = (host + parsed.pathname).toLowerCase();

  if (isAllowlisted(host, blockedAuth.allowlistDomains || [])) {
    return null;
  }

  for (const entry of blockedAuth.blockedDomains || []) {
    const normalized = entry.toLowerCase();
    if (normalized.includes('/')) {
      if (hostAndPath.startsWith(normalized)) {
        return { domain: host, rule: normalized };
      }
    } else if (host === normalized || host.endsWith('.' + normalized)) {
      return { domain: host, rule: normalized };
    }
  }

  const pathPlusSearch = parsed.pathname + parsed.search;
  for (const regex of blockedAuth.compiledPathPatterns || []) {
    if (regex.test(pathPlusSearch)) {
      return { domain: host, rule: 'auth-path' };
    }
  }

  return null;
}

function rewriteSafeSearch(rawUrl, safeSearch) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  for (const rule of safeSearch.queryParamsRules || []) {
    if (!rule.hosts.includes(host)) continue;

    const pathMatch = rule.pathPrefixes.some((prefix) =>
      parsed.pathname.startsWith(prefix)
    );
    if (!pathMatch) continue;

    let changed = false;
    for (const [key, value] of Object.entries(rule.params)) {
      if (parsed.searchParams.get(key) !== value) {
        parsed.searchParams.set(key, value);
        changed = true;
      }
    }
    if (changed) {
      return parsed.toString();
    }
  }

  return null;
}

function findAiRuleForUrl(rawUrl, aiSites) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  return (
    (aiSites.sites || []).find((site) => {
      const hostMatch = site.hosts.some(
        (h) => host === h || host.endsWith('.' + h)
      );
      if (!hostMatch) return false;

      if (Array.isArray(site.pathPrefixes) && site.pathPrefixes.length > 0) {
        const pathMatch = site.pathPrefixes.some((p) =>
          parsed.pathname.startsWith(p)
        );
        if (!pathMatch) return false;
      }

      if (site.queryParam && site.queryParam.key) {
        if (
          parsed.searchParams.get(site.queryParam.key) !==
          site.queryParam.value
        ) {
          return false;
        }
      }

      return true;
    }) || null
  );
}

function rewriteGoogleAiModeQuery(rawUrl, aiSites, localizedShortContext) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  const isGoogle = [
    'www.google.com',
    'google.com',
    'www.google.fr',
    'google.fr',
  ].includes(host);
  if (!isGoogle || !parsed.pathname.startsWith('/search')) return null;
  if (parsed.searchParams.get('udm') !== '50') return null;

  const q = parsed.searchParams.get('q');
  const shortCtx =
    localizedShortContext ||
    aiSites.shortContext ||
    '(Youth context: reply clearly, respectfully, and kindly for someone under 16, avoiding inappropriate or unsafe content.)';
  if (!q || q.includes('moins de 16 ans') || q.includes('under 16')) return null;

  parsed.searchParams.set('q', `${q} ${shortCtx}`);
  parsed.searchParams.set('safe', 'active');
  return parsed.toString();
}

module.exports = {
  loadRules,
  isAllowedWebProtocol,
  getUrlProtocol,
  matchesBlockedAuth,
  rewriteSafeSearch,
  rewriteGoogleAiModeQuery,
  findAiRuleForUrl,
};
