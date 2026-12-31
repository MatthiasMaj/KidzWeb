const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { loadLocale, normalizeLang } = require('../src/i18n');
const {
  loadRules,
  isAllowedWebProtocol,
  getUrlProtocol,
  matchesBlockedAuth,
  rewriteSafeSearch,
  rewriteGoogleAiModeQuery,
} = require('../src/rules-loader');
const {
  validateRuleSchema,
  updateRulesCache,
} = require('../src/rules-updater');
const { AIBehaviorInjector } = require('../src/ai-behavior-injector');
const {
  getVideoRedirectOrBlock,
  applyVideoRequestHeaders,
  buildVideoSafeScript,
} = require('../src/video-safe');

test('i18n detects FR/EN and falls back to EN', () => {
  assert.equal(normalizeLang('fr-FR'), 'fr');
  assert.equal(normalizeLang('fr_CA'), 'fr');
  assert.equal(normalizeLang('en-US'), 'en');
  assert.equal(normalizeLang('es-ES'), 'en');

  const fr = loadLocale('fr-FR');
  const en = loadLocale('en-US');
  assert.equal(fr.code, 'fr');
  assert.equal(en.code, 'en');
  assert.equal(fr.defaultSearchUrl, 'https://www.google.fr/search?safe=active&q=');
  assert.equal(en.defaultSearchUrl, 'https://www.google.com/search?safe=active&q=');
});

test('protocol allowlist blocks external and dangerous schemes', () => {
  assert.equal(isAllowedWebProtocol('https://example.com'), true);
  assert.equal(isAllowedWebProtocol('http://example.com/page'), true);
  assert.equal(isAllowedWebProtocol('discord://invite/abc'), false);
  assert.equal(isAllowedWebProtocol('steam://run/123'), false);
  assert.equal(isAllowedWebProtocol('mailto:test@example.com'), false);
  assert.equal(isAllowedWebProtocol('tel:+33600000000'), false);
  assert.equal(isAllowedWebProtocol('magnet:?xt=urn:btih:123'), false);
  assert.equal(isAllowedWebProtocol('javascript:alert(1)'), false);
  assert.equal(isAllowedWebProtocol('file:///etc/passwd'), false);
  assert.equal(getUrlProtocol('discord://open'), 'discord:');
});

test('auth blocking protects OAuth and login paths while respecting allowlist', () => {
  const rules = loadRules();
  assert.ok(matchesBlockedAuth('https://accounts.google.com/o/oauth2/auth', rules.blockedAuth));
  assert.ok(matchesBlockedAuth('https://example.com/signup?next=/', rules.blockedAuth));
  assert.ok(matchesBlockedAuth('https://example.com/connexion', rules.blockedAuth));
  assert.equal(matchesBlockedAuth('https://fr.vikidia.org/wiki/Accueil', rules.blockedAuth), null);
});

test('SafeSearch and Google AI Mode rewrite correctly without loops', () => {
  const rules = loadRules();
  assert.equal(
    rewriteSafeSearch('https://www.google.fr/search?q=espace', rules.safeSearch),
    'https://www.google.fr/search?q=espace&safe=active'
  );
  assert.equal(
    rewriteSafeSearch('https://www.google.fr/search?q=espace&safe=active', rules.safeSearch),
    null
  );
  assert.equal(
    rewriteSafeSearch('https://duckduckgo.com/?q=espace', rules.safeSearch),
    'https://duckduckgo.com/?q=espace&kp=1'
  );

  const en = loadLocale('en-US');
  const aiUrl = rewriteGoogleAiModeQuery(
    'https://www.google.com/search?udm=50&q=black+holes',
    rules.aiSites,
    en.ai.shortContext
  );
  assert.ok(aiUrl && aiUrl.includes('safe=active') && aiUrl.includes('udm=50'));
  assert.equal(rewriteGoogleAiModeQuery(aiUrl, rules.aiSites, en.ai.shortContext), null);
});

test('AI behavior injector scripts compile for all adapters in FR and EN', () => {
  const rules = loadRules();
  for (const lang of ['fr-FR', 'en-US']) {
    const loc = loadLocale(lang);
    const injector = new AIBehaviorInjector(rules.aiSites, loc);
    for (const site of rules.aiSites.sites) {
      const sampleUrl =
        'https://' +
        site.hosts[0] +
        (site.pathPrefixes ? site.pathPrefixes[0] : '/') +
        (site.queryParam ? `?${site.queryParam.key}=${site.queryParam.value}` : '');
      const adapter = injector.findAdapter(sampleUrl);
      assert.ok(adapter, `Missing adapter for ${site.id}`);
      const script = injector.buildScript(adapter);
      new Function(script);
    }
  }
});

test('video-safe enforces headers, cookies, Shorts redirect, and Twitch blocks', () => {
  const rules = loadRules();
  assert.deepEqual(
    getVideoRedirectOrBlock('https://www.youtube.com/shorts/xyz123', rules.videoSafe),
    { action: 'redirect', url: 'https://www.youtube.com/watch?v=xyz123' }
  );
  assert.equal(
    applyVideoRequestHeaders('https://www.youtube.com/watch?v=xyz', {}, rules.videoSafe)['YouTube-Restrict'],
    'Strict'
  );
  assert.equal(
    applyVideoRequestHeaders('https://www.dailymotion.com/video/x1', { cookie: 'lang=fr' }, rules.videoSafe).Cookie,
    'lang=fr; ff=on'
  );
  assert.deepEqual(
    getVideoRedirectOrBlock('https://www.twitch.tv/directory/category/slots', rules.videoSafe),
    { action: 'block', reason: 'video', domain: 'www.twitch.tv' }
  );
  const en = loadLocale('en-US');
  for (const [id, platform] of Object.entries(rules.videoSafe)) {
    new Function(buildVideoSafeScript(id, platform, en.video));
  }
});

test('rules updater validates schemas and falls back cleanly on invalid remote data', async () => {
  assert.equal(validateRuleSchema('blocked-auth.json', { bad: true }), false);
  assert.equal(validateRuleSchema('ai-sites.json', { sites: [{ bad: 1 }] }), false);
  assert.equal(validateRuleSchema('safesearch.json', { defaultSearchUrl: 'https://google.com', queryParamsRules: [] }), true);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kidzweb-rules-test-'));
  try {
    const validSafeSearch = {
      defaultSearchUrl: 'https://www.google.com/search?safe=active&q=',
      queryParamsRules: [],
    };
    const result = await updateRulesCache(tmpDir, {
      fetchFn: async (url) => {
        if (url.endsWith('safesearch.json')) return validSafeSearch;
        return { invalid: true };
      },
    });
    assert.deepEqual(result.updated, ['safesearch.json']);
    assert.equal(result.skipped.length, 3);

    // Corrupted cached file must fall back to bundled rules
    fs.writeFileSync(path.join(tmpDir, 'blocked-auth.json'), '{not-json', 'utf-8');
    const loaded = loadRules({ cacheDir: tmpDir });
    assert.ok(loaded.blockedAuth.blockedDomains.length > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
