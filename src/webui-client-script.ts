import type { UiLanguage } from './types.js'

/**
 * Client-side interaction script for the embedded Memory Management UI.
 */
export function buildWebUiClientScript(i18nJson: string, initialLang: UiLanguage): string {
  return `    const I18N = ${i18nJson};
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
      state.activeView = (nextView === 'settings' || nextView === 'soul') ? nextView : 'memories';
      const isMemories = state.activeView === 'memories';
      const isSoul = state.activeView === 'soul';
      const isSettings = state.activeView === 'settings';
      $('viewMemories').classList.toggle('active', isMemories);
      if ($('viewSoul')) $('viewSoul').classList.toggle('active', isSoul);
      $('viewSettings').classList.toggle('active', isSettings);
      $('navMemoriesBtn').classList.toggle('active', isMemories);
      if ($('navSoulBtn')) $('navSoulBtn').classList.toggle('active', isSoul);
      $('navSettingsBtn').classList.toggle('active', isSettings);
      $('navMemoriesBtn').setAttribute('aria-selected', String(isMemories));
      if ($('navSoulBtn')) $('navSoulBtn').setAttribute('aria-selected', String(isSoul));
      $('navSettingsBtn').setAttribute('aria-selected', String(isSettings));
      if (isSoul) {
        loadSoulView().catch(err => showToast(err.message));
      }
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
        'healthSettingTitle','healthSettingDesc','obsSettingTitle','obsSettingDesc',
        'engineSettingDesc','smartModelTitle','smartModelDesc',
        'usageSettingTitle','usageSettingDesc',
        'reviewSettingTitle','reviewSettingDesc',
        'privacySettingTitle','privacySettingDesc',
        'privacyStrictTitle','privacyStrictDesc',
        'tidySettingTitle','tidySettingDesc',
        'backupSettingTitle','backupSettingDesc',
        'mergeWsSettingTitle','mergeWsSettingDesc',
        'activitySettingTitle','activitySettingDesc',
        'settingsSemanticTitle','embeddingPresetLabel','embeddingPresetDesc',
        'embeddingEndpointLabel','embeddingModelLabel','embeddingApiKeyEnvLabel','embeddingDimLabel',
        'embeddingDetectBtn','embeddingSaveBtn','embeddingReindexBtn',
        'showSoulTabTitle','showSoulTabDesc','soulEnableTitle','soulEnableDesc','soulSeedTitle',
        'soulStatTurns','soulStatPitfalls','soulStatDays','soulTraitsTitle','soulTraitsDesc',
        'soulCrystallizeBtn','soulTraitAddBtn','soulPortraitTitle','soulPortraitDesc',
        'soulPortraitRegenBtn','soulPortraitSaveBtn','soulPortraitLockedBadge',
        'soulHighlightsTitle','soulHighlightsDesc','soulHighlightAddBtn','soulDisabledNote',
        'syncAgentsBtn',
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
      if ($('navSoulBtn')) $('navSoulBtn').textContent = tr('navSoul');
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
      $('mergeWsBtn').textContent = tr('mergeWsBtn');
      $('settingsTidyBtn').textContent = tr('tidyBtn');
      $('closeActivityBtn').textContent = tr('closeBtn');
      $('masterPausedBannerText').textContent = tr('masterPausedBanner');
      $('masterResumeBannerBtn').textContent = tr('masterResumeBtn');
      $('reviewOpenBtn').textContent = tr('reviewBannerAction');
      $('reviewApproveAllBtn').textContent = tr('reviewApproveAll');
      $('closeReviewBtn').textContent = tr('closeBtn');
      const optLocal = $('embeddingOptLocal'); if (optLocal) optLocal.textContent = tr('embeddingPresetLocal');
      const optBge = $('embeddingOptOllamaBge'); if (optBge) optBge.textContent = tr('embeddingPresetOllamaBge');
      const optNomic = $('embeddingOptOllamaNomic'); if (optNomic) optNomic.textContent = tr('embeddingPresetOllamaNomic');
      const optOpenAi = $('embeddingOptOpenAi'); if (optOpenAi) optOpenAi.textContent = tr('embeddingPresetOpenAi');
      const epInput = $('embeddingEndpointInput'); if (epInput) epInput.placeholder = tr('embeddingEndpointPlaceholder');
      const keyInput = $('embeddingApiKeyEnvInput'); if (keyInput) keyInput.placeholder = tr('embeddingKeyEnvPlaceholder');
      if ($('soulCustomSeedInput')) $('soulCustomSeedInput').placeholder = tr('soulCustomSeedPlaceholder');
      if ($('soulTraitInput')) $('soulTraitInput').placeholder = tr('soulTraitAddPlaceholder');
      if ($('soulPortraitInput')) $('soulPortraitInput').placeholder = tr('soulPortraitPlaceholder');
      if ($('soulHighlightInput')) $('soulHighlightInput').placeholder = tr('soulHighlightPlaceholder');
      if ($('soulModeNaturalBtn')) $('soulModeNaturalBtn').textContent = tr('soulGrowthNatural');
      if ($('soulModeInstantBtn')) $('soulModeInstantBtn').textContent = tr('soulGrowthInstant');
      if ($('soulConfigLabel')) $('soulConfigLabel').textContent = tr('focusLabel');
      if (state.activeView === 'soul' && state.soulData) renderSoulView(state.soulData);
      syncEmbeddingUiVisibility();
      $('closePreviewBtn').textContent = tr('closeBtn');
      $('previewTestBtn').textContent = tr('previewTestBtn');
      $('previewQueryInput').placeholder = tr('previewTestPlaceholder');
      $('closeBackupBtn').textContent = tr('closeBtn');
      $('exportJsonBtn').textContent = tr('exportJsonBtn');
      $('exportFullJsonBtn').textContent = tr('exportFullJsonBtn');
      $('exportMdBtn').textContent = tr('exportMdBtn');
      $('importJsonBtn').textContent = tr('importJsonBtn');
      if ($('rollbackSnapshotBtn')) $('rollbackSnapshotBtn').textContent = tr('rollbackSnapshotBtn');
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
            state.hasMore = Boolean(listData.hasMore);
            state.totalItems = typeof listData.total === 'number' ? listData.total : state.items.length;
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

      const mergeRow = $('mergeWorkspaceRow');
      if (mergeRow) {
        if ((ov.folders || []).length >= 2) {
          mergeRow.style.display = 'flex';
          const wsOpts = ov.folders.map(f => '<option value="' + escapeAttr(f.key) + '">' + escapeHtml(f.name) + '</option>').join('');
          const defaultTo = ov.folders.some(f => f.key === targetFolder) ? targetFolder : ov.folders[0].key;
          const defaultFrom = (ov.folders.find(f => f.key !== defaultTo) || ov.folders[0]).key;
          setSelectOptionsIfChanged($('mergeWsFromSelect'), wsOpts, $('mergeWsFromSelect').value || defaultFrom);
          setSelectOptionsIfChanged($('mergeWsToSelect'), wsOpts, $('mergeWsToSelect').value || defaultTo);
        } else {
          mergeRow.style.display = 'none';
        }
      }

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
      const usedTk = typeof ov.health.usedTokens === 'number' ? ov.health.usedTokens : null;
      const capTk = typeof ov.health.capTokens === 'number' ? ov.health.capTokens : null;
      $('healthPercent').textContent = usedTk !== null && capTk !== null
        ? Math.max(0, Math.min(100, ov.health.percent)) + '% (' + usedTk + '/' + capTk + ' Token)'
        : Math.max(0, Math.min(100, ov.health.percent)) + '%';
      const bd = ov.health.breakdown;
      const bdEl = $('healthBreakdownText');
      if (bdEl && bd) {
        const isEn = state.lang === 'en';
        const parts = [];
        if (bd.soulTokens > 0) parts.push((isEn ? 'Persona ' : '灵魂人设 ') + bd.soulTokens);
        if (bd.rulesTokens > 0) parts.push((isEn ? 'Rules ' : '常驻规则 ') + bd.rulesTokens);
        if (bd.workingNotesTokens > 0) parts.push((isEn ? 'Notes ' : '工作区备忘 ') + bd.workingNotesTokens);
        if (bd.topicMapTokens > 0) parts.push((isEn ? 'Index ' : '长期目录 ') + bd.topicMapTokens);
        if (bd.recentSessionsTokens > 0) parts.push((isEn ? 'Recent ' : '近期摘要 ') + bd.recentSessionsTokens);
        if (bd.deadEndsTokens > 0) parts.push((isEn ? 'Ruled-out ' : '已排除尝试 ') + bd.deadEndsTokens);
        bdEl.textContent = parts.length > 0
          ? (isEn ? 'Breakdown (Token): ' : '当前占用明细（Token）：') + parts.join(' · ')
          : (isEn ? 'No fixed context currently injected.' : '当前暂无固定注入内容。');
      }
      const meter = $('healthMeter');
      meter.style.width = Math.max(6, Math.min(100, ov.health.percent)) + '%';
      meter.className = 'meter-fill meter-' + ov.health.level;

      const obsEl = $('obsSummaryText');
      if (obsEl && ov.observability) {
        const ob = ov.observability;
        const isEn = state.lang === 'en';
        const hitText = ob.hitRatePercent === null
          ? (isEn ? 'Hit rate: warming up' : '命中率：样本积累中')
          : (isEn ? 'Hit rate ' + ob.hitRatePercent + '%' : '命中率 ' + ob.hitRatePercent + '%');
        const helpText = ob.helpfulRatePercent === null
          ? ''
          : (isEn ? ' · Helpful ' + ob.helpfulRatePercent + '%' : ' · 实战有效 ' + ob.helpfulRatePercent + '%');
        const growthText = isEn ? ' · 7d +' + ob.growthLast7d : ' · 近7天 +' + ob.growthLast7d;
        const prospText = ob.prospectivePending > 0
          ? (isEn ? ' · ' + ob.prospectivePending + ' scheduled reminder(s)' : ' · 待触发提醒 ' + ob.prospectivePending)
          : '';
        obsEl.textContent = hitText + helpText + growthText + prospText;
      }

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
        state.hasMore = Boolean(data.hasMore);
        state.totalItems = typeof data.total === 'number' ? data.total : state.items.length;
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
      const provenanceBadge = item.provenanceLabel
        ? '<span class="badge ' + (item.confirmed ? 'badge-green' : 'badge-muted') + '">' + escapeHtml(item.provenanceLabel) + '</span>'
        : '';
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
          (!item.confirmed ? '<button class="btn btn-primary btn-sm" type="button" data-action="confirm" data-id="' + idAttr + '">' + escapeHtml(state.lang === 'en' ? 'Confirm' : '确认') + '</button>' : '') +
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
               provenanceBadge +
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

      const cardsHtml = state.items.map(buildCardHtml).join('');
      const loadMoreHtml = state.hasMore
        ? '<div style="display:flex;justify-content:center;padding:12px 0;"><button type="button" id="loadMoreBtn" class="btn btn-sm">' + escapeHtml(tr('loadMoreBtn')) + '</button></div>'
        : '';
      container.innerHTML = cardsHtml + loadMoreHtml;
      if ($('loadMoreBtn')) {
        $('loadMoreBtn').addEventListener('click', async () => {
          try {
            const params = new URLSearchParams();
            params.set('folder', state.activeFolder);
            params.set('group', state.activeGroup);
            params.set('limit', '50');
            params.set('offset', String(state.items.length));
            if (state.activeSession) params.set('session', state.activeSession);
            if (state.onlyThisChat && state.activeSession) params.set('onlyThisChat', '1');
            if (state.query.trim()) params.set('q', state.query.trim());
            if (state.activeTag.trim()) params.set('tag', state.activeTag.trim());
            const more = await api('/api/memories?' + params.toString());
            const nextItems = more.items || [];
            state.items = state.items.concat(nextItems);
            state.hasMore = Boolean(more.hasMore);
            state.totalItems = typeof more.total === 'number' ? more.total : state.items.length;
            renderCards();
          } catch (err) { showToast(err.message); }
        });
      }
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
       loadHistoricalReferences();
    }

    async function loadHistoricalReferences() {
      try {
        const data = await api('/api/historical-references?folder=' + encodeURIComponent(state.activeFolder || 'global') + (state.activeSession ? '&session=' + encodeURIComponent(state.activeSession) : ''));
        const refs = data.items || [];
        if (refs.length === 0) return;
        const html = '<div class="review-section-title" style="margin-top:14px;">' + escapeHtml(state.lang === 'en' ? 'Recent history' : '近期历史摘要') + '</div>' + refs.map(r =>
          '<div class="review-card history-reference-card">' +
            '<div class="review-card-head"><strong style="font-size:13px;">' + escapeHtml(r.title || r.sessionId) + '</strong><span class="badge badge-muted">' + escapeHtml(state.lang === 'en' ? 'History' : '历史摘要') + '</span></div>' +
            '<div style="font-size:12.5px;color:var(--text-secondary);">' + escapeHtml(r.summary) + '</div>' +
            '<div class="review-card-actions"><button type="button" class="btn btn-primary btn-sm" data-action="save-history" data-session-id="' + escapeAttr(r.sessionId) + '" data-folder-key="' + escapeAttr(r['workspace' + 'Id']) + '" data-summary="' + escapeAttr(r.summary) + '" data-title="' + escapeAttr(r.title || '历史摘要') + '">' + escapeHtml(state.lang === 'en' ? 'Save as memory' : '存为记忆') + '</button></div>' +
          '</div>'
        ).join('');
        $('reviewContent').insertAdjacentHTML('beforeend', html);
      } catch {}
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
        return items.map(it => '<div class="preview-mini-item"><strong>' + escapeHtml(it.title) + '</strong>' + (it.relevanceLabel ? ' <span class="badge ' + (it.relevanceHigh ? 'badge-blue' : 'badge-muted') + '">' + escapeHtml(it.relevanceLabel) + '</span>' : '') + (it.matchReason ? ' <span class="badge badge-muted">' + escapeHtml(it.matchReason) + '</span>' : '') + '<div style="color:var(--text-secondary);margin-top:2px;">' + escapeHtml(it.content) + '</div></div>').join('');
      };
      let html = '';
      if (data.injectionSummary) {
        const s = data.injectionSummary;
        const isEn = state.lang === 'en';
        const chips = [];
        if (s.soulTokens > 0) chips.push((isEn ? 'Persona: ' : '灵魂人设 ') + s.soulTokens + ' Token');
        if (s.rulesTokens > 0) chips.push((isEn ? 'Rules: ' : '常驻规则 ') + s.rulesTokens + ' Token');
        if (s.workingNotesTokens > 0) chips.push((isEn ? 'Notes: ' : '工作区备忘 ') + s.workingNotesTokens + ' Token');
        if (s.topicMapTokens > 0) chips.push((isEn ? 'Index: ' : '长期目录 ') + s.topicMapTokens + ' Token');
        if (s.recentSessionsTokens > 0) chips.push((isEn ? 'Recent: ' : '近期摘要 ') + s.recentSessionsTokens + ' Token');
        if (s.deadEndsTokens > 0) chips.push((isEn ? 'Ruled-out: ' : '已排除尝试 ') + s.deadEndsTokens + ' Token');
        html +=
          '<div class="preview-section">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">' +
              '<h4 style="margin:0;">' + escapeHtml(tr('previewBreakdownTitle')) + '</h4>' +
              '<span class="badge badge-blue">' + s.usedTokens + ' / ' + s.capTokens + ' Token (' + s.percent + '%)</span>' +
            '</div>' +
            '<div style="margin-top:6px;display:flex;flex-wrap:wrap;gap:6px;">' +
              (chips.length > 0
                ? chips.map(c => '<span class="badge badge-muted">' + escapeHtml(c) + '</span>').join('')
                : '<span style="font-size:12px;color:var(--text-muted);">' + escapeHtml(tr('previewNone')) + '</span>') +
            '</div>' +
          '</div>';
      }
      if (data.soulBlock) {
        const soulTk = data.injectionSummary ? data.injectionSummary.soulTokens : 0;
        html +=
          '<div class="preview-section">' +
            '<h4>' + escapeHtml(tr('previewSoulTitle')) + (soulTk > 0 ? ' (' + soulTk + ' Token)' : '') + '</h4>' +
            '<div class="preview-mini-item" style="white-space:pre-wrap;line-height:1.55;color:var(--text-secondary);">' + escapeHtml(data.soulBlock) + '</div>' +
          '</div>';
      }
      html +=
        '<div class="preview-section"><h4>' + escapeHtml(tr('previewAlwaysTitle')) + ' (' + data.pinnedItems.length + ')</h4>' + renderMini(data.pinnedItems) + '</div>' +
        '<div class="preview-section"><h4>' + escapeHtml(tr('previewProjectTitle')) + ' (' + data.workingItems.length + ')</h4>' + renderMini(data.workingItems) + '</div>';
      if (data.recentSessions && data.recentSessions.length > 0) {
        const saveLabel = state.lang === 'en' ? 'Save as memory' : '存为记忆';
        html += '<div class="preview-section"><h4>' + escapeHtml(tr('previewRecentSessionsTitle')) + ' (' + data.recentSessions.length + ')</h4>' +
          data.recentSessions.map(s =>
            '<div class="preview-mini-item" style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">' +
              '<div style="min-width:0;flex:1;"><strong>' + escapeHtml(s.title) + '</strong><div style="color:var(--text-secondary);margin-top:2px;">' + escapeHtml(s.summary) + '</div></div>' +
              (s.sessionId && s.folderKey
                ? '<button type="button" class="btn btn-sm" data-action="save-preview-history" data-session-id="' + escapeAttr(s.sessionId) + '" data-folder-key="' + escapeAttr(s.folderKey) + '" data-summary="' + escapeAttr(s.rawSummary || s.summary) + '" data-title="' + escapeAttr(s.title) + '" style="white-space:nowrap;flex-shrink:0;">' + escapeHtml(saveLabel) + '</button>'
                : '') +
            '</div>'
          ).join('') +
        '</div>';
      }
      if (q) {
        html += '<div class="preview-section"><h4>' + escapeHtml(tr('previewRecallTitle')) + ' (' + data.recalledItems.length + ')</h4>' + (data.recalledItems.length > 0 ? renderMini(data.recalledItems) : '<div style="font-size:12px;color:var(--text-muted);">' + escapeHtml(tr('previewRecallEmpty')) + '</div>') + '</div>';
      }
      if (data.rawInjectedText) {
        html +=
          '<details class="preview-section" style="cursor:pointer;">' +
            '<summary style="font-size:12.5px;font-weight:600;color:var(--text-secondary);">' + escapeHtml(tr('previewRawToggle')) + '</summary>' +
            '<pre style="margin:8px 0 0;padding:10px;border-radius:6px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11.5px;line-height:1.5;white-space:pre-wrap;word-break:break-word;max-height:240px;overflow:auto;">' + escapeHtml(data.rawInjectedText) + '</pre>' +
          '</details>';
      }
      $('previewContent').innerHTML = html;
      $('previewContent').querySelectorAll('[data-action="save-preview-history"]').forEach(btn => {
        btn.addEventListener('click', async () => {
          btn.disabled = true;
          try {
            await api('/api/historical-references/save', {
              method: 'POST',
              body: JSON.stringify({
                sessionId: btn.dataset.sessionId,
                ['workspace' + 'Id']: btn.dataset.folderKey,
                expectedSummary: btn.dataset.summary,
                memory: { title: btn.dataset.title, content: btn.dataset.summary, scope: 'workspace', category: 'experience' }
              })
            });
            showToast(state.lang === 'en' ? 'Saved as memory' : '已存为长期记忆');
            await refreshAll();
          } catch (err) {
            btn.disabled = false;
            showToast(err.message);
          }
        });
      });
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
        } else if (action === 'confirm' && id) {
          await api('/api/memories/' + encodeURIComponent(id) + '/confirm', { method: 'POST' });
          showToast(state.lang === 'en' ? 'Confirmed.' : '已确认。');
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
        } else if (action === 'save-history') {
          await api('/api/historical-references/save', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: target.dataset.sessionId,
              ['workspace' + 'Id']: target.dataset.folderKey,
              expectedSummary: target.dataset.summary,
              memory: { title: target.dataset.title, content: target.dataset.summary, scope: 'workspace', category: 'experience' }
            })
          });
          showToast(state.lang === 'en' ? 'Saved as memory.' : '已存为记忆。');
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
      if ($('syncAgentsBtn')) {
      $('syncAgentsBtn').addEventListener('click', async () => {
        if (!state.activeFolder || state.activeFolder === 'global') {
          showToast(tr('toastAgentsNoWorkspace'));
          return;
        }
        const btn = $('syncAgentsBtn');
        btn.disabled = true;
        try {
          const data = await api('/api/export-agents', {
            method: 'POST',
            body: JSON.stringify({ folder: state.activeFolder })
          });
          showToast(data.message || tr('toastAgentsSynced'));
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
        }
      });
    }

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
    async function refreshSnapshotState() {
      const btn = $('rollbackSnapshotBtn');
      const meta = $('rollbackSnapshotMeta');
      if (!btn || !meta) return;
      try {
        const res = await api('/api/snapshot');
        const snap = res && res.snapshot;
        if (snap && snap.createdAt) {
          btn.style.display = '';
          meta.style.display = '';
          const ts = new Date(snap.createdAt).toLocaleString();
          meta.textContent = (state.lang === 'en'
            ? 'Last safety snapshot: ' + ts + ' (' + snap.memoryCount + ' items)'
            : '最近一次自动安全快照：' + ts + '（' + snap.memoryCount + ' 条记忆）');
        } else {
          btn.style.display = 'none';
          meta.style.display = 'none';
        }
      } catch {
        btn.style.display = 'none';
        meta.style.display = 'none';
      }
    }
    $('backupBtn').addEventListener('click', () => {
      $('backupModal').classList.add('open');
      void refreshSnapshotState();
    });
    if ($('rollbackSnapshotBtn')) {
      $('rollbackSnapshotBtn').addEventListener('click', async () => {
        if (!window.confirm(tr('rollbackSnapshotConfirm'))) return;
        const btn = $('rollbackSnapshotBtn');
        btn.disabled = true;
        try {
          const res = await api('/api/snapshot/rollback', { method: 'POST', body: '{}' });
          showToast((res && res.message) || tr('toastSnapshotRestored'));
          $('backupModal').classList.remove('open');
          await refreshAll();
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
        }
      });
    }
    $('mergeWsBtn').addEventListener('click', async () => {
      const btn = $('mergeWsBtn');
      if (btn.disabled) return;
      const fromWorkspaceId = $('mergeWsFromSelect').value;
      const toWorkspaceId = $('mergeWsToSelect').value;
      if (!fromWorkspaceId || !toWorkspaceId || fromWorkspaceId === toWorkspaceId) {
        showToast(tr('toastMergeWsSame'));
        return;
      }
      btn.disabled = true;
      try {
        const res = await api('/api/workspaces/merge', {
          method: 'POST',
          body: JSON.stringify({ fromWorkspaceId, toWorkspaceId })
        });
        state.activeFolder = toWorkspaceId;
        showToast(res.message);
        await refreshAll();
      } catch (err) {
        showToast(err.message);
      } finally {
        btn.disabled = false;
      }
    });
    $('closeBackupBtn').addEventListener('click', () => $('backupModal').classList.remove('open'));
    $('exportJsonBtn').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = API_BASE + '/api/export?format=json&folder=' + encodeURIComponent(state.activeFolder || 'global') + '&lang=' + state.lang;
      a.download = 'memory-cortex-workspace-backup.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast(tr('toastExported'));
    });
    $('exportFullJsonBtn').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = API_BASE + '/api/export?format=json&scope=all&lang=' + state.lang;
      a.download = 'memory-cortex-full-backup.json';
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

    // Semantic search settings (hot-swappable runtime engine)
    let currentEmbeddingPrivacyMode = 'redact';
    function isLocalEndpointUrl(url) {
      try {
        const u = new URL(String(url || '').trim());
        return (u.protocol === 'http:' || u.protocol === 'https:') &&
          (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1' || u.hostname === '[::1]');
      } catch {
        return false;
      }
    }
    function syncEmbeddingUiVisibility() {
      const sel = $('embeddingPresetSelect');
      const ext = $('embeddingExternalFields');
      const badge = $('embeddingStatusBadge');
      const hint = $('embeddingPrivacyHint');
      const epInput = $('embeddingEndpointInput');
      if (!sel || !ext) return;
      const preset = sel.value || 'local';
      const isExternal = preset !== 'local';
      ext.style.display = isExternal ? 'flex' : 'none';
      const isLocal = !isExternal || isLocalEndpointUrl(epInput ? epInput.value : '');
      if (badge) {
        badge.textContent = isLocal ? tr('embeddingStatusLocal') : tr('embeddingStatusRemote');
      }
      if (hint) {
        hint.textContent = currentEmbeddingPrivacyMode === 'reject'
          ? tr('embeddingPrivacyReject')
          : tr('embeddingPrivacyRedact');
      }
    }
    async function loadEmbeddingSettings() {
      try {
        const data = await api('/api/embedding');
        const s = data.settings || {};
        currentEmbeddingPrivacyMode = data.privacyMode || 'redact';
        if ($('embeddingPresetSelect')) $('embeddingPresetSelect').value = s.preset || 'local';
        if ($('embeddingEndpointInput')) $('embeddingEndpointInput').value = s.endpoint || '';
        if ($('embeddingModelInput')) $('embeddingModelInput').value = s.model || '';
        if ($('embeddingApiKeyEnvInput')) $('embeddingApiKeyEnvInput').value = s.apiKeyEnv || '';
        if ($('embeddingDimInput')) $('embeddingDimInput').value = String(s.dimensions || 256);
        if ($('embeddingCurrentMeta')) {
          $('embeddingCurrentMeta').textContent = (s.model ? (s.model + ' · ') : '') + String(s.dimensions || 256);
        }
        if ($('soulCustomSeedInput')) $('soulCustomSeedInput').placeholder = tr('soulCustomSeedPlaceholder');
      if ($('soulTraitInput')) $('soulTraitInput').placeholder = tr('soulTraitAddPlaceholder');
      if ($('soulPortraitInput')) $('soulPortraitInput').placeholder = tr('soulPortraitPlaceholder');
      if ($('soulHighlightInput')) $('soulHighlightInput').placeholder = tr('soulHighlightPlaceholder');
      if ($('soulModeNaturalBtn')) $('soulModeNaturalBtn').textContent = tr('soulGrowthNatural');
      if ($('soulModeInstantBtn')) $('soulModeInstantBtn').textContent = tr('soulGrowthInstant');
      if ($('soulConfigLabel')) $('soulConfigLabel').textContent = tr('focusLabel');
      if (state.activeView === 'soul' && state.soulData) renderSoulView(state.soulData);
      syncEmbeddingUiVisibility();
      } catch {}
    }
    if ($('embeddingPresetSelect')) {
      $('embeddingPresetSelect').addEventListener('change', (e) => {
        const preset = e.target.value;
        if (preset === 'ollama-bge-m3') {
          $('embeddingEndpointInput').value = 'http://127.0.0.1:11434/v1/embeddings';
          $('embeddingModelInput').value = 'bge-m3';
          $('embeddingDimInput').value = '1024';
        } else if (preset === 'ollama-nomic') {
          $('embeddingEndpointInput').value = 'http://127.0.0.1:11434/v1/embeddings';
          $('embeddingModelInput').value = 'nomic-embed-text';
          $('embeddingDimInput').value = '768';
        } else if (preset === 'openai-compatible' && !$('embeddingEndpointInput').value.trim()) {
          $('embeddingEndpointInput').value = 'http://127.0.0.1:11434/v1/embeddings';
        }
        if ($('soulCustomSeedInput')) $('soulCustomSeedInput').placeholder = tr('soulCustomSeedPlaceholder');
      if ($('soulTraitInput')) $('soulTraitInput').placeholder = tr('soulTraitAddPlaceholder');
      if ($('soulPortraitInput')) $('soulPortraitInput').placeholder = tr('soulPortraitPlaceholder');
      if ($('soulHighlightInput')) $('soulHighlightInput').placeholder = tr('soulHighlightPlaceholder');
      if ($('soulModeNaturalBtn')) $('soulModeNaturalBtn').textContent = tr('soulGrowthNatural');
      if ($('soulModeInstantBtn')) $('soulModeInstantBtn').textContent = tr('soulGrowthInstant');
      if ($('soulConfigLabel')) $('soulConfigLabel').textContent = tr('focusLabel');
      if (state.activeView === 'soul' && state.soulData) renderSoulView(state.soulData);
      syncEmbeddingUiVisibility();
      });
    }
    if ($('embeddingEndpointInput')) {
      $('embeddingEndpointInput').addEventListener('input', syncEmbeddingUiVisibility);
    }
    if ($('embeddingDetectBtn')) {
      $('embeddingDetectBtn').addEventListener('click', async () => {
        const btn = $('embeddingDetectBtn');
        btn.disabled = true;
        try {
          const data = await api('/api/embedding/detect', {
            method: 'POST',
            body: JSON.stringify({
              endpoint: $('embeddingEndpointInput').value.trim(),
              model: $('embeddingModelInput').value.trim(),
              apiKeyEnv: $('embeddingApiKeyEnvInput').value.trim()
            })
          });
          if (data.ok && data.dimensions) {
            $('embeddingDimInput').value = String(data.dimensions);
          }
          showToast(data.message || (data.ok ? String(data.dimensions) : tr('embeddingToastDetectFailed')));
        } catch (err) {
          showToast(err.message || tr('embeddingToastDetectFailed'));
        } finally {
          btn.disabled = false;
        }
      });
    }
    if ($('embeddingSaveBtn')) {
      $('embeddingSaveBtn').addEventListener('click', async () => {
        const btn = $('embeddingSaveBtn');
        btn.disabled = true;
        const preset = $('embeddingPresetSelect').value || 'local';
        const isLocal = preset === 'local';
        try {
          const data = await api('/api/embedding', {
            method: 'POST',
            body: JSON.stringify({
              preset,
              provider: isLocal ? 'local-hash' : 'openai-compatible',
              endpoint: isLocal ? '' : $('embeddingEndpointInput').value.trim(),
              model: isLocal ? '' : $('embeddingModelInput').value.trim(),
              apiKeyEnv: isLocal ? '' : $('embeddingApiKeyEnvInput').value.trim(),
              dimensions: Number($('embeddingDimInput').value) || (isLocal ? 256 : 1024),
              reindex: true
            })
          });
          const r = data.reindex;
          const suffix = r ? (' (' + r.reindexed + (r.skipped ? (' / ' + r.skipped) : '') + ')') : '';
          showToast(tr('embeddingToastSaved') + suffix);
          await loadEmbeddingSettings();
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
        }
      });
    }
    if ($('embeddingReindexBtn')) {
      $('embeddingReindexBtn').addEventListener('click', async () => {
        const btn = $('embeddingReindexBtn');
        btn.disabled = true;
        try {
          const r = await api('/api/embedding/reindex', { method: 'POST', body: '{}' });
          showToast(tr('embeddingToastReindexed') + ' (' + r.reindexed + (r.skipped ? (' / ' + r.skipped) : '') + ')');
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
        }
      });
    }

    // Soul view state & handlers
    state.soulPersonaId = '';
    state.soulData = null;
    function getSoulStageText(stage) {
      if (stage === 'close') return tr('soulStageClose');
      if (stage === 'familiar') return tr('soulStageFamiliar');
      return tr('soulStageStranger');
    }
    function syncSoulTabVisibility(show) {
      const visible = show !== false;
      if ($('navSoulBtn')) $('navSoulBtn').style.display = visible ? '' : 'none';
      if ($('showSoulTabToggle')) $('showSoulTabToggle').checked = visible;
      if (!visible && state.activeView === 'soul') switchView('memories');
    }
    function renderSoulView(data) {
      state.soulData = data;
      const p = data.profile || {};
      const seeds = data.seeds || [];
      const highlights = data.highlights || [];
      const personas = (state.overview && state.overview.personas) || [];
      const pSel = $('soulPersonaSelect');
      if (pSel && personas.length > 0) {
        pSel.innerHTML = personas.map(item =>
          '<option value="' + escapeAttr(item.id) + '">' + escapeHtml(state.lang === 'en' ? item.nameEn : item.nameZh) + '</option>'
        ).join('');
        pSel.value = p.personaId || state.soulPersonaId || personas[0].id;
      }
      if ($('soulStageBadge')) $('soulStageBadge').textContent = getSoulStageText(p.rapportStage);
      if ($('soulCoexistBanner')) {
        const coexist = (state.overview && state.overview.coexistingPlugins) || [];
        if (p.enabled && coexist.length > 0) {
          $('soulCoexistBanner').style.display = 'block';
          $('soulCoexistBanner').textContent = tr('soulCoexistNoticePrefix') + coexist.join(', ') + tr('soulCoexistNoticeSuffix');
        } else {
          $('soulCoexistBanner').style.display = 'none';
        }
      }
      if ($('soulEnabledToggle')) $('soulEnabledToggle').checked = Boolean(p.enabled);
      if ($('soulRapportSeg')) $('soulRapportSeg').style.display = p.enabled ? '' : 'none';
      if ($('soulModeNaturalBtn')) $('soulModeNaturalBtn').classList.toggle('active', p.rapportMode !== 'instant_close');
      if ($('soulModeInstantBtn')) $('soulModeInstantBtn').classList.toggle('active', p.rapportMode === 'instant_close');
      if ($('soulDisabledNote')) {
        $('soulDisabledNote').style.display = p.enabled ? 'none' : 'block';
        $('soulDisabledNote').textContent = tr('soulDisabledHint');
      }
      if ($('soulCoreWrap')) $('soulCoreWrap').style.display = p.enabled ? 'block' : 'none';
      if ($('soulTraitsSection')) $('soulTraitsSection').style.display = p.enabled ? 'block' : 'none';
      if ($('soulPortraitSection')) $('soulPortraitSection').style.display = p.enabled ? 'block' : 'none';
      if ($('soulHighlightsSection')) $('soulHighlightsSection').style.display = p.enabled ? 'block' : 'none';

      if ($('soulStatTurnsVal')) $('soulStatTurnsVal').textContent = String(p.interactionTurns || 0);
      if ($('soulStatPitfallsVal')) $('soulStatPitfallsVal').textContent = String(p.jointPitfallFixes || 0);
      if ($('soulStatDaysVal')) {
        const days = Math.max(1, Math.floor((Date.now() - (p.createdAt || Date.now())) / 86400000) + 1);
        $('soulStatDaysVal').textContent = String(days);
      }

      if ($('soulSeedGrid')) {
        $('soulSeedGrid').innerHTML = seeds.map(s =>
          '<button type="button" class="soul-seed-card' + (p.seedType === s.id ? ' selected' : '') + '" data-seed-id="' + escapeAttr(s.id) + '">' +
            '<div class="soul-seed-name">' + escapeHtml(state.lang === 'en' ? s.nameEn : s.nameZh) + '</div>' +
            '<div class="soul-seed-desc">' + escapeHtml(state.lang === 'en' ? s.descEn : s.descZh) + '</div>' +
          '</button>'
        ).join('');
        $('soulSeedGrid').querySelectorAll('[data-seed-id]').forEach(btn => {
          btn.addEventListener('click', async () => {
            try {
              const sid = btn.getAttribute('data-seed-id');
              const res = await api('/api/soul', {
                method: 'POST',
                body: JSON.stringify({ personaId: p.personaId, seedType: sid })
              });
              renderSoulView({ ...data, profile: res.profile });
              showToast(tr('soulToastSaved'));
            } catch (err) { showToast(err.message); }
          });
        });
      }
      if ($('soulCustomSeedWrap')) $('soulCustomSeedWrap').style.display = p.seedType === 'custom' ? 'block' : 'none';
      if ($('soulCustomSeedInput')) $('soulCustomSeedInput').value = p.customSeedText || '';
      const curBanter = p.banterLevel || 'natural';
      if ($('soulBanterSeg')) {
        $('soulBanterSeg').querySelectorAll('[data-banter]').forEach(btn => {
          btn.classList.toggle('active', btn.getAttribute('data-banter') === curBanter);
        });
      }
      const curPushback = p.pushbackLevel || 'candid';
      if ($('soulPushbackSeg')) {
        $('soulPushbackSeg').querySelectorAll('[data-pushback]').forEach(btn => {
          btn.classList.toggle('active', btn.getAttribute('data-pushback') === curPushback);
        });
      }

      if ($('soulTraitsList')) {
        const traits = p.traits || [];
        if (traits.length === 0) {
          $('soulTraitsList').innerHTML = '<div style="padding:12px 16px;border-top:1px solid var(--border);font-size:12.5px;color:var(--text-muted);">' + escapeHtml(tr('soulTraitsEmpty')) + '</div>';
        } else {
          $('soulTraitsList').innerHTML = traits.map(t =>
            '<div class="soul-item-row">' +
              '<div class="soul-item-main">' +
                '<div>' + escapeHtml(t.text) + '</div>' +
                '<div class="soul-item-meta">' +
                  '<span class="badge badge-muted">' + escapeHtml(t.origin === 'manual' ? tr('soulBadgeManual') : tr('soulBadgeEvolved')) + '</span>' +
                  (t.reason ? '<span>' + escapeHtml(t.reason) + '</span>' : '') +
                  '<span>' + escapeHtml(formatTime(t.createdAt)) + '</span>' +
                '</div>' +
              '</div>' +
              '<button type="button" class="btn btn-ghost btn-sm" data-del-trait="' + escapeAttr(t.id) + '">' + escapeHtml(tr('btnDelete')) + '</button>' +
            '</div>'
          ).join('');
          $('soulTraitsList').querySelectorAll('[data-del-trait]').forEach(btn => {
            btn.addEventListener('click', async () => {
              try {
                const tid = btn.getAttribute('data-del-trait');
                const res = await api('/api/soul/traits/' + encodeURIComponent(tid) + '?persona=' + encodeURIComponent(p.personaId), { method: 'DELETE' });
                renderSoulView({ ...data, profile: res.profile });
                showToast(tr('soulToastTraitRemoved'));
              } catch (err) { showToast(err.message); }
            });
          });
        }
      }

      if ($('soulPortraitInput')) $('soulPortraitInput').value = p.userPortrait || '';
      if ($('soulPortraitLockedBadge')) $('soulPortraitLockedBadge').style.display = p.portraitLocked ? '' : 'none';

      if ($('soulHighlightsList')) {
        if (highlights.length === 0) {
          $('soulHighlightsList').innerHTML = '<div style="padding:12px 16px;border-top:1px solid var(--border);font-size:12.5px;color:var(--text-muted);">' + escapeHtml(tr('soulHighlightsEmpty')) + '</div>';
        } else {
          $('soulHighlightsList').innerHTML = highlights.map(h =>
            '<div class="soul-item-row">' +
              '<div class="soul-item-main">' +
                '<div><strong>' + escapeHtml(h.title) + '</strong></div>' +
                '<div style="color:var(--text-secondary);margin-top:2px;">' + escapeHtml(h.content) + '</div>' +
                '<div class="soul-item-meta">' +
                  (h.expiresAt ? '<span class="badge badge-muted">' + escapeHtml(h.followupDone ? tr('soulFollowUpDone') : tr('soulFollowUpPending')) + '</span>' : '') +
                  '<span>' + escapeHtml(formatTime(h.createdAt)) + '</span>' +
                '</div>' +
              '</div>' +
              '<button type="button" class="btn btn-ghost btn-sm" data-del-hl="' + escapeAttr(h.id) + '">' + escapeHtml(tr('btnDelete')) + '</button>' +
            '</div>'
          ).join('');
          $('soulHighlightsList').querySelectorAll('[data-del-hl]').forEach(btn => {
            btn.addEventListener('click', async () => {
              try {
                const hid = btn.getAttribute('data-del-hl');
                await api('/api/memories/' + encodeURIComponent(hid), { method: 'DELETE' });
                await loadSoulView();
              } catch (err) { showToast(err.message); }
            });
          });
        }
      }
    }
    async function loadSoulView() {
      const pid = state.soulPersonaId || (state.overview && state.overview.activePersona) || 'general';
      state.soulPersonaId = pid;
      const folder = state.activeFolder || 'global';
      const data = await api('/api/soul?persona=' + encodeURIComponent(pid) + '&folder=' + encodeURIComponent(folder));
      syncSoulTabVisibility(data.showSoulTab);
      renderSoulView(data);
    }
    if ($('navSoulBtn')) $('navSoulBtn').addEventListener('click', () => switchView('soul'));
    if ($('showSoulTabToggle')) {
      $('showSoulTabToggle').addEventListener('change', async (e) => {
        const next = Boolean(e.target.checked);
        try {
          await api('/api/settings/soul-tab', { method: 'POST', body: JSON.stringify({ enabled: next }) });
          syncSoulTabVisibility(next);
        } catch (err) {
          e.target.checked = !next;
          showToast(err.message);
        }
      });
    }
    if ($('soulPersonaSelect')) {
      $('soulPersonaSelect').addEventListener('change', (e) => {
        state.soulPersonaId = e.target.value;
        loadSoulView().catch(err => showToast(err.message));
      });
    }
    if ($('soulEnabledToggle')) {
      $('soulEnabledToggle').addEventListener('change', async (e) => {
        const enabled = Boolean(e.target.checked);
        try {
          const pid = state.soulPersonaId || 'general';
          const res = await api('/api/soul', { method: 'POST', body: JSON.stringify({ personaId: pid, enabled }) });
          renderSoulView({ ...state.soulData, profile: res.profile });
          showToast(tr('soulToastSaved'));
        } catch (err) {
          e.target.checked = !enabled;
          showToast(err.message);
        }
      });
    }
    if ($('soulModeNaturalBtn')) {
      $('soulModeNaturalBtn').addEventListener('click', async () => {
        try {
          const res = await api('/api/soul', { method: 'POST', body: JSON.stringify({ personaId: state.soulPersonaId || 'general', rapportMode: 'natural' }) });
          renderSoulView({ ...state.soulData, profile: res.profile });
          showToast(tr('soulToastSaved'));
        } catch (err) { showToast(err.message); }
      });
    }
    if ($('soulModeInstantBtn')) {
      $('soulModeInstantBtn').addEventListener('click', async () => {
        try {
          const res = await api('/api/soul', { method: 'POST', body: JSON.stringify({ personaId: state.soulPersonaId || 'general', rapportMode: 'instant_close' }) });
          renderSoulView({ ...state.soulData, profile: res.profile });
          showToast(tr('soulToastSaved'));
        } catch (err) { showToast(err.message); }
      });
    }
    if ($('soulCustomSeedInput')) {
      $('soulCustomSeedInput').addEventListener('change', async (e) => {
        try {
          const res = await api('/api/soul', { method: 'POST', body: JSON.stringify({ personaId: state.soulPersonaId || 'general', customSeedText: e.target.value }) });
          renderSoulView({ ...state.soulData, profile: res.profile });
          showToast(tr('soulToastSaved'));
        } catch (err) { showToast(err.message); }
      });
    }
    if ($('soulBanterSeg')) {
      $('soulBanterSeg').querySelectorAll('[data-banter]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            const level = btn.getAttribute('data-banter');
            const res = await api('/api/soul', { method: 'POST', body: JSON.stringify({ personaId: state.soulPersonaId || 'general', banterLevel: level }) });
            renderSoulView({ ...state.soulData, profile: res.profile });
            showToast(tr('soulToastSaved'));
          } catch (err) { showToast(err.message); }
        });
      });
    }
    if ($('soulPushbackSeg')) {
      $('soulPushbackSeg').querySelectorAll('[data-pushback]').forEach(btn => {
        btn.addEventListener('click', async () => {
          try {
            const level = btn.getAttribute('data-pushback');
            const res = await api('/api/soul', { method: 'POST', body: JSON.stringify({ personaId: state.soulPersonaId || 'general', pushbackLevel: level }) });
            renderSoulView({ ...state.soulData, profile: res.profile });
            showToast(tr('soulToastSaved'));
          } catch (err) { showToast(err.message); }
        });
      });
    }
    if ($('soulImportMdBtn') && $('soulImportMdFile')) {
      $('soulImportMdBtn').addEventListener('click', () => {
        $('soulImportMdFile').value = '';
        $('soulImportMdFile').click();
      });
      $('soulImportMdFile').addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          if (!text || !text.trim()) {
            showToast(tr('soulErrEmptyCard'));
            return;
          }
          const res = await api('/api/soul/import-md', {
            method: 'POST',
            body: JSON.stringify({ personaId: state.soulPersonaId || 'general', markdown: text })
          });
          renderSoulView({ ...state.soulData, profile: res.profile });
          showToast(tr('soulToastCardImported'));
        } catch (err) { showToast(err.message); }
      });
    }
    if ($('soulExportMdBtn')) {
      $('soulExportMdBtn').addEventListener('click', () => {
        const pid = state.soulPersonaId || 'general';
        const url = apiUrl('/api/soul/export-md?persona=' + encodeURIComponent(pid) + '&lang=' + encodeURIComponent(state.lang));
        const a = document.createElement('a');
        a.href = url;
        a.download = 'SOUL.md';
        document.body.appendChild(a);
        a.click();
        a.remove();
        showToast(tr('soulToastCardExported'));
      });
    }
    if ($('soulCrystallizeBtn')) {
      $('soulCrystallizeBtn').addEventListener('click', async () => {
        try {
          const res = await api('/api/soul/crystallize', { method: 'POST', body: JSON.stringify({ personaId: state.soulPersonaId || 'general' }) });
          renderSoulView({ ...state.soulData, profile: res.profile });
          showToast(tr('soulToastCrystallized'));
        } catch (err) { showToast(err.message); }
      });
    }
    if ($('soulTraitAddBtn')) {
      $('soulTraitAddBtn').addEventListener('click', async () => {
        const text = ($('soulTraitInput').value || '').trim();
        if (!text) return;
        try {
          const res = await api('/api/soul/traits', { method: 'POST', body: JSON.stringify({ personaId: state.soulPersonaId || 'general', text }) });
          $('soulTraitInput').value = '';
          renderSoulView({ ...state.soulData, profile: res.profile });
          showToast(tr('soulToastTraitAdded'));
        } catch (err) { showToast(err.message); }
      });
    }
    if ($('soulPortraitSaveBtn')) {
      $('soulPortraitSaveBtn').addEventListener('click', async () => {
        try {
          const res = await api('/api/soul', { method: 'POST', body: JSON.stringify({ personaId: state.soulPersonaId || 'general', userPortrait: $('soulPortraitInput').value, portraitLocked: true }) });
          renderSoulView({ ...state.soulData, profile: res.profile });
          showToast(tr('soulToastPortraitSaved'));
        } catch (err) { showToast(err.message); }
      });
    }
    if ($('soulPortraitRegenBtn')) {
      $('soulPortraitRegenBtn').addEventListener('click', async () => {
        try {
          const res = await api('/api/soul/portrait', { method: 'POST', body: JSON.stringify({ personaId: state.soulPersonaId || 'general', useLlm: true }) });
          renderSoulView({ ...state.soulData, profile: res.profile });
          showToast(tr('soulToastPortraitUpdated'));
        } catch (err) { showToast(err.message); }
      });
    }
    if ($('soulHighlightAddBtn')) {
      $('soulHighlightAddBtn').addEventListener('click', async () => {
        const content = ($('soulHighlightInput').value || '').trim();
        if (!content) return;
        try {
          await api('/api/soul/highlights', {
            method: 'POST',
            body: JSON.stringify({
              personaId: state.soulPersonaId || 'general',
              folderKey: state.activeFolder || 'global',
              content,
              ttlDays: Number($('soulHighlightExpiry').value) || 0
            })
          });
          $('soulHighlightInput').value = '';
          showToast(tr('soulToastHighlightAdded'));
          await loadSoulView();
        } catch (err) { showToast(err.message); }
      });
    }

    if ($('syncAgentsBtn')) {
      $('syncAgentsBtn').addEventListener('click', async () => {
        if (!state.activeFolder || state.activeFolder === 'global') {
          showToast(tr('toastAgentsNoWorkspace'));
          return;
        }
        const btn = $('syncAgentsBtn');
        btn.disabled = true;
        try {
          const data = await api('/api/export-agents', {
            method: 'POST',
            body: JSON.stringify({ folder: state.activeFolder })
          });
          showToast(data.message || tr('toastAgentsSynced'));
        } catch (err) {
          showToast(err.message);
        } finally {
          btn.disabled = false;
        }
      });
    }

    applyStaticTranslations();
    refreshAll().then(() => {
      if (state.overview && state.overview.showSoulTab === false) syncSoulTabVisibility(false);
    }).catch(err => showToast(err.message));
    loadEmbeddingSettings();`
}
