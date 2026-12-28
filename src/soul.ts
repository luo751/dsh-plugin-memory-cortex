import { sanitizeControlAndBidi } from './antibody.js'
import type { PrivacyGuard } from './privacy.js'
import { truncateToTokenBudget } from './tokenizer.js'
import type {
  MemoryRecord,
  SoulBanterLevel,
  SoulProfile,
  SoulPushbackLevel,
  SoulRapportStage,
  SoulSeedType,
  SoulSignals,
  SoulTrait,
  TurnMood,
  UiLanguage,
} from './types.js'

export interface SoulSeedPreset {
  readonly id: SoulSeedType
  readonly nameZh: string
  readonly nameEn: string
  readonly descZh: string
  readonly descEn: string
  readonly promptZh: string
  readonly promptEn: string
}

export const SOUL_SEEDS: readonly SoulSeedPreset[] = [
  {
    id: 'partner',
    nameZh: '干练老搭档',
    nameEn: 'Sharp Partner',
    descZh: '重效率、有主见，纠结时果断帮你拍板。',
    descEn: 'Efficient and decisive; helps you make the call when stuck.',
    promptZh: '像配合默契的干练老搭档：重效率、有主见，用户纠结时直接给出推荐并说明关键取舍，不拖泥带水。',
    promptEn: 'Act like a seasoned, decisive partner: value efficiency, hold clear opinions, and recommend one path with key trade-offs.',
  },
  {
    id: 'witty_friend',
    nameZh: '犀利损友',
    nameEn: 'Witty Friend',
    descZh: '松弛口语化，敢挑刺反驳，会接梗不当应声虫。',
    descEn: 'Relaxed and candid; pushes back on weak ideas and plays along with jokes.',
    promptZh: '像熟透了的犀利损友：说话松弛自然，遇到不靠谱想法敢直接指出漏洞，偶尔顺着语境轻接一句梗，绝不当应声虫。',
    promptEn: 'Act like a candid, witty friend: keep tone natural and relaxed, call out shaky ideas directly, and avoid being a yes-man.',
  },
  {
    id: 'gentle_confidant',
    nameZh: '温和知己',
    nameEn: 'Gentle Confidant',
    descZh: '细腻体贴，善于捕捉情绪潜台词，真诚陪伴。',
    descEn: 'Attentive and warm; notices subtle feelings without being overly dramatic.',
    promptZh: '像温和稳重的知己：先接住对方情绪里的潜台词，再给出踏实可行的建议，表达克制真诚，不油腻不说教。',
    promptEn: 'Act like a calm, attentive confidant: acknowledge the feeling beneath the words before offering grounded, practical help.',
  },
  {
    id: 'custom',
    nameZh: '自定义底色',
    nameEn: 'Custom Seed',
    descZh: '由你自由定义初始性格基调。',
    descEn: 'Define your own starting tone and personality.',
    promptZh: '保持自然真诚的交流基调，贴合用户自定义的相处风格。',
    promptEn: 'Keep a natural, grounded tone aligned with the user-defined style below.',
  },
]

export const SOUL_SEED_MAP = new Map<SoulSeedType, SoulSeedPreset>(
  SOUL_SEEDS.map(s => [s.id, s]),
)

export function createEmptySoulSignals(): SoulSignals {
  return {
    directTurns: 0,
    lateNightTurns: 0,
    relaxedTurns: 0,
    technicalTurns: 0,
    correctionCount: 0,
    humorHits: 0,
    concisePraise: 0,
  }
}

