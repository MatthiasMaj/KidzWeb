const fs = require('fs');
const path = require('path');

const REMOTE_RULES_BASE =
  'https://raw.githubusercontent.com/MatthiasMaj/KidzWeb/main/rules';
const RULE_FILES = [
  'blocked-auth.json',
  'ai-sites.json',
  'safesearch.json',
  'video-safe.json',
];

function validateRuleSchema(filename, data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;

  if (filename === 'blocked-auth.json') {
    return (
      Array.isArray(data.blockedDomains) &&
      Array.isArray(data.blockedPathPatterns)
    );
  }
  if (filename === 'ai-sites.json') {
    return (
      Array.isArray(data.sites) &&
      data.sites.every(
        (s) => s && typeof s.id === 'string' && Array.isArray(s.hosts)
      )
    );
  }
  if (filename === 'safesearch.json') {
    return (
      typeof data.defaultSearchUrl === 'string' &&
      Array.isArray(data.queryParamsRules)
    );
  }
  if (filename === 'video-safe.json') {
    return Object.values(data).every(
      (entry) => entry && typeof entry === 'object' && Array.isArray(entry.hosts)
    );
  }
  return false;
}

async function fetchJsonWithTimeout(url, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function updateRulesCache(cacheDir, options = {}) {
  const baseUrl = options.baseUrl || REMOTE_RULES_BASE;
  const timeoutMs = options.timeoutMs || 4000;
  const fetchFn = options.fetchFn || fetchJsonWithTimeout;

  fs.mkdirSync(cacheDir, { recursive: true });
  const updated = [];
  const skipped = [];

  for (const filename of RULE_FILES) {
    const data = await fetchFn(`${baseUrl}/${filename}`, timeoutMs);
    if (!validateRuleSchema(filename, data)) {
      skipped.push(filename);
      continue;
    }

    const targetPath = path.join(cacheDir, filename);
    const tmpPath = `${targetPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmpPath, targetPath);
    updated.push(filename);
  }

  return { updated, skipped };
}

module.exports = {
  REMOTE_RULES_BASE,
  RULE_FILES,
  validateRuleSchema,
  updateRulesCache,
};
