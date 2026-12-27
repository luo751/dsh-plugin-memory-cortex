/**
 * Native DeepSeek Harness–aligned stylesheet for the embedded Memory Management UI.
 */
export const WEBUI_STYLES = `    :root {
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

    /* Evolving Soul View */
    .soul-stats-row {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin-top: 12px;
    }
    .soul-stat-box {
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--bg);
    }
    .soul-stat-val {
      font-size: 16px;
      font-weight: 600;
      color: var(--text);
      font-variant-numeric: tabular-nums;
    }
    .soul-stat-label {
      font-size: 11.5px;
      color: var(--text-muted);
      margin-top: 2px;
    }
    .soul-seed-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
    }
    .soul-seed-card {
      text-align: left;
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      cursor: pointer;
      transition: border-color 0.12s, background 0.12s;
    }
    .soul-seed-card:hover {
      border-color: var(--border-strong);
      background: var(--surface-hover);
    }
    .soul-seed-card.selected {
      border-color: var(--accent);
      background: var(--accent-soft);
    }
    .soul-seed-name {
      font-size: 13px;
      font-weight: 600;
    }
    .soul-seed-desc {
      font-size: 11.5px;
      color: var(--text-muted);
      margin-top: 3px;
      line-height: 1.4;
    }
    .soul-item-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 16px;
      border-top: 1px solid var(--border);
    }
    .soul-item-main {
      flex: 1;
      min-width: 0;
      font-size: 13px;
      line-height: 1.5;
    }
    .soul-item-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-top: 4px;
      font-size: 11.5px;
      color: var(--text-muted);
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
    .toast.show { opacity: 1; transform: translateX(-50%) translateY(0); }`;
//# sourceMappingURL=webui-styles.js.map