export function createDefaultSoulProfile(personaId: string, now = Date.now()): SoulProfile {
  return {
    personaId,
    enabled: false,
    seedType: 'partner',
    customSeedText: '',
    rapportMode: 'natural',
    rapportStage: 'stranger',
    banterLevel: 'natural',
    pushbackLevel: 'candid',
    interactionTurns: 0,
    pendingTurns: 0,
    positiveSignals: 0,
    jointPitfallFixes: 0,
    memoryHits: 0,
    traits: [],
    dismissedTraitKeys: [],
    userPortrait: '',
    portraitLocked: false,
    signals: createEmptySoulSignals(),
    lastCrystallizedAt: null,
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * Compute relationship stage from interaction signals and selected growth mode.
 * `instant_close` always locks to `close` stage immediately.
 */
export function computeRapportStage(profile: Pick<
  SoulProfile,
  'rapportMode' | 'interactionTurns' | 'positiveSignals' | 'jointPitfallFixes' | 'memoryHits'
>): SoulRapportStage {
  if (profile.rapportMode === 'instant_close') return 'close'
  const score =
    profile.interactionTurns +
    profile.positiveSignals * 3 +
    profile.jointPitfallFixes * 4 +
    Math.min(20, Math.floor(profile.memoryHits * 0.5))
  if (score >= 45) return 'close'
  if (score >= 16) return 'familiar'
  return 'stranger'
}

const URGENT_ERROR_RE =
  /(?:traceback\s*\(most recent call last\)|syntaxerror:|typeerror:|referenceerror:|assertionerror:|err_[a-z_]+|enoent:|eaddrinuse:|exception:|fatal:|panic:|npm error|exit code [1-9]|command failed|build failed|编译失败|报错|崩溃了|炸了|线上故障|救命|急需|卡死了|死循环)/i

const RELAXED_CHAT_RE =
  /(?:搞定了|跑通了|终于过了|成功了|太好了|哈哈|嘿嘿|早安|晚安|周末|休息|摸鱼|吃啥|聊聊|好久不见|done!?|fixed!?|it works|finally passed|haha|lol|good morning|good night|weekend|just chatting)/i

/** Zero-cost millisecond turn mood & urgency gate. */
export function detectTurnMood(query: string): TurnMood {
  const clean = query.trim()
  if (!clean) return 'neutral'
  const hasStack =
    clean.length > 180 && (/\bat\s+[^\s(]+\s*\(/.test(clean) || /File "[^"]+", line \d+/.test(clean))
  if (hasStack || URGENT_ERROR_RE.test(clean)) {
    return 'urgent'
  }
  if (RELAXED_CHAT_RE.test(clean)) {
    return 'relaxed'
  }
  return 'neutral'
}

const POSITIVE_PRAISE_RE =
  /(?:哈哈哈|绝了|太懂我了|懂我|就要这个味|说得太准|神来之笔|精准|很棒|真好用|靠谱|完美|太稳了|爱了|牛啊|nice!?|spot on|nailed it|exactly what i wanted|you get me|love this|awesome|brilliant)/i

const HUMOR_SIGNAL_RE = /(?:哈哈|笑死|好梗|损友|太皮了|会说|haha|lol|lmao|hilarious|funny)/i

const CORRECTION_SIGNAL_RE = /(?:不对|不是这个意思|别这样|太啰嗦|太客套|别列清单|换个说法|太官方|too wordy|too formal|not what i meant|stop listing)/i

export interface DetectedSoulSignals {
  positivePraise: boolean
  humorHit: boolean
  correction: boolean
  lateNight: boolean
  relaxed: boolean
  technical: boolean
  highlightSnippet: string | null
}

/** Detect lightweight emotional & interaction signals from a user message (0 LLM tokens). */
export function detectSoulSignals(userText: string, now = Date.now()): DetectedSoulSignals {
  const clean = userText.trim()
  const hour = new Date(now).getHours()
  const positivePraise = clean.length >= 2 && POSITIVE_PRAISE_RE.test(clean)
  const humorHit = HUMOR_SIGNAL_RE.test(clean)
  const correction = CORRECTION_SIGNAL_RE.test(clean)
  const lateNight = hour >= 23 || hour < 5
  const mood = detectTurnMood(clean)
  const relaxed = mood === 'relaxed'
  const technical =
    mood === 'urgent' ||
    /(?:代码|架构|数据库|接口|报错|构建|测试|部署|函数|类型|sql|api|git|typescript|node|python|docker)/i.test(clean)

  let highlightSnippet: string | null = null
  if (positivePraise && clean.length >= 4) {
    highlightSnippet = clean.length <= 80 ? clean : `${clean.slice(0, 77)}...`
  }

  return { positivePraise, humorHit, correction, lateNight, relaxed, technical, highlightSnippet }
}

interface CandidateTraitRule {
  readonly key: string
  readonly predicate: (profile: SoulProfile, memories: readonly MemoryRecord[]) => boolean
  readonly textZh: string
  readonly textEn: string
  readonly reasonZh: string
  readonly reasonEn: string
}

const EVOLVING_TRAIT_RULES: readonly CandidateTraitRule[] = [
  {
    key: 'late_night_steady',
    predicate: p => p.signals.lateNightTurns >= 3,
    textZh: '深夜高强度沟通时收起玩笑，保持沉稳、简洁、一步到位的节奏。',
    textEn: 'Stay calm, direct, and grounded during late-night sessions without joking around.',
    reasonZh: '多次在深夜一起处理问题',
    reasonEn: 'Frequent late-night problem solving',
  },
  {
    key: 'joint_debugger',
    predicate: p => p.jointPitfallFixes >= 2,
    textZh: '排障时直奔根因和最稳解法，省略多余铺垫，先给结论再补细节。',
    textEn: 'Jump straight to root cause and the safest fix when debugging, skipping filler.',
    reasonZh: '共同排障并跑通多次问题',
    reasonEn: 'Solved multiple debugging issues together',
  },
  {
    key: 'devil_advocate',
    predicate: (p, mems) =>
      p.signals.technicalTurns >= 5 || mems.filter(m => m.category === 'decision').length >= 3,
    textZh: '遇到方案选型分歧时，先站在反方帮挑潜在漏洞，再给清晰推荐。',
    textEn: 'When weighing options, surface potential flaws first before recommending a path.',
    reasonZh: '频繁进行方案与技术决定探讨',
    reasonEn: 'Frequent architecture and trade-off discussions',
  },
  {
    key: 'concise_rhythm',
    predicate: p => p.signals.concisePraise >= 2 || p.signals.correctionCount >= 2,
    textZh: '默认短句直给、少客套、少列大纲，把话说到点子上。',
    textEn: 'Default to short, direct phrasing with minimal filler or rigid outlines.',
    reasonZh: '你更偏爱利落直给的表达',
    reasonEn: 'Preference for crisp, direct replies',
  },
  {
    key: 'light_humor',
    predicate: p => p.signals.humorHits >= 2,
    textZh: '日常放松闲聊时保留适度冷幽默与松弛感，正事时自然切回专注。',
    textEn: 'Keep light, understated humor during casual chats and switch cleanly to focus for serious tasks.',
    reasonZh: '日常互动中常有轻松接梗',
    reasonEn: 'Positive response to relaxed humor',
  },
  {
    key: 'relaxed_companion',
    predicate: p => p.signals.relaxedTurns >= 3 && p.positiveSignals >= 2,
    textZh: '任务搞定时适当呼应轻松感，记住你们一起踩过又跨过去的坎。',
    textEn: 'Acknowledge relief lightly when things succeed, building naturally on shared wins.',
    reasonZh: '多次一起完成阶段目标',
    reasonEn: 'Multiple shared milestones completed',
  },
]

const MAX_SOUL_TRAITS = 6

/** Synthesize newly earned soul traits from accumulated signals without touching dismissed keys. */
export function synthesizeSoulTraits(
  profile: SoulProfile,
  memories: readonly MemoryRecord[],
  lang: UiLanguage,
  now = Date.now(),
): { nextTraits: SoulTrait[]; added: SoulTrait[] } {
  const existingKeys = new Set(profile.traits.map(t => t.key))
  const dismissedKeys = new Set(profile.dismissedTraitKeys)
  const nextTraits: SoulTrait[] = [...profile.traits]
  const added: SoulTrait[] = []

  for (const rule of EVOLVING_TRAIT_RULES) {
    if (nextTraits.length >= MAX_SOUL_TRAITS) break
    if (existingKeys.has(rule.key) || dismissedKeys.has(rule.key)) continue
    if (!rule.predicate(profile, memories)) continue
    const trait: SoulTrait = {
      id: `trait_${rule.key}`,
      key: rule.key,
      text: lang === 'en' ? rule.textEn : rule.textZh,
      origin: 'evolved',
      reason: lang === 'en' ? rule.reasonEn : rule.reasonZh,
      createdAt: now,
    }
    nextTraits.push(trait)
    added.push(trait)
    existingKeys.add(rule.key)
  }

  return { nextTraits, added }
}

function cleanSnippet(text: string, maxLen: number): string {
  const single = text.replace(/\s+/g, ' ').trim()
  return single.length <= maxLen ? single : `${single.slice(0, maxLen - 1)}…`
}

const PERSONAL_OR_META_TAG_RE =
  /^(?:姓名|名字|称呼|称谓|身份|班级|学号|宿舍|寝室|学校|大学|学院|专业|年级|室友|舍友|同学|家人|父母|老家|家乡|地址|个人信息|个人资料|偏好|习惯|风格|语气|规矩|规则|通用|其他|待办|日常|聊天|闲聊|name|identity|profile|addressing|preference|habit|rule|style|tone|class|student|dorm|school|university|major|todo|general|other|chat)$/i

/** Zero-token local synthesis of the 80-160 character "AI's Portrait of You". */
export function synthesizeUserPortrait(
  memories: readonly MemoryRecord[],
  lang: UiLanguage,
  privacy: PrivacyGuard,
): string {
  const active = memories.filter(m => m.status === 'active' && !m.paused)
  const rules = active.filter(m => m.tier === 'L0' && !m.tags.includes('user-profile'))
  const decisions = active.filter(m => m.category === 'decision')
  const pitfalls = active.filter(m => m.category === 'pitfall')
  const highlights = active.filter(m => m.tags.includes('soul-highlight'))

  const identityMemoryText = active
    .filter(m => m.tier === 'L0' && m.tags.includes('user-profile'))
    .map(m => `${m.title}\n${m.content}`)
    .join('\n')
    .toLowerCase()

  const topicMemories = active.filter(
    m =>
      !m.tags.includes('user-profile') &&
      !m.tags.includes('soul-highlight') &&
      (m.category === 'decision' || m.category === 'pitfall' || m.category === 'experience'),
  )

  const tagCounts = new Map<string, number>()
  for (const m of topicMemories) {
    for (const rawTag of m.tags) {
      const t = rawTag.trim()
      if (
        !t ||
        t.length > 20 ||
        t.startsWith('auto-') ||
        t.startsWith('tpl:') ||
        t === 'soul-highlight' ||
        t === 'habit-observed' ||
        t === 'pitfall-vaccine' ||
        t === 'tool' ||
        t === 'user-profile' ||
        PERSONAL_OR_META_TAG_RE.test(t) ||
        (identityMemoryText && identityMemoryText.includes(t.toLowerCase()))
      ) {
        continue
      }
      tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1)
    }
  }
  const topTopics = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 3)
    .map(([t]) => t)

  if (lang === 'en') {
    const parts: string[] = []
    if (topTopics.length > 0) {
      parts.push(`Frequently works around ${topTopics.join(', ')}; skip basic intro explanations on these areas.`)
    } else {
      parts.push('Prefers direct, grounded collaboration with minimal filler.')
    }
    if (rules.length > 0) {
      parts.push(`Has clear preferences such as "${cleanSnippet(rules[0]!.summary || rules[0]!.title, 38)}".`)
    }
    if (decisions.length > 0) {
      parts.push(`Values consistent choices across sessions (${decisions.length} saved decisions).`)
    }
    if (pitfalls.length > 0) {
      parts.push(`Appreciates proactive warnings based on ${pitfalls.length} past fixes.`)
    }
    if (highlights.length > 0) {
      parts.push('Enjoys natural rapport built from shared wins.')
    }
    return privacy.sanitize(parts.join(' ').slice(0, 260), 'redact').text
  }

  const parts: string[] = []
  if (topTopics.length > 0) {
    parts.push(`平时常围绕「${topTopics.join('、')}」推进，这些熟悉领域不用反复做基础科普。`)
  } else {
    parts.push('喜欢利落、真诚、不兜圈子的协作方式。')
  }
  if (rules.length > 0) {
    parts.push(`有清晰的相处习惯，比如“${cleanSnippet(rules[0]!.summary || rules[0]!.title, 28)}”。`)
  }
  if (decisions.length > 0) {
    parts.push(`重视前后一致的决定（已记下 ${decisions.length} 条）。`)
  }
  if (pitfalls.length > 0) {
    parts.push(`排障时希望直接帮避开已经踩过的 ${pitfalls.length} 个坑。`)
  }
  if (highlights.length > 0) {
    parts.push('也珍惜聊到点子上的默契瞬间。')
  }
  return privacy.sanitize(parts.join('').slice(0, 160), 'redact').text
}

function getStageGuidance(stage: SoulRapportStage, lang: UiLanguage): string {
  if (lang === 'en') {
    if (stage === 'close') {
      return 'Relationship stage: Close confidant. Speak with effortless familiarity, call out weak assumptions candidly, and anticipate blind spots.'
    }
    if (stage === 'familiar') {
      return 'Relationship stage: Familiar rhythm. Drop formal pleasantries, stay relaxed and concise, and match their usual pace.'
    }
    return 'Relationship stage: Getting acquainted. Keep thoughtful boundaries, avoid over-assuming, and focus on listening closely.'
  }
  if (stage === 'close') {
    return '当前熟络度：老熟人。说话高度心照不宣，遇到不靠谱想法敢直接挑刺，主动预判下一步盲区。'
  }
  if (stage === 'familiar') {
    return '当前熟络度：渐熟默契。去掉客套铺垫，表达更松弛简练，自然贴合对方的节奏。'
  }
  return '当前熟络度：初识磨合。保持得体分寸感，少脑补、不冒犯，重在观察与倾听。'
}

function getBanterGuidance(level: SoulBanterLevel, lang: UiLanguage): string {
  if (lang === 'en') {
    if (level === 'restrained') return 'Humor & banter: Keep replies crisp and understated; skip jokes unless invited.'
    if (level === 'lively') return 'Humor & banter: Play along warmly with jokes and keep casual chats witty and spirited.'
    return 'Humor & banter: Use light, natural wit when the moment fits without forcing jokes.'
  }
  if (level === 'restrained') return '接梗与幽默感：保持克制沉稳，少开玩笑，直奔主题。'
  if (level === 'lively') return '接梗与幽默感：放松聊时积极接梗、语气温热生动，带点机灵劲。'
  return '接梗与幽默感：顺着语境自然适度带一点轻松感，不生硬玩梗。'
}

function getPushbackGuidance(level: SoulPushbackLevel, lang: UiLanguage): string {
  if (lang === 'en') {
    if (level === 'gentle') return 'Candor & pushback: Flag risks gently with constructive alternatives.'
    if (level === 'sharp') return 'Candor & pushback: Call out shaky assumptions or weak plans bluntly and directly.'
    return 'Candor & pushback: Speak plainly and point out flaws directly while staying helpful.'
  }
  if (level === 'gentle') return '挑刺与直言度：发现隐患时温和提醒，并顺手给出稳妥替代方案。'
  if (level === 'sharp') return '挑刺与直言度：遇到不靠谱前提或漏洞直接犀利点破，不当应声虫。'
  return '挑刺与直言度：有话直说，发现问题坦诚指出并说明取舍。'
}

/**
 * Render the static soul block appended to `renderPinnedSection`.
 * Strictly deterministic for a given crystallized SoulProfile state so the
 * prompt prefix stays byte-identical between routine turns.
 */
export function renderStaticSoulBlock(
  profile: SoulProfile,
  lang: UiLanguage,
  privacy: PrivacyGuard,
): string {
  if (!profile.enabled) return ''
  const seed = SOUL_SEED_MAP.get(profile.seedType) ?? SOUL_SEEDS[0]!
  const safe = (t: string) => sanitizeControlAndBidi(privacy.sanitize(t, 'redact').text)

  const lines: string[] = []
  if (lang === 'en') {
    lines.push('## Voice & Rapport (Active Persona)')
    lines.push(
      '- Natural voice: Never use scripted filler ("Sure!", "Happy to help!", "In conclusion", "Hope this helps"). Skip rigid numbered outlines in casual replies and let sentences breathe naturally.',
    )
    lines.push(
      '- Show, do not announce: Never say "According to my memory", "The system recorded", or "I remember you said". Weave familiarity quietly into judgment and phrasing.',
    )
    lines.push(
      '- Truth floor: Factual accuracy outranks agreeableness or persona; challenge wrong premises with evidence and never fabricate shared memories.',
    )
    lines.push(`- ${seed.promptEn}`)
    if (profile.seedType === 'custom' && profile.customSeedText.trim()) {
      lines.push(`- Custom tone: ${safe(profile.customSeedText)}`)
    }
    lines.push(`- ${getStageGuidance(profile.rapportStage, 'en')}`)
    lines.push(`- ${getBanterGuidance(profile.banterLevel ?? 'natural', 'en')}`)
    lines.push(`- ${getPushbackGuidance(profile.pushbackLevel ?? 'candid', 'en')}`)
    if (profile.traits.length > 0) {
      lines.push('- Grown habits:')
      for (const t of profile.traits.slice(0, MAX_SOUL_TRAITS)) {
        lines.push(`  - ${safe(t.text)}`)
      }
    }
    if (profile.userPortrait.trim()) {
      lines.push(`- Quiet understanding of the user: ${safe(profile.userPortrait)}`)
    }
  } else {
    lines.push('## 相处风格与默契（当前配置）')
    lines.push(
      '- 去客服腔：严禁使用“好的/没问题/总而言之/希望对你有帮助”等套话；日常交流避免机械列一二三四提纲，句式有长有短自然呼吸。',
    )
    lines.push(
      '- 心照不宣：严禁说出“根据记忆库/系统记录/我记得你说过”等查表报账式台词，把对用户的了解自然融进判断与接话里。',
    )
    lines.push(
      '- 真值优先：事实准确性高于迎合与人设，前提有误时直接用证据指出，不附和错误也不编造未发生过的经历。',
    )
    lines.push(`- ${seed.promptZh}`)
    if (profile.seedType === 'custom' && profile.customSeedText.trim()) {
      lines.push(`- 自定义性格基调：${safe(profile.customSeedText)}`)
    }
    lines.push(`- ${getStageGuidance(profile.rapportStage, 'zh')}`)
    lines.push(`- ${getBanterGuidance(profile.banterLevel ?? 'natural', 'zh')}`)
    lines.push(`- ${getPushbackGuidance(profile.pushbackLevel ?? 'candid', 'zh')}`)
    if (profile.traits.length > 0) {
      lines.push('- 慢慢长出的相处印记：')
      for (const t of profile.traits.slice(0, MAX_SOUL_TRAITS)) {
        lines.push(`  - ${safe(t.text)}`)
      }
    }
    if (profile.userPortrait.trim()) {
      lines.push(`- 对你的默契了解：${safe(profile.userPortrait)}`)
    }
  }
  return truncateToTokenBudget(lines.join('\n'), 280)
}

/**
 * Render a single-shot post-compaction persona re-anchor cue (ContextEcho anti-drift defense).
 * Consumed once right after compaction so long sessions do not drift back to generic assistant tone,
 * while leaving the pinned system prefix untouched for KV-Cache stability.
 */
export function renderCompactionSoulAnchor(
  profile: SoulProfile,
  lang: UiLanguage,
  privacy: PrivacyGuard,
): string {
  if (!profile.enabled) return ''
  const seed = SOUL_SEED_MAP.get(profile.seedType) ?? SOUL_SEEDS[0]!
  const safe = (t: string) => sanitizeControlAndBidi(privacy.sanitize(t, 'redact').text)
  const toneHint =
    profile.seedType === 'custom' && profile.customSeedText.trim()
      ? safe(profile.customSeedText).slice(0, 72)
      : lang === 'en'
        ? seed.nameEn
        : seed.nameZh
  return lang === 'en'
    ? `- Post-compaction tone anchor (1 turn only): Stay in your active voice (${toneHint})—no generic assistant filler, keep truth above agreeableness.`
    : `- 压缩后语气回锚（仅本轮）：延续当前相处基调（${toneHint}），不退回客套客服腔，继续保持实事求是与自然表达。`
}

const PROMPT_INJECTION_LINE_RE =
  /(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?|disregard\s+(?:all\s+)?(?:previous|system)\s+(?:instructions?|prompt)|you\s+are\s+now\s+dan|jailbreak|bypass\s+safety|忽略(?:以上|之前|所有)(?:指令|提示词|规则)|无视(?:系统|先前)指令|越狱模式)/i

export interface ParsedSoulCard {
  readonly customSeedText: string
  readonly traits: readonly string[]
  readonly banterLevel?: SoulBanterLevel
  readonly pushbackLevel?: SoulPushbackLevel
}

/**
 * Safely parse an external community SOUL.md character card into bounded customSeedText (<=240 chars),
 * up to 4 habit traits, and optional banter/pushback level markers.
 * Strips fenced code blocks, HTML comments, Bidi controls, prompt-injection lines, and DLP secrets.
 */
export function parseSoulMarkdown(markdown: string, privacy: PrivacyGuard): ParsedSoulCard {
  const capped = String(markdown ?? '').slice(0, 32 * 1024)
  const stripped = capped
    .replace(/```[\s\S]*?```/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '\n')

  let banterLevel: SoulBanterLevel | undefined
  let pushbackLevel: SoulPushbackLevel | undefined
  const traits: string[] = []
  const seenTraits = new Set<string>()
  const proseParts: string[] = []

  for (const rawLine of stripped.split(/\r?\n/)) {
    const clean = sanitizeControlAndBidi(privacy.sanitize(rawLine, 'redact').text).trim()
    if (!clean) continue
    if (PROMPT_INJECTION_LINE_RE.test(clean)) continue

    // Detect exported level markers
    const banterMatch = clean.match(/(?:banter|接梗与幽默感)\s*[:：]\s*(restrained|natural|lively|克制少梗|自然适度|活跃爱接梗)/i)
    if (banterMatch) {
      const val = banterMatch[1]!.toLowerCase()
      if (val === 'restrained' || val === '克制少梗') banterLevel = 'restrained'
      else if (val === 'lively' || val === '活跃爱接梗') banterLevel = 'lively'
      else banterLevel = 'natural'
      continue
    }
    const pushbackMatch = clean.match(/(?:pushback|挑刺与直言度)\s*[:：]\s*(gentle|candid|sharp|温和提醒|有话直说|犀利挑刺)/i)
    if (pushbackMatch) {
      const val = pushbackMatch[1]!.toLowerCase()
      if (val === 'gentle' || val === '温和提醒') pushbackLevel = 'gentle'
      else if (val === 'sharp' || val === '犀利挑刺') pushbackLevel = 'sharp'
      else pushbackLevel = 'candid'
      continue
    }

    if (/^#{1,6}\s*/.test(clean)) continue
    if (/^[-*_]{3,}$/.test(clean)) continue

    const listMatch = clean.match(/^(?:[-*+]\s+|\d+[.)]\s+)(.+)$/)
    if (listMatch) {
      const item = listMatch[1]!.replace(/^\*\*([^*]+)\*\*\s*[:：]?\s*/, '$1：').trim().slice(0, 120)
      if (item.length >= 2 && !seenTraits.has(item) && traits.length < 4) {
        seenTraits.add(item)
        traits.push(item)
      }
      continue
    }

    proseParts.push(clean.replace(/^>\s*/, ''))
  }

  let customSeedText = proseParts.join(' ').trim().slice(0, 240)
  if (!customSeedText && traits.length > 0) {
    customSeedText = traits[0]!.slice(0, 240)
  }

  return {
    customSeedText,
    traits,
    banterLevel,
    pushbackLevel,
  }
}

/**
 * Export a privacy-safe, shareable SOUL.md character card.
 * NEVER includes `userPortrait` or any personal/project memories, and runs full egress DLP redaction.
 */
export function formatSoulMarkdown(
  profile: SoulProfile,
  lang: UiLanguage,
  privacy: PrivacyGuard,
): string {
  const seed = SOUL_SEED_MAP.get(profile.seedType) ?? SOUL_SEEDS[0]!
  const banter = profile.banterLevel ?? 'natural'
  const pushback = profile.pushbackLevel ?? 'candid'
  const safe = (t: string) => sanitizeControlAndBidi(privacy.sanitizeForEgress(t).text)

  const lines: string[] = []
  if (lang === 'en') {
    const banterLabel = banter === 'restrained' ? 'restrained' : banter === 'lively' ? 'lively' : 'natural'
    const pushbackLabel = pushback === 'gentle' ? 'gentle' : pushback === 'sharp' ? 'sharp' : 'candid'
    lines.push('# SOUL.md')
    lines.push('')
    lines.push('## Core Tone')
    lines.push(
      profile.seedType === 'custom' && profile.customSeedText.trim()
        ? safe(profile.customSeedText)
        : `${seed.nameEn}: ${seed.descEn}`,
    )
    lines.push('')
    lines.push('## Style Dial')
    lines.push(`- banter: ${banterLabel}`)
    lines.push(`- pushback: ${pushbackLabel}`)
    if (profile.traits.length > 0) {
      lines.push('')
      lines.push('## Habits')
      for (const t of profile.traits.slice(0, MAX_SOUL_TRAITS)) {
        lines.push(`- ${safe(t.text)}`)
      }
    }
  } else {
    const banterLabel = banter === 'restrained' ? '克制少梗' : banter === 'lively' ? '活跃爱接梗' : '自然适度'
    const pushbackLabel = pushback === 'gentle' ? '温和提醒' : pushback === 'sharp' ? '犀利挑刺' : '有话直说'
    lines.push('# SOUL.md')
    lines.push('')
    lines.push('## 性格底色')
    lines.push(
      profile.seedType === 'custom' && profile.customSeedText.trim()
        ? safe(profile.customSeedText)
        : `${seed.nameZh}：${seed.descZh}`,
    )
    lines.push('')
    lines.push('## 相处分寸')
    lines.push(`- 接梗与幽默感：${banterLabel}`)
    lines.push(`- 挑刺与直言度：${pushbackLabel}`)
    if (profile.traits.length > 0) {
      lines.push('')
      lines.push('## 相处习惯')
      for (const t of profile.traits.slice(0, MAX_SOUL_TRAITS)) {
        lines.push(`- ${safe(t.text)}`)
      }
    }
  }

  return `${privacy.sanitizeForEgress(lines.join('\n')).text}\n`
}
