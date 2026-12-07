'use strict';

const DEFAULT_THEME = 'glacier';
const THEMES = ['glacier', 'kerst', 'dark'];

const THEME_CSS = {
  glacier: `
:root {
  --bg-primary: #0a0a1a;
  --bg-secondary: #12122a;
  --bg-tertiary: #1a1a3a;
  --bg-card: #1e1e4a;
  --bg-hover: #25255a;
  --bg-input: rgba(10, 10, 26, 0.7);
  --border: rgba(100, 100, 200, 0.15);
  --border-light: rgba(150, 150, 250, 0.25);
  --text-primary: #e8e8ff;
  --text-secondary: #b0b0d0;
  --text-muted: #8888a8;
  --accent: #7b68ee;
  --accent-hover: #9386ff;
  --accent-2: #00e0ff;
  --accent-glow: rgba(123, 104, 238, 0.18);
  --accent-soft: rgba(123, 104, 238, 0.10);
  --green: #22e48a;
  --green-bg: rgba(34, 228, 138, 0.12);
  --yellow: #ffd166;
  --yellow-bg: rgba(255, 209, 102, 0.12);
  --orange: #ff9f43;
  --orange-bg: rgba(255, 159, 67, 0.12);
  --red: #ff5f6d;
  --red-bg: rgba(255, 95, 109, 0.12);
  --cyan: #00d4ff;
  --cyan-bg: rgba(0, 212, 255, 0.12);
  --glass-bg: rgba(255, 255, 255, 0.045);
  --glass-bg-hover: rgba(255, 255, 255, 0.075);
  --glass-border: rgba(255, 255, 255, 0.10);
  --glass-blur: blur(18px) saturate(150%);
  --glass-shadow: 0 10px 36px rgba(0, 0, 0, 0.45);
}
`,
  kerst: `
:root {
  --bg-primary: #09101f;
  --bg-secondary: #10172a;
  --bg-tertiary: #182238;
  --bg-card: #151d31;
  --bg-hover: #202942;
  --bg-input: rgba(9, 16, 31, 0.82);
  --border: rgba(196, 215, 255, 0.14);
  --border-light: rgba(255, 255, 255, 0.22);
  --text-primary: #fffdf7;
  --text-secondary: #dde4ef;
  --text-muted: #aeb8ca;
  --accent: #d94a5b;
  --accent-hover: #ef6675;
  --accent-2: #f2c66d;
  --accent-glow: rgba(217, 74, 91, 0.24);
  --accent-soft: rgba(217, 74, 91, 0.16);
  --green: #7fd69a;
  --green-bg: rgba(127, 214, 154, 0.13);
  --yellow: #f2c66d;
  --yellow-bg: rgba(242, 198, 109, 0.14);
  --orange: #e9a66f;
  --orange-bg: rgba(233, 166, 111, 0.14);
  --red: #ef6675;
  --red-bg: rgba(239, 102, 117, 0.14);
  --cyan: #9bc9df;
  --cyan-bg: rgba(155, 201, 223, 0.13);
  --christmas-tree: #2f7d55;
  --christmas-tree-bright: #79c795;
  --christmas-gift: #d94a5b;
  --christmas-gold: #f2c66d;
  --christmas-snow: #fffdf7;
  --christmas-snow-bg: rgba(255, 253, 247, 0.12);
  --glass-bg: rgba(21, 29, 49, 0.78);
  --glass-bg-hover: rgba(32, 41, 66, 0.88);
  --glass-border: rgba(227, 235, 255, 0.16);
  --glass-blur: blur(18px) saturate(145%);
  --glass-shadow: 0 14px 42px rgba(2, 6, 18, 0.58);
}
`,
  dark: `
:root {
  --bg-primary: #05050d;
  --bg-secondary: #0a0a16;
  --bg-tertiary: #101022;
  --bg-card: #0d0d1b;
  --bg-hover: #16162c;
  --bg-input: rgba(8, 8, 18, 0.7);
  --border: rgba(255, 255, 255, 0.08);
  --border-light: rgba(255, 255, 255, 0.16);
  --text-primary: #f4f4fa;
  --text-secondary: #a5a5bd;
  --text-muted: #70708a;
  --accent: #8b7cff;
  --accent-hover: #a195ff;
  --accent-2: #2fd6ff;
  --accent-glow: rgba(139, 124, 255, 0.18);
  --accent-soft: rgba(139, 124, 255, 0.10);
  --green: #22e48a;
  --green-bg: rgba(34, 228, 138, 0.12);
  --yellow: #ffd166;
  --yellow-bg: rgba(255, 209, 102, 0.12);
  --orange: #ff9f43;
  --orange-bg: rgba(255, 159, 67, 0.12);
  --red: #ff5f6d;
  --red-bg: rgba(255, 95, 109, 0.12);
  --cyan: #39d7ff;
  --cyan-bg: rgba(57, 215, 255, 0.12);
  --glass-bg: rgba(255, 255, 255, 0.045);
  --glass-bg-hover: rgba(255, 255, 255, 0.075);
  --glass-border: rgba(255, 255, 255, 0.10);
  --glass-blur: blur(18px) saturate(150%);
  --glass-shadow: 0 10px 36px rgba(0, 0, 0, 0.45);
}
`,
  light: `
:root {
  --bg-primary: #ffffff;
  --bg-secondary: #f8f9fa;
  --bg-tertiary: #e9ecef;
  --bg-card: #ffffff;
  --bg-hover: #f1f3f4;
  --bg-input: rgba(248, 249, 250, 0.7);
  --border: rgba(0, 0, 0, 0.08);
  --border-light: rgba(0, 0, 0, 0.12);
  --text-primary: #1a1a1a;
  --text-secondary: #5a5a5a;
  --text-muted: #8a8a8a;
  --accent: #4a6bff;
  --accent-hover: #5a7bff;
  --accent-2: #22e48a;
  --accent-glow: rgba(74, 107, 255, 0.15);
  --accent-soft: rgba(74, 107, 255, 0.10);
  --green: #228b22;
  --green-bg: rgba(34, 139, 34, 0.10);
  --yellow: #fd7e14;
  --yellow-bg: rgba(253, 126, 20, 0.10);
  --orange: #fd7e14;
  --orange-bg: rgba(253, 126, 20, 0.10);
  --red: #dc3545;
  --red-bg: rgba(220, 53, 69, 0.10);
  --cyan: #0d6efd;
  --cyan-bg: rgba(13, 110, 253, 0.10);
  --glass-bg: rgba(255, 255, 255, 0.95);
  --glass-bg-hover: rgba(255, 255, 255, 0.98);
  --glass-border: rgba(0, 0, 0, 0.08);
  --glass-blur: blur(8px) saturate(150%);
  --glass-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}
`,
};

