import type { UiLanguage } from './types.js'
import { WEBUI_I18N } from './webui-i18n.js'

/**
 * Self-contained Apple Notes / Notion inspired bilingual (ZH / EN) local Web UI.
 * Zero external CDN dependencies, zero manual frontend build step, 100% plain language.
 */
export function renderWebUiHtml(initialLang: UiLanguage = 'zh'): string {
  const i18nJson = JSON.stringify(WEBUI_I18N).replace(/</g, '\\u003c')
  const t = WEBUI_I18N[initialLang]

  return `<!DOCTYPE html>
<html lang="${initialLang === 'en' ? 'en' : 'zh-CN'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${t['pageTitle']}</title>
  <style>
    :root {
      --bg: #f6f6f3;
      --surface: #ffffff;
      --surface-soft: #f0efe9;
      --surface-hover: #fafaf8;
      --border: rgba(24, 24, 27, 0.08);
      --border-strong: rgba(24, 24, 27, 0.14);
      --text: #1c1917;
      --text-secondary: #57534e;
      --text-muted: #78716c;
      --accent: #d97706;
      --accent-bg: rgba(217, 119, 6, 0.11);
      --accent-hover: #b45309;
      --blue: #2563eb;
      --blue-bg: rgba(37, 99, 235, 0.1);
      --purple: #7c3aed;
      --purple-bg: rgba(124, 58, 237, 0.1);
      --green: #059669;
      --green-bg: rgba(5, 150, 105, 0.12);
      --amber: #d97706;
      --amber-bg: rgba(217, 119, 6, 0.13);
      --red: #dc2626;
      --red-bg: rgba(220, 38, 38, 0.11);
      --mark-bg: #fef08a;
      --mark-text: #713f12;
      --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.04);
      --shadow-md: 0 6px 20px rgba(0, 0, 0, 0.06);
      --shadow-lg: 0 18px 48px rgba(0, 0, 0, 0.14);
      --radius-lg: 18px;
      --radius-md: 12px;
      --radius-sm: 8px;
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --bg: #202020;
        --surface: #2b2b2b;
        --surface-soft: #333333;
        --surface-hover: #3a3a3a;
        --border: rgba(255, 255, 255, 0.08);
        --border-strong: rgba(255, 255, 255, 0.15);
        --text: #f3f3f3;
        --text-secondary: #d4d4d4;
        --text-muted: #a3a3a3;
        --accent: #f59e0b;
        --accent-bg: rgba(245, 158, 11, 0.16);
        --accent-hover: #fbbf24;
        --blue: #60a5fa;
        --blue-bg: rgba(96, 165, 250, 0.15);
        --purple: #a78bfa;
        --purple-bg: rgba(167, 139, 250, 0.16);
        --green: #34d399;
        --green-bg: rgba(52, 211, 153, 0.15);
        --amber: #fbbf24;
        --amber-bg: rgba(251, 191, 36, 0.16);
        --red: #f87171;
        --red-bg: rgba(248, 113, 113, 0.16);
        --mark-bg: rgba(250, 204, 21, 0.28);
        --mark-text: #fef08a;
        --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.22);
        --shadow-md: 0 6px 18px rgba(0, 0, 0, 0.26);
        --shadow-lg: 0 16px 40px rgba(0, 0, 0, 0.4);
      }
    }

    :root[data-theme="dark"] {
      --bg: #202020;
      --surface: #2b2b2b;
      --surface-soft: #333333;
      --surface-hover: #3a3a3a;
      --border: rgba(255, 255, 255, 0.08);
      --border-strong: rgba(255, 255, 255, 0.15);
      --text: #f3f3f3;
      --text-secondary: #d4d4d4;
      --text-muted: #a3a3a3;
      --accent: #f59e0b;
      --accent-bg: rgba(245, 158, 11, 0.16);
      --accent-hover: #fbbf24;
      --blue: #60a5fa;
      --blue-bg: rgba(96, 165, 250, 0.15);
      --purple: #a78bfa;
      --purple-bg: rgba(167, 139, 250, 0.16);
      --green: #34d399;
      --green-bg: rgba(52, 211, 153, 0.15);
      --amber: #fbbf24;
      --amber-bg: rgba(251, 191, 36, 0.16);
      --red: #f87171;
      --red-bg: rgba(248, 113, 113, 0.16);
      --mark-bg: rgba(250, 204, 21, 0.28);
      --mark-text: #fef08a;
      --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.22);
      --shadow-md: 0 6px 18px rgba(0, 0, 0, 0.26);
      --shadow-lg: 0 16px 40px rgba(0, 0, 0, 0.4);
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
    }

    .container {
      max-width: 1080px;
      margin: 0 auto;
      padding: 26px 20px 72px;
    }
    :root.is-embedded .container {
      max-width: 100%;
      padding: 14px 16px 36px;
    }

    /* Header */
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 10px;
      flex-wrap: nowrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
      flex: 1;
      min-width: 0;
    }
    .brand-text {
      flex: 1;
      min-width: 0;
      overflow: hidden;
    }
    .brand-icon {
      width: 44px;
      height: 44px;
      border-radius: 14px;
      background: var(--accent-bg);
      display: grid;
      place-items: center;
      font-size: 22px;
      flex-shrink: 0;
    }
    .brand h1 {
      margin: 0;
      font-size: 20px;
      font-weight: 700;
      letter-spacing: -0.02em;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .brand p {
      margin: 2px 0 0;
      font-size: 12.5px;
      line-height: 1.4;
      color: var(--text-muted);
      white-space: normal;
      word-break: break-word;
    }

    .top-actions {
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }

    .sub-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 14px;
    }
    .sub-toolbar-group {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: nowrap;
      min-width: 0;
    }
    @media (max-width: 600px) {
      .topbar { flex-wrap: wrap; }
      .brand p { white-space: normal; }
    }

    select, input, textarea, button {
      font: inherit;
      color: inherit;
    }

    .folder-select {
      min-width: 128px;
      max-width: 185px;
      background: var(--surface);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-md);
      padding: 7px 12px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      box-shadow: var(--shadow-sm);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #chatSelect {
      min-width: 136px;
      max-width: 220px;
    }

    .btn {
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text);
      border-radius: var(--radius-md);
      padding: 8px 14px;
      font-size: 13.5px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
      flex-shrink: 0;
      transition: all 0.16s ease;
      box-shadow: var(--shadow-sm);
    }
    .btn:hover { background: var(--surface-hover); transform: translateY(-1px); }
    .btn:active { transform: translateY(0); }
    .btn-primary {
      background: var(--accent);
      border-color: transparent;
      color: #ffffff;
      font-weight: 600;
    }
    .btn-primary:hover { background: var(--accent-hover); color: #ffffff; }
    .btn-soft {
      background: var(--surface-soft);
      border-color: transparent;
      box-shadow: none;
    }
    .btn-soft:hover { background: var(--border); }
    .btn-danger {
      color: var(--red);
      border-color: transparent;
      background: var(--red-bg);
      box-shadow: none;
    }
    .btn-sm { padding: 6px 11px; font-size: 12.5px; border-radius: var(--radius-sm); }
    .icon-btn { width: 38px; height: 38px; padding: 0; justify-content: center; }
    .lang-btn { font-weight: 600; padding: 8px 12px; }

    /* Focus Mode Capsule Bar */
    .focus-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      padding: 11px 16px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      margin-bottom: 14px;
      box-shadow: var(--shadow-sm);
    }
    .focus-label {
      font-size: 13.5px;
      font-weight: 600;
      color: var(--text-secondary);
      margin-right: 4px;
    }
    .capsule {
      border: 1px solid var(--border-strong);
      background: var(--bg);
      color: var(--text);
      border-radius: 999px;
      padding: 6px 14px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.16s ease;
    }
    .capsule:hover { border-color: var(--accent); }
    .capsule.active {
      background: var(--text);
      color: var(--bg);
      border-color: var(--text);
      font-weight: 600;
    }
    .capsule-add {
      border-style: dashed;
      color: var(--text-muted);
      background: transparent;
    }

    /* 3-Column Status Grid */
    .status-grid {
      display: grid;
      grid-template-columns: 1.15fr 1.15fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
    }
    @media (max-width: 720px) {
      .status-grid { grid-template-columns: 1fr; }
    }

    .panel-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 16px 18px;
      box-shadow: var(--shadow-sm);
    }

    .health-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 9px;
    }
    .health-title { font-size: 14px; font-weight: 600; }
    .health-badge {
      padding: 2px 9px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    .health-easy { background: var(--green-bg); color: var(--green); }
    .health-moderate { background: var(--amber-bg); color: var(--amber); }
    .health-heavy { background: var(--red-bg); color: var(--red); }

    .meter-track {
      height: 9px;
      background: var(--surface-soft);
      border-radius: 999px;
      overflow: hidden;
      margin-bottom: 8px;
    }
    .meter-fill { height: 100%; border-radius: 999px; transition: width 0.35s ease; }
    .meter-easy { background: linear-gradient(90deg, #10b981, #34d399); }
    .meter-moderate { background: linear-gradient(90deg, #f59e0b, #fbbf24); }
    .meter-heavy { background: linear-gradient(90deg, #ef4444, #f87171); }
    .health-desc { font-size: 12.5px; color: var(--text-secondary); margin: 0; }

    /* Dual-Gear Switch */
    .gear-title { font-size: 14px; font-weight: 600; margin-bottom: 8px; }
    .gear-seg {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      background: var(--surface-soft);
      padding: 4px;
      border-radius: var(--radius-md);
      margin-bottom: 8px;
    }
    .gear-btn {
      border: none;
      background: transparent;
      border-radius: 9px;
      padding: 7px 8px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      color: var(--text-secondary);
      transition: all 0.16s ease;
    }
    .gear-btn.active {
      background: var(--surface);
      color: var(--text);
      box-shadow: var(--shadow-sm);
    }
    .gear-desc { font-size: 12px; color: var(--text-muted); margin: 0; }

    /* Privacy Shield */
    .shield-box { display: flex; flex-direction: column; justify-content: space-between; gap: 8px; }
    .shield-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
    .shield-title { font-size: 13.5px; font-weight: 600; }
    .shield-sub { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
    .shield-controls {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding-top: 8px;
      border-top: 1px dashed var(--border);
      font-size: 12px;
      color: var(--text-secondary);
    }

    .switch { position: relative; display: inline-block; width: 42px; height: 22px; flex-shrink: 0; }
    .switch input { opacity: 0; width: 0; height: 0; }
    .slider {
      position: absolute; cursor: pointer; inset: 0;
      background: var(--border-strong); border-radius: 999px; transition: 0.2s;
    }
    .slider:before {
      content: ""; position: absolute; height: 16px; width: 16px; left: 3px; bottom: 3px;
      background: #ffffff; border-radius: 50%; transition: 0.2s; box-shadow: 0 1px 3px rgba(0,0,0,0.2);
    }
    .switch input:checked + .slider { background: var(--green); }
    .switch input:checked + .slider:before { transform: translateX(20px); }

    /* Auto-Hiding Smart Banners (Clash + Habit Suggestions) */
    .smart-banner {
      display: none;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 12px;
      padding: 13px 18px;
      border-radius: var(--radius-md);
      margin-bottom: 12px;
      font-size: 14px;
    }
    .smart-banner.visible { display: flex; }
    .clash-banner {
      background: var(--red-bg);
      border: 1px solid var(--red);
      color: var(--text);
      cursor: pointer;
    }
    .habit-card {
      background: var(--purple-bg);
      border: 1px solid var(--purple);
      color: var(--text);
    }

    /* Search Bar */
    .search-bar-wrap { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 16px; }
    .search-box { flex: 1; min-width: 240px; position: relative; display: flex; align-items: center; }
    .search-icon { position: absolute; left: 16px; font-size: 15px; pointer-events: none; opacity: 0.7; }
    .search-input {
      width: 100%;
      background: var(--surface);
      border: 1px solid var(--border-strong);
      border-radius: 16px;
      padding: 12px 42px;
      font-size: 15px;
      box-shadow: var(--shadow-sm);
      outline: none;
    }
    .search-input:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-bg); }
    .search-clear {
      position: absolute; right: 12px; border: none; background: var(--surface-soft);
      width: 24px; height: 24px; border-radius: 50%; cursor: pointer;
      display: none; align-items: center; justify-content: center; font-size: 12px; color: var(--text-muted);
    }
    .search-clear.visible { display: inline-flex; }

    /* 5 Tabs */
    .tabs {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(155px, 1fr));
      gap: 9px;
      margin-bottom: 12px;
      align-items: stretch;
    }
    @media (max-width: 520px) {
      .tabs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    .tab-btn {
      text-align: left;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 11px 12px;
      width: 100%;
      cursor: pointer;
      transition: all 0.16s ease;
      display: flex;
      flex-direction: column;
      gap: 4px;
      min-width: 0;
    }
    .tab-btn:hover { background: var(--surface-hover); border-color: var(--border-strong); }
    .tab-btn.active { border-color: var(--accent); background: var(--accent-bg); }
    .tab-head {
      display: flex; align-items: center; justify-content: space-between; gap: 4px;
      width: 100%; min-width: 0;
      font-size: 13px; font-weight: 600; white-space: nowrap;
    }
    .tab-head > span:first-child {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .tab-count {
      font-size: 11.5px; font-weight: 600; padding: 1px 7px; border-radius: 999px;
      background: var(--surface-soft); color: var(--text-secondary); flex-shrink: 0;
    }
    .tab-btn.active .tab-count { background: var(--accent); color: #ffffff; }
    .tab-desc {
      font-size: 11.5px;
      color: var(--text-muted);
      line-height: 1.38;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }

    .section-banner {
      margin: 4px 2px 12px;
      font-size: 13px;
      color: var(--text-secondary);
    }

    /* Cards */
    .cards-list { display: flex; flex-direction: column; gap: 12px; }
    .memory-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-lg);
      padding: 17px 20px;
      box-shadow: var(--shadow-sm);
      transition: box-shadow 0.16s ease, border-color 0.16s ease;
    }
    .memory-card:hover { box-shadow: var(--shadow-md); border-color: var(--border-strong); }
    .card-top {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 8px; margin-bottom: 8px;
    }
    .card-title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
    .card-title { font-size: 15.5px; font-weight: 650; margin: 0; }
    .pill {
      display: inline-flex; align-items: center; gap: 4px;
      font-size: 12px; font-weight: 500; padding: 2px 9px; border-radius: 999px;
      background: var(--surface-soft); color: var(--text-secondary);
    }
    .pill-hot { background: var(--amber-bg); color: var(--amber); }
    .pill-normal { background: var(--green-bg); color: var(--green); }
    .pill-fading { background: var(--surface-soft); color: var(--text-muted); }
    .pill-match-high { background: var(--blue-bg); color: var(--blue); font-weight: 600; }
    .pill-match-mid { background: var(--surface-soft); color: var(--text-secondary); }
    .pill-shield { background: var(--green-bg); color: var(--green); font-weight: 600; }
    .pill-history { background: var(--accent-bg); color: var(--accent); cursor: pointer; border: none; }

    .card-content {
      margin: 0 0 13px;
      font-size: 14.5px;
      color: var(--text-secondary);
      white-space: pre-wrap;
      word-break: break-word;
    }
    .card-content mark, .card-title mark {
      background: var(--mark-bg); color: var(--mark-text); padding: 0 3px; border-radius: 4px;
    }

    /* Pitfall Two-Box Layout */
    .pitfall-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin-bottom: 13px;
    }
    @media (max-width: 680px) { .pitfall-grid { grid-template-columns: 1fr; } }
    .pitfall-box {
      border-radius: var(--radius-md);
      padding: 11px 13px;
      font-size: 13.5px;
    }
    .pitfall-warn { background: var(--red-bg); border: 1px solid rgba(220, 38, 38, 0.22); }
    .pitfall-fix { background: var(--green-bg); border: 1px solid rgba(5, 150, 105, 0.22); }
    .pitfall-label { font-size: 12px; font-weight: 700; margin-bottom: 4px; }

    .card-footer {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
      gap: 10px; padding-top: 10px; border-top: 1px solid var(--border);
    }
    .card-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 12px; color: var(--text-muted); }
    .card-actions { display: flex; flex-wrap: wrap; gap: 7px; }

    /* Empty State */
    .empty-state {
      background: var(--surface);
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius-lg);
      padding: 34px 22px;
      text-align: center;
    }
    .empty-icon { font-size: 36px; margin-bottom: 8px; }
    .empty-state h3 { margin: 0 0 6px; font-size: 16.5px; }
    .empty-state p { margin: 0 0 18px; font-size: 13.5px; color: var(--text-muted); }
    .examples-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 10px; text-align: left; margin-top: 14px;
    }
    .example-chip {
      background: var(--surface-soft); border: 1px solid var(--border);
      border-radius: var(--radius-md); padding: 11px 13px; cursor: pointer;
      transition: all 0.16s ease; font-size: 13px;
    }
    .example-chip:hover { border-color: var(--accent); background: var(--accent-bg); }
    .example-chip strong { display: block; font-size: 12px; color: var(--accent); margin-bottom: 3px; }

    /* Modals */
    .modal-backdrop {
      position: fixed; inset: 0; background: rgba(0, 0, 0, 0.45); backdrop-filter: blur(4px);
      display: none; align-items: center; justify-content: center; padding: 20px; z-index: 50;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: 100%; max-width: 620px; max-height: 88vh; overflow-y: auto;
      background: var(--surface); border: 1px solid var(--border);
      border-radius: 20px; padding: 22px; box-shadow: var(--shadow-lg);
    }
    .modal-wide { max-width: 760px; }
    .modal-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
    .modal-header h2 { margin: 0; font-size: 17.5px; }
    .form-group { margin-bottom: 13px; }
    .form-label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 5px; }
    .form-hint { font-size: 12px; color: var(--text-muted); font-weight: 400; margin-left: 6px; }
    .form-input, .form-textarea {
      width: 100%; background: var(--bg); border: 1px solid var(--border-strong);
      border-radius: var(--radius-md); padding: 9px 12px; font-size: 14px; outline: none;
    }
    .form-textarea { min-height: 96px; resize: vertical; }
    .form-input:focus, .form-textarea:focus { border-color: var(--accent); box-shadow: 0 0 0 3px var(--accent-bg); }

    .choice-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 7px; }
    @media (max-width: 580px) { .choice-grid { grid-template-columns: repeat(2, 1fr); } }
    .choice-card {
      border: 1px solid var(--border-strong); background: var(--bg);
      border-radius: var(--radius-md); padding: 9px; cursor: pointer; text-align: left; font-size: 12.5px;
    }
    .choice-card.selected { border-color: var(--accent); background: var(--accent-bg); font-weight: 600; }

    .clash-compare {
      display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin: 14px 0;
    }
    @media (max-width: 600px) { .clash-compare { grid-template-columns: 1fr; } }
    .clash-side {
      border: 1px solid var(--border-strong); border-radius: var(--radius-md);
      padding: 14px; background: var(--bg); display: flex; flex-direction: column; justify-content: space-between; gap: 10px;
    }

    .diff-card {
      border: 1px solid var(--border); border-radius: var(--radius-md);
      padding: 13px; margin-bottom: 10px; background: var(--bg);
    }
    .diff-card.current { border-color: var(--green); background: var(--green-bg); }
    .diff-label { font-size: 12px; font-weight: 700; margin-bottom: 5px; display: flex; justify-content: space-between; }

    .alert-box {
      padding: 11px 13px; border-radius: var(--radius-md); font-size: 13px;
      margin-bottom: 13px; display: none;
    }
    .alert-box.show { display: block; }
    .alert-warn { background: var(--amber-bg); color: var(--text); border: 1px solid var(--amber); }

    .modal-actions { display: flex; justify-content: flex-end; gap: 9px; margin-top: 16px; flex-wrap: wrap; }

    .toast {
      position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%) translateY(20px);
      background: #1c1917; color: #ffffff; padding: 11px 19px; border-radius: 999px;
      font-size: 13.5px; box-shadow: var(--shadow-lg); opacity: 0; pointer-events: none;
      transition: all 0.25s ease; z-index: 100; max-width: 90vw; text-align: center;
    }
    .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }

    /* ===== v1.2.0 Visual Polish & New Feature Styles ===== */
    .brand-icon {
      background: linear-gradient(135deg, rgba(245, 158, 11, 0.24), rgba(217, 119, 6, 0.08));
      border: 1px solid rgba(217, 119, 6, 0.22);
      box-shadow: 0 4px 14px rgba(217, 119, 6, 0.14);
    }
    .btn-primary {
      background: linear-gradient(135deg, #f59e0b, #d97706);
      border-color: transparent;
      color: #ffffff;
      box-shadow: 0 4px 12px rgba(217, 119, 6, 0.26);
    }
    .btn-primary:hover {
      background: linear-gradient(135deg, #fbbf24, #b45309);
      transform: translateY(-1px);
      box-shadow: 0 6px 16px rgba(217, 119, 6, 0.34);
    }
    .panel-card {
      box-shadow: var(--shadow-sm), inset 0 1px 0 rgba(255, 255, 255, 0.05);
      transition: border-color 160ms ease, box-shadow 160ms ease;
    }
    .panel-card:hover {
      border-color: var(--border-strong);
      box-shadow: var(--shadow-md);
    }
    .tabs .tab-btn {
      position: relative;
      overflow: hidden;
      transition: transform 150ms ease, border-color 150ms ease, box-shadow 150ms ease, background 150ms ease;
    }
    .tabs .tab-btn::before {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      top: 0;
      height: 3px;
      background: transparent;
      transition: background 180ms ease;
    }
    .tabs .tab-btn[data-group="permanent"].active::before { background: #d97706; }
    .tabs .tab-btn[data-group="project"].active::before { background: #2563eb; }
    .tabs .tab-btn[data-group="experience"].active::before { background: #7c3aed; }
    .tabs .tab-btn[data-group="pitfalls"].active::before { background: #059669; }
    .tabs .tab-btn[data-group="trash"].active::before { background: #78716c; }
    .tabs .tab-btn:hover { transform: translateY(-1px); }

    .memory-card {
      position: relative;
      border-left: 3.5px solid var(--accent);
      transition: transform 150ms ease, box-shadow 150ms ease, border-color 150ms ease;
    }
    .memory-card[data-group="project"] { border-left-color: var(--blue); }
    .memory-card[data-group="experience"] { border-left-color: var(--purple); }
    .memory-card[data-group="pitfalls"] { border-left-color: var(--green); }
    .memory-card:hover {
      transform: translateY(-1px);
      box-shadow: var(--shadow-md);
    }

    .modal-backdrop {
      backdrop-filter: blur(8px);
      -webkit-backdrop-filter: blur(8px);
    }
    .modal {
      animation: cortexModalIn 160ms ease-out;
    }
    @keyframes cortexModalIn {
      from { opacity: 0; transform: scale(0.97) translateY(6px); }
      to { opacity: 1; transform: scale(1) translateY(0); }
    }

    .review-banner {
      background: var(--blue-bg);
      border: 1px solid rgba(37, 99, 235, 0.28);
      color: var(--text);
    }
    .review-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px dashed var(--border);
      font-size: 12px;
      color: var(--text-secondary);
      cursor: pointer;
    }
    .view-seg {
      display: inline-flex;
      background: var(--surface-soft);
      border: 1px solid var(--border);
      border-radius: var(--radius-md);
      padding: 3px;
      gap: 2px;
      flex-shrink: 0;
    }
    .view-btn {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      font: inherit;
      font-size: 12.5px;
      font-weight: 500;
      padding: 6px 10px;
      border-radius: 9px;
      cursor: pointer;
      white-space: nowrap;
      transition: background 140ms ease, color 140ms ease, box-shadow 140ms ease;
    }
    .view-btn.active {
      background: var(--surface);
      color: var(--text);
      font-weight: 600;
      box-shadow: var(--shadow-sm);
    }
    .tag-strip {
      display: none;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin: -4px 0 14px;
    }
    .tag-strip.visible { display: flex; }
    .tag-chip {
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text-secondary);
      border-radius: 999px;
      padding: 4px 11px;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
      transition: all 140ms ease;
    }
    .tag-chip:hover { border-color: var(--border-strong); color: var(--text); }
    .tag-chip.active {
      background: var(--accent-bg);
      border-color: var(--accent);
      color: var(--accent);
      font-weight: 600;
    }
    .card-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-top: 8px;
    }
    .card-tag-pill {
      display: inline-flex;
      align-items: center;
      border: 1px solid var(--border);
      background: var(--surface-soft);
      color: var(--text-muted);
      border-radius: 999px;
      padding: 1px 8px;
      font-size: 11px;
      cursor: pointer;
    }
    .card-tag-pill:hover { color: var(--accent); border-color: var(--accent); }

    /* Timeline layout */
    .timeline-group {
      margin-bottom: 18px;
    }
    .timeline-date {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--text-muted);
      margin: 0 0 10px 4px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .timeline-rail {
      border-left: 2px solid var(--border-strong);
      margin-left: 10px;
      padding-left: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .timeline-item {
      position: relative;
    }
    .timeline-dot {
      position: absolute;
      left: -22px;
      top: 18px;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: var(--accent);
      border: 2px solid var(--bg);
      box-shadow: 0 0 0 1px var(--border-strong);
    }
    .timeline-dot[data-group="project"] { background: var(--blue); }
    .timeline-dot[data-group="experience"] { background: var(--purple); }
    .timeline-dot[data-group="pitfalls"] { background: var(--green); }

    /* Preview & Backup modals */
    .preview-section {
      border: 1px solid var(--border);
      background: var(--surface-soft);
      border-radius: var(--radius-md);
      padding: 12px 14px;
      margin-bottom: 12px;
    }
    .preview-section h4 {
      margin: 0 0 8px;
      font-size: 13px;
      font-weight: 700;
    }
    .preview-mini-item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 8px 10px;
      margin-bottom: 6px;
      font-size: 12.5px;
    }
    .preview-mini-item:last-child { margin-bottom: 0; }
    .backup-grid {
      display: grid;
      grid-template-columns: 1fr;
      gap: 10px;
      margin-top: 8px;
    }
    .review-card {
      border: 1px solid var(--border);
      background: var(--surface-soft);
      border-radius: var(--radius-md);
      padding: 12px 14px;
      margin-bottom: 10px;
    }
    .review-card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }
    .review-card-actions {
      display: flex;
      gap: 8px;
      margin-top: 10px;
      justify-content: flex-end;
    }
    .chat-control-bar {
      display: none;
      flex-wrap: wrap;
      align-items: center;
      gap: 12px;
      background: var(--surface);
      border: 1px solid rgba(37, 99, 235, 0.25);
      border-radius: var(--radius-md);
      padding: 10px 14px;
      margin-bottom: 14px;
      box-shadow: var(--shadow-sm);
      font-size: 13px;
    }
    .chat-control-bar.visible { display: flex; }
    .chat-control-title {
      font-weight: 600;
      color: var(--blue);
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .chat-toggle-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      color: var(--text-secondary);
    }
    .chat-persona-select {
      background: var(--surface-soft);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      padding: 4px 8px;
      font: inherit;
      font-size: 12.5px;
      color: var(--text);
    }

    /* ===== v1.5.0 Polish: Master Switch, Contradiction Clarity, Paused State, Templates & Activity ===== */
    .master-btn-on {
      border-color: rgba(5, 150, 105, 0.35);
      background: var(--green-bg);
      color: var(--green);
      font-weight: 600;
    }
    .master-btn-off {
      border-color: rgba(217, 119, 6, 0.45);
      background: var(--amber-bg);
      color: var(--amber);
      font-weight: 600;
    }
    .master-banner {
      background: var(--amber-bg);
      border: 1px solid var(--amber);
      color: var(--text);
    }
    .focus-bar.is-overridden {
      opacity: 0.78;
      border-style: dashed;
    }
    .focus-override-note {
      font-size: 12px;
      font-weight: 600;
      color: var(--blue);
      margin-left: auto;
    }
    .focus-override-note:empty { display: none; }
    .memory-card.is-paused {
      opacity: 0.68;
      border-style: dashed;
    }
    .pill-paused {
      background: var(--amber-bg);
      color: var(--amber);
      font-weight: 600;
    }
    .folder-select:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
    .template-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: 10px;
    }
    .template-card {
      border: 1px solid var(--border);
      background: var(--surface-soft);
      border-radius: var(--radius-md);
      padding: 13px 14px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 9px;
    }
    .template-card-head {
      display: flex;
      align-items: center;
      gap: 7px;
      font-weight: 650;
      font-size: 14px;
    }
    .template-card-desc {
      font-size: 12.5px;
      color: var(--text-secondary);
      margin-top: 2px;
    }
    .activity-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .activity-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      background: var(--surface-soft);
      border: 1px solid var(--border);
      font-size: 13px;
    }
    .activity-time {
      font-size: 11.5px;
      color: var(--text-muted);
      white-space: nowrap;
      flex-shrink: 0;
    }
  </style>
</head>
<body>
  <div class="container">
    <!-- Top Header -->
    <header class="topbar">
      <div class="brand">
        <div class="brand-icon">🧠</div>
        <div class="brand-text">
          <h1 id="brandTitle">${t['brandTitle']}</h1>
          <p id="brandSub">${t['brandSub']}</p>
        </div>
      </div>
      <div class="top-actions">
        <button id="langToggle" class="btn lang-btn">${t['langSwitchBtn']}</button>
        <button id="themeToggle" class="btn icon-btn">🌓</button>
        <button id="openAddBtn" class="btn btn-primary">${t['addBtn']}</button>
      </div>
    </header>

    <!-- Dedicated Fixed Sub-Toolbar (Workspace / Chat selectors + Master / Templates / Activity / AI View / Backup) -->
    <div class="sub-toolbar">
      <div class="sub-toolbar-group">
        <select id="folderSelect" class="folder-select"><option value="global">${t['folderGlobalOption']}</option></select>
        <select id="chatSelect" class="folder-select" title="${t['chatSelectTitle']}"><option value="">${t['chatAllOption']}</option></select>
      </div>
      <div class="sub-toolbar-group" style="flex-wrap:wrap;">
        <button id="masterToggleBtn" class="btn btn-sm master-btn-on">${t['masterOnBtn']}</button>
        <button id="templatesBtn" class="btn btn-sm" title="${t['templatesBtnTitle']}">${t['templatesBtn']}</button>
        <button id="activityBtn" class="btn btn-sm" title="${t['activityBtnTitle']}">${t['activityBtn']}</button>
        <button id="previewAiBtn" class="btn btn-sm">${t['previewAiBtn']}</button>
        <button id="backupBtn" class="btn btn-sm">${t['backupBtn']}</button>
      </div>
    </div>

    <!-- Auto-Hiding Global Pause Banner -->
    <div id="masterPausedBanner" class="smart-banner master-banner">
      <strong id="masterPausedBannerText">${t['masterPausedBanner']}</strong>
      <button type="button" class="btn btn-primary btn-sm" id="masterResumeBannerBtn">${t['masterResumeBtn']}</button>
    </div>

    <!-- Focus Mode Capsules -->
    <section class="focus-bar" id="focusBar">
      <span class="focus-label" id="focusLabel">${t['focusLabel']}</span>
      <div id="personaCapsules" style="display:flex;flex-wrap:wrap;gap:8px;"></div>
      <button id="openPersonaBtn" class="capsule capsule-add">${t['addPersonaBtn']}</button>
      <span id="focusOverrideNote" class="focus-override-note"></span>
    </section>

    <!-- Per-Chat Memory Control Bar (shown only when a single chat is selected) -->
    <section class="chat-control-bar" id="chatControlBar">
      <span id="chatBarLabel" style="color:var(--text-muted);">${t['chatBarLabel']}</span>
      <span id="chatBarTitle" class="chat-control-title"></span>
      <label class="chat-toggle-label">
        <input type="checkbox" id="chatPauseToggle" />
        <span id="chatPauseLabel">${t['chatPauseLabel']}</span>
      </label>
      <label class="chat-toggle-label">
        <span id="chatPersonaLabel">${t['chatPersonaLabel']}</span>
        <select id="chatPersonaSelect" class="chat-persona-select"></select>
      </label>
      <label class="chat-toggle-label">
        <input type="checkbox" id="chatOnlyToggle" />
        <span id="chatOnlyLabel">${t['chatOnlyToggle']}</span>
      </label>
    </section>

    <!-- 3-Column Status Strip -->
    <section class="status-grid">
      <!-- Brain Load -->
      <div class="panel-card">
        <div class="health-head">
          <div class="health-title" id="healthHeadline">${t['healthPrefix']}${t['healthEasy']}</div>
          <span class="health-badge health-easy" id="healthBadge">${t['healthEasy']}</span>
        </div>
        <div class="meter-track">
          <div class="meter-fill meter-easy" id="healthMeter" style="width: 12%;"></div>
        </div>
        <p class="health-desc" id="healthDesc">${t['healthEasyDesc']}</p>
      </div>

      <!-- Dual-Gear Hybrid Engine Switch -->
      <div class="panel-card">
        <div class="gear-title" id="engineTitle">${t['engineTitle']}</div>
        <div class="gear-seg">
          <button type="button" id="gearFastBtn" class="gear-btn active">${t['engineFastBtn']}</button>
          <button type="button" id="gearSmartBtn" class="gear-btn">${t['engineSmartBtn']}</button>
        </div>
        <p class="gear-desc" id="engineDesc">${t['engineFastDesc']}</p>
      </div>

      <!-- Secret Shield -->
      <div class="panel-card shield-box">
        <div class="shield-row">
          <div>
            <div class="shield-title" id="shieldHeadline">${t['shieldOn']}</div>
            <div class="shield-sub" id="shieldSub">${t['shieldOnSub']}</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="privacyEnabledToggle" checked />
            <span class="slider"></span>
          </label>
        </div>
        <div class="shield-controls">
          <span id="shieldCounter">${t['shieldZero']}</span>
          <label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;">
            <input type="checkbox" id="privacyStrictToggle" />
            <span id="shieldStrictLabel">${t['shieldStrictLabel']}</span>
          </label>
        </div>
        <label class="review-row">
          <input type="checkbox" id="reviewBeforeSaveToggle" />
          <span id="reviewToggleLabel">${t['reviewToggleLabel']}</span>
        </label>
      </div>
    </section>

    <!-- Auto-Hiding Smart Banners (Zero space when empty!) -->
    <div id="reviewBanner" class="smart-banner review-banner">
      <strong id="reviewBannerText"></strong>
      <button type="button" class="btn btn-primary btn-sm" id="reviewOpenBtn">${t['reviewBannerAction']}</button>
    </div>

    <div id="clashBanner" class="smart-banner clash-banner">
      <strong id="clashBannerText"></strong>
      <button type="button" class="btn btn-sm btn-danger" id="clashOpenBtn">${t['clashBannerAction']}</button>
    </div>

    <div id="habitBanner" class="smart-banner habit-card">
      <div id="habitText" style="flex:1;min-width:220px;font-weight:500;"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-primary btn-sm" id="habitAcceptBtn">${t['habitAccept']}</button>
        <button type="button" class="btn btn-soft btn-sm" id="habitDismissBtn">${t['habitDismiss']}</button>
      </div>
    </div>

    <!-- Search, View Toggle & Tidy Bar -->
    <section class="search-bar-wrap">
      <div class="search-box">
        <span class="search-icon">🔍</span>
        <input id="searchInput" class="search-input" type="text" placeholder="${t['searchPlaceholder']}" autocomplete="off" />
        <button id="searchClear" class="search-clear">✕</button>
      </div>
      <div class="view-seg">
        <button type="button" id="viewCardsBtn" class="view-btn active">${t['viewCards']}</button>
        <button type="button" id="viewTimelineBtn" class="view-btn">${t['viewTimeline']}</button>
      </div>
      <button id="tidyBtn" class="btn">${t['tidyBtn']}</button>
    </section>
    <div id="tagFilterStrip" class="tag-strip"></div>

    <!-- 5 Category Tabs -->
    <nav class="tabs" id="tabBar">
      <button class="tab-btn active" data-group="permanent">
        <div class="tab-head"><span id="tabPermanent">${t['tabPermanent']}</span><span class="tab-count" id="count-permanent">0</span></div>
        <div class="tab-desc" id="tabPermanentDesc">${t['tabPermanentDesc']}</div>
      </button>
      <button class="tab-btn" data-group="project">
        <div class="tab-head"><span id="tabProject">${t['tabProject']}</span><span class="tab-count" id="count-project">0</span></div>
        <div class="tab-desc" id="tabProjectDesc">${t['tabProjectDesc']}</div>
      </button>
      <button class="tab-btn" data-group="experience">
        <div class="tab-head"><span id="tabExperience">${t['tabExperience']}</span><span class="tab-count" id="count-experience">0</span></div>
        <div class="tab-desc" id="tabExperienceDesc">${t['tabExperienceDesc']}</div>
      </button>
      <button class="tab-btn" data-group="pitfalls">
        <div class="tab-head"><span id="tabPitfalls">${t['tabPitfalls']}</span><span class="tab-count" id="count-pitfalls">0</span></div>
        <div class="tab-desc" id="tabPitfallsDesc">${t['tabPitfallsDesc']}</div>
      </button>
      <button class="tab-btn" data-group="trash">
        <div class="tab-head"><span id="tabTrash">${t['tabTrash']}</span><span class="tab-count" id="count-trash">0</span></div>
        <div class="tab-desc" id="tabTrashDesc">${t['tabTrashDesc']}</div>
      </button>
    </nav>

    <div class="section-banner" id="sectionBanner"></div>
    <main id="cardsContainer" class="cards-list"></main>
  </div>

  <!-- Add / Edit Modal -->
  <div class="modal-backdrop" id="editorModal">
    <div class="modal">
      <div class="modal-header">
        <h2 id="editorTitle">${t['editorAddTitle']}</h2>
        <button class="btn btn-soft btn-sm" id="closeEditorBtn">${t['closeBtn']}</button>
      </div>
      <div id="editorAlert" class="alert-box alert-warn"></div>

      <div class="form-group">
        <label class="form-label" id="fieldGroupLabel">${t['fieldGroupLabel']}</label>
        <div class="choice-grid" id="groupChoices">
          <button type="button" class="choice-card selected" data-val="permanent"><span id="choicePermanent">${t['choicePermanent']}</span><br><span id="choicePermanentSub" style="font-size:11px;color:var(--text-muted);font-weight:400;">${t['choicePermanentSub']}</span></button>
          <button type="button" class="choice-card" data-val="project"><span id="choiceProject">${t['choiceProject']}</span><br><span id="choiceProjectSub" style="font-size:11px;color:var(--text-muted);font-weight:400;">${t['choiceProjectSub']}</span></button>
          <button type="button" class="choice-card" data-val="experience"><span id="choiceExperience">${t['choiceExperience']}</span><br><span id="choiceExperienceSub" style="font-size:11px;color:var(--text-muted);font-weight:400;">${t['choiceExperienceSub']}</span></button>
          <button type="button" class="choice-card" data-val="pitfalls"><span id="choicePitfall">${t['choicePitfall']}</span><br><span id="choicePitfallSub" style="font-size:11px;color:var(--text-muted);font-weight:400;">${t['choicePitfallSub']}</span></button>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
        <div class="form-group">
          <label class="form-label" id="fieldScopeLabel">${t['fieldScopeLabel']}</label>
          <select id="scopeSelect" class="form-input"></select>
        </div>
        <div class="form-group">
          <label class="form-label" id="fieldPersonaLabel">${t['fieldPersonaLabel']}</label>
          <select id="personaSelect" class="form-input"></select>
        </div>
      </div>

      <div class="form-group">
        <label class="form-label"><span id="fieldTitleLabel">${t['fieldTitleLabel']}</span><span class="form-hint" id="fieldTitleHint">${t['fieldTitleHint']}</span></label>
        <input id="inputTitle" class="form-input" type="text" />
      </div>
      <div class="form-group">
        <label class="form-label" id="fieldTagsLabel">${t['fieldTagsLabel']}</label>
        <input id="inputTags" class="form-input" type="text" placeholder="${t['fieldTagsPlaceholder']}" />
      </div>

      <div id="pitfallFieldsWrap" style="display:none;">
        <div class="form-group">
          <label class="form-label" id="fieldTriggerLabel">${t['fieldTriggerLabel']}</label>
          <input id="inputTrigger" class="form-input" type="text" />
        </div>
        <div class="form-group">
          <label class="form-label" id="fieldFixLabel">${t['fieldFixLabel']}</label>
          <input id="inputFix" class="form-input" type="text" />
        </div>
      </div>

      <div class="form-group" id="contentFieldWrap">
        <label class="form-label" id="fieldContentLabel">${t['fieldContentLabel']}</label>
        <textarea id="inputContent" class="form-textarea"></textarea>
      </div>

      <div id="quickExamplesWrap" class="form-group">
        <label class="form-label" id="quickExamplesLabel" style="font-size:12px;color:var(--text-muted);">${t['quickExamplesLabel']}</label>
        <div class="examples-grid" id="modalExamples"></div>
      </div>

      <div class="modal-actions">
        <button class="btn btn-soft" id="cancelEditorBtn">${t['cancelBtn']}</button>
        <button class="btn btn-primary" id="saveEditorBtn">${t['saveBtn']}</button>
      </div>
    </div>
  </div>

  <!-- History Modal -->
  <div class="modal-backdrop" id="historyModal">
    <div class="modal">
      <div class="modal-header">
        <h2 id="historyModalTitle">${t['historyModalTitle']}</h2>
        <button class="btn btn-soft btn-sm" id="closeHistoryBtn">${t['closeBtn']}</button>
      </div>
      <p id="historyModalDesc" style="margin:0 0 14px;font-size:13.5px;color:var(--text-secondary);">${t['historyModalDesc']}</p>
      <div id="historyList"></div>
    </div>
  </div>

  <!-- Clashing Rules Modal -->
  <div class="modal-backdrop" id="clashModal">
    <div class="modal modal-wide">
      <div class="modal-header">
        <h2 id="clashModalTitle">${t['clashModalTitle']}</h2>
        <button class="btn btn-soft btn-sm" id="closeClashBtn">${t['closeBtn']}</button>
      </div>
      <p id="clashModalDesc" style="margin:0 0 12px;font-size:13.5px;color:var(--text-secondary);">${t['clashModalDesc']}</p>
      <div id="clashContent"></div>
    </div>
  </div>

  <!-- New Focus Mode Modal -->
  <div class="modal-backdrop" id="personaModal">
    <div class="modal" style="max-width:440px;">
      <div class="modal-header">
        <h2 id="personaModalTitle">${t['personaModalTitle']}</h2>
        <button class="btn btn-soft btn-sm" id="closePersonaBtn">${t['closeBtn']}</button>
      </div>
      <div class="form-group">
        <label class="form-label" id="personaIconLabel">${t['personaIconLabel']}</label>
        <input id="inputPersonaIcon" class="form-input" type="text" value="🎨" maxlength="4" />
      </div>
      <div class="form-group">
        <label class="form-label" id="personaNameLabel">${t['personaNameLabel']}</label>
        <input id="inputPersonaName" class="form-input" type="text" />
      </div>
      <div class="modal-actions">
        <button class="btn btn-soft" id="cancelPersonaBtn">${t['cancelBtn']}</button>
        <button class="btn btn-primary" id="createPersonaBtn">${t['personaCreateBtn']}</button>
      </div>
    </div>
  </div>

  <!-- Preview AI View Modal -->
  <div class="modal-backdrop" id="previewModal">
    <div class="modal modal-wide">
      <div class="modal-header">
        <h2 id="previewModalTitle">${t['previewModalTitle']}</h2>
        <button class="btn btn-soft btn-sm" id="closePreviewBtn">${t['closeBtn']}</button>
      </div>
      <p id="previewModalDesc" style="margin:0 0 12px;font-size:13px;color:var(--text-secondary);">${t['previewModalDesc']}</p>
      <div class="form-group">
        <label class="form-label" id="previewTestLabel">${t['previewTestLabel']}</label>
        <div style="display:flex;gap:8px;">
          <input id="previewQueryInput" class="form-input" type="text" placeholder="${t['previewTestPlaceholder']}" />
          <button type="button" class="btn btn-primary" id="previewTestBtn">${t['previewTestBtn']}</button>
        </div>
      </div>
      <div id="previewContent"></div>
    </div>
  </div>

  <!-- Pending Review Queue Modal -->
  <div class="modal-backdrop" id="reviewModal">
    <div class="modal modal-wide">
      <div class="modal-header">
        <h2 id="reviewModalTitle">${t['reviewModalTitle']}</h2>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary btn-sm" id="reviewApproveAllBtn">${t['reviewApproveAll']}</button>
          <button class="btn btn-soft btn-sm" id="closeReviewBtn">${t['closeBtn']}</button>
        </div>
      </div>
      <p id="reviewModalDesc" style="margin:0 0 12px;font-size:13px;color:var(--text-secondary);">${t['reviewModalDesc']}</p>
      <div id="reviewContent"></div>
    </div>
  </div>

  <!-- Backup & Restore Modal -->
  <div class="modal-backdrop" id="backupModal">
    <div class="modal" style="max-width:460px;">
      <div class="modal-header">
        <h2 id="backupModalTitle">${t['backupModalTitle']}</h2>
        <button class="btn btn-soft btn-sm" id="closeBackupBtn">${t['closeBtn']}</button>
      </div>
      <p id="backupModalDesc" style="margin:0 0 12px;font-size:13px;color:var(--text-secondary);">${t['backupModalDesc']}</p>
      <div class="backup-grid">
        <button type="button" class="btn btn-primary" id="exportJsonBtn">${t['exportJsonBtn']}</button>
        <button type="button" class="btn" id="exportMdBtn">${t['exportMdBtn']}</button>
        <button type="button" class="btn btn-soft" id="importJsonBtn">${t['importJsonBtn']}</button>
        <input id="importFileInput" type="file" accept=".json,application/json" style="display:none;" />
      </div>
    </div>
  </div>

  <!-- Curated Rule Templates Modal -->
  <div class="modal-backdrop" id="templatesModal">
    <div class="modal modal-wide">
      <div class="modal-header">
        <h2 id="templatesModalTitle">${t['templatesModalTitle']}</h2>
        <button class="btn btn-soft btn-sm" id="closeTemplatesBtn">${t['closeBtn']}</button>
      </div>
      <p id="templatesModalDesc" style="margin:0 0 14px;font-size:13px;color:var(--text-secondary);">${t['templatesModalDesc']}</p>
      <div id="templatesList" class="template-grid"></div>
    </div>
  </div>

  <!-- Recent Memory Activity Modal -->
  <div class="modal-backdrop" id="activityModal">
    <div class="modal modal-wide">
      <div class="modal-header">
        <h2 id="activityModalTitle">${t['activityModalTitle']}</h2>
        <button class="btn btn-soft btn-sm" id="closeActivityBtn">${t['closeBtn']}</button>
      </div>
      <p id="activityModalDesc" style="margin:0 0 14px;font-size:13px;color:var(--text-secondary);">${t['activityModalDesc']}</p>
      <div id="activityList" class="activity-list"></div>
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    const I18N = ${i18nJson};
    const storedLang = (typeof localStorage !== 'undefined' && localStorage.getItem('cortex_ui_lang')) || '${initialLang}';

    const state = {
      lang: storedLang === 'en' ? 'en' : 'zh',
      activeGroup: 'permanent',
      activeFolder: '',
      activeSession: '',
      onlyThisChat: false,
      activeTag: '',
      viewMode: 'cards',
      query: '',
      editingId: null,
      selectedModalGroup: 'permanent',
      overview: null,
      items: []
    };

    const $ = (id) => document.getElementById(id);
    const tr = (key) => (I18N[state.lang] && I18N[state.lang][key]) || I18N.zh[key] || key;

    function getExamples() {
      return [
        { group: 'permanent', scope: 'global', label: tr('ex1Label'), title: tr('ex1Title'), content: tr('ex1Content') },
        { group: 'permanent', scope: 'global', label: tr('ex2Label'), title: tr('ex2Title'), content: tr('ex2Content') },
        { group: 'project', scope: 'folder', label: tr('ex3Label'), title: tr('ex3Title'), content: tr('ex3Content') }
      ];
    }

    function showToast(msg) {
      const el = $('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(el._timer);
      el._timer = setTimeout(() => el.classList.remove('show'), 3400);
    }

    function escapeHtml(str) {
      return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function highlightText(text, query) {
      const safe = escapeHtml(text);
      const q = (query || '').trim();
      if (!q) return safe;
      const tokens = q.split(/\\s+/).filter(t => t.length >= 1).slice(0, 6);
      if (tokens.length === 0) return safe;
      const pattern = tokens.map(t => t.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&')).join('|');
      try { return safe.replace(new RegExp('(' + pattern + ')', 'gi'), '<mark>$1</mark>'); } catch { return safe; }
    }

    function formatTime(ts) {
      if (!ts) return '';
      const d = new Date(ts);
      const pad = n => String(n).padStart(2, '0');
      return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
    }

    function applyStaticTranslations() {
      document.documentElement.lang = state.lang === 'en' ? 'en' : 'zh-CN';
      document.title = tr('pageTitle');
      const ids = [
        'brandTitle','brandSub','focusLabel','engineTitle','shieldStrictLabel',
        'tabPermanent','tabPermanentDesc','tabProject','tabProjectDesc',
        'tabExperience','tabExperienceDesc','tabPitfalls','tabPitfallsDesc','tabTrash','tabTrashDesc',
        'fieldGroupLabel','choicePermanent','choicePermanentSub','choiceProject','choiceProjectSub',
        'choiceExperience','choiceExperienceSub','choicePitfall','choicePitfallSub',
        'fieldScopeLabel','fieldPersonaLabel','fieldTitleLabel','fieldTitleHint',
        'fieldTriggerLabel','fieldFixLabel','fieldContentLabel','quickExamplesLabel',
        'historyModalTitle','historyModalDesc','clashModalTitle','clashModalDesc',
        'personaModalTitle','personaIconLabel','personaNameLabel',
        'reviewToggleLabel','reviewModalTitle','reviewModalDesc',
        'previewModalTitle','previewModalDesc','previewTestLabel',
        'fieldTagsLabel','backupModalTitle','backupModalDesc',
        'templatesModalTitle','templatesModalDesc','activityModalTitle','activityModalDesc'
      ];
      for (const id of ids) {
        const el = $(id);
        if (el) el.textContent = tr(id);
      }
      $('templatesBtn').textContent = tr('templatesBtn');
      $('templatesBtn').title = tr('templatesBtnTitle');
      $('activityBtn').textContent = tr('activityBtn');
      $('activityBtn').title = tr('activityBtnTitle');
      $('closeTemplatesBtn').textContent = tr('closeBtn');
      $('closeActivityBtn').textContent = tr('closeBtn');
      $('masterPausedBannerText').textContent = tr('masterPausedBanner');
      $('masterResumeBannerBtn').textContent = tr('masterResumeBtn');
      $('previewAiBtn').textContent = tr('previewAiBtn');
      $('previewAiBtn').title = tr('previewAiBtnTitle');
      $('backupBtn').textContent = tr('backupBtn');
      $('backupBtn').title = tr('backupBtnTitle');
      $('reviewOpenBtn').textContent = tr('reviewBannerAction');
      $('reviewApproveAllBtn').textContent = tr('reviewApproveAll');
      $('closeReviewBtn').textContent = tr('closeBtn');
      $('closePreviewBtn').textContent = tr('closeBtn');
      $('previewTestBtn').textContent = tr('previewTestBtn');
      $('previewQueryInput').placeholder = tr('previewTestPlaceholder');
      $('closeBackupBtn').textContent = tr('closeBtn');
      $('exportJsonBtn').textContent = tr('exportJsonBtn');
      $('exportMdBtn').textContent = tr('exportMdBtn');
      $('importJsonBtn').textContent = tr('importJsonBtn');
      $('viewCardsBtn').textContent = tr('viewCards');
      $('viewTimelineBtn').textContent = tr('viewTimeline');
      $('inputTags').placeholder = tr('fieldTagsPlaceholder');
      $('langToggle').textContent = tr('langSwitchBtn');
      $('langToggle').title = tr('langSwitchTitle');
      $('themeToggle').title = tr('themeToggleTitle');
      $('folderSelect').title = tr('folderSelectTitle');
      $('openAddBtn').textContent = tr('addBtn');
      $('openPersonaBtn').textContent = tr('addPersonaBtn');
      $('gearFastBtn').textContent = tr('engineFastBtn');
      $('gearSmartBtn').textContent = tr('engineSmartBtn');
      $('searchInput').placeholder = tr('searchPlaceholder');
      $('tidyBtn').textContent = tr('tidyBtn');
      $('tidyBtn').title = tr('tidyBtnTitle');
      $('clashOpenBtn').textContent = tr('clashBannerAction');
      $('habitAcceptBtn').textContent = tr('habitAccept');
      $('habitDismissBtn').textContent = tr('habitDismiss');
      $('closeEditorBtn').textContent = tr('closeBtn');
      $('cancelEditorBtn').textContent = tr('cancelBtn');
      $('saveEditorBtn').textContent = tr('saveBtn');
      $('closeHistoryBtn').textContent = tr('closeBtn');
      $('closeClashBtn').textContent = tr('closeBtn');
      $('closePersonaBtn').textContent = tr('closeBtn');
      $('cancelPersonaBtn').textContent = tr('cancelBtn');
      $('createPersonaBtn').textContent = tr('personaCreateBtn');
      $('inputTitle').placeholder = tr('fieldTitlePlaceholder');
      $('inputContent').placeholder = tr('fieldContentPlaceholder');
      $('inputTrigger').placeholder = tr('fieldTriggerPlaceholder');
      $('inputFix').placeholder = tr('fieldFixPlaceholder');
      $('inputPersonaName').placeholder = tr('personaNamePlaceholder');

      populateScopeSelect(null);
      $('chatSelect').title = state.activeFolder === 'global' ? tr('chatDisabledGlobalTitle') : tr('chatSelectTitle');
      $('chatBarLabel').textContent = tr('chatBarLabel');
      $('chatPauseLabel').textContent = tr('chatPauseLabel');
      $('chatPersonaLabel').textContent = tr('chatPersonaLabel');
      $('chatOnlyLabel').textContent = tr('chatOnlyToggle');

      $('modalExamples').innerHTML = getExamples().map((ex, idx) =>
        '<button type="button" class="example-chip" onclick="useExample(' + idx + ')"><strong>' + escapeHtml(ex.label) + '</strong>' + escapeHtml(ex.title) + '</button>'
      ).join('');
    }

    const API_BASE = (() => {
      try {
        const p = String(window.location.pathname || '/');
        const idx = p.indexOf('/dsh-memory-cortex');
        if (idx >= 0) return p.slice(0, idx) + '/dsh-memory-cortex';
      } catch {}
      return '';
    })();

    async function api(path, options) {
      const sep = path.includes('?') ? '&' : '?';
      const res = await fetch(API_BASE + path + sep + 'lang=' + state.lang, {
        headers: { 'Content-Type': 'application/json' },
        ...options
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || (state.lang === 'en' ? 'Something went wrong, please try again.' : '操作暂时没成功，请稍后再试'));
      }
      return data;
    }

    async function refreshAll() {
      const folderParam = encodeURIComponent(state.activeFolder || '');
      const sessionParam = state.activeSession ? '&session=' + encodeURIComponent(state.activeSession) : '';
      const ov = await api('/api/overview?folder=' + folderParam + sessionParam);
      state.overview = ov;
      if (!state.activeFolder && ov.currentFolderKey) {
        state.activeFolder = ov.currentFolderKey;
      }
      renderOverview(ov);
      await refreshList();
    }

    function renderOverview(ov) {
      // Master memory switch & paused banner
      const masterOn = ov.masterEnabled !== false;
      const mBtn = $('masterToggleBtn');
      mBtn.textContent = masterOn ? tr('masterOnBtn') : tr('masterOffBtn');
      mBtn.className = 'btn btn-sm ' + (masterOn ? 'master-btn-on' : 'master-btn-off');
      $('masterPausedBanner').classList.toggle('visible', !masterOn);

      // Folder dropdown
      const sel = $('folderSelect');
      const opts = ov.folders.map(f => '<option value="' + escapeHtml(f.key) + '">📂 ' + escapeHtml(f.name) + '</option>');
      opts.push('<option value="global">' + escapeHtml(tr('folderGlobalOption')) + '</option>');
      sel.innerHTML = opts.join('');
      sel.value = state.activeFolder || ov.currentFolderKey || 'global';
      const isGlobalView = sel.value === 'global';

      // Focus Mode capsules
      const caps = $('personaCapsules');
      caps.innerHTML = (ov.personas || []).map(p => {
        const label = state.lang === 'en' ? p.nameEn : p.nameZh;
        const active = p.id === ov.activePersona ? ' active' : '';
        return '<button type="button" class="capsule' + active + '" onclick="switchPersona(\\'' + escapeHtml(p.id) + '\\')">' + escapeHtml(p.icon + ' ' + label) + '</button>';
      }).join('');

      // Persona dropdown in editor modal
      const pSel = $('personaSelect');
      const pOpts = ['<option value="all">' + escapeHtml(tr('personaAll')) + '</option>'];
      for (const p of ov.personas || []) {
        const label = state.lang === 'en' ? p.nameEn : p.nameZh;
        pOpts.push('<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.icon + ' ' + label) + '</option>');
      }
      pSel.innerHTML = pOpts.join('');

      // Per-chat selector dropdown & control bar (synced with folderSelect so no contradiction)
      const cSel = $('chatSelect');
      const sessions = ov.sessions || [];
      const cOpts = ['<option value="">' + escapeHtml(tr('chatAllOption')) + '</option>'];
      for (const s of sessions) {
        const prefix = s.memoryPaused ? '🔇 ' : '💬 ';
        cOpts.push('<option value="' + escapeHtml(s.sessionId) + '">' + escapeHtml(prefix + s.title) + '</option>');
      }
      cSel.innerHTML = cOpts.join('');
      if (isGlobalView) {
        state.activeSession = '';
        state.onlyThisChat = false;
        cSel.value = '';
        cSel.disabled = true;
        cSel.title = tr('chatDisabledGlobalTitle');
      } else {
        cSel.disabled = false;
        cSel.title = tr('chatSelectTitle');
        if (state.activeSession && sessions.some(s => s.sessionId === state.activeSession)) {
          cSel.value = state.activeSession;
        } else if (state.activeSession) {
          state.activeSession = '';
          state.onlyThisChat = false;
          cSel.value = '';
        }
      }

      const chatBar = $('chatControlBar');
      const curSess = isGlobalView ? null : ov.selectedSession;
      if (curSess) {
        $('chatBarTitle').textContent = '💬 ' + curSess.title;
        $('chatPauseToggle').checked = Boolean(curSess.memoryPaused);
        $('chatOnlyToggle').checked = Boolean(state.onlyThisChat);
        const cpSel = $('chatPersonaSelect');
        const cpOpts = ['<option value="follow">' + escapeHtml(tr('chatPersonaFollow')) + '</option>'];
        for (const p of ov.personas || []) {
          const label = state.lang === 'en' ? p.nameEn : p.nameZh;
          cpOpts.push('<option value="' + escapeHtml(p.id) + '">' + escapeHtml(p.icon + ' ' + label) + '</option>');
        }
        cpSel.innerHTML = cpOpts.join('');
        cpSel.value = curSess.personaOverride || 'follow';
        chatBar.classList.add('visible');
      } else {
        chatBar.classList.remove('visible');
      }

      // Focus bar precedence indicator so global vs chat settings never feel contradictory
      const focusBar = $('focusBar');
      const focusNote = $('focusOverrideNote');
      if (!masterOn) {
        focusBar.classList.add('is-overridden');
        focusNote.textContent = tr('focusNoteMasterOff');
      } else if (curSess && curSess.memoryPaused) {
        focusBar.classList.add('is-overridden');
        focusNote.textContent = tr('focusNoteChatPaused');
      } else if (curSess && curSess.personaOverride) {
        const op = (ov.personas || []).find(p => p.id === curSess.personaOverride);
        const opLabel = op ? (op.icon + ' ' + (state.lang === 'en' ? op.nameEn : op.nameZh)) : curSess.personaOverride;
        focusBar.classList.add('is-overridden');
        focusNote.textContent = tr('focusNoteChatOverridePrefix') + opLabel + tr('focusNoteChatOverrideSuffix');
      } else {
        focusBar.classList.remove('is-overridden');
        focusNote.textContent = '';
      }

      // Brain health
      const levelKey = ov.health.level === 'heavy' ? 'Heavy' : (ov.health.level === 'moderate' ? 'Moderate' : 'Easy');
      $('healthHeadline').textContent = tr('healthPrefix') + tr('health' + levelKey);
      const badge = $('healthBadge');
      badge.textContent = tr('health' + levelKey);
      badge.className = 'health-badge health-' + ov.health.level;
      const meter = $('healthMeter');
      meter.style.width = Math.max(8, Math.min(100, ov.health.percent)) + '%';
      meter.className = 'meter-fill meter-' + ov.health.level;
      $('healthDesc').textContent = tr('health' + levelKey + 'Desc');

      // Dual-gear engine mode
      const isSmart = ov.engineMode === 'smart';
      $('gearFastBtn').classList.toggle('active', !isSmart);
      $('gearSmartBtn').classList.toggle('active', isSmart);
      $('engineDesc').textContent = isSmart ? tr('engineSmartDesc') : tr('engineFastDesc');

      // Privacy shield
      $('privacyEnabledToggle').checked = ov.privacy.enabled;
      $('privacyStrictToggle').checked = ov.privacy.strictBlock;
      $('privacyStrictToggle').disabled = !ov.privacy.enabled;
      if (!ov.privacy.enabled) {
        $('shieldHeadline').textContent = tr('shieldOff');
        $('shieldSub').textContent = tr('shieldOffSub');
      } else if (ov.privacy.strictBlock) {
        $('shieldHeadline').textContent = tr('shieldStrict');
        $('shieldSub').textContent = tr('shieldStrictSub');
      } else {
        $('shieldHeadline').textContent = tr('shieldOn');
        $('shieldSub').textContent = tr('shieldOnSub');
      }
      $('shieldCounter').textContent = ov.privacy.totalRedactions > 0
        ? tr('shieldCountPrefix') + ov.privacy.totalRedactions + tr('shieldCountSuffix')
        : tr('shieldZero');

      // Auto-hiding Clashing Rules banner
      const conflicts = ov.pendingConflicts || [];
      const clashEl = $('clashBanner');
      if (conflicts.length > 0) {
        $('clashBannerText').textContent = tr('clashBannerPrefix') + conflicts.length + tr('clashBannerSuffix');
        clashEl.classList.add('visible');
      } else {
        clashEl.classList.remove('visible');
      }

      // Auto-hiding Habit Suggestion card
      const habits = ov.pendingHabits || [];
      const habitEl = $('habitBanner');
      if (habits.length > 0) {
        const top = habits[0];
        const title = state.lang === 'en' ? top.titleEn : top.titleZh;
        $('habitText').textContent = tr('habitPrefix') + title + tr('habitSuffix');
        habitEl.dataset.habitKey = top.habitKey;
        habitEl.classList.add('visible');
      } else {
        habitEl.classList.remove('visible');
      }

      // Review before auto-save toggle & auto-hiding banner
      $('reviewBeforeSaveToggle').checked = Boolean(ov.reviewBeforeSave);
      const reviews = ov.pendingReviews || [];
      const reviewEl = $('reviewBanner');
      if (reviews.length > 0) {
        $('reviewBannerText').textContent = tr('reviewBannerPrefix') + reviews.length + tr('reviewBannerSuffix');
        reviewEl.classList.add('visible');
      } else {
        reviewEl.classList.remove('visible');
      }

      // Tag filter strip (hidden when there are no tags)
      const topTags = ov.topTags || [];
      const strip = $('tagFilterStrip');
      if (topTags.length > 0 && state.activeGroup !== 'trash') {
        const chips = ['<button type="button" class="tag-chip' + (!state.activeTag ? ' active' : '') + '" onclick="filterByTag(\\'\\')">' + escapeHtml(tr('allTags')) + '</button>'];
        for (const t of topTags) {
          const active = state.activeTag.toLowerCase() === t.tag.toLowerCase() ? ' active' : '';
          chips.push('<button type="button" class="tag-chip' + active + '" onclick="filterByTag(\\'' + escapeHtml(t.tag) + '\\')">#' + escapeHtml(t.tag) + ' (' + t.count + ')</button>');
        }
        strip.innerHTML = chips.join('');
        strip.classList.add('visible');
      } else {
        strip.classList.remove('visible');
      }

      // Tab counts
      $('count-permanent').textContent = String(ov.counts.permanent);
      $('count-project').textContent = String(ov.counts.project);
      $('count-experience').textContent = String(ov.counts.experience);
      $('count-pitfalls').textContent = String(ov.counts.pitfalls);
      $('count-trash').textContent = String(ov.counts.trash);
    }

    let listReqSeq = 0;
    async function refreshList() {
      const seq = ++listReqSeq;
      const params = new URLSearchParams();
      params.set('folder', state.activeFolder || 'global');
      params.set('group', state.activeGroup);
      if (state.activeSession) params.set('session', state.activeSession);
      if (state.activeSession && state.onlyThisChat) params.set('onlyThisChat', '1');
      if (state.query.trim()) params.set('q', state.query.trim());
      if (state.activeTag.trim()) params.set('tag', state.activeTag.trim());
      const data = await api('/api/memories?' + params.toString());
      if (seq !== listReqSeq) return;
      state.items = data.items || [];
      renderCards();
    }

    function timeBucketLabel(ts) {
      const now = new Date();
      const d = new Date(ts || 0);
      const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const startYesterday = startToday - 86400000;
      const startWeek = startToday - 6 * 86400000;
      const t = d.getTime();
      if (t >= startToday) return tr('timeToday');
      if (t >= startYesterday) return tr('timeYesterday');
      if (t >= startWeek) return tr('timeThisWeek');
      return tr('timeEarlier');
    }

    function buildCardHtml(item) {
      const vitalityClass = item.vitalityKind === 'hot' ? 'pill-hot' : (item.vitalityKind === 'fading' ? 'pill-fading' : 'pill-normal');
      const relevanceHtml = item.relevanceLabel
        ? '<span class="pill ' + (item.relevanceHigh ? 'pill-match-high' : 'pill-match-mid') + '">' + escapeHtml(item.relevanceLabel) + '</span>'
        : '';
      const historyHtml = item.updateCount > 0 && state.activeGroup !== 'trash'
        ? '<button type="button" class="pill pill-history" onclick="openHistoryModal(\\'' + escapeHtml(item.id) + '\\')">' + escapeHtml(tr('historyBadgePrefix') + item.updateCount + tr('historyBadgeSuffix')) + '</button>'
        : '';
      const preventedHtml = item.group === 'pitfalls'
        ? '<span class="pill pill-shield">' + escapeHtml(tr('pitfallSavedPrefix') + item.preventedCount + tr('pitfallSavedSuffix')) + '</span>'
        : '';
      const personaBadge = item.personaLabel ? '<span class="pill">' + escapeHtml(item.personaLabel) + '</span>' : '';
      const tagsHtml = (item.tags && item.tags.length > 0)
        ? '<div class="card-tags">' + item.tags.map(tg => '<button type="button" class="card-tag-pill" onclick="filterByTag(\\'' + escapeHtml(tg) + '\\')">#' + escapeHtml(tg) + '</button>').join('') + '</div>'
        : '';

      let bodyHtml = '';
      if (item.group === 'pitfalls' && item.pitfallTrigger && item.pitfallFix) {
        bodyHtml =
          '<div class="pitfall-grid">' +
            '<div class="pitfall-box pitfall-warn"><div class="pitfall-label">' + escapeHtml(tr('pitfallAvoidLabel')) + '</div><div>' + highlightText(item.pitfallTrigger, state.query) + '</div></div>' +
            '<div class="pitfall-box pitfall-fix"><div class="pitfall-label">' + escapeHtml(tr('pitfallDoLabel')) + '</div><div>' + highlightText(item.pitfallFix, state.query) + '</div></div>' +
          '</div>';
      } else {
        bodyHtml = '<p class="card-content">' + highlightText(item.content, state.query) + '</p>';
      }

      const pausedHtml = item.paused && state.activeGroup !== 'trash'
        ? '<span class="pill pill-paused">' + escapeHtml(tr('pausedBadge')) + '</span>'
        : '';

      let actionsHtml = '';
      if (state.activeGroup === 'trash') {
        actionsHtml =
          '<button class="btn btn-primary btn-sm" onclick="restoreItem(\\'' + escapeHtml(item.id) + '\\')">' + escapeHtml(tr('btnRestore')) + '</button>' +
          '<button class="btn btn-danger btn-sm" onclick="purgeItem(\\'' + escapeHtml(item.id) + '\\')">' + escapeHtml(tr('btnPurge')) + '</button>';
      } else {
        const pinBtnText = item.group === 'permanent' ? tr('btnUnpin') : tr('btnPin');
        const pinBtn = item.group === 'pitfalls' ? '' : '<button class="btn btn-soft btn-sm" onclick="togglePin(\\'' + escapeHtml(item.id) + '\\')">' + escapeHtml(pinBtnText) + '</button>';
        const pauseBtn = '<button class="btn btn-soft btn-sm" onclick="togglePause(\\'' + escapeHtml(item.id) + '\\', ' + (item.paused ? 'false' : 'true') + ')">' + escapeHtml(item.paused ? tr('btnResume') : tr('btnPause')) + '</button>';
        const copyBtn = '<button class="btn btn-soft btn-sm" onclick="copyItem(\\'' + escapeHtml(item.id) + '\\')">' + escapeHtml(tr('btnCopy')) + '</button>';
        actionsHtml =
          copyBtn +
          pauseBtn +
          '<button class="btn btn-soft btn-sm" onclick="openEditModal(\\'' + escapeHtml(item.id) + '\\')">' + escapeHtml(tr('btnEdit')) + '</button>' +
          pinBtn +
          '<button class="btn btn-danger btn-sm" onclick="deleteItem(\\'' + escapeHtml(item.id) + '\\')">' + escapeHtml(tr('btnDelete')) + '</button>';
      }

      return (
        '<article class="memory-card' + (item.paused && state.activeGroup !== 'trash' ? ' is-paused' : '') + '" data-group="' + escapeHtml(item.group) + '">' +
          '<div class="card-top">' +
            '<div class="card-title-row">' +
              '<h3 class="card-title">' + highlightText(item.title, state.query) + '</h3>' +
              pausedHtml +
              relevanceHtml +
              preventedHtml +
              personaBadge +
              '<span class="pill ' + vitalityClass + '">' + escapeHtml(item.vitalityLabel) + '</span>' +
            '</div>' +
            historyHtml +
          '</div>' +
          bodyHtml +
          tagsHtml +
          '<div class="card-footer">' +
            '<div class="card-meta">' +
              '<span>' + escapeHtml(item.scopeLabel) + '</span>' +
              '<span>' + escapeHtml(tr('updatedAtPrefix')) + formatTime(item.updatedAt) + '</span>' +
            '</div>' +
            '<div class="card-actions">' + actionsHtml + '</div>' +
          '</div>' +
        '</article>'
      );
    }

    function renderCards() {
      const container = $('cardsContainer');
      const banner = $('sectionBanner');
      const isSearching = state.query.trim().length > 0;

      if (isSearching) {
        banner.innerHTML = '<span>' + tr('searchSummaryPrefix') + '<strong>' + escapeHtml(state.query.trim()) + '</strong>' + tr('searchSummaryMid') + '<strong>' + state.items.length + '</strong>' + tr('searchSummarySuffix') + '</span>';
      } else {
        const bMap = {
          permanent: 'bannerPermanent',
          project: 'bannerProject',
          experience: 'bannerExperience',
          pitfalls: 'bannerPitfalls',
          trash: 'bannerTrash'
        };
        banner.textContent = tr(bMap[state.activeGroup] || 'bannerPermanent');
      }

      if (state.items.length === 0) {
        if (isSearching) {
          container.innerHTML = '<div class="empty-state"><div class="empty-icon">🔎</div><h3>' + escapeHtml(tr('emptySearchTitle')) + '</h3><p>' + escapeHtml(tr('emptySearchDesc')) + '</p><button class="btn btn-primary" onclick="openCreateModal()">' + escapeHtml(tr('addBtn')) + '</button></div>';
          return;
        }
        if (state.activeGroup === 'trash') {
          container.innerHTML = '<div class="empty-state"><div class="empty-icon">✨</div><h3>' + escapeHtml(tr('emptyTrashTitle')) + '</h3><p>' + escapeHtml(tr('emptyTrashDesc')) + '</p></div>';
          return;
        }
        if (state.activeGroup === 'pitfalls') {
          container.innerHTML = '<div class="empty-state"><div class="empty-icon">🛡️</div><h3>' + escapeHtml(tr('emptyPitfallTitle')) + '</h3><p>' + escapeHtml(tr('emptyPitfallDesc')) + '</p><button class="btn btn-primary" onclick="openCreateModal({group:\\'pitfalls\\'})">' + escapeHtml(tr('addBtn')) + '</button></div>';
          return;
        }
        const examplesHtml = getExamples().map((ex, idx) =>
          '<button type="button" class="example-chip" onclick="useExample(' + idx + ')"><strong>' + escapeHtml(ex.label + ' ' + tr('exampleClickHint')) + '</strong>' + escapeHtml(ex.content) + '</button>'
        ).join('');
        container.innerHTML = '<div class="empty-state"><div class="empty-icon">📝</div><h3>' + escapeHtml(tr('emptyListTitle')) + '</h3><p>' + escapeHtml(tr('emptyListDesc')) + '</p><div class="examples-grid">' + examplesHtml + '</div></div>';
        return;
      }

      if (state.viewMode === 'timeline') {
        const groups = new Map();
        const sorted = [...state.items].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        for (const item of sorted) {
          const label = timeBucketLabel(item.updatedAt);
          if (!groups.has(label)) groups.set(label, []);
          groups.get(label).push(item);
        }
        const sections = [];
        for (const [label, list] of groups.entries()) {
          sections.push(
            '<div class="timeline-group">' +
              '<div class="timeline-date">🕒 ' + escapeHtml(label) + ' <span class="tab-count">' + list.length + '</span></div>' +
              '<div class="timeline-rail">' +
                list.map(item => '<div class="timeline-item"><span class="timeline-dot" data-group="' + escapeHtml(item.group) + '"></span>' + buildCardHtml(item) + '</div>').join('') +
              '</div>' +
            '</div>'
          );
        }
        container.innerHTML = sections.join('');
        return;
      }

      container.innerHTML = state.items.map(buildCardHtml).join('');
    }

    function populateScopeSelect(editingItem) {
      const sel = $('scopeSelect');
      const opts = ['<option value="global">' + escapeHtml(tr('scopeGlobal')) + '</option>'];
      if (state.activeFolder !== 'global' || (editingItem && !editingItem.isGlobal && !editingItem.sessionOnly)) {
        opts.push('<option value="folder">' + escapeHtml(tr('scopeFolder')) + '</option>');
      }
      const curSess = state.overview && state.overview.selectedSession;
      if (curSess) {
        const label = state.lang === 'en'
          ? '💬 Only in "' + curSess.title + '"'
          : '💬 仅在对话「' + curSess.title + '」生效';
        opts.push('<option value="chat">' + escapeHtml(label) + '</option>');
      } else if (editingItem && editingItem.sessionOnly) {
        opts.push('<option value="chat">' + escapeHtml(tr('scopeChatOption')) + '</option>');
      }
      sel.innerHTML = opts.join('');
    }

    function setModalGroup(val) {
      state.selectedModalGroup = val;
      document.querySelectorAll('#groupChoices .choice-card').forEach(btn => {
        btn.classList.toggle('selected', btn.dataset.val === val);
      });
      const isPitfall = val === 'pitfalls';
      $('pitfallFieldsWrap').style.display = isPitfall ? 'block' : 'none';
      $('contentFieldWrap').style.display = isPitfall ? 'none' : 'block';
      const hasFolderOpt = Array.from($('scopeSelect').options).some(o => o.value === 'folder');
      if (!state.editingId) {
        if ((val === 'project' || val === 'pitfalls') && hasFolderOpt) {
          $('scopeSelect').value = 'folder';
        } else if (val === 'permanent' && !state.activeSession) {
          $('scopeSelect').value = 'global';
        }
      }
    }

    window.openCreateModal = function(prefill) {
      state.editingId = null;
      $('editorTitle').textContent = tr('editorAddTitle');
      $('editorAlert').className = 'alert-box alert-warn';
      $('editorAlert').textContent = '';
      $('quickExamplesWrap').style.display = 'block';
      populateScopeSelect(null);
      const defaultGroup = (prefill && prefill.group) || (state.activeGroup === 'trash' ? 'permanent' : state.activeGroup);
      setModalGroup(defaultGroup);
      const wantedScope = (prefill && prefill.scope) || (defaultGroup === 'permanent' ? 'global' : (state.activeFolder === 'global' ? 'global' : 'folder'));
      const canSelectWanted = Array.from($('scopeSelect').options).some(o => o.value === wantedScope);
      $('scopeSelect').value = canSelectWanted ? wantedScope : 'global';
      $('personaSelect').value = 'all';
      $('inputTitle').value = (prefill && prefill.title) || '';
      $('inputTags').value = (prefill && prefill.tags && prefill.tags.join(', ')) || '';
      $('inputContent').value = (prefill && prefill.content) || '';
      $('inputTrigger').value = '';
      $('inputFix').value = '';
      $('editorModal').classList.add('open');
    };

    window.useExample = function(idx) {
      const ex = getExamples()[idx];
      if (ex) openCreateModal(ex);
    };

    window.openEditModal = function(id) {
      const item = state.items.find(x => x.id === id);
      if (!item) return;
      state.editingId = id;
      $('editorTitle').textContent = tr('editorEditTitle');
      $('editorAlert').className = 'alert-box alert-warn';
      $('editorAlert').textContent = '';
      $('quickExamplesWrap').style.display = 'none';
      populateScopeSelect(item);
      setModalGroup(item.group);
      $('scopeSelect').value = item.sessionOnly ? 'chat' : (item.isGlobal ? 'global' : 'folder');
      $('personaSelect').value = item.personaId || 'all';
      $('inputTitle').value = item.title;
      $('inputTags').value = (item.tags || []).join(', ');
      $('inputContent').value = item.content;
      $('inputTrigger').value = item.pitfallTrigger || '';
      $('inputFix').value = item.pitfallFix || '';
      $('editorModal').classList.add('open');
    };

    async function saveEditor() {
      const isPitfall = state.selectedModalGroup === 'pitfalls';
      const title = $('inputTitle').value.trim();
      const pitfallTrigger = $('inputTrigger').value.trim();
      const pitfallFix = $('inputFix').value.trim();
      const content = isPitfall
        ? (pitfallTrigger && pitfallFix ? pitfallTrigger + ' -> ' + pitfallFix : '')
        : $('inputContent').value.trim();

      if (!content) {
        $('editorAlert').textContent = tr('errEmptyContent');
        $('editorAlert').classList.add('show');
        return;
      }

      const payload = {
        title,
        content,
        group: state.selectedModalGroup,
        scope: $('scopeSelect').value,
        personaId: $('personaSelect').value,
        folderKey: state.activeFolder,
        sessionId: state.activeSession || undefined,
        sessionOnly: $('scopeSelect').value === 'chat',
        tags: $('inputTags').value.trim(),
        pitfallTrigger: isPitfall ? pitfallTrigger : null,
        pitfallFix: isPitfall ? pitfallFix : null
      };

      try {
        const res = state.editingId
          ? await api('/api/memories/' + encodeURIComponent(state.editingId), { method: 'PUT', body: JSON.stringify(payload) })
          : await api('/api/memories', { method: 'POST', body: JSON.stringify(payload) });

        $('editorModal').classList.remove('open');
        showToast(res.privacyNotice || (state.editingId ? tr('toastUpdated') : tr('toastSaved')));
        await refreshAll();
      } catch (err) {
        $('editorAlert').textContent = err.message;
        $('editorAlert').classList.add('show');
      }
    }

    window.switchPersona = async function(personaId) {
      try {
        const res = await api('/api/personas/active', { method: 'POST', body: JSON.stringify({ personaId }) });
        const label = state.lang === 'en' ? res.persona.nameEn : res.persona.nameZh;
        showToast(tr('toastPersonaSwitched') + res.persona.icon + ' ' + label);
        await refreshAll();
      } catch (err) {
        showToast(err.message);
      }
    };

    window.togglePin = async function(id) {
      try {
        const res = await api('/api/memories/' + encodeURIComponent(id) + '/pin', { method: 'POST' });
        showToast(res.message);
        await refreshAll();
      } catch (err) { showToast(err.message); }
    };

    window.togglePause = async function(id, nextPaused) {
      try {
        const res = await api('/api/memories/' + encodeURIComponent(id) + '/pause', {
          method: 'POST',
          body: JSON.stringify({ paused: Boolean(nextPaused) })
        });
        showToast(res.message || (nextPaused ? tr('toastPaused') : tr('toastResumed')));
        await refreshAll();
      } catch (err) { showToast(err.message); }
    };

    window.copyItem = async function(id) {
      const item = state.items.find(x => x.id === id);
      if (!item) return;
      const text = item.group === 'pitfalls' && item.pitfallTrigger && item.pitfallFix
        ? item.title + '\\n' + item.pitfallTrigger + ' -> ' + item.pitfallFix
        : (item.title ? item.title + '\\n' + item.content : item.content);
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        showToast(tr('toastCopied'));
      } catch {
        showToast(tr('toastCopied'));
      }
    };

    window.applyTemplate = async function(templateId) {
      try {
        const res = await api('/api/templates/apply', {
          method: 'POST',
          body: JSON.stringify({ templateId })
        });
        showToast(res.message);
        await loadTemplates();
        await refreshAll();
      } catch (err) { showToast(err.message); }
    };

    async function loadTemplates() {
      const data = await api('/api/templates');
      const list = data.templates || [];
      $('templatesList').innerHTML = list.map(tpl => (
        '<div class="template-card">' +
          '<div>' +
            '<div class="template-card-head"><span>' + escapeHtml(tpl.icon) + '</span><span>' + escapeHtml(tpl.title) + '</span></div>' +
            '<div class="template-card-desc">' + escapeHtml(tpl.desc) + '</div>' +
          '</div>' +
          '<div>' +
            '<button type="button" class="btn btn-sm ' + (tpl.applied ? 'btn-soft' : 'btn-primary') + '"' + (tpl.applied ? ' disabled' : ' onclick="applyTemplate(\\'' + escapeHtml(tpl.id) + '\\')"') + '>' +
              escapeHtml(tpl.applied ? tr('templateAppliedBtn') : tr('templateApplyBtn')) +
            '</button>' +
          '</div>' +
        '</div>'
      )).join('');
    }

    async function loadActivity() {
      const data = await api('/api/activity');
      const list = data.items || [];
      if (list.length === 0) {
        $('activityList').innerHTML = '<div class="empty-state" style="padding:24px;"><div class="empty-icon">📡</div><p>' + escapeHtml(tr('activityEmpty')) + '</p></div>';
        return;
      }
      const iconMap = {
        saved: '💾',
        updated: '✏️',
        paused: '⏸️',
        resumed: '▶️',
        trashed: '🗑️',
        restored: '↩️',
        pitfall_prevented: '🛡️',
        privacy_masked: '🔒',
        master_toggled: '🔌'
      };
      $('activityList').innerHTML = list.map(a => (
        '<div class="activity-row">' +
          '<div><strong>' + (iconMap[a.kind] || '•') + '</strong> ' + escapeHtml(a.detail) + '</div>' +
          '<span class="activity-time">' + escapeHtml(formatTime(a.createdAt)) + '</span>' +
        '</div>'
      )).join('');
    }

    window.deleteItem = async function(id) {
      try {
        await api('/api/memories/' + encodeURIComponent(id), { method: 'DELETE' });
        showToast(tr('toastDeleted'));
        await refreshAll();
      } catch (err) { showToast(err.message); }
    };

    window.restoreItem = async function(id) {
      try {
        await api('/api/memories/' + encodeURIComponent(id) + '/restore', { method: 'POST' });
        showToast(tr('toastRestored'));
        await refreshAll();
      } catch (err) { showToast(err.message); }
    };

    window.purgeItem = async function(id) {
      try {
        await api('/api/memories/' + encodeURIComponent(id) + '?permanent=1', { method: 'DELETE' });
        showToast(tr('toastPurged'));
        await refreshAll();
      } catch (err) { showToast(err.message); }
    };

    window.openHistoryModal = async function(id) {
      try {
        const data = await api('/api/memories/' + encodeURIComponent(id) + '/history');
        const versions = data.versions || [];
        const list = $('historyList');
        if (versions.length <= 1) {
          list.innerHTML = '<p style="color:var(--text-muted);">' + escapeHtml(tr('historyEmpty')) + '</p>';
        } else {
          list.innerHTML = [...versions].reverse().map((v, idx) => {
            const isCurrent = idx === 0;
            const label = isCurrent ? tr('historyCurrentTag') : tr('historyOldTagPrefix') + v.versionNumber + tr('historyOldTagSuffix');
            const btn = isCurrent ? '' : '<button class="btn btn-primary btn-sm" onclick="rollbackTo(\\'' + escapeHtml(v.id) + '\\')">' + escapeHtml(tr('historyRollbackBtn')) + '</button>';
            return (
              '<div class="diff-card ' + (isCurrent ? 'current' : '') + '">' +
                '<div class="diff-label"><span>' + escapeHtml(label) + '</span><span style="font-weight:400;color:var(--text-muted);">' + formatTime(v.updatedAt) + '</span></div>' +
                '<div style="font-weight:600;margin-bottom:4px;">' + escapeHtml(v.title) + '</div>' +
                '<div style="font-size:13.5px;color:var(--text-secondary);white-space:pre-wrap;margin-bottom:' + (isCurrent ? '0' : '9px') + ';">' + escapeHtml(v.content) + '</div>' +
                btn +
              '</div>'
            );
          }).join('');
        }
        $('historyModal').classList.add('open');
      } catch (err) { showToast(err.message); }
    };

    window.rollbackTo = async function(versionId) {
      try {
        await api('/api/memories/' + encodeURIComponent(versionId) + '/rollback', { method: 'POST' });
        $('historyModal').classList.remove('open');
        showToast(tr('toastRolledBack'));
        await refreshAll();
      } catch (err) { showToast(err.message); }
    };

    function openClashModal() {
      const conflicts = (state.overview && state.overview.pendingConflicts) || [];
      if (conflicts.length === 0) return;
      const c = conflicts[0];
      const reason = state.lang === 'en' ? c.reasonEn : c.reasonZh;
      const topic = state.lang === 'en' ? c.topicEn : c.topicZh;
      $('clashContent').innerHTML =
        '<div class="pill pill-hot" style="margin-bottom:8px;">⚡ ' + escapeHtml(topic) + '</div>' +
        '<p style="margin:0 0 12px;font-size:13.5px;color:var(--text-secondary);">' + escapeHtml(reason) + '</p>' +
        '<div class="clash-compare">' +
          '<div class="clash-side">' +
            '<div><div style="font-size:12px;color:var(--text-muted);margin-bottom:6px;">' + escapeHtml(tr('clashLeftTag')) + '</div>' +
            '<div style="font-weight:650;margin-bottom:6px;">' + escapeHtml(c.left.title) + '</div>' +
            '<div style="font-size:14px;color:var(--text-secondary);">' + escapeHtml(c.left.content) + '</div></div>' +
            '<button class="btn btn-primary btn-sm" onclick="resolveClash(\\'' + escapeHtml(c.id) + '\\', \\'keep_left\\')">' + escapeHtml(tr('clashKeepLeft')) + '</button>' +
          '</div>' +
          '<div class="clash-side">' +
            '<div><div style="font-size:12px;color:var(--text-muted);margin-bottom:6px;">' + escapeHtml(tr('clashRightTag')) + '</div>' +
            '<div style="font-weight:650;margin-bottom:6px;">' + escapeHtml(c.right.title) + '</div>' +
            '<div style="font-size:14px;color:var(--text-secondary);">' + escapeHtml(c.right.content) + '</div></div>' +
            '<button class="btn btn-primary btn-sm" onclick="resolveClash(\\'' + escapeHtml(c.id) + '\\', \\'keep_right\\')">' + escapeHtml(tr('clashKeepRight')) + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button class="btn btn-soft" onclick="resolveClash(\\'' + escapeHtml(c.id) + '\\', \\'keep_both\\')">' + escapeHtml(tr('clashKeepBoth')) + '</button>' +
        '</div>';
      $('clashModal').classList.add('open');
    }

    window.resolveClash = async function(conflictId, decision) {
      try {
        await api('/api/conflicts/' + encodeURIComponent(conflictId) + '/resolve', {
          method: 'POST',
          body: JSON.stringify({ decision })
        });
        $('clashModal').classList.remove('open');
        showToast(tr('toastClashResolved'));
        await refreshAll();
      } catch (err) { showToast(err.message); }
    };

    // Event wiring
    $('langToggle').addEventListener('click', async () => {
      state.lang = state.lang === 'zh' ? 'en' : 'zh';
      try { localStorage.setItem('cortex_ui_lang', state.lang); } catch {}
      applyStaticTranslations();
      await api('/api/settings', { method: 'POST', body: JSON.stringify({ uiLanguage: state.lang }) }).catch(() => {});
      await refreshAll();
    });

    $('gearFastBtn').addEventListener('click', async () => {
      await api('/api/engine-mode', { method: 'POST', body: JSON.stringify({ mode: 'fast' }) });
      showToast(tr('toastEngineFast'));
      await refreshAll();
    });
    $('gearSmartBtn').addEventListener('click', async () => {
      await api('/api/engine-mode', { method: 'POST', body: JSON.stringify({ mode: 'smart' }) });
      showToast(tr('toastEngineSmart'));
      await refreshAll();
    });

    $('clashBanner').addEventListener('click', openClashModal);
    $('closeClashBtn').addEventListener('click', () => $('clashModal').classList.remove('open'));

    $('habitAcceptBtn').addEventListener('click', async () => {
      const key = $('habitBanner').dataset.habitKey;
      if (!key) return;
      await api('/api/habits/' + encodeURIComponent(key) + '/resolve', { method: 'POST', body: JSON.stringify({ decision: 'accept' }) });
      showToast(tr('toastHabitAccepted'));
      await refreshAll();
    });
    $('habitDismissBtn').addEventListener('click', async () => {
      const key = $('habitBanner').dataset.habitKey;
      if (!key) return;
      await api('/api/habits/' + encodeURIComponent(key) + '/resolve', { method: 'POST', body: JSON.stringify({ decision: 'dismiss' }) });
      showToast(tr('toastHabitDismissed'));
      await refreshAll();
    });

    $('openPersonaBtn').addEventListener('click', () => {
      $('inputPersonaIcon').value = '🎨';
      $('inputPersonaName').value = '';
      $('personaModal').classList.add('open');
      $('inputPersonaName').focus();
    });
    $('closePersonaBtn').addEventListener('click', () => $('personaModal').classList.remove('open'));
    $('cancelPersonaBtn').addEventListener('click', () => $('personaModal').classList.remove('open'));
    $('createPersonaBtn').addEventListener('click', async () => {
      const name = $('inputPersonaName').value.trim();
      if (!name) { showToast(tr('errEmptyPersona')); return; }
      const icon = $('inputPersonaIcon').value.trim() || '✨';
      await api('/api/personas', { method: 'POST', body: JSON.stringify({ icon, nameZh: name, nameEn: name, activate: true }) });
      $('personaModal').classList.remove('open');
      showToast(tr('toastPersonaSwitched') + icon + ' ' + name);
      await refreshAll();
    });

    $('openAddBtn').addEventListener('click', () => openCreateModal());
    $('closeEditorBtn').addEventListener('click', () => $('editorModal').classList.remove('open'));
    $('cancelEditorBtn').addEventListener('click', () => $('editorModal').classList.remove('open'));
    $('saveEditorBtn').addEventListener('click', saveEditor);
    $('closeHistoryBtn').addEventListener('click', () => $('historyModal').classList.remove('open'));

    document.querySelectorAll('#groupChoices .choice-card').forEach(btn => {
      btn.addEventListener('click', () => setModalGroup(btn.dataset.val));
    });

    document.querySelectorAll('#tabBar .tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeGroup = btn.dataset.group;
        document.querySelectorAll('#tabBar .tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        refreshList();
      });
    });

    async function toggleMasterMemory(nextEnabled) {
      try {
        await api('/api/master-toggle', {
          method: 'POST',
          body: JSON.stringify({ enabled: Boolean(nextEnabled) })
        });
        showToast(nextEnabled ? tr('toastMasterOn') : tr('toastMasterOff'));
        await refreshAll();
      } catch (err) { showToast(err.message); }
    }
    $('masterToggleBtn').addEventListener('click', () => {
      const cur = state.overview ? state.overview.masterEnabled !== false : true;
      void toggleMasterMemory(!cur);
    });
    $('masterResumeBannerBtn').addEventListener('click', () => {
      void toggleMasterMemory(true);
    });

    $('templatesBtn').addEventListener('click', () => {
      $('templatesModal').classList.add('open');
      loadTemplates().catch(err => showToast(err.message));
    });
    $('closeTemplatesBtn').addEventListener('click', () => $('templatesModal').classList.remove('open'));

    $('activityBtn').addEventListener('click', () => {
      $('activityModal').classList.add('open');
      loadActivity().catch(err => showToast(err.message));
    });
    $('closeActivityBtn').addEventListener('click', () => $('activityModal').classList.remove('open'));

    $('folderSelect').addEventListener('change', (e) => {
      state.activeFolder = e.target.value;
      if (state.activeFolder === 'global') {
        state.activeSession = '';
        state.onlyThisChat = false;
      }
      refreshAll();
    });

    $('chatSelect').addEventListener('change', (e) => {
      state.activeSession = e.target.value || '';
      if (!state.activeSession) state.onlyThisChat = false;
      refreshAll();
    });

    $('chatPauseToggle').addEventListener('change', async (e) => {
      if (!state.activeSession) return;
      try {
        const paused = Boolean(e.target.checked);
        await api('/api/sessions/' + encodeURIComponent(state.activeSession), {
          method: 'POST',
          body: JSON.stringify({ memoryPaused: paused })
        });
        showToast(paused ? tr('toastChatPaused') : tr('toastChatResumed'));
        await refreshAll();
      } catch (err) { showToast(err.message); }
    });

    $('chatPersonaSelect').addEventListener('change', async (e) => {
      if (!state.activeSession) return;
      try {
        await api('/api/sessions/' + encodeURIComponent(state.activeSession), {
          method: 'POST',
          body: JSON.stringify({ personaOverride: e.target.value })
        });
        showToast(tr('toastChatPersonaUpdated'));
        await refreshAll();
      } catch (err) { showToast(err.message); }
    });

    $('chatOnlyToggle').addEventListener('change', (e) => {
      state.onlyThisChat = Boolean(e.target.checked);
      refreshList();
    });

    let searchTimer = null;
    $('searchInput').addEventListener('input', (e) => {
      state.query = e.target.value;
      $('searchClear').classList.toggle('visible', state.query.length > 0);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(refreshList, 180);
    });
    $('searchClear').addEventListener('click', () => {
      state.query = '';
      $('searchInput').value = '';
      $('searchClear').classList.remove('visible');
      refreshList();
    });

    $('tidyBtn').addEventListener('click', async () => {
      try {
        const res = await api('/api/tidy', { method: 'POST', body: JSON.stringify({ folderKey: state.activeFolder }) });
        showToast(res.message);
        await refreshAll();
      } catch (err) { showToast(err.message); }
    });

    async function updatePrivacy() {
      const enabled = $('privacyEnabledToggle').checked;
      const strictBlock = $('privacyStrictToggle').checked;
      await api('/api/privacy', { method: 'POST', body: JSON.stringify({ enabled, strictBlock }) });
      showToast(enabled ? tr('toastPrivacyUpdated') : tr('toastPrivacyPaused'));
      await refreshAll();
    }
    $('privacyEnabledToggle').addEventListener('change', updatePrivacy);
    $('privacyStrictToggle').addEventListener('change', updatePrivacy);

    $('themeToggle').addEventListener('click', () => {
      const root = document.documentElement;
      const cur = root.getAttribute('data-theme');
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const next = cur === 'dark' ? 'light' : (cur === 'light' ? 'dark' : (prefersDark ? 'light' : 'dark'));
      root.setAttribute('data-theme', next);
    });

    try {
      const qp = new URLSearchParams(window.location.search || '');
      if (qp.get('embedded') === '1') {
        document.documentElement.classList.add('is-embedded');
      }
      const qTheme = qp.get('theme');
      if (qTheme === 'dark' || qTheme === 'light') {
        document.documentElement.setAttribute('data-theme', qTheme);
      }
    } catch {}

    // Live theme sync when DSH host toggles light / dark mode
    window.addEventListener('message', (event) => {
      try {
        if (event.origin && window.location.origin && event.origin !== window.location.origin) return;
        const msg = event.data;
        if (msg && msg.type === 'dsh-memory-cortex:theme' && (msg.theme === 'dark' || msg.theme === 'light')) {
          document.documentElement.setAttribute('data-theme', msg.theme);
        }
      } catch {}
    });

    window.filterByTag = function(tag) {
      state.activeTag = tag || '';
      refreshAll();
    };

    window.resolveReview = async function(id, decision) {
      try {
        const res = await api('/api/reviews/' + encodeURIComponent(id) + '/resolve', {
          method: 'POST',
          body: JSON.stringify({ decision })
        });
        showToast(res.message);
        await refreshAll();
        renderReviewModalContent();
      } catch (err) { showToast(err.message); }
    };

    function renderReviewModalContent() {
      const list = (state.overview && state.overview.pendingReviews) || [];
      $('reviewApproveAllBtn').style.display = list.length > 0 ? 'inline-flex' : 'none';
      if (list.length === 0) {
        $('reviewContent').innerHTML = '<div class="empty-state" style="padding:26px;"><div class="empty-icon">✨</div><p>' + escapeHtml(tr('reviewEmpty')) + '</p></div>';
        return;
      }
      $('reviewContent').innerHTML = list.map(r => (
        '<div class="review-card">' +
          '<div class="review-card-head"><strong>' + escapeHtml(r.title) + '</strong><span class="pill">' + escapeHtml(r.groupLabel) + '</span></div>' +
          '<div style="font-size:13px;color:var(--text-secondary);">' + escapeHtml(r.content) + '</div>' +
          '<div class="review-card-actions">' +
            '<button type="button" class="btn btn-soft btn-sm" onclick="resolveReview(\\'' + escapeHtml(r.id) + '\\', \\'reject\\')">' + escapeHtml(tr('reviewReject')) + '</button>' +
            '<button type="button" class="btn btn-primary btn-sm" onclick="resolveReview(\\'' + escapeHtml(r.id) + '\\', \\'approve\\')">' + escapeHtml(tr('reviewApprove')) + '</button>' +
          '</div>' +
        '</div>'
      )).join('');
    }

    async function loadPreviewAi() {
      const q = $('previewQueryInput').value.trim();
      const params = new URLSearchParams();
      params.set('folder', state.activeFolder || 'global');
      if (state.activeSession) params.set('session', state.activeSession);
      if (q) params.set('q', q);
      const data = await api('/api/preview?' + params.toString());
      if (data.masterPaused) {
        $('previewContent').innerHTML = '<div class="preview-section" style="text-align:center;padding:22px;">' + escapeHtml(tr('previewMasterPaused')) + '</div>';
        return;
      }
      if (data.memoryPaused) {
        $('previewContent').innerHTML = '<div class="preview-section" style="text-align:center;padding:22px;">' + escapeHtml(tr('previewChatPaused')) + '</div>';
        return;
      }
      const renderMini = (items) => {
        if (!items || items.length === 0) return '<div style="font-size:12.5px;color:var(--text-muted);">' + escapeHtml(tr('previewNone')) + '</div>';
        return items.map(it => '<div class="preview-mini-item"><strong>' + escapeHtml(it.title) + '</strong>' + (it.relevanceLabel ? ' <span class="pill ' + (it.relevanceHigh ? 'pill-match-high' : 'pill-match-mid') + '">' + escapeHtml(it.relevanceLabel) + '</span>' : '') + '<div style="color:var(--text-secondary);margin-top:3px;">' + escapeHtml(it.content) + '</div></div>').join('');
      };
      let html =
        '<div class="preview-section"><h4>' + escapeHtml(tr('previewAlwaysTitle')) + ' (' + data.pinnedItems.length + ')</h4>' + renderMini(data.pinnedItems) + '</div>' +
        '<div class="preview-section"><h4>' + escapeHtml(tr('previewProjectTitle')) + ' (' + data.workingItems.length + ')</h4>' + renderMini(data.workingItems) + '</div>';
      if (q) {
        html += '<div class="preview-section"><h4>' + escapeHtml(tr('previewRecallTitle')) + ' (' + data.recalledItems.length + ')</h4>' + (data.recalledItems.length > 0 ? renderMini(data.recalledItems) : '<div style="font-size:12.5px;color:var(--text-muted);">' + escapeHtml(tr('previewRecallEmpty')) + '</div>') + '</div>';
      }
      $('previewContent').innerHTML = html;
    }

    $('reviewBeforeSaveToggle').addEventListener('change', async (e) => {
      try {
        const enabled = Boolean(e.target.checked);
        await api('/api/review-setting', { method: 'POST', body: JSON.stringify({ enabled }) });
        showToast(enabled ? tr('toastReviewOn') : tr('toastReviewOff'));
        await refreshAll();
      } catch (err) { showToast(err.message); }
    });
    $('reviewOpenBtn').addEventListener('click', () => {
      renderReviewModalContent();
      $('reviewModal').classList.add('open');
    });
    $('closeReviewBtn').addEventListener('click', () => $('reviewModal').classList.remove('open'));
    $('reviewApproveAllBtn').addEventListener('click', async () => {
      try {
        const res = await api('/api/reviews/approve-all', { method: 'POST' });
        showToast(res.message);
        await refreshAll();
        renderReviewModalContent();
      } catch (err) { showToast(err.message); }
    });

    $('previewAiBtn').addEventListener('click', () => {
      $('previewModal').classList.add('open');
      loadPreviewAi().catch(err => showToast(err.message));
    });
    $('closePreviewBtn').addEventListener('click', () => $('previewModal').classList.remove('open'));
    $('previewTestBtn').addEventListener('click', () => loadPreviewAi().catch(err => showToast(err.message)));
    $('previewQueryInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') loadPreviewAi().catch(err => showToast(err.message));
    });

    $('viewCardsBtn').addEventListener('click', () => {
      state.viewMode = 'cards';
      $('viewCardsBtn').classList.add('active');
      $('viewTimelineBtn').classList.remove('active');
      renderCards();
    });
    $('viewTimelineBtn').addEventListener('click', () => {
      state.viewMode = 'timeline';
      $('viewTimelineBtn').classList.add('active');
      $('viewCardsBtn').classList.remove('active');
      renderCards();
    });

    $('backupBtn').addEventListener('click', () => $('backupModal').classList.add('open'));
    $('closeBackupBtn').addEventListener('click', () => $('backupModal').classList.remove('open'));
    $('exportJsonBtn').addEventListener('click', () => {
      const url = API_BASE + '/api/export?format=json&folder=' + encodeURIComponent(state.activeFolder || 'global') + '&lang=' + state.lang;
      const a = document.createElement('a');
      a.href = url;
      a.download = 'memory-cortex-backup.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast(tr('toastExported'));
    });
    $('exportMdBtn').addEventListener('click', () => {
      const url = API_BASE + '/api/export?format=md&folder=' + encodeURIComponent(state.activeFolder || 'global') + '&lang=' + state.lang;
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ai-memory-notes.md';
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast(tr('toastExported'));
    });
    $('importJsonBtn').addEventListener('click', () => $('importFileInput').click());
    $('importFileInput').addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = await api('/api/import', { method: 'POST', body: JSON.stringify({ jsonText: text }) });
        showToast(res.message);
        $('backupModal').classList.remove('open');
        await refreshAll();
      } catch (err) {
        showToast(err.message);
      } finally {
        e.target.value = '';
      }
    });

    // Keyboard Escape & backdrop click close any open modal cleanly
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop.open').forEach(el => el.classList.remove('open'));
      }
    });
    document.querySelectorAll('.modal-backdrop').forEach(backdrop => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.classList.remove('open');
      });
    });

    applyStaticTranslations();
    refreshAll().catch(err => showToast(err.message));
  </script>
</body>
</html>`
}
