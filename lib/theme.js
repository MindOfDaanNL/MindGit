'use strict';

const DEFAULT_THEME = 'glacier';
const THEMES = ['glacier', 'kerst', 'oudnieuw', 'dark'];

const { THEME_CSS, THEME_CSS_OVERRIDES } = require('./theme-css');
const THEME_CACHE_TTL = 30000;
const userThemeCache = new Map();
let globalChristmasCache = null;

function getThemeCss(theme) {
  const base = THEME_CSS[theme] || THEME_CSS[DEFAULT_THEME];
  const overrides = THEME_CSS_OVERRIDES[theme] || '';
  return base + overrides;
}

async function getUserTheme(pool, userId) {
  const cacheKey = String(userId);
  const cached = userThemeCache.get(cacheKey);
  if (cached && Date.now() - cached.time < THEME_CACHE_TTL) return cached.theme;

  try {
    const rows = await pool.query('SELECT theme FROM users WHERE id = ?', [userId]);
    const theme = rows && rows.length && THEMES.includes(rows[0].theme) ? rows[0].theme : DEFAULT_THEME;
    userThemeCache.set(cacheKey, { theme, time: Date.now() });
    return theme;
  } catch {
    return cached ? cached.theme : DEFAULT_THEME;
  }
}

async function setUserTheme(pool, userId, theme) {
  if (!THEMES.includes(theme)) theme = DEFAULT_THEME;
  await pool.query('UPDATE users SET theme = ? WHERE id = ?', [theme, userId]);
  userThemeCache.set(String(userId), { theme, time: Date.now() });
  return theme;
}

function isGlobalChristmasEnabled(pool) {
  return pool.query('SELECT svalue as enabled FROM settings WHERE skey = ?', ['THEME_KERST_ENABLED'])
    .then(rows => rows && rows.length && rows[0].enabled === '1')
    .catch(() => false);
}

async function getGlobalChristmasStatus(pool) {
  if (globalChristmasCache && Date.now() - globalChristmasCache.time < THEME_CACHE_TTL) {
    return globalChristmasCache.enabled;
  }
  try {
    const rows = await pool.query('SELECT svalue as enabled FROM settings WHERE skey = ?', ['THEME_KERST_ENABLED']);
    const enabled = rows && rows.length && rows[0].enabled === '1';
    globalChristmasCache = { enabled, time: Date.now() };
    return enabled;
  } catch {
    return globalChristmasCache ? globalChristmasCache.enabled : false;
  }
}

async function setGlobalChristmasStatus(pool, enabled) {
  await pool.query(
    'INSERT INTO settings (skey, svalue) VALUES (?, ?) ON DUPLICATE KEY UPDATE svalue = VALUES(svalue)',
    ['THEME_KERST_ENABLED', enabled ? '1' : '0']
  );
  globalChristmasCache = { enabled: !!enabled, time: Date.now() };
}

module.exports = {
  DEFAULT_THEME,
  THEMES,
  getThemeCss,
  getUserTheme,
  setUserTheme,
  isGlobalChristmasEnabled,
  getGlobalChristmasStatus,
  setGlobalChristmasStatus,
};
