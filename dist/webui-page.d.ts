import type { UiLanguage } from './types.js';
/**
 * Self-contained bilingual (ZH / EN) Web UI matching DeepSeek Harness's native
 * desktop design language:
 * - Clean 2-view workspace: Memories (list-focused) | Settings (grouped DSH cards)
 * - Official DSH blue accent (#3964fe) + live host CSS token sync via postMessage
 * - Windows 11 dark mode palette, subtle hairline borders, crisp SVG controls
 * - Zero decorative emoji clutter, zero technical jargon, zero narrow-pane clipping
 */
export declare function renderWebUiHtml(initialLang?: UiLanguage): string;
//# sourceMappingURL=webui-page.d.ts.map