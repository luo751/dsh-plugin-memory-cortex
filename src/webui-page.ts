import type { UiLanguage } from './types.js'
import { WEBUI_I18N } from './webui-i18n.js'

/**
 * Self-contained bilingual (ZH / EN) Web UI matching DeepSeek Harness's native
 * desktop design language:
 * - Clean 2-view workspace: Memories (list-focused) | Settings (grouped DSH cards)
 * - Official DSH blue accent (#3964fe) + live host CSS token sync via postMessage
 * - Windows 11 dark mode palette, subtle hairline borders, crisp SVG controls
 * - Zero decorative emoji clutter, zero technical jargon, zero narrow-pane clipping
 */
const HTML_CACHE = new Map<UiLanguage, string>()

export function renderWebUiHtml(initialLang: UiLanguage = 'zh'): string {
  const cached = HTML_CACHE.get(initialLang)
  if (cached) return cached
  const i18nJson = JSON.stringify(WEBUI_I18N).replace(/</g, '\\u003c')
  const t = WEBUI_I18N[initialLang]

  const html = `<!DOCTYPE html>
<html lang="${initialLang === 'en' ? 'en' : 'zh-CN'}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${t['pageTitle']}</title>
  <style>
    :root {
      --bg: #ffffff;
      --surface: #ffffff;
      --surface-soft: #f5f6f8;
      --surface-hover: #eef0f4;
      --border: #e6e8ec;
      --border-strong: #d3d7df;
      --text: #111827;
      --text-secondary: #4b5563;
      --text-muted: #717680;
      --accent: #3964fe;
      --accent-hover: #2952e3;
      --accent-fg: #ffffff;
      --accent-soft: rgba(57, 100, 254, 0.09);
      --green: #16a34a;
      --green-bg: rgba(22, 163, 74, 0.1);
      --amber: #b45309;
      --amber-bg: rgba(217, 119, 6, 0.1);
      --red: #dc2626;
      --red-bg: rgba(220, 38, 38, 0.08);
      --mark-bg: rgba(57, 100, 254, 0.14);
      --mark-text: #1e3a8a;
      --shadow-lg: 0 12px 32px rgba(17, 24, 39, 0.14);
      --radius: 10px;
      --radius-sm: 6px;
      --select-arrow: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23717680' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
    }

    @media (prefers-color-scheme: dark) {
      :root:not([data-theme="light"]) {
        --bg: #202020;
        --surface: #272727;
        --surface-soft: #2f2f2f;
        --surface-hover: #363636;
        --border: rgba(255, 255, 255, 0.09);
        --border-strong: rgba(255, 255, 255, 0.16);
        --text: #f3f3f3;
        --text-secondary: #c9c9c9;
        --text-muted: #9a9a9a;
        --accent: #4d78ff;
        --accent-hover: #6086ff;
        --accent-fg: #ffffff;
        --accent-soft: rgba(77, 120, 255, 0.16);
        --green: #4ade80;
        --green-bg: rgba(74, 222, 128, 0.13);
        --amber: #fbbf24;
        --amber-bg: rgba(251, 191, 36, 0.13);
        --red: #f87171;
        --red-bg: rgba(248, 113, 113, 0.13);
        --mark-bg: rgba(77, 120, 255, 0.28);
        --mark-text: #dbeafe;
        --shadow-lg: 0 14px 36px rgba(0, 0, 0, 0.45);
        --select-arrow: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239a9a9a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
      }
    }

    :root[data-theme="dark"] {
      --bg: #202020;
      --surface: #272727;
      --surface-soft: #2f2f2f;
      --surface-hover: #363636;
      --border: rgba(255, 255, 255, 0.09);
      --border-strong: rgba(255, 255, 255, 0.16);
      --text: #f3f3f3;
      --text-secondary: #c9c9c9;
      --text-muted: #9a9a9a;
      --accent: #4d78ff;
      --accent-hover: #6086ff;
      --accent-fg: #ffffff;
      --accent-soft: rgba(77, 120, 255, 0.16);
      --green: #4ade80;
      --green-bg: rgba(74, 222, 128, 0.13);
      --amber: #fbbf24;
      --amber-bg: rgba(251, 191, 36, 0.13);
      --red: #f87171;
      --red-bg: rgba(248, 113, 113, 0.13);
      --mark-bg: rgba(77, 120, 255, 0.28);
      --mark-text: #dbeafe;
      --shadow-lg: 0 14px 36px rgba(0, 0, 0, 0.45);
      --select-arrow: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239a9a9a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
    }

    * { box-sizing: border-box; }
    html {
      scrollbar-width: thin;
      scrollbar-color: rgba(128, 128, 128, 0.32) transparent;
    }
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb {
      background: rgba(128, 128, 128, 0.3);
      border-radius: 999px;
    }
    ::-webkit-scrollbar-thumb:hover { background: rgba(128, 128, 128, 0.48); }
    ::-webkit-scrollbar-button { display: none; }

    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif;
      font-size: 13px;
      line-height: 1.5;
      background: var(--bg);
      color: var(--text);
      -webkit-font-smoothing: antialiased;
    }

    .container {
      max-width: 960px;
      margin: 0 auto;
      padding: 16px 20px 44px;
    }
    :root.is-embedded .container {
      max-width: 100%;
      padding: 12px 16px 28px;
    }

    svg.ico {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
      stroke: currentColor;
      stroke-width: 1.75;
      stroke-linecap: round;
      stroke-linejoin: round;
      fill: none;
    }

    select, input, textarea, button {
      font: inherit;
      color: inherit;
    }

    select {
      appearance: none;
      -webkit-appearance: none;
      background-image: var(--select-arrow);
      background-repeat: no-repeat;
      background-position: right 9px center;
      padding-right: 28px !important;
    }
    select:focus {
      outline: none;
      border-color: var(--accent);
    }

    /* Top Bar — Single compact row with Memories | Settings switch */
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding-bottom: 12px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 14px;
      flex-wrap: wrap;
    }
    .nav-seg {
      display: inline-flex;
      align-items: center;
      padding: 2px;
      border-radius: 8px;
      background: var(--surface-soft);
      border: 1px solid var(--border);
      gap: 2px;
    }
    .nav-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 26px;
      padding: 0 12px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text-secondary);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background 120ms ease, color 120ms ease;
    }
    .nav-btn:hover { color: var(--text); }
    .nav-btn.active {
      background: var(--surface);
      color: var(--text);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.07);
    }
    .alert-dot {
      display: none;
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--amber);
    }
    .alert-dot.visible { display: inline-block; }

    .top-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    /* Buttons */
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      height: 30px;
      padding: 0 11px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text);
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
    }
    .btn:hover { background: var(--surface-hover); }
    .btn:active:not(:disabled) { transform: scale(0.98); }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-primary {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-fg);
    }
    .btn-primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); color: var(--accent-fg); }
    .btn-ghost {
      border-color: transparent;
      background: transparent;
      color: var(--text-secondary);
    }
    .btn-ghost:hover { background: var(--surface-soft); color: var(--text); }
    .btn-danger-ghost {
      border-color: transparent;
      background: transparent;
      color: var(--text-muted);
    }
    .btn-danger-ghost:hover { background: var(--red-bg); color: var(--red); }
    .btn-danger {
      border-color: rgba(220, 38, 38, 0.25);
      background: var(--red-bg);
      color: var(--red);
    }
    .btn-sm { height: 26px; padding: 0 9px; font-size: 12px; }
    .icon-btn { width: 30px; padding: 0; }

    /* Views */
    .view-panel { display: none; }
    .view-panel.active { display: block; }

    /* Scope & Config Single Row */
    .scope-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px 14px;
      margin-bottom: 10px;
    }
    .scope-selects {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      min-width: 0;
    }
    .folder-select {
      height: 30px;
      min-width: 128px;
      max-width: 220px;
      padding: 0 10px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background-color: var(--surface);
      font-size: 12.5px;
      cursor: pointer;
    }
    .folder-select:disabled { opacity: 0.5; cursor: not-allowed; }

    .config-group {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      min-width: 0;
    }
    .config-group.is-overridden { opacity: 0.65; }
    .control-label {
      font-size: 12px;
      font-weight: 500;
      color: var(--text-muted);
      white-space: nowrap;
    }
    .capsule-list {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      align-items: center;
    }
    .capsule {
      height: 26px;
      padding: 0 10px;
      border-radius: 999px;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--text-secondary);
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
      transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
    }
    .capsule:hover { border-color: var(--accent); color: var(--text); }
    .capsule.active {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: var(--accent);
      font-weight: 600;
    }
    .capsule-add {
      border-style: dashed;
      color: var(--text-muted);
      background: transparent;
    }
    .capsule-wrap {
      display: inline-flex;
      align-items: center;
    }
    .capsule-del {
      margin-left: -2px;
      width: 18px;
      height: 18px;
      border: none;
      background: transparent;
      color: var(--text-muted);
      font-size: 13px;
      line-height: 1;
      cursor: pointer;
      border-radius: 50%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .capsule-del:hover { color: var(--red); background: var(--red-bg); }
    .focus-override-note {
      font-size: 11.5px;
      color: var(--accent);
    }
    .focus-override-note:empty { display: none; }

    /* Segmented control */
    .seg {
      display: inline-flex;
      padding: 2px;
      border-radius: var(--radius-sm);
      background: var(--surface-soft);
      border: 1px solid var(--border);
      gap: 1px;
    }
    .seg-btn {
      height: 24px;
      padding: 0 10px;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--text-secondary);
      font-size: 12px;
      cursor: pointer;
      white-space: nowrap;
      transition: background 120ms ease, color 120ms ease;
    }
    .seg-btn:hover { color: var(--text); }
    .seg-btn.active {
      background: var(--surface);
      color: var(--text);
      font-weight: 600;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }

    .inline-check {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 12px;
      color: var(--text-secondary);
      cursor: pointer;
      white-space: nowrap;
    }
    .inline-check input {
      margin: 0;
      accent-color: var(--accent);
      cursor: pointer;
    }

    /* Switch */
    .switch { position: relative; display: inline-block; width: 34px; height: 20px; flex-shrink: 0; }
    .switch input { opacity: 0; width: 0; height: 0; }
    .slider {
      position: absolute; inset: 0; cursor: pointer;
      border-radius: 999px; background: var(--border-strong); transition: 150ms;
    }
    .slider:before {
      content: ""; position: absolute; left: 2px; bottom: 2px;
      width: 16px; height: 16px; border-radius: 50%; background: #ffffff;
      transition: 150ms; box-shadow: 0 1px 2px rgba(0,0,0,0.2);
    }
    .switch input:checked + .slider { background: var(--accent); }
    .switch input:checked + .slider:before { transform: translateX(14px); }
    .switch input:disabled + .slider { opacity: 0.45; cursor: not-allowed; }

    /* Per-Session Control Bar */
    .chat-control-bar {
      display: none;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px 14px;
      padding: 8px 12px;
      margin-bottom: 10px;
      border: 1px solid var(--border);
      border-left: 2.5px solid var(--accent);
      border-radius: var(--radius-sm);
      background: var(--accent-soft);
      font-size: 12px;
    }
    .chat-control-bar.visible { display: flex; }
    .chat-control-title {
      font-weight: 600;
      color: var(--text);
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .chat-persona-select {
      height: 26px;
      padding: 0 8px;
      border-radius: 5px;
      border: 1px solid var(--border-strong);
      background-color: var(--surface);
      font-size: 12px;
    }

    /* Auto-Hiding Notice Bars */
    .notice-bar {
      display: none;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px 12px;
      padding: 9px 12px;
      margin-bottom: 10px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--surface);
      font-size: 12.5px;
    }
    .notice-bar.visible { display: flex; }
    .notice-amber { border-color: rgba(217, 119, 6, 0.3); background: var(--amber-bg); }
    .notice-red { border-color: rgba(220, 38, 38, 0.28); background: var(--red-bg); cursor: pointer; }
    .notice-blue { border-color: rgba(57, 100, 254, 0.22); background: var(--accent-soft); }

    /* Underline Tabs (matches official DSH 插件 设置/概述/版本信息 style) */
    .tabs {
      display: flex;
      align-items: center;
      gap: 4px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 12px;
      overflow-x: auto;
      scrollbar-width: none;
    }
    .tabs::-webkit-scrollbar { display: none; }
    .tab-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 10px 9px;
      border: none;
      background: transparent;
      color: var(--text-muted);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      border-bottom: 2px solid transparent;
      margin-bottom: -1px;
      transition: color 120ms ease, border-color 120ms ease;
    }
    .tab-btn:hover { color: var(--text); }
    .tab-btn.active {
      color: var(--accent);
      font-weight: 600;
      border-bottom-color: var(--accent);
    }
    .tab-count {
      font-size: 11px;
      font-weight: 500;
      color: var(--text-muted);
      background: var(--surface-soft);
      padding: 0 6px;
      border-radius: 999px;
      line-height: 17px;
      min-width: 18px;
      text-align: center;
    }
    .tab-btn.active .tab-count {
      color: var(--accent);
      background: var(--accent-soft);
    }

    /* Search & View Row — Flex-wrap safe, zero right-edge clipping */
    .list-toolbar {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
      flex-wrap: wrap;
    }
    .search-box {
      position: relative;
      flex: 1 1 200px;
      min-width: 0;
      display: flex;
      align-items: center;
    }
    .search-ico {
      position: absolute;
      left: 10px;
      color: var(--text-muted);
      pointer-events: none;
      display: inline-flex;
    }
    .search-input {
      width: 100%;
      height: 30px;
      padding: 0 28px 0 30px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-strong);
      background: var(--surface);
      font-size: 12.5px;
      outline: none;
    }
    .search-input:focus { border-color: var(--accent); }
    .search-clear {
      position: absolute;
      right: 6px;
      width: 18px;
      height: 18px;
      border: none;
      border-radius: 50%;
      background: var(--surface-soft);
      color: var(--text-muted);
      font-size: 11px;
      display: none;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }
    .search-clear.visible { display: inline-flex; }
    .list-tools-right {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .tag-strip {
      display: none;
      flex-wrap: wrap;
      gap: 5px;
      margin-bottom: 8px;
    }
    .tag-strip.visible { display: flex; }
    .tag-chip {
      height: 22px;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text-secondary);
      font-size: 11.5px;
      cursor: pointer;
    }
    .tag-chip:hover { border-color: var(--border-strong); color: var(--text); }
    .tag-chip.active {
      border-color: var(--accent);
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 500;
    }

    .section-banner {
      margin: 2px 0 10px;
      font-size: 12px;
      color: var(--text-muted);
    }

    /* Cards */
    .cards-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      transition: opacity 100ms ease;
    }
    .cards-list.is-loading {
      opacity: 0.62;
    }
    .memory-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 13px 15px;
      transition: border-color 120ms ease;
    }
    .memory-card:hover { border-color: var(--border-strong); }
    .memory-card.is-paused { opacity: 0.62; border-style: dashed; }

    .card-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 5px;
    }
    .card-title-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .card-title {
      margin: 0;
      font-size: 13.5px;
      font-weight: 600;
      color: var(--text);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      height: 19px;
      padding: 0 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 500;
      background: var(--surface-soft);
      color: var(--text-secondary);
    }
    .badge-amber { background: var(--amber-bg); color: var(--amber); }
    .badge-green { background: var(--green-bg); color: var(--green); }
    .badge-blue { background: var(--accent-soft); color: var(--accent); }
    .badge-muted { background: var(--surface-soft); color: var(--text-muted); }
    .badge-btn {
      border: none;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .badge-btn:hover { background: var(--border); color: var(--text); }

    .card-content {
      margin: 0;
      font-size: 13px;
      color: var(--text-secondary);
      white-space: pre-wrap;
      word-break: break-word;
    }
    .card-content mark, .card-title mark {
      background: var(--mark-bg);
      color: var(--mark-text);
      padding: 0 2px;
      border-radius: 3px;
    }

    .pitfall-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-top: 4px;
    }
    @media (max-width: 640px) { .pitfall-grid { grid-template-columns: 1fr; } }
    .pitfall-box {
      padding: 9px 11px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--surface-soft);
      font-size: 12.5px;
    }
    .pitfall-label {
      font-size: 11px;
      font-weight: 600;
      color: var(--text-muted);
      margin-bottom: 3px;
    }
    .pitfall-warn .pitfall-label { color: var(--red); }
    .pitfall-fix .pitfall-label { color: var(--green); }

    .card-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin-top: 8px;
    }
    .card-tag-pill {
      border: none;
      background: var(--surface-soft);
      color: var(--text-muted);
      font-size: 11px;
      padding: 1px 7px;
      border-radius: 4px;
      cursor: pointer;
    }
    .card-tag-pill:hover { color: var(--text); background: var(--border); }

    .card-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 10px;
      padding-top: 8px;
      border-top: 1px solid var(--border);
    }
    .card-meta {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      font-size: 11.5px;
      color: var(--text-muted);
    }
    .card-actions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 2px;
    }

    /* Official DSH Grouped Settings View */
    .settings-section {
      margin-bottom: 18px;
    }
    .settings-section-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-muted);
      margin: 0 0 7px 2px;
    }
    .settings-card {
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--surface);
      overflow: hidden;
    }
    .setting-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 13px 16px;
      flex-wrap: wrap;
    }
    .setting-row + .setting-row {
      border-top: 1px solid var(--border);
    }
    .setting-info {
      flex: 1 1 240px;
      min-width: 0;
    }
    .setting-title {
      font-size: 13px;
      font-weight: 500;
      color: var(--text);
    }
    .setting-desc {
      margin-top: 2px;
      font-size: 12px;
      color: var(--text-muted);
      line-height: 1.45;
    }
    .setting-control {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .health-control {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
    }
    .mini-meter {
      width: 84px;
      height: 6px;
      border-radius: 999px;
      background: var(--surface-soft);
      overflow: hidden;
    }
    .meter-fill { height: 100%; border-radius: 999px; transition: width 240ms ease; }
    .meter-easy { background: var(--green); }
    .meter-moderate { background: var(--amber); }
    .meter-heavy { background: var(--red); }
    .health-text-easy { color: var(--green); font-weight: 600; }
    .health-text-moderate { color: var(--amber); font-weight: 600; }
    .health-text-heavy { color: var(--red); font-weight: 600; }
    .setting-meta-text {
      font-size: 12px;
      color: var(--text-muted);
      white-space: nowrap;
    }

    /* Timeline */
    .timeline-group { margin-bottom: 16px; }
    .timeline-date {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-muted);
      margin: 0 0 8px 2px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .timeline-rail {
      border-left: 1px solid var(--border-strong);
      margin-left: 6px;
      padding-left: 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .timeline-item { position: relative; }
    .timeline-dot {
      position: absolute;
      left: -18px;
      top: 17px;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--accent);
    }

    /* Empty State */
    .empty-state {
      border: 1px dashed var(--border-strong);
      border-radius: var(--radius);
      padding: 28px 20px;
      text-align: center;
      background: var(--surface);
    }
    .empty-state h3 { margin: 0 0 4px; font-size: 13.5px; font-weight: 600; }
    .empty-state p { margin: 0 0 14px; font-size: 12.5px; color: var(--text-muted); }
    .examples-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 8px;
      text-align: left;
      margin-top: 12px;
    }
    .example-chip {
      border: 1px solid var(--border);
      background: var(--surface-soft);
      border-radius: var(--radius-sm);
      padding: 9px 11px;
      cursor: pointer;
      font-size: 12px;
      color: var(--text-secondary);
      text-align: left;
    }
    .example-chip:hover { border-color: var(--accent); color: var(--text); }
    .example-chip strong { display: block; font-size: 12px; color: var(--text); margin-bottom: 2px; }

    /* Modals */
    .modal-backdrop {
      position: fixed; inset: 0;
      background: rgba(0, 0, 0, 0.38);
      display: none; align-items: center; justify-content: center;
      padding: 18px; z-index: 50;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      width: 100%; max-width: 560px; max-height: 86vh; overflow-y: auto;
      background: var(--surface);
      border: 1px solid var(--border-strong);
      border-radius: 12px;
      padding: 18px 20px;
      box-shadow: var(--shadow-lg);
    }
    .modal-wide { max-width: 700px; }
    .modal-header {
      display: flex; align-items: center; justify-content: space-between;
      margin-bottom: 12px;
    }
    .modal-header h2 { margin: 0; font-size: 15px; font-weight: 600; }
    .form-group { margin-bottom: 11px; }
    .form-label { display: block; font-size: 12.5px; font-weight: 500; margin-bottom: 4px; }
    .form-hint { font-size: 11.5px; color: var(--text-muted); font-weight: 400; margin-left: 6px; }
    .form-input, .form-textarea {
      width: 100%;
      background-color: var(--bg);
      border: 1px solid var(--border-strong);
      border-radius: var(--radius-sm);
      padding: 7px 10px;
      font-size: 13px;
      outline: none;
    }
    .form-textarea { min-height: 88px; resize: vertical; }
    .form-input:focus, .form-textarea:focus { border-color: var(--accent); }

    .choice-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
    @media (max-width: 520px) { .choice-grid { grid-template-columns: repeat(2, 1fr); } }
    .choice-card {
      border: 1px solid var(--border-strong);
      background: var(--bg);
      border-radius: var(--radius-sm);
      padding: 8px;
      cursor: pointer;
      text-align: left;
      font-size: 12px;
    }
    .choice-card.selected {
      border-color: var(--accent);
      background: var(--accent-soft);
      color: var(--accent);
      font-weight: 600;
    }

    .clash-compare { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 12px 0; }
    @media (max-width: 560px) { .clash-compare { grid-template-columns: 1fr; } }
    .clash-side {
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 12px;
      background: var(--surface-soft);
      display: flex; flex-direction: column; justify-content: space-between; gap: 10px;
    }

    .diff-card {
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 11px 12px;
      margin-bottom: 8px;
      background: var(--surface-soft);
    }
    .diff-card.current { border-color: rgba(22, 163, 74, 0.45); background: var(--green-bg); }
    .diff-label { font-size: 11.5px; font-weight: 600; margin-bottom: 4px; display: flex; justify-content: space-between; }

    .alert-box {
      padding: 9px 11px;
      border-radius: var(--radius-sm);
      font-size: 12.5px;
      margin-bottom: 11px;
      display: none;
    }
    .alert-box.show { display: block; }
    .alert-warn { background: var(--amber-bg); border: 1px solid rgba(217, 119, 6, 0.35); color: var(--text); }

    .modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; flex-wrap: wrap; }

    .preview-section {
      border: 1px solid var(--border);
      background: var(--surface-soft);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      margin-bottom: 10px;
    }
    .preview-section h4 { margin: 0 0 6px; font-size: 12.5px; font-weight: 600; }
    .preview-mini-item {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 5px;
      padding: 7px 9px;
      margin-bottom: 5px;
      font-size: 12.5px;
    }
    .preview-mini-item:last-child { margin-bottom: 0; }

    .backup-grid { display: grid; grid-template-columns: 1fr; gap: 8px; margin-top: 8px; }
    .review-card {
      border: 1px solid var(--border);
      background: var(--surface-soft);
      border-radius: var(--radius-sm);
      padding: 11px 12px;
      margin-bottom: 8px;
    }
    .review-card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 4px; }
    .review-card-actions { display: flex; gap: 6px; margin-top: 8px; justify-content: flex-end; }

    .activity-list { display: flex; flex-direction: column; gap: 6px; }
    .activity-row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 8px 11px;
      border-radius: var(--radius-sm);
      background: var(--surface-soft);
      border: 1px solid var(--border);
      font-size: 12.5px;
    }
    .activity-time { font-size: 11.5px; color: var(--text-muted); white-space: nowrap; flex-shrink: 0; }

    .usage-stats-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 14px;
    }
    @media (max-width: 520px) { .usage-stats-grid { grid-template-columns: 1fr; } }
    .usage-stat-box {
      border: 1px solid var(--border);
      background: var(--surface-soft);
      border-radius: var(--radius-sm);
      padding: 10px 12px;
      min-width: 0;
    }
    .usage-stat-label { font-size: 11.5px; color: var(--text-muted); }
    .usage-stat-value {
      font-size: 15px;
      font-weight: 600;
      margin-top: 2px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .usage-table-title {
      font-size: 12px;
      font-weight: 600;
      color: var(--text-muted);
      margin: 12px 0 6px;
    }
    .usage-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 11px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--surface-soft);
      font-size: 12.5px;
      margin-bottom: 6px;
      flex-wrap: wrap;
    }
    .usage-meta {
      font-size: 11.5px;
      color: var(--text-muted);
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
    }
    .usage-model-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 12px;
      flex-wrap: wrap;
      font-size: 12.5px;
      color: var(--text-secondary);
    }

    .toast {
      position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%) translateY(12px);
      background: #111827; color: #ffffff;
      padding: 7px 14px; border-radius: 6px;
      font-size: 12.5px; font-weight: 500;
      box-shadow: var(--shadow-lg);
      opacity: 0; pointer-events: none;
      transition: opacity 180ms ease, transform 180ms ease;
      z-index: 100; max-width: 90vw; text-align: center;
    }
    .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }
  </style>
</head>
<body>
  <div class="container">
    <!-- Single Top Bar: View Switch (Memories | Settings) + Primary Actions -->
    <header class="topbar">
      <div class="nav-seg" role="tablist">
        <button id="navMemoriesBtn" class="nav-btn active" type="button" role="tab" aria-selected="true">${t['navMemories']}</button>
        <button id="navSettingsBtn" class="nav-btn" type="button" role="tab" aria-selected="false">
          <span id="navSettingsText">${t['navSettings']}</span>
          <span id="settingsAlertDot" class="alert-dot"></span>
        </button>
      </div>
      <div class="top-actions">
        <button id="previewAiBtn" class="btn btn-ghost" type="button" title="${t['previewAiBtnTitle']}">
          <svg class="ico" viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
          <span id="previewAiBtnText">${t['previewAiBtn']}</span>
        </button>
        <button id="langToggle" class="btn" type="button">${t['langSwitchBtn']}</button>
        <button id="themeToggle" class="btn icon-btn" type="button" title="${t['themeToggleTitle']}" aria-label="${t['themeToggleTitle']}">
          <svg class="ico" viewBox="0 0 24 24"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>
        </button>
        <button id="openAddBtn" class="btn btn-primary" type="button">
          <svg class="ico" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
          <span id="openAddText">${t['addBtn']}</span>
        </button>
      </div>
    </header>

    <!-- Auto-Hiding Global Paused Notice -->
    <div id="masterPausedBanner" class="notice-bar notice-amber">
      <span id="masterPausedBannerText">${t['masterPausedBanner']}</span>
      <button type="button" class="btn btn-primary btn-sm" id="masterResumeBannerBtn">${t['masterResumeBtn']}</button>
    </div>

    <!-- VIEW 1: Memories -->
    <div id="viewMemories" class="view-panel active">
      <!-- Single Scope & Config Row -->
      <div class="scope-bar">
        <div class="scope-selects">
          <select id="folderSelect" class="folder-select" title="${t['folderSelectTitle']}"><option value="global">${t['folderGlobalOption']}</option></select>
          <select id="chatSelect" class="folder-select" title="${t['chatSelectTitle']}"><option value="">${t['chatAllOption']}</option></select>
        </div>
        <div class="config-group" id="focusBar">
          <span class="control-label" id="focusLabel">${t['focusLabel']}</span>
          <div id="personaCapsules" class="capsule-list"></div>
          <button id="openPersonaBtn" class="capsule capsule-add" type="button">+ ${t['addPersonaBtn']}</button>
          <span id="focusOverrideNote" class="focus-override-note"></span>
        </div>
      </div>

      <!-- Per-Session Control Bar (shown only when a specific session is selected) -->
      <section class="chat-control-bar" id="chatControlBar">
        <span id="chatBarLabel" style="color:var(--text-muted);">${t['chatBarLabel']}</span>
        <span id="chatBarTitle" class="chat-control-title"></span>
        <label class="inline-check">
          <input type="checkbox" id="chatPauseToggle" />
          <span id="chatPauseLabel">${t['chatPauseLabel']}</span>
        </label>
        <label class="inline-check">
          <span id="chatPersonaLabel">${t['chatPersonaLabel']}</span>
          <select id="chatPersonaSelect" class="chat-persona-select"></select>
        </label>
        <label class="inline-check">
          <input type="checkbox" id="chatOnlyToggle" />
          <span id="chatOnlyLabel">${t['chatOnlyToggle']}</span>
        </label>
      </section>

      <!-- Auto-Hiding Action Banners -->
      <div id="reviewBanner" class="notice-bar notice-blue">
        <span id="reviewBannerText"></span>
        <button type="button" class="btn btn-sm" id="reviewOpenBtn">${t['reviewBannerAction']}</button>
      </div>

      <div id="clashBanner" class="notice-bar notice-red">
        <span id="clashBannerText"></span>
        <button type="button" class="btn btn-sm btn-danger" id="clashOpenBtn">${t['clashBannerAction']}</button>
      </div>

      <div id="habitBanner" class="notice-bar notice-blue">
        <span id="habitText" style="flex:1;min-width:200px;"></span>
        <div style="display:flex;gap:6px;">
          <button type="button" class="btn btn-primary btn-sm" id="habitAcceptBtn">${t['habitAccept']}</button>
          <button type="button" class="btn btn-sm" id="habitDismissBtn">${t['habitDismiss']}</button>
        </div>
      </div>

      <!-- Native Underline Tabs -->
      <nav class="tabs" id="tabBar">
        <button class="tab-btn active" data-group="permanent" type="button" title="${t['tabPermanentDesc']}">
          <span id="tabPermanent">${t['tabPermanent']}</span>
          <span class="tab-count" id="count-permanent">0</span>
        </button>
        <button class="tab-btn" data-group="project" type="button" title="${t['tabProjectDesc']}">
          <span id="tabProject">${t['tabProject']}</span>
          <span class="tab-count" id="count-project">0</span>
        </button>
        <button class="tab-btn" data-group="experience" type="button" title="${t['tabExperienceDesc']}">
          <span id="tabExperience">${t['tabExperience']}</span>
          <span class="tab-count" id="count-experience">0</span>
        </button>
        <button class="tab-btn" data-group="pitfalls" type="button" title="${t['tabPitfallsDesc']}">
          <span id="tabPitfalls">${t['tabPitfalls']}</span>
          <span class="tab-count" id="count-pitfalls">0</span>
        </button>
        <button class="tab-btn" data-group="trash" type="button" title="${t['tabTrashDesc']}">
          <span id="tabTrash">${t['tabTrash']}</span>
          <span class="tab-count" id="count-trash">0</span>
        </button>
      </nav>

      <!-- Responsive Search & View Toolbar -->
      <div class="list-toolbar">
        <div class="search-box">
          <span class="search-ico">
            <svg class="ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          </span>
          <input id="searchInput" class="search-input" type="text" placeholder="${t['searchPlaceholder']}" autocomplete="off" />
          <button id="searchClear" class="search-clear" type="button" aria-label="Clear">×</button>
        </div>
        <div class="list-tools-right">
          <div class="seg">
            <button type="button" id="viewCardsBtn" class="seg-btn active">${t['viewCards']}</button>
            <button type="button" id="viewTimelineBtn" class="seg-btn">${t['viewTimeline']}</button>
          </div>
          <button id="tidyBtn" class="btn" type="button" title="${t['tidyBtnTitle']}">${t['tidyBtn']}</button>
        </div>
      </div>

      <div id="tagFilterStrip" class="tag-strip"></div>
      <div class="section-banner" id="sectionBanner"></div>
      <main id="cardsContainer" class="cards-list"></main>
    </div>

    <!-- VIEW 2: Official DSH Grouped Settings -->
    <div id="viewSettings" class="view-panel">
      <section class="settings-section">
        <h3 class="settings-section-title" id="settingsGeneralTitle">${t['settingsGeneralTitle']}</h3>
        <div class="settings-card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="masterSettingTitle">${t['masterSettingTitle']}</div>
              <div class="setting-desc" id="masterSettingDesc">${t['masterSettingDesc']}</div>
            </div>
            <div class="setting-control">
              <label class="switch">
                <input type="checkbox" id="masterEnabledToggle" checked />
                <span class="slider"></span>
              </label>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="refHistorySettingTitle">${t['refHistorySettingTitle']}</div>
              <div class="setting-desc" id="refHistorySettingDesc">${t['refHistorySettingDesc']}</div>
            </div>
            <div class="setting-control">
              <label class="switch">
                <input type="checkbox" id="referenceHistoryToggle" checked />
                <span class="slider"></span>
              </label>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="healthSettingTitle">${t['healthSettingTitle']}</div>
              <div class="setting-desc" id="healthSettingDesc">${t['healthSettingDesc']}</div>
            </div>
            <div class="setting-control">
              <div class="health-control" id="healthWrap" title="${t['healthEasyDesc']}">
                <span id="healthLevelText" class="health-text-easy">${t['healthEasy']}</span>
                <div class="mini-meter"><div class="meter-fill meter-easy" id="healthMeter" style="width: 12%;"></div></div>
                <span id="healthPercent" class="setting-meta-text">0%</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-section">
        <h3 class="settings-section-title" id="settingsExtractionTitle">${t['settingsExtractionTitle']}</h3>
        <div class="settings-card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="engineTitle">${t['engineTitle']}</div>
              <div class="setting-desc" id="engineSettingDesc">${t['engineSettingDesc']}</div>
            </div>
            <div class="setting-control">
              <div class="seg">
                <button type="button" id="gearFastBtn" class="seg-btn active" title="${t['engineFastDesc']}">${t['engineFastBtn']}</button>
                <button type="button" id="gearSmartBtn" class="seg-btn" title="${t['engineSmartDesc']}">${t['engineSmartBtn']}</button>
              </div>
            </div>
          </div>
          <div class="setting-row" id="smartModelRow" style="display:none;">
            <div class="setting-info">
              <div class="setting-title" id="smartModelTitle">${t['smartModelTitle']}</div>
              <div class="setting-desc" id="smartModelDesc">${t['smartModelDesc']}</div>
            </div>
            <div class="setting-control">
              <select id="smartModelSelect" class="folder-select" style="max-width:260px;" title="${t['smartModelSelectTitle']}"></select>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="usageSettingTitle">${t['usageSettingTitle']}</div>
              <div class="setting-desc" id="usageSettingDesc">${t['usageSettingDesc']}</div>
            </div>
            <div class="setting-control">
              <span id="usageTokenCount" class="setting-meta-text">${t['usageBtnZero']}</span>
              <button type="button" id="usageSummaryBtn" class="btn btn-sm" title="${t['usageBtnTitle']}">${t['usageViewBtn']}</button>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="reviewSettingTitle">${t['reviewSettingTitle']}</div>
              <div class="setting-desc" id="reviewSettingDesc">${t['reviewSettingDesc']}</div>
            </div>
            <div class="setting-control">
              <label class="switch">
                <input type="checkbox" id="reviewBeforeSaveToggle" />
                <span class="slider"></span>
              </label>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-section">
        <h3 class="settings-section-title" id="settingsPrivacyTitle">${t['settingsPrivacyTitle']}</h3>
        <div class="settings-card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="privacySettingTitle">${t['privacySettingTitle']}</div>
              <div class="setting-desc" id="privacySettingDesc">${t['privacySettingDesc']}</div>
            </div>
            <div class="setting-control">
              <span id="shieldCounter" class="setting-meta-text">${t['shieldZero']}</span>
              <label class="switch">
                <input type="checkbox" id="privacyEnabledToggle" checked />
                <span class="slider"></span>
              </label>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="privacyStrictTitle">${t['privacyStrictTitle']}</div>
              <div class="setting-desc" id="privacyStrictDesc">${t['privacyStrictDesc']}</div>
            </div>
            <div class="setting-control">
              <label class="switch">
                <input type="checkbox" id="privacyStrictToggle" />
                <span class="slider"></span>
              </label>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-section">
        <h3 class="settings-section-title" id="settingsDataTitle">${t['settingsDataTitle']}</h3>
        <div class="settings-card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="tidySettingTitle">${t['tidySettingTitle']}</div>
              <div class="setting-desc" id="tidySettingDesc">${t['tidySettingDesc']}</div>
            </div>
            <div class="setting-control">
              <button type="button" id="settingsTidyBtn" class="btn btn-sm">${t['tidyBtn']}</button>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="backupSettingTitle">${t['backupSettingTitle']}</div>
              <div class="setting-desc" id="backupSettingDesc">${t['backupSettingDesc']}</div>
            </div>
            <div class="setting-control">
              <button type="button" id="backupBtn" class="btn btn-sm">${t['backupBtn']}</button>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="activitySettingTitle">${t['activitySettingTitle']}</div>
              <div class="setting-desc" id="activitySettingDesc">${t['activitySettingDesc']}</div>
            </div>
            <div class="setting-control">
              <button type="button" id="activityBtn" class="btn btn-sm">${t['activityViewBtn']}</button>
            </div>
          </div>
        </div>
      </section>
    </div>
  </div>

  <!-- Add / Edit Modal -->
  <div class="modal-backdrop" id="editorModal">
    <div class="modal">
      <div class="modal-header">
        <h2 id="editorTitle">${t['editorAddTitle']}</h2>
        <button class="btn btn-ghost btn-sm" id="closeEditorBtn" type="button">${t['closeBtn']}</button>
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

      <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;">
        <div class="form-group">
          <label class="form-label" id="fieldScopeLabel">${t['fieldScopeLabel']}</label>
          <select id="scopeSelect" class="form-input"></select>
        </div>
        <div class="form-group">
          <label class="form-label" id="fieldPersonaLabel">${t['fieldPersonaLabel']}</label>
          <select id="personaSelect" class="form-input"></select>
        </div>
        <div class="form-group">
          <label class="form-label" id="fieldExpiryLabel">${t['fieldExpiryLabel']}</label>
          <select id="expirySelect" class="form-input">
            <option value="0">${t['expiryPermanent']}</option>
            <option value="1">${t['expiry1d']}</option>
            <option value="7">${t['expiry7d']}</option>
            <option value="30">${t['expiry30d']}</option>
          </select>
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
        <button class="btn" id="cancelEditorBtn" type="button">${t['cancelBtn']}</button>
        <button class="btn btn-primary" id="saveEditorBtn" type="button">${t['saveBtn']}</button>
      </div>
    </div>
  </div>

  <!-- History Modal -->
  <div class="modal-backdrop" id="historyModal">
    <div class="modal">
      <div class="modal-header">
        <h2 id="historyModalTitle">${t['historyModalTitle']}</h2>
        <button class="btn btn-ghost btn-sm" id="closeHistoryBtn" type="button">${t['closeBtn']}</button>
      </div>
      <p id="historyModalDesc" style="margin:0 0 12px;font-size:12.5px;color:var(--text-muted);">${t['historyModalDesc']}</p>
      <div id="historyList"></div>
    </div>
  </div>

  <!-- Conflicts Modal -->
  <div class="modal-backdrop" id="clashModal">
    <div class="modal modal-wide">
      <div class="modal-header">
        <h2 id="clashModalTitle">${t['clashModalTitle']}</h2>
        <button class="btn btn-ghost btn-sm" id="closeClashBtn" type="button">${t['closeBtn']}</button>
      </div>
      <p id="clashModalDesc" style="margin:0 0 12px;font-size:12.5px;color:var(--text-muted);">${t['clashModalDesc']}</p>
      <div id="clashContent"></div>
    </div>
  </div>

  <!-- New Config Modal -->
  <div class="modal-backdrop" id="personaModal">
    <div class="modal" style="max-width:400px;">
      <div class="modal-header">
        <h2 id="personaModalTitle">${t['personaModalTitle']}</h2>
        <button class="btn btn-ghost btn-sm" id="closePersonaBtn" type="button">${t['closeBtn']}</button>
      </div>
      <div class="form-group">
        <label class="form-label" id="personaNameLabel">${t['personaNameLabel']}</label>
        <input id="inputPersonaName" class="form-input" type="text" />
      </div>
      <div class="modal-actions">
        <button class="btn" id="cancelPersonaBtn" type="button">${t['cancelBtn']}</button>
        <button class="btn btn-primary" id="createPersonaBtn" type="button">${t['personaCreateBtn']}</button>
      </div>
    </div>
  </div>

  <!-- Preview Modal -->
  <div class="modal-backdrop" id="previewModal">
    <div class="modal modal-wide">
      <div class="modal-header">
        <h2 id="previewModalTitle">${t['previewModalTitle']}</h2>
        <button class="btn btn-ghost btn-sm" id="closePreviewBtn" type="button">${t['closeBtn']}</button>
      </div>
      <p id="previewModalDesc" style="margin:0 0 12px;font-size:12.5px;color:var(--text-muted);">${t['previewModalDesc']}</p>
      <div class="form-group">
        <label class="form-label" id="previewTestLabel">${t['previewTestLabel']}</label>
        <div style="display:flex;gap:6px;">
          <input id="previewQueryInput" class="form-input" type="text" placeholder="${t['previewTestPlaceholder']}" />
          <button type="button" class="btn btn-primary" id="previewTestBtn">${t['previewTestBtn']}</button>
        </div>
      </div>
      <div id="previewContent"></div>
    </div>
  </div>

  <!-- Review Modal -->
  <div class="modal-backdrop" id="reviewModal">
    <div class="modal modal-wide">
      <div class="modal-header">
        <h2 id="reviewModalTitle">${t['reviewModalTitle']}</h2>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-primary btn-sm" id="reviewApproveAllBtn" type="button">${t['reviewApproveAll']}</button>
          <button class="btn btn-ghost btn-sm" id="closeReviewBtn" type="button">${t['closeBtn']}</button>
        </div>
      </div>
      <p id="reviewModalDesc" style="margin:0 0 12px;font-size:12.5px;color:var(--text-muted);">${t['reviewModalDesc']}</p>
      <div id="reviewContent"></div>
    </div>
  </div>

  <!-- Backup Modal -->
  <div class="modal-backdrop" id="backupModal">
    <div class="modal" style="max-width:420px;">
      <div class="modal-header">
        <h2 id="backupModalTitle">${t['backupModalTitle']}</h2>
        <button class="btn btn-ghost btn-sm" id="closeBackupBtn" type="button">${t['closeBtn']}</button>
      </div>
      <p id="backupModalDesc" style="margin:0 0 10px;font-size:12.5px;color:var(--text-muted);">${t['backupModalDesc']}</p>
      <div class="backup-grid">
        <button type="button" class="btn btn-primary" id="exportJsonBtn">${t['exportJsonBtn']}</button>
        <button type="button" class="btn" id="exportMdBtn">${t['exportMdBtn']}</button>
        <button type="button" class="btn" id="importJsonBtn">${t['importJsonBtn']}</button>
        <input id="importFileInput" type="file" accept=".json,application/json" style="display:none;" />
      </div>
    </div>
  </div>

  <!-- Activity Modal -->
  <div class="modal-backdrop" id="activityModal">
    <div class="modal modal-wide">
      <div class="modal-header">
        <h2 id="activityModalTitle">${t['activityModalTitle']}</h2>
        <button class="btn btn-ghost btn-sm" id="closeActivityBtn" type="button">${t['closeBtn']}</button>
      </div>
      <p id="activityModalDesc" style="margin:0 0 12px;font-size:12.5px;color:var(--text-muted);">${t['activityModalDesc']}</p>
      <div id="activityList" class="activity-list"></div>
    </div>
  </div>

  <!-- Usage Modal -->
  <div class="modal-backdrop" id="usageModal">
    <div class="modal modal-wide">
      <div class="modal-header">
        <h2 id="usageModalTitle">${t['usageModalTitle']}</h2>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-sm" id="usageResetBtn" type="button">${t['usageResetBtn']}</button>
          <button class="btn btn-ghost btn-sm" id="closeUsageBtn" type="button">${t['closeBtn']}</button>
        </div>
      </div>
      <p id="usageModalDesc" style="margin:0 0 10px;font-size:12.5px;color:var(--text-muted);">${t['usageModalDesc']}</p>
      <div class="usage-model-bar">
        <span id="smartModelLabel" class="control-label">${t['smartModelLabel']}</span>
        <select id="usageModelSelect" class="folder-select" style="height:28px;max-width:280px;" title="${t['smartModelSelectTitle']}"></select>
      </div>
      <div id="usageContent"></div>
    </div>
  </div>

  <div class="toast" id="toast"></div>

  <script>
    const I18N = ${i18nJson};
    const storedLang = (typeof localStorage !== 'undefined' && localStorage.getItem('cortex_ui_lang')) || '${initialLang}';

    const state = {
      lang: storedLang === 'en' ? 'en' : 'zh',
      activeView: 'memories',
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

    function switchView(nextView) {
      state.activeView = nextView === 'settings' ? 'settings' : 'memories';
      const isSettings = state.activeView === 'settings';
      $('viewMemories').classList.toggle('active', !isSettings);
      $('viewSettings').classList.toggle('active', isSettings);
      $('navMemoriesBtn').classList.toggle('active', !isSettings);
      $('navSettingsBtn').classList.toggle('active', isSettings);
      $('navMemoriesBtn').setAttribute('aria-selected', String(!isSettings));
      $('navSettingsBtn').setAttribute('aria-selected', String(isSettings));
    }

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
      el._timer = setTimeout(() => el.classList.remove('show'), 2600);
    }

    function escapeHtml(str) {
      return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function escapeAttr(str) {
      return escapeHtml(str).replace(/'/g, '&#39;');
    }

    function highlightText(text, query) {
      const raw = String(text || '');
      const q = (query || '').trim();
      if (!q) return escapeHtml(raw);
      const tokens = q.split(/\\s+/).filter(t => t.length >= 1).slice(0, 6);
      if (tokens.length === 0) return escapeHtml(raw);
      const pattern = tokens.map(t => t.replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&')).join('|');
      try {
        const re = new RegExp(pattern, 'gi');
        let out = '';
        let lastIndex = 0;
        let match;
        while ((match = re.exec(raw)) !== null) {
          if (match.index > lastIndex) {
            out += escapeHtml(raw.slice(lastIndex, match.index));
          }
          const matchedText = match[0];
          if (matchedText.length === 0) {
            re.lastIndex += 1;
            continue;
          }
          out += '<mark>' + escapeHtml(matchedText) + '</mark>';
          lastIndex = match.index + matchedText.length;
        }
        if (lastIndex < raw.length) {
          out += escapeHtml(raw.slice(lastIndex));
        }
        return out;
      } catch {
        return escapeHtml(raw);
      }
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
        'focusLabel','engineTitle',
        'settingsGeneralTitle','settingsExtractionTitle','settingsPrivacyTitle','settingsDataTitle',
        'masterSettingTitle','masterSettingDesc',
        'refHistorySettingTitle','refHistorySettingDesc',
        'healthSettingTitle','healthSettingDesc',
        'engineSettingDesc','smartModelTitle','smartModelDesc',
        'usageSettingTitle','usageSettingDesc',
        'reviewSettingTitle','reviewSettingDesc',
        'privacySettingTitle','privacySettingDesc',
        'privacyStrictTitle','privacyStrictDesc',
        'tidySettingTitle','tidySettingDesc',
        'backupSettingTitle','backupSettingDesc',
        'activitySettingTitle','activitySettingDesc',
        'tabPermanent','tabProject','tabExperience','tabPitfalls','tabTrash',
        'fieldGroupLabel','choicePermanent','choicePermanentSub','choiceProject','choiceProjectSub',
        'choiceExperience','choiceExperienceSub','choicePitfall','choicePitfallSub',
        'fieldScopeLabel','fieldPersonaLabel','fieldExpiryLabel','fieldTitleLabel','fieldTitleHint',
        'fieldTriggerLabel','fieldFixLabel','fieldContentLabel','quickExamplesLabel',
        'historyModalTitle','historyModalDesc','clashModalTitle','clashModalDesc',
        'personaModalTitle','personaNameLabel',
        'reviewModalTitle','reviewModalDesc',
        'previewModalTitle','previewModalDesc','previewTestLabel',
        'fieldTagsLabel','backupModalTitle','backupModalDesc',
        'activityModalTitle','activityModalDesc',
        'usageModalTitle','usageModalDesc'
      ];
      for (const id of ids) {
        const el = $(id);
        if (el) el.textContent = tr(id);
      }
      $('navMemoriesBtn').textContent = tr('navMemories');
      $('navSettingsText').textContent = tr('navSettings');
      $('usageSummaryBtn').textContent = tr('usageViewBtn');
      $('usageSummaryBtn').title = tr('usageBtnTitle');
      $('usageResetBtn').textContent = tr('usageResetBtn');
      $('closeUsageBtn').textContent = tr('closeBtn');
      $('smartModelLabel').textContent = tr('smartModelLabel');
      $('smartModelSelect').title = tr('smartModelSelectTitle');
      $('usageModelSelect').title = tr('smartModelSelectTitle');
      $('openAddText').textContent = tr('addBtn');
      $('activityBtn').textContent = tr('activityViewBtn');
      $('previewAiBtnText').textContent = tr('previewAiBtn');
      $('previewAiBtn').title = tr('previewAiBtnTitle');
      $('backupBtn').textContent = tr('backupBtn');
      $('settingsTidyBtn').textContent = tr('tidyBtn');
      $('closeActivityBtn').textContent = tr('closeBtn');
      $('masterPausedBannerText').textContent = tr('masterPausedBanner');
      $('masterResumeBannerBtn').textContent = tr('masterResumeBtn');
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
      $('openPersonaBtn').textContent = '+ ' + tr('addPersonaBtn');
      $('gearFastBtn').textContent = tr('engineFastBtn');
      $('gearFastBtn').title = tr('engineFastDesc');
      $('gearSmartBtn').textContent = tr('engineSmartBtn');
      $('gearSmartBtn').title = tr('engineSmartDesc');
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
      const expSel = $('expirySelect');
      const expVal = expSel.value || '0';
      setSelectOptionsIfChanged(
        expSel,
        '<option value="0">' + escapeHtml(tr('expiryPermanent')) + '</option>' +
        '<option value="1">' + escapeHtml(tr('expiry1d')) + '</option>' +
        '<option value="7">' + escapeHtml(tr('expiry7d')) + '</option>' +
        '<option value="30">' + escapeHtml(tr('expiry30d')) + '</option>',
        expVal
      );

      $('tabPermanent').parentElement.title = tr('tabPermanentDesc');
      $('tabProject').parentElement.title = tr('tabProjectDesc');
      $('tabExperience').parentElement.title = tr('tabExperienceDesc');
      $('tabPitfalls').parentElement.title = tr('tabPitfallsDesc');
      $('tabTrash').parentElement.title = tr('tabTrashDesc');

      populateScopeSelect(null);
      $('chatSelect').title = state.activeFolder === 'global' ? tr('chatDisabledGlobalTitle') : tr('chatSelectTitle');
      $('chatBarLabel').textContent = tr('chatBarLabel');
      $('chatPauseLabel').textContent = tr('chatPauseLabel');
      $('chatPersonaLabel').textContent = tr('chatPersonaLabel');
      $('chatOnlyLabel').textContent = tr('chatOnlyToggle');

      $('modalExamples').innerHTML = getExamples().map((ex, idx) =>
        '<button type="button" class="example-chip" data-action="use-example" data-idx="' + idx + '"><strong>' + escapeHtml(ex.label) + '</strong>' + escapeHtml(ex.title) + '</button>'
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

    const tabCache = new Map();
    let listAbortCtrl = null;
    let listReqSeq = 0;

    function getTabCacheKey() {
      const persona = (state.overview && state.overview.activePersona) || 'general';
      return [
        state.activeFolder || 'global',
        state.activeSession || '',
        state.onlyThisChat ? '1' : '0',
        persona,
        state.activeGroup,
        state.activeTag || ''
      ].join('|');
    }

    function setSelectOptionsIfChanged(selectEl, optionsHtml, nextValue) {
      if (!selectEl) return;
      if (selectEl.dataset.optSig !== optionsHtml) {
        selectEl.innerHTML = optionsHtml;
        selectEl.dataset.optSig = optionsHtml;
      }
      if (selectEl.value !== nextValue) {
        selectEl.value = nextValue;
      }
    }

    async function api(path, options) {
      const sep = path.includes('?') ? '&' : '?';
      const method = (options && options.method ? String(options.method) : 'GET').toUpperCase();
      if (method !== 'GET') tabCache.clear();
      const res = await fetch(API_BASE + path + sep + 'lang=' + state.lang, {
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'dsh-memory-cortex',
        },
        ...options
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || (state.lang === 'en' ? 'Request failed.' : '操作失败，请稍后再试。'));
      }
      return data;
    }

    async function refreshAll() {
      const folderParam = encodeURIComponent(state.activeFolder || '');
      const sessionParam = state.activeSession ? '&session=' + encodeURIComponent(state.activeSession) : '';
      const onlyParam = state.activeSession && state.onlyThisChat ? '&onlyThisChat=1' : '';
      if (state.activeFolder) {
        const listParams = new URLSearchParams();
        listParams.set('folder', state.activeFolder);
        listParams.set('group', state.activeGroup);
        if (state.activeSession) listParams.set('session', state.activeSession);
        if (state.activeSession && state.onlyThisChat) listParams.set('onlyThisChat', '1');
        if (state.query.trim()) listParams.set('q', state.query.trim());
        if (state.activeTag.trim()) listParams.set('tag', state.activeTag.trim());
        if (listAbortCtrl) {
          try { listAbortCtrl.abort(); } catch {}
        }
        const ctrl = new AbortController();
        listAbortCtrl = ctrl;
        const seq = ++listReqSeq;
        try {
          const [ov, listData] = await Promise.all([
            api('/api/overview?folder=' + folderParam + sessionParam + onlyParam),
            api('/api/memories?' + listParams.toString(), { signal: ctrl.signal }),
          ]);
          state.overview = ov;
          renderOverview(ov);
          if (seq === listReqSeq) {
            state.items = listData.items || [];
            if (!state.query.trim()) tabCache.set(getTabCacheKey(), state.items);
            renderCards();
          }
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          throw err;
        }
        return;
      }
      const ov = await api('/api/overview?folder=' + folderParam + sessionParam + onlyParam);
      state.overview = ov;
      if (!state.activeFolder && ov.currentFolderKey) {
        state.activeFolder = ov.currentFolderKey;
      }
      renderOverview(ov);
      await refreshList();
    }

    function populateModelSelect(selectEl, models, selected) {
      if (!selectEl) return;
      const opts = ['<option value="">' + escapeHtml(tr('smartModelFollow')) + '</option>'];
      const seen = new Set();
      for (const m of models || []) {
        const val = m.provider + '::' + m.model;
        if (seen.has(val)) continue;
        seen.add(val);
        const text = m.label ? (m.label + ' (' + m.provider + ')') : (m.model + ' (' + m.provider + ')');
        opts.push('<option value="' + escapeAttr(val) + '">' + escapeHtml(text) + '</option>');
      }
      const selVal = selected && selected.provider && selected.model ? (selected.provider + '::' + selected.model) : '';
      if (selVal && !seen.has(selVal)) {
        opts.push('<option value="' + escapeAttr(selVal) + '">' + escapeHtml(selected.model + ' (' + selected.provider + ')') + '</option>');
      }
      setSelectOptionsIfChanged(selectEl, opts.join(''), selVal);
    }

    function renderOverview(ov) {
      const masterOn = ov.masterEnabled !== false;
      $('masterEnabledToggle').checked = masterOn;
      $('referenceHistoryToggle').checked = ov.referenceChatHistory !== false;
      $('settingsAlertDot').classList.toggle('visible', !masterOn);
      $('masterPausedBanner').classList.toggle('visible', !masterOn);

      const sel = $('folderSelect');
      const opts = ov.folders.map(f => '<option value="' + escapeAttr(f.key) + '">' + escapeHtml(f.name) + '</option>');
      opts.push('<option value="global">' + escapeHtml(tr('folderGlobalOption')) + '</option>');
      const targetFolder = state.activeFolder || ov.currentFolderKey || 'global';
      setSelectOptionsIfChanged(sel, opts.join(''), targetFolder);
      const isGlobalView = sel.value === 'global';

      const caps = $('personaCapsules');
      caps.innerHTML = (ov.personas || []).map(p => {
        const label = state.lang === 'en' ? p.nameEn : p.nameZh;
        const active = p.id === ov.activePersona ? ' active' : '';
        const delBtn = p.builtin ? '' : '<button type="button" class="capsule-del" data-action="delete-persona" data-persona="' + escapeAttr(p.id) + '" title="' + escapeAttr(tr('deletePersonaTitle')) + '" aria-label="' + escapeAttr(tr('deletePersonaTitle')) + '">×</button>';
        return '<span class="capsule-wrap"><button type="button" class="capsule' + active + '" data-action="switch-persona" data-persona="' + escapeAttr(p.id) + '">' + escapeHtml(label) + '</button>' + delBtn + '</span>';
      }).join('');

      const pSel = $('personaSelect');
      const pOpts = ['<option value="all">' + escapeHtml(tr('personaAll')) + '</option>'];
      for (const p of ov.personas || []) {
        const label = state.lang === 'en' ? p.nameEn : p.nameZh;
        pOpts.push('<option value="' + escapeAttr(p.id) + '">' + escapeHtml(label) + '</option>');
      }
      setSelectOptionsIfChanged(pSel, pOpts.join(''), pSel.value || ov.activePersona || 'general');

      const cSel = $('chatSelect');
      const sessions = ov.sessions || [];
      const cOpts = ['<option value="">' + escapeHtml(tr('chatAllOption')) + '</option>'];
      for (const s of sessions) {
        const label = s.memoryPaused ? s.title + ' (' + tr('pausedBadge') + ')' : s.title;
        cOpts.push('<option value="' + escapeAttr(s.sessionId) + '">' + escapeHtml(label) + '</option>');
      }
      if (isGlobalView) {
        state.activeSession = '';
        state.onlyThisChat = false;
        setSelectOptionsIfChanged(cSel, cOpts.join(''), '');
        cSel.disabled = true;
        cSel.title = tr('chatDisabledGlobalTitle');
      } else {
        cSel.disabled = false;
        cSel.title = tr('chatSelectTitle');
        if (state.activeSession && !sessions.some(s => s.sessionId === state.activeSession)) {
          state.activeSession = '';
          state.onlyThisChat = false;
        }
        setSelectOptionsIfChanged(cSel, cOpts.join(''), state.activeSession || '');
      }

      const chatBar = $('chatControlBar');
      const curSess = isGlobalView ? null : ov.selectedSession;
      if (curSess) {
        $('chatBarTitle').textContent = curSess.title;
        $('chatPauseToggle').checked = Boolean(curSess.memoryPaused);
        $('chatOnlyToggle').checked = Boolean(state.onlyThisChat);
        const cpSel = $('chatPersonaSelect');
        const cpOpts = ['<option value="follow">' + escapeHtml(tr('chatPersonaFollow')) + '</option>'];
        for (const p of ov.personas || []) {
          const label = state.lang === 'en' ? p.nameEn : p.nameZh;
          cpOpts.push('<option value="' + escapeAttr(p.id) + '">' + escapeHtml(label) + '</option>');
        }
        setSelectOptionsIfChanged(cpSel, cpOpts.join(''), curSess.personaOverride || 'follow');
        chatBar.classList.add('visible');
      } else {
        chatBar.classList.remove('visible');
      }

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
        const opLabel = op ? (state.lang === 'en' ? op.nameEn : op.nameZh) : curSess.personaOverride;
        focusBar.classList.add('is-overridden');
        focusNote.textContent = tr('focusNoteChatOverridePrefix') + opLabel + tr('focusNoteChatOverrideSuffix');
      } else {
        focusBar.classList.remove('is-overridden');
        focusNote.textContent = '';
      }

      const levelKey = ov.health.level === 'heavy' ? 'Heavy' : (ov.health.level === 'moderate' ? 'Moderate' : 'Easy');
      const levelEl = $('healthLevelText');
      levelEl.textContent = tr('health' + levelKey);
      levelEl.className = 'health-text-' + ov.health.level;
      $('healthWrap').title = tr('health' + levelKey + 'Desc');
      $('healthPercent').textContent = Math.max(0, Math.min(100, ov.health.percent)) + '%';
      const meter = $('healthMeter');
      meter.style.width = Math.max(6, Math.min(100, ov.health.percent)) + '%';
      meter.className = 'meter-fill meter-' + ov.health.level;

      const isSmart = ov.engineMode === 'smart';
      $('gearFastBtn').classList.toggle('active', !isSmart);
      $('gearSmartBtn').classList.toggle('active', isSmart);
      $('smartModelRow').style.display = isSmart ? 'flex' : 'none';

      const u = ov.usage || { totalCalls: 0, totalTokens: 0, selectedModel: null };
      $('usageTokenCount').textContent = Number(u.totalTokens || 0).toLocaleString() + (state.lang === 'en' ? ' tokens' : ' Token');
      populateModelSelect($('smartModelSelect'), ov.availableModels || [], u.selectedModel || null);

      $('privacyEnabledToggle').checked = ov.privacy.enabled;
      $('privacyStrictToggle').checked = ov.privacy.strictBlock;
      $('privacyStrictToggle').disabled = !ov.privacy.enabled;
      $('shieldCounter').textContent = ov.privacy.totalRedactions > 0
        ? tr('shieldCountPrefix') + ov.privacy.totalRedactions + tr('shieldCountSuffix')
        : tr('shieldZero');

      const conflicts = ov.pendingConflicts || [];
      const clashEl = $('clashBanner');
      if (conflicts.length > 0) {
        $('clashBannerText').textContent = tr('clashBannerPrefix') + conflicts.length + tr('clashBannerSuffix');
        clashEl.classList.add('visible');
      } else {
        clashEl.classList.remove('visible');
      }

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

      $('reviewBeforeSaveToggle').checked = Boolean(ov.reviewBeforeSave);
      const reviews = ov.pendingReviews || [];
      const reviewEl = $('reviewBanner');
      if (reviews.length > 0) {
        $('reviewBannerText').textContent = tr('reviewBannerPrefix') + reviews.length + tr('reviewBannerSuffix');
        reviewEl.classList.add('visible');
      } else {
        reviewEl.classList.remove('visible');
      }

      renderTagStrip(ov);

      $('count-permanent').textContent = String(ov.counts.permanent);
      $('count-project').textContent = String(ov.counts.project);
      $('count-experience').textContent = String(ov.counts.experience);
      $('count-pitfalls').textContent = String(ov.counts.pitfalls);
      $('count-trash').textContent = String(ov.counts.trash);
    }

    function renderTagStrip(ov) {
      const strip = $('tagFilterStrip');
      const byGroup = (ov && ov.tagsByGroup) || {};
      const groupTags = state.activeGroup === 'trash' ? [] : (byGroup[state.activeGroup] || []);
      if (state.activeTag && !groupTags.some(t => t.tag.toLowerCase() === state.activeTag.toLowerCase())) {
        state.activeTag = '';
      }
      if (groupTags.length > 0) {
        const chips = ['<button type="button" class="tag-chip' + (!state.activeTag ? ' active' : '') + '" data-action="filter-tag" data-tag="">' + escapeHtml(tr('allTags')) + '</button>'];
        for (const t of groupTags) {
          const active = state.activeTag.toLowerCase() === t.tag.toLowerCase() ? ' active' : '';
          chips.push('<button type="button" class="tag-chip' + active + '" data-action="filter-tag" data-tag="' + escapeAttr(t.tag) + '">' + escapeHtml(t.tag) + ' (' + t.count + ')</button>');
        }
        strip.innerHTML = chips.join('');
        strip.classList.add('visible');
      } else {
        strip.innerHTML = '';
        strip.classList.remove('visible');
      }
    }

    async function refreshList() {
      const hasQuery = state.query.trim().length > 0;
      const cacheKey = hasQuery ? '' : getTabCacheKey();
      const container = $('cardsContainer');
      if (!hasQuery && tabCache.has(cacheKey)) {
        state.items = tabCache.get(cacheKey);
        renderCards();
      } else if (container) {
        container.classList.add('is-loading');
      }
      if (listAbortCtrl) {
        try { listAbortCtrl.abort(); } catch {}
      }
      const ctrl = new AbortController();
      listAbortCtrl = ctrl;
      const seq = ++listReqSeq;
      const params = new URLSearchParams();
      params.set('folder', state.activeFolder || 'global');
      params.set('group', state.activeGroup);
      if (state.activeSession) params.set('session', state.activeSession);
      if (state.activeSession && state.onlyThisChat) params.set('onlyThisChat', '1');
      if (hasQuery) params.set('q', state.query.trim());
      if (state.activeTag.trim()) params.set('tag', state.activeTag.trim());
      try {
        const data = await api('/api/memories?' + params.toString(), { signal: ctrl.signal });
        if (seq !== listReqSeq) return;
        state.items = data.items || [];
        if (!hasQuery) tabCache.set(cacheKey, state.items);
        renderCards();
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        throw err;
      } finally {
        if (seq === listReqSeq && container) {
          container.classList.remove('is-loading');
        }
      }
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
      const idAttr = escapeAttr(item.id);
      const vitalityClass = item.vitalityKind === 'hot' ? 'badge badge-blue' : (item.vitalityKind === 'fading' ? 'badge badge-muted' : 'badge');
      const relevanceHtml = item.relevanceLabel
        ? '<span class="badge ' + (item.relevanceHigh ? 'badge-blue' : 'badge-muted') + '">' + escapeHtml(item.relevanceLabel) + '</span>'
        : '';
      const historyHtml = item.updateCount > 0 && state.activeGroup !== 'trash'
        ? '<button type="button" class="badge badge-btn" data-action="history" data-id="' + idAttr + '">' + escapeHtml(tr('historyBadgePrefix') + item.updateCount + tr('historyBadgeSuffix')) + '</button>'
        : '';
      const preventedHtml = item.group === 'pitfalls' && item.preventedCount > 0
        ? '<span class="badge badge-green">' + escapeHtml(tr('pitfallSavedPrefix') + item.preventedCount + tr('pitfallSavedSuffix')) + '</span>'
        : '';
      const personaBadge = item.personaLabel ? '<span class="badge">' + escapeHtml(item.personaLabel) + '</span>' : '';
      const pausedHtml = item.paused && state.activeGroup !== 'trash'
        ? '<span class="badge badge-amber">' + escapeHtml(tr('pausedBadge')) + '</span>'
        : '';
      const expiryHtml = item.expiryLabel && state.activeGroup !== 'trash'
        ? '<span class="badge badge-amber">' + escapeHtml(item.expiryLabel) + '</span>'
        : '';
      const tagsHtml = (item.tags && item.tags.length > 0)
        ? '<div class="card-tags">' + item.tags.map(tg => '<button type="button" class="card-tag-pill" data-action="filter-tag" data-tag="' + escapeAttr(tg) + '">' + escapeHtml(tg) + '</button>').join('') + '</div>'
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

      let actionsHtml = '';
      if (state.activeGroup === 'trash') {
        actionsHtml =
          '<button class="btn btn-sm" type="button" data-action="restore" data-id="' + idAttr + '">' + escapeHtml(tr('btnRestore')) + '</button>' +
          '<button class="btn btn-danger-ghost btn-sm" type="button" data-action="purge" data-id="' + idAttr + '">' + escapeHtml(tr('btnPurge')) + '</button>';
      } else {
        const pinBtnText = item.group === 'permanent' ? tr('btnUnpin') : tr('btnPin');
        const pinBtn = item.group === 'pitfalls' ? '' : '<button class="btn btn-ghost btn-sm" type="button" data-action="pin" data-id="' + idAttr + '">' + escapeHtml(pinBtnText) + '</button>';
        actionsHtml =
          '<button class="btn btn-ghost btn-sm" type="button" data-action="copy" data-id="' + idAttr + '">' + escapeHtml(tr('btnCopy')) + '</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-action="pause" data-id="' + idAttr + '" data-paused="' + (item.paused ? '0' : '1') + '">' + escapeHtml(item.paused ? tr('btnResume') : tr('btnPause')) + '</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-action="edit" data-id="' + idAttr + '">' + escapeHtml(tr('btnEdit')) + '</button>' +
          pinBtn +
          '<button class="btn btn-danger-ghost btn-sm" type="button" data-action="delete" data-id="' + idAttr + '">' + escapeHtml(tr('btnDelete')) + '</button>';
      }

      return (
        '<article class="memory-card' + (item.paused && state.activeGroup !== 'trash' ? ' is-paused' : '') + '">' +
          '<div class="card-top">' +
            '<div class="card-title-row">' +
              '<h3 class="card-title">' + highlightText(item.title, state.query) + '</h3>' +
              pausedHtml +
              expiryHtml +
              relevanceHtml +
              preventedHtml +
              personaBadge +
            '</div>' +
            historyHtml +
          '</div>' +
          bodyHtml +
          tagsHtml +
          '<div class="card-footer">' +
            '<div class="card-meta">' +
              '<span>' + escapeHtml(item.scopeLabel) + '</span>' +
              '<span class="' + vitalityClass + '">' + escapeHtml(item.vitalityLabel) + '</span>' +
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
        banner.innerHTML = '<span>' + escapeHtml(tr('searchSummaryPrefix')) + '<strong>' + escapeHtml(state.query.trim()) + '</strong>' + escapeHtml(tr('searchSummaryMid')) + '<strong>' + state.items.length + '</strong>' + escapeHtml(tr('searchSummarySuffix')) + '</span>';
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
          container.innerHTML = '<div class="empty-state"><h3>' + escapeHtml(tr('emptySearchTitle')) + '</h3><p>' + escapeHtml(tr('emptySearchDesc')) + '</p><button class="btn btn-primary" type="button" data-action="open-create">' + escapeHtml(tr('addBtn')) + '</button></div>';
          return;
        }
        if (state.activeGroup === 'trash') {
          container.innerHTML = '<div class="empty-state"><h3>' + escapeHtml(tr('emptyTrashTitle')) + '</h3><p>' + escapeHtml(tr('emptyTrashDesc')) + '</p></div>';
          return;
        }
        if (state.activeGroup === 'pitfalls') {
          container.innerHTML = '<div class="empty-state"><h3>' + escapeHtml(tr('emptyPitfallTitle')) + '</h3><p>' + escapeHtml(tr('emptyPitfallDesc')) + '</p><button class="btn btn-primary" type="button" data-action="open-create-pitfall">' + escapeHtml(tr('addBtn')) + '</button></div>';
          return;
        }
        const examplesHtml = getExamples().map((ex, idx) =>
          '<button type="button" class="example-chip" data-action="use-example" data-idx="' + idx + '"><strong>' + escapeHtml(ex.label) + '</strong>' + escapeHtml(ex.content) + '</button>'
        ).join('');
        container.innerHTML = '<div class="empty-state"><h3>' + escapeHtml(tr('emptyListTitle')) + '</h3><p>' + escapeHtml(tr('emptyListDesc')) + '</p><div class="examples-grid">' + examplesHtml + '</div></div>';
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
              '<div class="timeline-date">' + escapeHtml(label) + ' <span class="tab-count">' + list.length + '</span></div>' +
              '<div class="timeline-rail">' +
                list.map(item => '<div class="timeline-item"><span class="timeline-dot"></span>' + buildCardHtml(item) + '</div>').join('') +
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
          ? 'Session: ' + curSess.title
          : '仅会话：' + curSess.title;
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
      const expEl = $('expirySelect');
      if (expEl) {
        expEl.disabled = val === 'permanent';
        if (val === 'permanent') expEl.value = '0';
      }
      const hasFolderOpt = Array.from($('scopeSelect').options).some(o => o.value === 'folder');
      if (!state.editingId) {
        if ((val === 'project' || val === 'pitfalls') && hasFolderOpt) {
          $('scopeSelect').value = 'folder';
        } else if (val === 'permanent' && !state.activeSession) {
          $('scopeSelect').value = 'global';
        }
      }
    }

    function openCreateModal(prefill) {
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
      $('personaSelect').value = (state.overview && state.overview.activePersona) || 'general';
      $('inputTitle').value = (prefill && prefill.title) || '';
      $('inputTags').value = (prefill && prefill.tags && prefill.tags.join(', ')) || '';
      $('inputContent').value = (prefill && prefill.content) || '';
      $('inputTrigger').value = '';
      $('inputFix').value = '';
      $('expirySelect').value = '0';
      $('expirySelect').disabled = defaultGroup === 'permanent';
      $('editorModal').classList.add('open');
    }

    function openEditModal(id) {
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
      const remDays = item.expiresAt ? Math.ceil((item.expiresAt - Date.now()) / 86400000) : 0;
      $('expirySelect').value = item.group === 'permanent' || remDays <= 0 ? '0' : (remDays <= 2 ? '1' : (remDays <= 10 ? '7' : '30'));
      $('expirySelect').disabled = item.group === 'permanent';
      $('editorModal').classList.add('open');
    }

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
        ttlDays: Number($('expirySelect').value) || 0,
        pitfallTrigger: isPitfall ? pitfallTrigger : null,
        pitfallFix: isPitfall ? pitfallFix : null
      };

      const saveBtn = $('saveEditorBtn');
      if (saveBtn.disabled) return;
      saveBtn.disabled = true;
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
      } finally {
        saveBtn.disabled = false;
      }
    }

    async function openHistoryModal(id) {
      try {
        const data = await api('/api/memories/' + encodeURIComponent(id) + '/history');
        const versions = data.versions || [];
        const list = $('historyList');
        if (versions.length <= 1) {
          list.innerHTML = '<p style="color:var(--text-muted);font-size:12.5px;">' + escapeHtml(tr('historyEmpty')) + '</p>';
        } else {
          list.innerHTML = [...versions].reverse().map((v, idx) => {
            const isCurrent = idx === 0;
            const label = isCurrent ? tr('historyCurrentTag') : tr('historyOldTagPrefix') + v.versionNumber + tr('historyOldTagSuffix');
            const btn = isCurrent ? '' : '<button class="btn btn-sm" type="button" data-action="rollback" data-id="' + escapeAttr(v.id) + '">' + escapeHtml(tr('historyRollbackBtn')) + '</button>';
            return (
              '<div class="diff-card ' + (isCurrent ? 'current' : '') + '">' +
                '<div class="diff-label"><span>' + escapeHtml(label) + '</span><span style="font-weight:400;color:var(--text-muted);">' + formatTime(v.updatedAt) + '</span></div>' +
                '<div style="font-weight:600;margin-bottom:3px;font-size:13px;">' + escapeHtml(v.title) + '</div>' +
                '<div style="font-size:12.5px;color:var(--text-secondary);white-space:pre-wrap;margin-bottom:' + (isCurrent ? '0' : '8px') + ';">' + escapeHtml(v.content) + '</div>' +
                btn +
              '</div>'
            );
          }).join('');
        }
        $('historyModal').classList.add('open');
      } catch (err) { showToast(err.message); }
    }

    function openClashModal() {
      const conflicts = (state.overview && state.overview.pendingConflicts) || [];
      if (conflicts.length === 0) return;
      const c = conflicts[0];
      const reason = state.lang === 'en' ? c.reasonEn : c.reasonZh;
      const topic = state.lang === 'en' ? c.topicEn : c.topicZh;
      const cid = escapeAttr(c.id);
      $('clashContent').innerHTML =
        '<div class="badge badge-amber" style="margin-bottom:8px;">' + escapeHtml(topic) + '</div>' +
        '<p style="margin:0 0 10px;font-size:12.5px;color:var(--text-secondary);">' + escapeHtml(reason) + '</p>' +
        '<div class="clash-compare">' +
          '<div class="clash-side">' +
            '<div><div style="font-size:11.5px;color:var(--text-muted);margin-bottom:4px;">' + escapeHtml(tr('clashLeftTag')) + '</div>' +
            '<div style="font-weight:600;margin-bottom:4px;">' + escapeHtml(c.left.title) + '</div>' +
            '<div style="font-size:12.5px;color:var(--text-secondary);">' + escapeHtml(c.left.content) + '</div></div>' +
            '<button class="btn btn-primary btn-sm" type="button" data-action="resolve-clash" data-conflict="' + cid + '" data-decision="keep_left">' + escapeHtml(tr('clashKeepLeft')) + '</button>' +
          '</div>' +
          '<div class="clash-side">' +
            '<div><div style="font-size:11.5px;color:var(--text-muted);margin-bottom:4px;">' + escapeHtml(tr('clashRightTag')) + '</div>' +
            '<div style="font-weight:600;margin-bottom:4px;">' + escapeHtml(c.right.title) + '</div>' +
            '<div style="font-size:12.5px;color:var(--text-secondary);">' + escapeHtml(c.right.content) + '</div></div>' +
            '<button class="btn btn-primary btn-sm" type="button" data-action="resolve-clash" data-conflict="' + cid + '" data-decision="keep_right">' + escapeHtml(tr('clashKeepRight')) + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="modal-actions">' +
          '<button class="btn" type="button" data-action="resolve-clash" data-conflict="' + cid + '" data-decision="keep_both">' + escapeHtml(tr('clashKeepBoth')) + '</button>' +
        '</div>';
      $('clashModal').classList.add('open');
    }

    function renderReviewModalContent() {
      const list = (state.overview && state.overview.pendingReviews) || [];
      $('reviewApproveAllBtn').style.display = list.length > 0 ? 'inline-flex' : 'none';
      if (list.length === 0) {
        $('reviewContent').innerHTML = '<div class="empty-state" style="padding:20px;"><p style="margin:0;">' + escapeHtml(tr('reviewEmpty')) + '</p></div>';
        return;
      }
      $('reviewContent').innerHTML = list.map(r => (
        '<div class="review-card">' +
          '<div class="review-card-head"><strong style="font-size:13px;">' + escapeHtml(r.title) + '</strong><span class="badge">' + escapeHtml(r.groupLabel) + '</span></div>' +
          '<div style="font-size:12.5px;color:var(--text-secondary);">' + escapeHtml(r.content) + '</div>' +
          '<div class="review-card-actions">' +
            '<button type="button" class="btn btn-sm" data-action="resolve-review" data-id="' + escapeAttr(r.id) + '" data-decision="reject">' + escapeHtml(tr('reviewReject')) + '</button>' +
            '<button type="button" class="btn btn-primary btn-sm" data-action="resolve-review" data-id="' + escapeAttr(r.id) + '" data-decision="approve">' + escapeHtml(tr('reviewApprove')) + '</button>' +
          '</div>' +
        '</div>'
      )).join('');
    }

    async function loadActivity() {
      const data = await api('/api/activity');
      const list = data.items || [];
      if (list.length === 0) {
        $('activityList').innerHTML = '<div class="empty-state" style="padding:20px;"><p style="margin:0;">' + escapeHtml(tr('activityEmpty')) + '</p></div>';
        return;
      }
      $('activityList').innerHTML = list.map(a => (
        '<div class="activity-row">' +
          '<span>' + escapeHtml(a.detail) + '</span>' +
          '<span class="activity-time">' + escapeHtml(formatTime(a.createdAt)) + '</span>' +
        '</div>'
      )).join('');
    }

    async function loadUsage() {
      const data = await api('/api/usage');
      populateModelSelect($('usageModelSelect'), data.availableModels || [], data.selectedModel || null);
      const activeModel = (data.selectedModel && data.selectedModel.model)
        ? data.selectedModel.model
        : (data.currentModel ? data.currentModel.model : (data.byModel && data.byModel[0] ? data.byModel[0].model : (state.overview && state.overview.engineMode === 'smart' ? tr('usageFollowChat') : tr('usageLocalOnly'))));
      const pLabel = (p) => {
        if (p === 'pitfall') return tr('usagePurposePitfall');
        if (p === 'conflict') return tr('usagePurposeConflict');
        if (p === 'recall') return tr('usagePurposeRecall');
        if (p === 'enrich') return tr('usagePurposeEnrich');
        return tr('usagePurposeDistill');
      };

      let html =
        '<div class="usage-stats-grid">' +
          '<div class="usage-stat-box"><div class="usage-stat-label">' + escapeHtml(tr('usageStatCalls')) + '</div><div class="usage-stat-value">' + Number(data.totalCalls || 0).toLocaleString() + '</div></div>' +
          '<div class="usage-stat-box"><div class="usage-stat-label">' + escapeHtml(tr('usageStatTokens')) + '</div><div class="usage-stat-value">' + Number(data.totalTokens || 0).toLocaleString() + '</div></div>' +
          '<div class="usage-stat-box"><div class="usage-stat-label">' + escapeHtml(tr('usageStatModel')) + '</div><div class="usage-stat-value" title="' + escapeAttr(activeModel) + '">' + escapeHtml(activeModel) + '</div></div>' +
        '</div>';

      const byModel = data.byModel || [];
      if (byModel.length > 0) {
        html += '<div class="usage-table-title">' + escapeHtml(tr('usageByModelTitle')) + '</div>';
        for (const m of byModel) {
          html +=
            '<div class="usage-row">' +
              '<strong>' + escapeHtml(m.model) + '</strong>' +
              '<span class="usage-meta">' + m.calls + 'x · ' + Number(m.totalTokens).toLocaleString() + ' Token (' + Number(m.inputTokens).toLocaleString() + ' + ' + Number(m.outputTokens).toLocaleString() + ')</span>' +
            '</div>';
        }
      }

      const recent = data.recent || [];
      html += '<div class="usage-table-title">' + escapeHtml(tr('usageRecentTitle')) + '</div>';
      if (recent.length === 0) {
        html += '<div class="empty-state" style="padding:18px;"><p style="margin:0;">' + escapeHtml(tr('usageEmpty')) + '</p></div>';
      } else {
        for (const r of recent) {
          html +=
            '<div class="usage-row">' +
              '<span>' + escapeHtml(pLabel(r.purpose)) + ' · <strong>' + escapeHtml(r.model) + '</strong> <span class="badge">' + escapeHtml(r.estimated ? tr('usageEstimatedTag') : tr('usageExactTag')) + '</span></span>' +
              '<span class="usage-meta">' + Number(r.totalTokens).toLocaleString() + ' (' + Number(r.inputTokens) + '+' + Number(r.outputTokens) + ') · ' + escapeHtml(formatTime(r.createdAt)) + '</span>' +
            '</div>';
        }
      }
      $('usageContent').innerHTML = html;
    }

    async function loadPreviewAi() {
      const q = $('previewQueryInput').value.trim();
      const params = new URLSearchParams();
      params.set('folder', state.activeFolder || 'global');
      if (state.activeSession) params.set('session', state.activeSession);
      if (q) params.set('q', q);
      const data = await api('/api/preview?' + params.toString());
      if (data.masterPaused) {
        $('previewContent').innerHTML = '<div class="preview-section" style="text-align:center;padding:20px;color:var(--text-muted);">' + escapeHtml(tr('previewMasterPaused')) + '</div>';
        return;
      }
      if (data.memoryPaused) {
        $('previewContent').innerHTML = '<div class="preview-section" style="text-align:center;padding:20px;color:var(--text-muted);">' + escapeHtml(tr('previewChatPaused')) + '</div>';
        return;
      }
      const renderMini = (items) => {
        if (!items || items.length === 0) return '<div style="font-size:12px;color:var(--text-muted);">' + escapeHtml(tr('previewNone')) + '</div>';
        return items.map(it => '<div class="preview-mini-item"><strong>' + escapeHtml(it.title) + '</strong>' + (it.relevanceLabel ? ' <span class="badge ' + (it.relevanceHigh ? 'badge-blue' : 'badge-muted') + '">' + escapeHtml(it.relevanceLabel) + '</span>' : '') + '<div style="color:var(--text-secondary);margin-top:2px;">' + escapeHtml(it.content) + '</div></div>').join('');
      };
      let html =
        '<div class="preview-section"><h4>' + escapeHtml(tr('previewAlwaysTitle')) + ' (' + data.pinnedItems.length + ')</h4>' + renderMini(data.pinnedItems) + '</div>' +
        '<div class="preview-section"><h4>' + escapeHtml(tr('previewProjectTitle')) + ' (' + data.workingItems.length + ')</h4>' + renderMini(data.workingItems) + '</div>';
      if (data.recentSessions && data.recentSessions.length > 0) {
        html += '<div class="preview-section"><h4>' + escapeHtml(tr('previewRecentSessionsTitle')) + ' (' + data.recentSessions.length + ')</h4>' +
          data.recentSessions.map(s => '<div class="preview-mini-item"><strong>' + escapeHtml(s.title) + '</strong><div style="color:var(--text-secondary);margin-top:2px;">' + escapeHtml(s.summary) + '</div></div>').join('') +
        '</div>';
      }
      if (q) {
        html += '<div class="preview-section"><h4>' + escapeHtml(tr('previewRecallTitle')) + ' (' + data.recalledItems.length + ')</h4>' + (data.recalledItems.length > 0 ? renderMini(data.recalledItems) : '<div style="font-size:12px;color:var(--text-muted);">' + escapeHtml(tr('previewRecallEmpty')) + '</div>') + '</div>';
      }
      $('previewContent').innerHTML = html;
    }

    async function copyItem(id) {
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
    }

    // Delegated click handler
    document.addEventListener('click', async (e) => {
      const target = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
      if (!target) return;
      const action = target.dataset.action;
      const id = target.dataset.id;
      try {
        if (action === 'switch-persona') {
          const res = await api('/api/personas/active', { method: 'POST', body: JSON.stringify({ personaId: target.dataset.persona }) });
          const label = state.lang === 'en' ? res.persona.nameEn : res.persona.nameZh;
          showToast(tr('toastPersonaSwitched') + label);
          await refreshAll();
        } else if (action === 'filter-tag') {
          state.activeTag = target.dataset.tag || '';
          await refreshAll();
        } else if (action === 'use-example') {
          const ex = getExamples()[Number(target.dataset.idx)];
          if (ex) openCreateModal(ex);
        } else if (action === 'open-create') {
          openCreateModal();
        } else if (action === 'open-create-pitfall') {
          openCreateModal({ group: 'pitfalls' });
        } else if (action === 'copy' && id) {
          await copyItem(id);
        } else if (action === 'pause' && id) {
          const nextPaused = target.dataset.paused === '1';
          const res = await api('/api/memories/' + encodeURIComponent(id) + '/pause', {
            method: 'POST',
            body: JSON.stringify({ paused: nextPaused })
          });
          showToast(res.message || (nextPaused ? tr('toastPaused') : tr('toastResumed')));
          await refreshAll();
        } else if (action === 'edit' && id) {
          openEditModal(id);
        } else if (action === 'pin' && id) {
          const res = await api('/api/memories/' + encodeURIComponent(id) + '/pin', { method: 'POST' });
          showToast(res.message);
          await refreshAll();
        } else if (action === 'delete' && id) {
          await api('/api/memories/' + encodeURIComponent(id), { method: 'DELETE' });
          showToast(tr('toastDeleted'));
          await refreshAll();
        } else if (action === 'restore' && id) {
          await api('/api/memories/' + encodeURIComponent(id) + '/restore', { method: 'POST' });
          showToast(tr('toastRestored'));
          await refreshAll();
        } else if (action === 'purge' && id) {
          await api('/api/memories/' + encodeURIComponent(id) + '?permanent=1', { method: 'DELETE' });
          showToast(tr('toastPurged'));
          await refreshAll();
        } else if (action === 'history' && id) {
          await openHistoryModal(id);
        } else if (action === 'rollback' && id) {
          await api('/api/memories/' + encodeURIComponent(id) + '/rollback', { method: 'POST' });
          $('historyModal').classList.remove('open');
          showToast(tr('toastRolledBack'));
          await refreshAll();
        } else if (action === 'resolve-clash') {
          await api('/api/conflicts/' + encodeURIComponent(target.dataset.conflict) + '/resolve', {
            method: 'POST',
            body: JSON.stringify({ decision: target.dataset.decision })
          });
          $('clashModal').classList.remove('open');
          showToast(tr('toastClashResolved'));
          await refreshAll();
        } else if (action === 'resolve-review' && id) {
          const res = await api('/api/reviews/' + encodeURIComponent(id) + '/resolve', {
            method: 'POST',
            body: JSON.stringify({ decision: target.dataset.decision })
          });
          showToast(res.message);
          await refreshAll();
          renderReviewModalContent();
        } else if (action === 'delete-persona') {
          await api('/api/personas/' + encodeURIComponent(target.dataset.persona), { method: 'DELETE' });
          showToast(tr('toastPersonaDeleted'));
          await refreshAll();
        }
      } catch (err) {
        showToast(err.message);
      }
    });

    // View switchers
    $('navMemoriesBtn').addEventListener('click', () => switchView('memories'));
    $('navSettingsBtn').addEventListener('click', () => switchView('settings'));

    // Master memory switch (optimistic update with rollback)
    async function toggleMasterMemory(nextEnabled) {
      const next = Boolean(nextEnabled);
      const prev = state.overview ? state.overview.masterEnabled !== false : true;
      $('masterEnabledToggle').checked = next;
      $('settingsAlertDot').classList.toggle('visible', !next);
      $('masterPausedBanner').classList.toggle('visible', !next);
      try {
        await api('/api/master-toggle', { method: 'POST', body: JSON.stringify({ enabled: next }) });
        showToast(next ? tr('toastMasterOn') : tr('toastMasterOff'));
        await refreshAll();
      } catch (err) {
        $('masterEnabledToggle').checked = prev;
        $('settingsAlertDot').classList.toggle('visible', !prev);
        $('masterPausedBanner').classList.toggle('visible', !prev);
        showToast(err.message);
      }
    }
    $('masterEnabledToggle').addEventListener('change', (e) => void toggleMasterMemory(e.target.checked));
    $('masterResumeBannerBtn').addEventListener('click', () => void toggleMasterMemory(true));
    $('referenceHistoryToggle').addEventListener('change', async (e) => {
      const next = Boolean(e.target.checked);
      try {
        await api('/api/reference-history', { method: 'POST', body: JSON.stringify({ enabled: next }) });
        showToast(next ? tr('toastRefHistoryOn') : tr('toastRefHistoryOff'));
        await refreshAll();
      } catch (err) {
        e.target.checked = !next;
        showToast(err.message);
      }
    });

    // Language switch
    $('langToggle').addEventListener('click', async () => {
      state.lang = state.lang === 'zh' ? 'en' : 'zh';
      tabCache.clear();
      try { localStorage.setItem('cortex_ui_lang', state.lang); } catch {}
      applyStaticTranslations();
      await api('/api/settings', { method: 'POST', body: JSON.stringify({ uiLanguage: state.lang }) }).catch(() => {});
      await refreshAll();
    });

    // Extraction mode (optimistic update with rollback)
    async function setEngineMode(nextMode) {
      const isSmart = nextMode === 'smart';
      const prevSmart = $('gearSmartBtn').classList.contains('active');
      $('gearFastBtn').classList.toggle('active', !isSmart);
      $('gearSmartBtn').classList.toggle('active', isSmart);
      $('smartModelRow').style.display = isSmart ? 'flex' : 'none';
      try {
        await api('/api/engine-mode', { method: 'POST', body: JSON.stringify({ mode: nextMode }) });
        showToast(isSmart ? tr('toastEngineSmart') : tr('toastEngineFast'));
        await refreshAll();
      } catch (err) {
        $('gearFastBtn').classList.toggle('active', !prevSmart);
        $('gearSmartBtn').classList.toggle('active', prevSmart);
        $('smartModelRow').style.display = prevSmart ? 'flex' : 'none';
        showToast(err.message);
      }
    }
    $('gearFastBtn').addEventListener('click', () => void setEngineMode('fast'));
    $('gearSmartBtn').addEventListener('click', () => void setEngineMode('smart'));

    // Conflict & Habit banners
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

    // Config creation
    $('openPersonaBtn').addEventListener('click', () => {
      $('inputPersonaName').value = '';
      $('personaModal').classList.add('open');
      $('inputPersonaName').focus();
    });
    $('closePersonaBtn').addEventListener('click', () => $('personaModal').classList.remove('open'));
    $('cancelPersonaBtn').addEventListener('click', () => $('personaModal').classList.remove('open'));
    $('createPersonaBtn').addEventListener('click', async () => {
      const btn = $('createPersonaBtn');
      if (btn.disabled) return;
      const name = $('inputPersonaName').value.trim();
      if (!name) { showToast(tr('errEmptyPersona')); return; }
      btn.disabled = true;
      try {
        await api('/api/personas', { method: 'POST', body: JSON.stringify({ icon: '', nameZh: name, nameEn: name, activate: true }) });
        $('personaModal').classList.remove('open');
        showToast(tr('toastPersonaSwitched') + name);
        await refreshAll();
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
      }
    });
    $('inputPersonaName').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('createPersonaBtn').click();
      }
    });

    // Editor & History modals
    $('openAddBtn').addEventListener('click', () => openCreateModal());
    $('closeEditorBtn').addEventListener('click', () => $('editorModal').classList.remove('open'));
    $('cancelEditorBtn').addEventListener('click', () => $('editorModal').classList.remove('open'));
    $('saveEditorBtn').addEventListener('click', saveEditor);
    $('closeHistoryBtn').addEventListener('click', () => $('historyModal').classList.remove('open'));

    document.querySelectorAll('#groupChoices .choice-card').forEach(btn => {
      btn.addEventListener('click', () => setModalGroup(btn.dataset.val));
    });

    // Category tabs
    document.querySelectorAll('#tabBar .tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeGroup = btn.dataset.group;
        document.querySelectorAll('#tabBar .tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderTagStrip(state.overview);
        refreshList();
      });
    });

    // Activity modal
    $('activityBtn').addEventListener('click', () => {
      $('activityModal').classList.add('open');
      loadActivity().catch(err => showToast(err.message));
    });
    $('closeActivityBtn').addEventListener('click', () => $('activityModal').classList.remove('open'));

    // Smart model & Usage modal
    async function updateSmartModel(rawVal) {
      const parts = String(rawVal || '').split('::');
      const body = parts.length === 2 && parts[0] && parts[1]
        ? { provider: parts[0], model: parts[1] }
        : { provider: '', model: '' };
      try {
        const res = await api('/api/smart-model', { method: 'POST', body: JSON.stringify(body) });
        showToast(res.message || (body.model ? tr('toastSmartModelUpdated') : tr('toastSmartModelFollow')));
        await refreshAll();
        if ($('usageModal').classList.contains('open')) {
          await loadUsage();
        }
      } catch (err) {
        showToast(err.message);
      }
    }
    $('smartModelSelect').addEventListener('change', (e) => void updateSmartModel(e.target.value));
    $('usageModelSelect').addEventListener('change', (e) => void updateSmartModel(e.target.value));

    $('usageSummaryBtn').addEventListener('click', () => {
      $('usageModal').classList.add('open');
      loadUsage().catch(err => showToast(err.message));
    });
    $('closeUsageBtn').addEventListener('click', () => $('usageModal').classList.remove('open'));
    $('usageResetBtn').addEventListener('click', async () => {
      try {
        await api('/api/usage/reset', { method: 'POST' });
        showToast(tr('toastUsageReset'));
        await loadUsage();
        await refreshAll();
      } catch (err) { showToast(err.message); }
    });

    // Scope & Session filters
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
      const paused = Boolean(e.target.checked);
      try {
        await api('/api/sessions/' + encodeURIComponent(state.activeSession), {
          method: 'POST',
          body: JSON.stringify({ memoryPaused: paused })
        });
        showToast(paused ? tr('toastChatPaused') : tr('toastChatResumed'));
        await refreshAll();
      } catch (err) {
        e.target.checked = !paused;
        showToast(err.message);
      }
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
      refreshAll();
    });

    // Search
    let searchTimer = null;
    $('searchInput').addEventListener('input', (e) => {
      state.query = e.target.value;
      $('searchClear').classList.toggle('visible', state.query.length > 0);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(refreshList, 160);
    });
    $('searchClear').addEventListener('click', () => {
      state.query = '';
      $('searchInput').value = '';
      $('searchClear').classList.remove('visible');
      refreshList();
    });

    // Clean up action (guarded against double-click)
    async function runTidy() {
      const b1 = $('tidyBtn');
      const b2 = $('settingsTidyBtn');
      if (b1.disabled) return;
      b1.disabled = true;
      b2.disabled = true;
      try {
        const res = await api('/api/tidy', { method: 'POST', body: JSON.stringify({ folderKey: state.activeFolder }) });
        showToast(res.message);
        await refreshAll();
      } catch (err) {
        showToast(err.message);
      } finally {
        b1.disabled = false;
        b2.disabled = false;
      }
    }
    $('tidyBtn').addEventListener('click', () => void runTidy());
    $('settingsTidyBtn').addEventListener('click', () => void runTidy());

    // Privacy settings (optimistic toggle with rollback)
    async function updatePrivacy() {
      const enabled = $('privacyEnabledToggle').checked;
      const strictBlock = $('privacyStrictToggle').checked;
      $('privacyStrictToggle').disabled = !enabled;
      try {
        await api('/api/privacy', { method: 'POST', body: JSON.stringify({ enabled, strictBlock }) });
        showToast(enabled ? tr('toastPrivacyUpdated') : tr('toastPrivacyPaused'));
        await refreshAll();
      } catch (err) {
        showToast(err.message);
        await refreshAll();
      }
    }
    $('privacyEnabledToggle').addEventListener('change', updatePrivacy);
    $('privacyStrictToggle').addEventListener('change', updatePrivacy);

    // Review settings (optimistic toggle with rollback)
    $('reviewBeforeSaveToggle').addEventListener('change', async (e) => {
      const enabled = Boolean(e.target.checked);
      try {
        await api('/api/review-setting', { method: 'POST', body: JSON.stringify({ enabled }) });
        showToast(enabled ? tr('toastReviewOn') : tr('toastReviewOff'));
        await refreshAll();
      } catch (err) {
        e.target.checked = !enabled;
        showToast(err.message);
      }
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

    // Injection preview
    $('previewAiBtn').addEventListener('click', () => {
      $('previewModal').classList.add('open');
      loadPreviewAi().catch(err => showToast(err.message));
    });
    $('closePreviewBtn').addEventListener('click', () => $('previewModal').classList.remove('open'));
    $('previewTestBtn').addEventListener('click', () => loadPreviewAi().catch(err => showToast(err.message)));
    $('previewQueryInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') loadPreviewAi().catch(err => showToast(err.message));
    });

    // Cards vs Timeline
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

    // Backup & import
    $('backupBtn').addEventListener('click', () => $('backupModal').classList.add('open'));
    $('closeBackupBtn').addEventListener('click', () => $('backupModal').classList.remove('open'));
    $('exportJsonBtn').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = API_BASE + '/api/export?format=json&folder=' + encodeURIComponent(state.activeFolder || 'global') + '&lang=' + state.lang;
      a.download = 'memory-cortex-backup.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast(tr('toastExported'));
    });
    $('exportMdBtn').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = API_BASE + '/api/export?format=md&folder=' + encodeURIComponent(state.activeFolder || 'global') + '&lang=' + state.lang;
      a.download = 'memory-export.md';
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

    // Theme toggle + live DSH host token sync
    $('themeToggle').addEventListener('click', () => {
      const root = document.documentElement;
      const cur = root.getAttribute('data-theme');
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      const next = cur === 'dark' ? 'light' : (cur === 'light' ? 'dark' : (prefersDark ? 'light' : 'dark'));
      root.setAttribute('data-theme', next);
    });

    const HOST_TOKEN_MAP = {
      '--dsw-alias-bg-base': '--bg',
      '--dsw-alias-bg-layer-1': '--surface',
      '--dsw-alias-border-l2': '--border',
      '--dsw-alias-label-primary': '--text',
      '--dsw-alias-label-secondary': '--text-secondary',
      '--dsw-alias-label-tertiary': '--text-muted',
      '--dsw-alias-interactive-bg-hover': '--surface-hover',
      '--dsw-alias-state-business-primary': '--accent',
    };

    function applyHostTokens(tokens) {
      if (!tokens || typeof tokens !== 'object') return;
      const style = document.documentElement.style;
      for (const [hostKey, localKey] of Object.entries(HOST_TOKEN_MAP)) {
        const val = tokens[hostKey];
        if (typeof val === 'string' && val.trim()) {
          style.setProperty(localKey, val.trim());
        }
      }
    }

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

    window.addEventListener('message', (event) => {
      try {
        if (event.origin && window.location.origin && event.origin !== window.location.origin) return;
        const msg = event.data;
        if (msg && msg.type === 'dsh-memory-cortex:theme') {
          if (msg.theme === 'dark' || msg.theme === 'light') {
            document.documentElement.setAttribute('data-theme', msg.theme);
          }
          if (msg.tokens) {
            applyHostTokens(msg.tokens);
          }
        }
      } catch {}
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        document.querySelectorAll('.modal-backdrop.open').forEach(el => el.classList.remove('open'));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        switchView('memories');
        const input = $('searchInput');
        input.focus();
        input.select();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && $('editorModal').classList.contains('open')) {
        e.preventDefault();
        void saveEditor();
        return;
      }
      if (
        e.key === '/' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !document.querySelector('.modal-backdrop.open')
      ) {
        const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
          e.preventDefault();
          switchView('memories');
          $('searchInput').focus();
        }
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
  HTML_CACHE.set(initialLang, html)
  return html
}
