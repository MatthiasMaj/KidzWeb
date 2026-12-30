const fs = require('fs');
const path = require('path');

const LOCALES_DIR = path.join(__dirname, '..', 'locales');
const SUPPORTED_LANGS = ['fr', 'en'];
const DEFAULT_LANG = 'en';

function normalizeLang(rawLocale) {
  const base = String(rawLocale || '')
    .toLowerCase()
    .split(/[-_]/)[0];
  return SUPPORTED_LANGS.includes(base) ? base : DEFAULT_LANG;
}

function loadLocale(rawLocale) {
  const lang = normalizeLang(rawLocale);
  const filePath = path.join(LOCALES_DIR, `${lang}.json`);
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  } catch {
    return JSON.parse(
      fs.readFileSync(path.join(LOCALES_DIR, `${DEFAULT_LANG}.json`), 'utf-8')
    );
  }
}

module.exports = {
  SUPPORTED_LANGS,
  DEFAULT_LANG,
  normalizeLang,
  loadLocale,
};