const THEME_CSS_OVERRIDES = {
  glacier: ``,
  kerst: `
body.theme-kerst {
  background:
    radial-gradient(circle at 12% 9%, rgba(255, 255, 255, 0.10) 0 1px, transparent 2px),
    radial-gradient(circle at 82% 17%, rgba(242, 198, 109, 0.16) 0 2px, transparent 3px),
    radial-gradient(circle at 68% 72%, rgba(217, 74, 91, 0.12), transparent 38%),
    radial-gradient(900px 620px at 100% 0%, rgba(217, 74, 91, 0.16), transparent 60%),
    linear-gradient(145deg, rgba(155, 201, 223, 0.035), transparent 42%),
    var(--bg-primary);
  background-size: 180px 180px, 260px 260px, auto, auto, auto, auto;
  background-attachment: fixed;
}

.theme-kerst .sidebar {
  background:
    linear-gradient(180deg, rgba(217, 74, 91, 0.13), transparent 20%),
    linear-gradient(0deg, rgba(242, 198, 109, 0.035), transparent 20%),
    rgba(9, 16, 31, 0.92);
  border-right: 1px solid rgba(242, 198, 109, 0.20);
}

.theme-kerst .sidebar-logo {
  border-bottom-color: rgba(255, 217, 120, 0.14);
}

.theme-kerst .sidebar-nav a.active,
.theme-kerst .sidebar-nav .nav-action-btn:hover {
  border-color: rgba(232, 93, 120, 0.28);
  box-shadow: inset 0 0 18px rgba(232, 93, 120, 0.055);
}

.theme-kerst .sidebar-nav a.active::before {
  background: linear-gradient(var(--christmas-gift), var(--christmas-gold));
  box-shadow: 0 0 12px rgba(255, 217, 120, 0.28);
}

.theme-kerst .page-header h1 {
  text-shadow: 0 4px 24px rgba(255, 217, 120, 0.08);
}

.theme-kerst .repo-card,
.theme-kerst .stat-card,
.theme-kerst .form-card,
.theme-kerst .card,
.theme-kerst .chart-card,
.theme-kerst .pr-card,
.theme-kerst .watch-panel,
.theme-kerst .timeline-content,
.theme-kerst .empty-state,
.theme-kerst .repo-collapse {
  border-top-color: rgba(255, 217, 120, 0.20);
}

.theme-kerst .repo-card,
.theme-kerst .stat-card {
  box-shadow: var(--glass-shadow), inset 0 1px 0 rgba(255, 250, 242, 0.025);
}

.theme-kerst .repo-card::after {
  content: '';
  position: absolute;
  top: 10px;
  right: 10px;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 1px solid rgba(255, 217, 120, 0.14);
  background:
    radial-gradient(circle, var(--christmas-gold) 0 2px, transparent 3px),
    radial-gradient(circle at 50% 50%, rgba(232, 93, 120, 0.12), transparent 70%);
  pointer-events: none;
  opacity: 0.55;
}

.theme-kerst .stat-card::after {
  background: radial-gradient(circle at top right, rgba(255, 217, 120, 0.16), transparent 70%);
}

.theme-kerst .btn-primary {
  background: linear-gradient(135deg, var(--christmas-gift), #b64a63);
  border: 1px solid rgba(255, 217, 120, 0.22);
  box-shadow: 0 8px 22px rgba(181, 74, 99, 0.28);
}

.theme-kerst .btn-primary:hover {
  background: linear-gradient(135deg, var(--accent-hover), var(--christmas-gift));
  box-shadow: 0 10px 28px rgba(232, 93, 120, 0.38);
}

.theme-kerst .btn-success {
  background: linear-gradient(135deg, var(--christmas-tree-bright), var(--christmas-tree));
  color: #082116;
  box-shadow: 0 7px 20px rgba(34, 139, 84, 0.24);
}

.theme-kerst .theme-preview {
  border-color: rgba(255, 217, 120, 0.28);
  background:
    linear-gradient(135deg, rgba(232, 93, 120, 0.12), transparent 45%),
    linear-gradient(315deg, rgba(99, 214, 149, 0.10), transparent 50%),
    var(--bg-card);
}

.theme-kerst .theme-preview-dot:nth-child(1) { background: var(--christmas-gift); }
.theme-kerst .theme-preview-dot:nth-child(2) { background: var(--christmas-tree-bright); }
.theme-kerst .theme-preview-dot:nth-child(3) { background: var(--christmas-gold); }

.theme-kerst .christmas-notice {
  background: linear-gradient(90deg, rgba(232, 93, 120, 0.12), rgba(99, 214, 149, 0.07));
  border: 1px solid rgba(255, 217, 120, 0.18);
  border-left: 3px solid var(--christmas-gold);
}

@media (prefers-reduced-motion: no-preference) {
  .theme-kerst .repo-card:hover,
  .theme-kerst .stat-card:hover,
  .theme-kerst .pr-card:hover,
  .theme-kerst .timeline-content:hover {
    box-shadow: var(--glass-shadow), 0 0 24px rgba(255, 217, 120, 0.055);
  }

  .theme-kerst .christmas-preview-spark {
    animation: christmasTwinkle 2.4s ease-in-out infinite;
  }

  @keyframes christmasTwinkle {
    0%, 100% { opacity: 0.45; transform: scale(0.9); }
    50% { opacity: 1; transform: scale(1.08); }
  }
}
`,
  dark: ``,
};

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