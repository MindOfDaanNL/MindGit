'use strict';

const DEFAULT_THEME = 'glacier';
const THEMES = ['glacier', 'kerst', 'oudnieuw', 'dark'];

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
  oudnieuw: `
:root {
  --bg-primary: #071321;
  --bg-secondary: #0a192a;
  --bg-tertiary: #12263a;
  --bg-card: #102135;
  --bg-hover: #1a344a;
  --bg-input: rgba(5, 17, 30, 0.88);
  --border: rgba(171, 216, 233, 0.15);
  --border-light: rgba(205, 230, 239, 0.25);
  --text-primary: #f3f8fb;
  --text-secondary: #c3d6e0;
  --text-muted: #93afbf;
  --accent: #f5cd7a;
  --accent-hover: #ffe2a1;
  --accent-2: #85d9ef;
  --accent-glow: rgba(245, 205, 122, 0.20);
  --accent-soft: rgba(245, 205, 122, 0.11);
  --green: #83e2b2;
  --green-bg: rgba(100, 220, 167, 0.12);
  --yellow: #f7d686;
  --yellow-bg: rgba(247, 214, 134, 0.13);
  --orange: #ffbc82;
  --orange-bg: rgba(255, 188, 130, 0.12);
  --red: #ff8f9c;
  --red-bg: rgba(255, 143, 156, 0.13);
  --cyan: #92e3f4;
  --cyan-bg: rgba(146, 227, 244, 0.12);
  --glass-bg: rgba(15, 35, 54, 0.78);
  --glass-bg-hover: rgba(28, 54, 74, 0.88);
  --glass-border: rgba(174, 218, 234, 0.16);
  --glass-blur: blur(18px) saturate(135%);
  --glass-shadow: 0 16px 42px rgba(0, 7, 18, 0.36);
  --newyear-gold: #f5cd7a;
  --newyear-ice: #a4e7f6;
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
  oudnieuw: `
