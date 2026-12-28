import type { UiLanguage } from './types.js'
import { buildWebUiClientScript } from './webui-client-script.js'
import { WEBUI_I18N } from './webui-i18n.js'
import { WEBUI_STYLES } from './webui-styles.js'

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
${WEBUI_STYLES}
  </style>
</head>
<body>
  <div class="container">
    <!-- Single Top Bar: View Switch (Memories | Settings) + Primary Actions -->
    <header class="topbar">
      <div class="nav-seg" role="tablist">
        <button id="navMemoriesBtn" class="nav-btn active" type="button" role="tab" aria-selected="true">${t['navMemories']}</button>
        <button id="navSoulBtn" class="nav-btn" type="button" role="tab" aria-selected="false">${t['navSoul']}</button>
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

    <!-- VIEW 2: Evolving Soul -->
    <div id="viewSoul" class="view-panel">
      <div id="soulCoexistBanner" class="alert-box alert-warn" style="display:none;margin-bottom:10px;"></div>
      <div class="scope-bar">
        <div class="config-group" style="width:100%;justify-content:space-between;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="control-label" id="soulConfigLabel">${t['focusLabel']}</span>
            <select id="soulPersonaSelect" class="folder-select"></select>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span id="soulStageBadge" class="badge badge-muted">${t['soulStageStranger']}</span>
            <input type="file" id="soulImportMdFile" accept=".md,text/markdown,text/plain" style="display:none;" />
            <button type="button" id="soulImportMdBtn" class="btn btn-sm">${t['soulImportMdBtn']}</button>
            <button type="button" id="soulExportMdBtn" class="btn btn-sm">${t['soulExportMdBtn']}</button>
          </div>
        </div>
      </div>

      <section class="settings-section">
        <div class="settings-card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="soulEnableTitle">${t['soulEnableTitle']}</div>
              <div class="setting-desc" id="soulEnableDesc">${t['soulEnableDesc']}</div>
            </div>
            <div class="setting-control">
              <div class="seg" id="soulRapportSeg">
                <button type="button" id="soulModeNaturalBtn" class="seg-btn active">${t['soulGrowthNatural']}</button>
                <button type="button" id="soulModeInstantBtn" class="seg-btn">${t['soulGrowthInstant']}</button>
              </div>
              <label class="switch">
                <input type="checkbox" id="soulEnabledToggle" />
                <span class="slider"></span>
              </label>
            </div>
          </div>
          <div id="soulDisabledNote" style="padding:12px 16px;border-top:1px solid var(--border);font-size:12.5px;color:var(--text-muted);">${t['soulDisabledHint']}</div>
          <div id="soulCoreWrap" style="display:none;padding:12px 16px;border-top:1px solid var(--border);">
            <div class="form-label" id="soulSeedTitle" style="margin-bottom:8px;">${t['soulSeedTitle']}</div>
            <div class="soul-seed-grid" id="soulSeedGrid"></div>
            <div id="soulCustomSeedWrap" style="display:none;margin-top:10px;">
              <textarea id="soulCustomSeedInput" class="form-textarea" rows="3" style="min-height:76px;" placeholder="${t['soulCustomSeedPlaceholder']}"></textarea>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:14px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span class="control-label" id="soulBanterLabel">${t['soulBanterLabel']}</span>
                <div class="seg" id="soulBanterSeg">
                  <button type="button" class="seg-btn" data-banter="restrained" id="soulBanterRestrainedBtn">${t['soulBanterRestrained']}</button>
                  <button type="button" class="seg-btn active" data-banter="natural" id="soulBanterNaturalBtn">${t['soulBanterNatural']}</button>
                  <button type="button" class="seg-btn" data-banter="lively" id="soulBanterLivelyBtn">${t['soulBanterLively']}</button>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <span class="control-label" id="soulPushbackLabel">${t['soulPushbackLabel']}</span>
                <div class="seg" id="soulPushbackSeg">
                  <button type="button" class="seg-btn" data-pushback="gentle" id="soulPushbackGentleBtn">${t['soulPushbackGentle']}</button>
                  <button type="button" class="seg-btn active" data-pushback="candid" id="soulPushbackCandidBtn">${t['soulPushbackCandid']}</button>
                  <button type="button" class="seg-btn" data-pushback="sharp" id="soulPushbackSharpBtn">${t['soulPushbackSharp']}</button>
                </div>
              </div>
            </div>
            <div class="soul-stats-row">
              <div class="soul-stat-box">
                <div class="soul-stat-val" id="soulStatTurnsVal">0</div>
                <div class="soul-stat-label" id="soulStatTurns">${t['soulStatTurns']}</div>
              </div>
              <div class="soul-stat-box">
                <div class="soul-stat-val" id="soulStatPitfallsVal">0</div>
                <div class="soul-stat-label" id="soulStatPitfalls">${t['soulStatPitfalls']}</div>
              </div>
              <div class="soul-stat-box">
                <div class="soul-stat-val" id="soulStatDaysVal">1</div>
                <div class="soul-stat-label" id="soulStatDays">${t['soulStatDays']}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="settings-section" id="soulTraitsSection" style="display:none;">
        <h3 class="settings-section-title" id="soulTraitsTitle">${t['soulTraitsTitle']}</h3>
        <div class="settings-card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-desc" id="soulTraitsDesc" style="margin:0;">${t['soulTraitsDesc']}</div>
            </div>
            <div class="setting-control">
              <button type="button" id="soulCrystallizeBtn" class="btn btn-sm">${t['soulCrystallizeBtn']}</button>
            </div>
          </div>
          <div id="soulTraitsList"></div>
          <div style="display:flex;gap:8px;padding:12px 16px;border-top:1px solid var(--border);">
            <input id="soulTraitInput" class="form-input" type="text" placeholder="${t['soulTraitAddPlaceholder']}" style="flex:1;height:32px;" />
            <button type="button" id="soulTraitAddBtn" class="btn btn-sm" style="height:32px;white-space:nowrap;">${t['soulTraitAddBtn']}</button>
          </div>
        </div>
      </section>

      <section class="settings-section" id="soulPortraitSection" style="display:none;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin:0 0 7px 2px;">
          <h3 class="settings-section-title" id="soulPortraitTitle" style="margin:0;">${t['soulPortraitTitle']}</h3>
          <span id="soulPortraitLockedBadge" class="badge badge-muted" style="display:none;">${t['soulPortraitLockedBadge']}</span>
        </div>
        <div class="settings-card" style="padding:14px 16px;">
          <div class="setting-desc" id="soulPortraitDesc" style="margin-bottom:8px;">${t['soulPortraitDesc']}</div>
          <textarea id="soulPortraitInput" class="form-textarea" style="min-height:84px;" placeholder="${t['soulPortraitPlaceholder']}"></textarea>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
            <button type="button" id="soulPortraitRegenBtn" class="btn btn-sm">${t['soulPortraitRegenBtn']}</button>
            <button type="button" id="soulPortraitSaveBtn" class="btn btn-primary btn-sm">${t['soulPortraitSaveBtn']}</button>
          </div>
        </div>
      </section>

      <section class="settings-section" id="soulHighlightsSection" style="display:none;">
        <h3 class="settings-section-title" id="soulHighlightsTitle">${t['soulHighlightsTitle']}</h3>
        <div class="settings-card">
          <div style="padding:12px 16px;">
            <div class="setting-desc" id="soulHighlightsDesc" style="margin:0;">${t['soulHighlightsDesc']}</div>
          </div>
          <div id="soulHighlightsList"></div>
          <div style="display:flex;gap:8px;padding:12px 16px;border-top:1px solid var(--border);flex-wrap:wrap;">
            <input id="soulHighlightInput" class="form-input" type="text" placeholder="${t['soulHighlightPlaceholder']}" style="flex:1;min-width:180px;height:32px;" />
            <select id="soulHighlightExpiry" class="folder-select" style="height:32px;">
              <option value="0">${t['expiryPermanent']}</option>
              <option value="1">${t['expiry1d']}</option>
              <option value="3">3d</option>
              <option value="7">${t['expiry7d']}</option>
            </select>
            <button type="button" id="soulHighlightAddBtn" class="btn btn-sm" style="height:32px;white-space:nowrap;">${t['soulHighlightAddBtn']}</button>
          </div>
        </div>
      </section>
    </div>

    <!-- VIEW 3: Official DSH Grouped Settings -->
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
              <div class="setting-title" id="showSoulTabTitle">${t['showSoulTabTitle']}</div>
              <div class="setting-desc" id="showSoulTabDesc">${t['showSoulTabDesc']}</div>
            </div>
            <div class="setting-control">
              <label class="switch">
                <input type="checkbox" id="showSoulTabToggle" checked />
                <span class="slider"></span>
              </label>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="healthSettingTitle">${t['healthSettingTitle']}</div>
              <div class="setting-desc" id="healthSettingDesc">${t['healthSettingDesc']}</div>
              <div class="setting-desc" id="healthBreakdownText" style="margin-top:4px;font-size:11.5px;color:var(--text-secondary);"></div>
            </div>
            <div class="setting-control">
              <div class="health-control" id="healthWrap" title="${t['healthEasyDesc']}">
                <span id="healthLevelText" class="health-text-easy">${t['healthEasy']}</span>
                <div class="mini-meter"><div class="meter-fill meter-easy" id="healthMeter" style="width: 12%;"></div></div>
                <span id="healthPercent" class="setting-meta-text">0%</span>
              </div>
            </div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="obsSettingTitle">${t['obsSettingTitle']}</div>
              <div class="setting-desc" id="obsSettingDesc">${t['obsSettingDesc']}</div>
            </div>
            <div class="setting-control">
              <span id="obsSummaryText" class="setting-meta-text" style="text-align:right;line-height:1.45;"></span>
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
        <h3 class="settings-section-title" id="settingsSemanticTitle">${t['settingsSemanticTitle']}</h3>
        <div class="settings-card">
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-title" id="embeddingPresetLabel">${t['embeddingPresetLabel']}</div>
              <div class="setting-desc" id="embeddingPresetDesc">${t['embeddingPresetDesc']}</div>
            </div>
            <div class="setting-control">
              <span id="embeddingStatusBadge" class="setting-meta-text">${t['embeddingStatusLocal']}</span>
              <select id="embeddingPresetSelect" class="folder-select" style="height:28px;max-width:210px;">
                <option value="local" id="embeddingOptLocal">${t['embeddingPresetLocal']}</option>
                <option value="ollama-bge-m3" id="embeddingOptOllamaBge">${t['embeddingPresetOllamaBge']}</option>
                <option value="ollama-nomic" id="embeddingOptOllamaNomic">${t['embeddingPresetOllamaNomic']}</option>
                <option value="openai-compatible" id="embeddingOptOpenAi">${t['embeddingPresetOpenAi']}</option>
              </select>
            </div>
          </div>
          <div id="embeddingExternalFields" style="display:none;padding:12px 16px;border-top:1px solid var(--border);gap:10px;flex-direction:column;">
            <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;">
              <div>
                <label class="form-label" id="embeddingEndpointLabel" style="font-size:12px;margin-bottom:4px;display:block;">${t['embeddingEndpointLabel']}</label>
                <input id="embeddingEndpointInput" class="form-input" type="text" placeholder="${t['embeddingEndpointPlaceholder']}" style="height:30px;font-size:12.5px;" />
              </div>
              <div>
                <label class="form-label" id="embeddingModelLabel" style="font-size:12px;margin-bottom:4px;display:block;">${t['embeddingModelLabel']}</label>
                <input id="embeddingModelInput" class="form-input" type="text" placeholder="bge-m3" style="height:30px;font-size:12.5px;" />
              </div>
            </div>
            <div style="display:grid;grid-template-columns:minmax(0,1fr) 180px;gap:10px;align-items:end;">
              <div>
                <label class="form-label" id="embeddingApiKeyEnvLabel" style="font-size:12px;margin-bottom:4px;display:block;">${t['embeddingApiKeyEnvLabel']}</label>
                <input id="embeddingApiKeyEnvInput" class="form-input" type="text" placeholder="${t['embeddingKeyEnvPlaceholder']}" style="height:30px;font-size:12.5px;" />
              </div>
              <div>
                <label class="form-label" id="embeddingDimLabel" style="font-size:12px;margin-bottom:4px;display:block;">${t['embeddingDimLabel']}</label>
                <div style="display:flex;gap:6px;">
                  <input id="embeddingDimInput" class="form-input" type="number" min="32" max="4096" value="1024" style="height:30px;font-size:12.5px;width:82px;" />
                  <button type="button" id="embeddingDetectBtn" class="btn btn-sm" style="height:30px;white-space:nowrap;">${t['embeddingDetectBtn']}</button>
                </div>
              </div>
            </div>
            <div id="embeddingPrivacyHint" style="font-size:12px;color:var(--text-muted);">${t['embeddingPrivacyRedact']}</div>
          </div>
          <div class="setting-row">
            <div class="setting-info">
              <div class="setting-desc" id="embeddingCurrentMeta" style="margin:0;"></div>
            </div>
            <div class="setting-control">
              <button type="button" id="embeddingReindexBtn" class="btn btn-sm">${t['embeddingReindexBtn']}</button>
              <button type="button" id="embeddingSaveBtn" class="btn btn-primary btn-sm">${t['embeddingSaveBtn']}</button>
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
          <div class="setting-row" id="mergeWorkspaceRow" style="display:none;">
            <div class="setting-info">
              <div class="setting-title" id="mergeWsSettingTitle">${t['mergeWsSettingTitle']}</div>
              <div class="setting-desc" id="mergeWsSettingDesc">${t['mergeWsSettingDesc']}</div>
            </div>
            <div class="setting-control">
              <select id="mergeWsFromSelect" class="folder-select" style="height:28px;max-width:150px;"></select>
              <span style="color:var(--text-muted);font-size:12px;">→</span>
              <select id="mergeWsToSelect" class="folder-select" style="height:28px;max-width:150px;"></select>
              <button type="button" id="mergeWsBtn" class="btn btn-sm">${t['mergeWsBtn']}</button>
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
        <button type="button" class="btn" id="exportFullJsonBtn">${t['exportFullJsonBtn']}</button>
        <button type="button" class="btn" id="exportMdBtn">${t['exportMdBtn']}</button>
        <button type="button" class="btn" id="syncAgentsBtn">${t['syncAgentsBtn']}</button>
        <button type="button" class="btn" id="importJsonBtn">${t['importJsonBtn']}</button>
        <button type="button" class="btn" id="rollbackSnapshotBtn" style="display:none;">${t['rollbackSnapshotBtn']}</button>
        <input id="importFileInput" type="file" accept=".json,application/json" style="display:none;" />
      </div>
      <div id="rollbackSnapshotMeta" style="display:none;margin-top:8px;font-size:11.5px;color:var(--text-muted);"></div>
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
${buildWebUiClientScript(i18nJson, initialLang)}
  </script>
</body>
</html>`
  HTML_CACHE.set(initialLang, html)
  return html
}