body.theme-oudnieuw {
  isolation: isolate;
  background:
    radial-gradient(ellipse at 86% 0%, rgba(84, 146, 182, 0.19), transparent 38%),
    radial-gradient(ellipse at 35% 110%, rgba(33, 99, 127, 0.16), transparent 50%),
    linear-gradient(150deg, #081421 0%, #0c2032 55%, #07131f 100%);
  background-attachment: fixed;
}

.theme-oudnieuw .newyear-sky {
  position: fixed;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  pointer-events: none;
  background-image:
    radial-gradient(circle, rgba(226, 249, 255, 0.50) 0 1px, transparent 1.8px),
    radial-gradient(circle, rgba(255, 223, 152, 0.30) 0 1px, transparent 2px);
  background-size: 137px 137px, 233px 233px;
  background-position: 14px 29px, 74px 82px;
}
.theme-oudnieuw .newyear-sky::before {
  content: '';
  position: absolute;
  inset: -120px 0 0;
  opacity: 0.45;
  background-image: radial-gradient(circle, rgba(226, 249, 255, 0.75) 0 1px, transparent 2px);
  background-size: 120px 120px;
  background-position: 35px 20px;
}

.theme-oudnieuw .newyear-firework {
  position: absolute;
  width: 220px;
  aspect-ratio: 1;
  border-radius: 50%;
  color: #f8d48a;
  opacity: 0.22;
  background: repeating-conic-gradient(from 2deg, currentColor 0deg 1.8deg, transparent 2deg 18deg);
  -webkit-mask-image: radial-gradient(circle, transparent 0 25%, #000 29% 31%, transparent 36% 39%, #000 42% 44%, transparent 49% 53%, #000 55% 57%, transparent 62%);
  mask-image: radial-gradient(circle, transparent 0 25%, #000 29% 31%, transparent 36% 39%, #000 42% 44%, transparent 49% 53%, #000 55% 57%, transparent 62%);
}
.theme-oudnieuw .newyear-firework-one { top: 3%; right: 7%; }
.theme-oudnieuw .newyear-firework-two { top: 30%; right: 31%; width: 150px; color: #a4e7f6; opacity: 0.15; }
.theme-oudnieuw .newyear-firework-three { bottom: 8%; right: 3%; width: 185px; color: #c8b7ef; opacity: 0.15; }

.theme-oudnieuw .sidebar {
  background: linear-gradient(180deg, rgba(19, 47, 67, 0.97), rgba(7, 19, 32, 0.98) 55%);
  border-right-color: rgba(190, 225, 235, 0.18);
  box-shadow: 10px 0 42px rgba(0, 7, 18, 0.24);
}
.theme-oudnieuw .sidebar-logo { border-bottom-color: rgba(245, 205, 122, 0.20); }
.theme-oudnieuw .logo-text { color: #fff7e2; letter-spacing: -0.035em; }
.theme-oudnieuw .logo-sub { color: #aac8d5; }
.theme-oudnieuw .newyear-logo {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 48px;
  width: 48px;
  height: 48px;
  border: 1px solid rgba(245, 205, 122, 0.45);
  border-radius: 16px;
  background: radial-gradient(circle at 50% 30%, rgba(111, 202, 232, 0.25), rgba(5, 18, 31, 0.8) 72%);
  box-shadow: 0 0 0 3px rgba(245, 205, 122, 0.06), 0 0 25px rgba(131, 215, 241, 0.18);
}
.theme-oudnieuw .newyear-logo::before,
.theme-oudnieuw .newyear-logo::after {
  position: absolute;
  color: #ffe0a0;
  text-shadow: 0 0 12px rgba(255, 215, 133, 0.8);
  pointer-events: none;
}
.theme-oudnieuw .newyear-logo::before { content: '✦'; top: -11px; right: -7px; font-size: 17px; }
.theme-oudnieuw .newyear-logo::after { content: '✧'; bottom: -9px; left: -7px; font-size: 15px; }
.theme-oudnieuw .newyear-logo .logo-icon { width: 42px; height: 42px; filter: drop-shadow(0 0 8px rgba(158, 229, 251, 0.35)); }
.theme-oudnieuw .newyear-logo-mobile { flex-basis: 34px; width: 34px; height: 34px; border-radius: 11px; }
.theme-oudnieuw .newyear-logo-mobile .topbar-logo { width: 30px; height: 30px; }
.theme-oudnieuw .newyear-logo-mobile::before { font-size: 12px; top: -8px; right: -5px; }
.theme-oudnieuw .newyear-logo-mobile::after { font-size: 11px; bottom: -6px; left: -4px; }
.theme-oudnieuw .topbar { background: rgba(8, 24, 39, 0.94); border-bottom-color: rgba(245, 205, 122, 0.21); }
.theme-oudnieuw .sidebar-nav a.active {
  color: #ffe1a0;
  background: linear-gradient(90deg, rgba(245, 205, 122, 0.15), rgba(129, 213, 237, 0.05));
  border-color: rgba(245, 205, 122, 0.25);
  box-shadow: inset 3px 0 0 #f5cd7a, 0 4px 20px rgba(0, 0, 0, 0.15);
}
.theme-oudnieuw .sidebar-nav a:hover, .theme-oudnieuw .sidebar-nav .nav-action-btn:hover { background: rgba(137, 214, 235, 0.09); }
.theme-oudnieuw .sidebar-user, .theme-oudnieuw .topbar-user { border-color: rgba(245, 205, 122, 0.20); }
.theme-oudnieuw .user-avatar, .theme-oudnieuw .topbar-user { background: linear-gradient(140deg, #f8db9b, #b8dcea); color: #102638; }

.theme-oudnieuw .newyear-hero {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  min-height: 150px;
  padding: 27px 32px;
  margin-bottom: 26px;
  border: 1px solid rgba(220, 231, 220, 0.23);
  border-radius: 18px;
  background:
    radial-gradient(ellipse at 91% 0%, rgba(253, 210, 128, 0.18), transparent 36%),
    radial-gradient(ellipse at 70% 100%, rgba(119, 205, 233, 0.14), transparent 48%),
    linear-gradient(110deg, rgba(17, 42, 60, 0.97), rgba(11, 29, 46, 0.91));
  box-shadow: 0 18px 48px rgba(0, 7, 18, 0.25), inset 0 1px 0 rgba(255, 255, 255, 0.08);
}
.theme-oudnieuw .newyear-hero-copy { position: relative; z-index: 1; max-width: 650px; }
.theme-oudnieuw .newyear-eyebrow { color: #f5cd7a; font-size: 10px; font-weight: 800; letter-spacing: 0.19em; text-transform: uppercase; }
.theme-oudnieuw .newyear-hero h2 { margin: 8px 0 5px; color: #f7fbff; font-size: clamp(22px, 2.4vw, 32px); line-height: 1.14; letter-spacing: -0.04em; }
.theme-oudnieuw .newyear-hero p { color: #c1d9e3; font-size: 13px; }
.theme-oudnieuw .newyear-hero-art { position: relative; flex: 0 0 170px; height: 95px; pointer-events: none; }
.theme-oudnieuw .newyear-hero-art::before,
.theme-oudnieuw .newyear-hero-art::after {
  content: '✳';
  position: absolute;
  color: #f9d991;
  font-size: 90px;
  line-height: 1;
  text-shadow: 0 0 26px rgba(255, 215, 133, 0.30);
}
.theme-oudnieuw .newyear-hero-art::before { right: 43px; top: -1px; }
.theme-oudnieuw .newyear-hero-art::after { right: 0; top: 34px; color: #a6e8f7; font-size: 50px; }

.theme-oudnieuw .page-header { border-bottom-color: rgba(174, 218, 234, 0.18); }
.theme-oudnieuw .page-header h1 { color: #f6fbff; text-shadow: 0 4px 28px rgba(154, 224, 242, 0.13); }
.theme-oudnieuw .repo-card, .theme-oudnieuw .stat-card, .theme-oudnieuw .form-card,
.theme-oudnieuw .card, .theme-oudnieuw .section, .theme-oudnieuw .chart-card,
.theme-oudnieuw .pr-card, .theme-oudnieuw .issue-card, .theme-oudnieuw .release-card,
.theme-oudnieuw .watch-panel, .theme-oudnieuw .timeline-content, .theme-oudnieuw .repo-meta,
.theme-oudnieuw .account-row, .theme-oudnieuw .empty-state, .theme-oudnieuw .modal-content,
.theme-oudnieuw .sync-modal {
  border-color: rgba(174, 218, 234, 0.17);
  background: linear-gradient(145deg, rgba(28, 57, 78, 0.88), rgba(12, 31, 48, 0.94));
  box-shadow: 0 12px 32px rgba(0, 7, 18, 0.24), inset 0 1px 0 rgba(222, 243, 249, 0.05);
}
.theme-oudnieuw .repo-card:hover, .theme-oudnieuw .stat-card:hover,
.theme-oudnieuw .pr-card:hover, .theme-oudnieuw .issue-card:hover {
  border-color: rgba(245, 205, 122, 0.42);
  box-shadow: 0 16px 42px rgba(0, 7, 18, 0.35), 0 0 22px rgba(245, 205, 122, 0.07);
}
.theme-oudnieuw .repo-card::after { border-top-color: rgba(245, 205, 122, 0.30); }
.theme-oudnieuw .stat-card::after { background: radial-gradient(circle at top right, rgba(245, 205, 122, 0.22), transparent 70%); }
.theme-oudnieuw .repo-collapse summary, .theme-oudnieuw .filter-bar, .theme-oudnieuw .data-table thead th {
  background: rgba(22, 47, 66, 0.82);
  border-color: rgba(174, 218, 234, 0.15);
}
.theme-oudnieuw .btn-primary, .theme-oudnieuw .header-actions a[href='/repos/watch'] {
  background: linear-gradient(135deg, #f9dda0, #e9b65b) !important;
  color: #142331;
  box-shadow: 0 7px 22px rgba(235, 187, 98, 0.18);
}
.theme-oudnieuw .btn-primary:hover { background: linear-gradient(135deg, #fff0c8, #f5cd7a) !important; box-shadow: 0 10px 28px rgba(235, 187, 98, 0.28); }
.theme-oudnieuw .btn-success { background: linear-gradient(135deg, #b3ebf2, #79cbdc); color: #102b37; box-shadow: 0 6px 20px rgba(121, 203, 220, 0.18); }
.theme-oudnieuw .btn-secondary { background: rgba(22, 51, 70, 0.9); border-color: rgba(179, 223, 235, 0.24); color: #e2f0f3; }
.theme-oudnieuw .btn-secondary:hover { background: #25465b; border-color: rgba(245, 205, 122, 0.48); }
.theme-oudnieuw .form-group input, .theme-oudnieuw .form-group select,
.theme-oudnieuw .form-group textarea, .theme-oudnieuw .filter-bar input,
.theme-oudnieuw .filter-bar select { border-color: rgba(174, 218, 234, 0.20); }
.theme-oudnieuw .console, .theme-oudnieuw .sync-console, .theme-oudnieuw .watch-console,
.theme-oudnieuw .global-console { background: rgba(4, 17, 29, 0.82); border-color: rgba(174, 218, 234, 0.16); }
.theme-oudnieuw .console-header, .theme-oudnieuw .modal-header { background: rgba(20, 45, 63, 0.95); }
.theme-oudnieuw .badge-accent { color: #f8d991; border-color: rgba(245, 205, 122, 0.30); }
.theme-oudnieuw .chip-filter { border-color: rgba(245, 205, 122, 0.25); }
.theme-oudnieuw .chip-apply:hover { background: rgba(245, 205, 122, 0.14); }
.theme-oudnieuw .chip-delete { border-left-color: rgba(245, 205, 122, 0.25); }
.theme-oudnieuw .btn-watch { background: linear-gradient(135deg, #f8d991, #96ddeb); color: #102638; }

@media (max-width: 600px) {
  .theme-oudnieuw .newyear-hero { min-height: 0; padding: 22px; border-radius: 14px; }
  .theme-oudnieuw .newyear-hero-art { flex-basis: 70px; height: 70px; }
  .theme-oudnieuw .newyear-hero-art::before { right: 17px; top: 7px; font-size: 55px; }
  .theme-oudnieuw .newyear-hero-art::after { top: 35px; font-size: 30px; }
  .theme-oudnieuw .newyear-firework { width: 150px; }
}
@media (max-width: 420px) {
  .theme-oudnieuw .newyear-hero-art { position: absolute; right: 12px; top: 10px; width: 70px; opacity: 0.28; }
  .theme-oudnieuw .newyear-hero-copy { max-width: 100%; }
}
@media (prefers-reduced-motion: no-preference) {
  .theme-oudnieuw .newyear-sky::before { animation: newyearSnow 24s linear infinite; }
  .theme-oudnieuw .newyear-firework { animation: newyearBloom 12s ease-in-out infinite; }
  .theme-oudnieuw .newyear-firework-two { animation-delay: -4s; }
  .theme-oudnieuw .newyear-firework-three { animation-delay: -8s; }
  .theme-oudnieuw .newyear-logo::before { animation: newyearSparkle 4s ease-in-out infinite; }
  .theme-oudnieuw .newyear-logo::after { animation: newyearSparkle 4s ease-in-out -2s infinite; }
  @keyframes newyearBloom { 0%, 100% { transform: scale(0.82); opacity: 0.08; } 45%, 60% { transform: scale(1.06); opacity: 0.24; } }
  @keyframes newyearSnow { from { transform: translateY(0); } to { transform: translateY(120px); } }
  @keyframes newyearSparkle { 0%, 100% { opacity: 0.55; transform: scale(0.85); } 50% { opacity: 1; transform: scale(1.12); } }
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
