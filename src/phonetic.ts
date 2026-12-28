import { extractCjkContentTerms } from './tokenizer.js'

const PINYIN_COLLATOR = new Intl.Collator('zh-CN-u-co-pinyin', { sensitivity: 'base' })

/**
 * Standard Mandarin tone-stripped Pinyin syllable boundary anchors (GB2312 / ICU zh-CN-u-co-pinyin).
 * Each entry is [syllable, representativeFirstChar]. Sorted once at module load via PINYIN_COLLATOR
 * so binary search is strictly monotonic across Node 22 ICU builds on Windows, macOS, and Linux.
 */
const RAW_SYLLABLE_ANCHORS: ReadonlyArray<readonly [string, string]> = [
  ['a', '阿'], ['ai', '哎'], ['an', '安'], ['ang', '肮'], ['ao', '凹'],
  ['ba', '八'], ['bai', '白'], ['ban', '班'], ['bang', '邦'], ['bao', '包'], ['bei', '悲'], ['ben', '奔'], ['beng', '崩'], ['bi', '逼'], ['bian', '边'], ['biao', '标'], ['bie', '憋'], ['bin', '宾'], ['bing', '冰'], ['bo', '波'], ['bu', '不'],
  ['ca', '擦'], ['cai', '猜'], ['can', '参'], ['cang', '仓'], ['cao', '操'], ['ce', '测'], ['cen', '岑'], ['ceng', '层'], ['cha', '叉'], ['chai', '拆'], ['chan', '搀'], ['chang', '昌'], ['chao', '超'], ['che', '车'], ['chen', '尘'], ['cheng', '称'], ['chi', '吃'], ['chong', '充'], ['chou', '抽'], ['chu', '初'], ['chuai', '揣'], ['chuan', '川'], ['chuang', '窗'], ['chui', '吹'], ['chun', '春'], ['chuo', '戳'], ['ci', '疵'], ['cong', '匆'], ['cou', '凑'], ['cu', '粗'], ['cuan', '蹿'], ['cui', '催'], ['cun', '村'], ['cuo', '搓'],
  ['da', '搭'], ['dai', '呆'], ['dan', '单'], ['dang', '当'], ['dao', '刀'], ['de', '得'], ['deng', '登'], ['di', '低'], ['dian', '颠'], ['diao', '雕'], ['die', '爹'], ['ding', '丁'], ['diu', '丢'], ['dong', '东'], ['dou', '兜'], ['du', '都'], ['duan', '端'], ['dui', '堆'], ['dun', '吨'], ['duo', '多'],
  ['e', '婀'], ['en', '恩'], ['er', '儿'],
  ['fa', '发'], ['fan', '番'], ['fang', '方'], ['fei', '飞'], ['fen', '分'], ['feng', '风'], ['fo', '佛'], ['fou', '否'], ['fu', '夫'],
  ['ga', '嘎'], ['gai', '该'], ['gan', '干'], ['gang', '刚'], ['gao', '高'], ['ge', '哥'], ['gei', '给'], ['gen', '根'], ['geng', '耕'], ['gong', '工'], ['gou', '勾'], ['gu', '姑'], ['gua', '瓜'], ['guai', '乖'], ['guan', '关'], ['guang', '光'], ['gui', '归'], ['gun', '滚'], ['guo', '锅'],
  ['ha', '哈'], ['hai', '孩'], ['han', '憨'], ['hang', '夯'], ['hao', '蒿'], ['he', '喝'], ['hei', '黑'], ['hen', '痕'], ['heng', '哼'], ['hong', '轰'], ['hou', '侯'], ['hu', '呼'], ['hua', '花'], ['huai', '怀'], ['huan', '欢'], ['huang', '荒'], ['hui', '灰'], ['hun', '昏'], ['huo', '豁'],
  ['ji', '基'], ['jia', '家'], ['jian', '坚'], ['jiang', '江'], ['jiao', '交'], ['jie', '阶'], ['jin', '巾'], ['jing', '京'], ['jiong', '炯'], ['jiu', '纠'], ['ju', '居'], ['juan', '捐'], ['jue', '撅'], ['jun', '军'],
  ['ka', '咖'], ['kai', '开'], ['kan', '刊'], ['kang', '康'], ['kao', '考'], ['ke', '科'], ['ken', '肯'], ['keng', '坑'], ['kong', '空'], ['kou', '抠'], ['ku', '枯'], ['kua', '夸'], ['kuai', '块'], ['kuan', '宽'], ['kuang', '筐'], ['kui', '亏'], ['kun', '昆'], ['kuo', '扩'],
  ['la', '拉'], ['lai', '来'], ['lan', '兰'], ['lang', '郎'], ['lao', '捞'], ['le', '乐'], ['lei', '雷'], ['leng', '棱'], ['li', '丽'], ['lia', '俩'], ['lian', '连'], ['liang', '良'], ['liao', '辽'], ['lie', '列'], ['lin', '林'], ['ling', '玲'], ['liu', '溜'], ['long', '龙'], ['lou', '楼'], ['lu', '炉'], ['lv', '驴'], ['luan', '乱'], ['lue', '略'], ['lun', '轮'], ['luo', '罗'],
  ['ma', '妈'], ['mai', '埋'], ['man', '蛮'], ['mang', '忙'], ['mao', '猫'], ['me', '么'], ['mei', '眉'], ['men', '门'], ['meng', '蒙'], ['mi', '咪'], ['mian', '眠'], ['miao', '苗'], ['mie', '灭'], ['min', '民'], ['ming', '名'], ['miu', '谬'], ['mo', '摸'], ['mou', '谋'], ['mu', '模'],
  ['na', '拿'], ['nai', '乃'], ['nan', '南'], ['nang', '囊'], ['nao', '挠'], ['ne', '呢'], ['nei', '内'], ['nen', '嫩'], ['neng', '能'], ['ni', '妮'], ['nian', '年'], ['niang', '娘'], ['niao', '鸟'], ['nie', '捏'], ['nin', '您'], ['ning', '宁'], ['niu', '牛'], ['nong', '农'], ['nu', '奴'], ['nv', '女'], ['nuan', '暖'], ['nue', '虐'], ['nuo', '挪'],
  ['o', '哦'], ['ou', '欧'],
  ['pa', '趴'], ['pai', '拍'], ['pan', '攀'], ['pang', '庞'], ['pao', '抛'], ['pei', '胚'], ['pen', '喷'], ['peng', '烹'], ['pi', '批'], ['pian', '偏'], ['piao', '飘'], ['pie', '撇'], ['pin', '拼'], ['ping', '平'], ['po', '坡'], ['pou', '剖'], ['pu', '扑'],
  ['qi', '七'], ['qia', '掐'], ['qian', '千'], ['qiang', '枪'], ['qiao', '敲'], ['qie', '切'], ['qin', '亲'], ['qing', '青'], ['qiong', '穷'], ['qiu', '丘'], ['qu', '区'], ['quan', '圈'], ['que', '缺'], ['qun', '群'],
  ['ran', '然'], ['rang', '壤'], ['rao', '饶'], ['re', '热'], ['ren', '人'], ['reng', '扔'], ['ri', '日'], ['rong', '容'], ['rou', '柔'], ['ru', '如'], ['ruan', '软'], ['rui', '锐'], ['run', '闰'], ['ruo', '若'],
  ['sa', '撒'], ['sai', '塞'], ['san', '三'], ['sang', '桑'], ['sao', '骚'], ['se', '色'], ['sen', '森'], ['seng', '僧'], ['sha', '沙'], ['shai', '筛'], ['shan', '山'], ['shang', '商'], ['shao', '烧'], ['she', '奢'], ['shen', '申'], ['sheng', '升'], ['shi', '诗'], ['shou', '收'], ['shu', '书'], ['shua', '刷'], ['shuai', '摔'], ['shuan', '栓'], ['shuang', '双'], ['shui', '水'], ['shun', '顺'], ['shuo', '说'], ['si', '丝'], ['song', '松'], ['sou', '搜'], ['su', '苏'], ['suan', '酸'], ['sui', '虽'], ['sun', '孙'], ['suo', '缩'],
  ['ta', '他'], ['tai', '胎'], ['tan', '坍'], ['tang', '汤'], ['tao', '涛'], ['te', '特'], ['teng', '腾'], ['ti', '梯'], ['tian', '天'], ['tiao', '挑'], ['tie', '贴'], ['ting', '厅'], ['tong', '通'], ['tou', '偷'], ['tu', '突'], ['tuan', '团'], ['tui', '推'], ['tun', '吞'], ['tuo', '拖'],
  ['wa', '挖'], ['wai', '歪'], ['wan', '弯'], ['wang', '汪'], ['wei', '威'], ['wen', '温'], ['weng', '翁'], ['wo', '窝'], ['wu', '乌'],
  ['xi', '西'], ['xia', '瞎'], ['xian', '仙'], ['xiang', '乡'], ['xiao', '消'], ['xie', '些'], ['xin', '心'], ['xing', '星'], ['xiong', '兄'], ['xiu', '休'], ['xu', '虚'], ['xuan', '宣'], ['xue', '靴'], ['xun', '勋'],
  ['ya', '丫'], ['yan', '烟'], ['yang', '央'], ['yao', '妖'], ['ye', '耶'], ['yi', '一'], ['yin', '因'], ['ying', '应'], ['yo', '哟'], ['yong', '拥'], ['you', '优'], ['yu', '迂'], ['yuan', '渊'], ['yue', '约'], ['yun', '晕'],
  ['za', '匝'], ['zai', '灾'], ['zan', '咱'], ['zang', '脏'], ['zao', '遭'], ['ze', '则'], ['zei', '贼'], ['zen', '怎'], ['zeng', '增'], ['zha', '渣'], ['zhai', '摘'], ['zhan', '沾'], ['zhang', '张'], ['zhao', '招'], ['zhe', '遮'], ['zhen', '针'], ['zheng', '争'], ['zhi', '之'], ['zhong', '中'], ['zhou', '州'], ['zhu', '珠'], ['zhua', '抓'], ['zhuai', '拽'], ['zhuan', '专'], ['zhuang', '装'], ['zhui', '追'], ['zhun', '准'], ['zhuo', '桌'], ['zi', '资'], ['zong', '宗'], ['zou', '走'], ['zu', '租'], ['zuan', '钻'], ['zui', '嘴'], ['zun', '尊'], ['zuo', '作'],
]

/** High-frequency polyphonic or boundary Hanzi overrides for consistent phonetic matching. */
const CHAR_PINYIN_OVERRIDES: Readonly<Record<string, string>> = {
  阿: 'a',
  海: 'hai',
  岸: 'an',
  邮: 'you',
  游: 'you',
  局: 'ju',
  放: 'fang',
  映: 'ying',
  应: 'ying',
  会: 'hui',
  鉴: 'jian',
  剑: 'jian',
  权: 'quan',
  幂: 'mi',
  密: 'mi',
  等: 'deng',
  校: 'xiao',
  验: 'yan',
  数: 'shu',
  据: 'ju',
  库: 'ku',
  锁: 'suo',
  所: 'suo',
  重: 'chong',
  行: 'xing',
  长: 'chang',
  乐: 'le',
  调: 'diao',
  传: 'chuan',
  和: 'he',
  还: 'hai',
  得: 'de',
  地: 'di',
  着: 'zhe',
  了: 'le',
  的: 'de',
  都: 'dou',
  为: 'wei',
  与: 'yu',
  中: 'zhong',
  只: 'zhi',
  正: 'zheng',
  作: 'zuo',
  转: 'zhuan',
  朝: 'chao',
  藏: 'cang',
  差: 'cha',
  参: 'can',
  处: 'chu',
  度: 'du',
  发: 'fa',
  干: 'gan',
  供: 'gong',
  划: 'hua',
  间: 'jian',
  将: 'jiang',
  降: 'jiang',
  教: 'jiao',
  结: 'jie',
  禁: 'jin',
  觉: 'jue',
  空: 'kong',
  量: 'liang',
  落: 'luo',
  没: 'mei',
  难: 'nan',
  强: 'qiang',
  切: 'qie',
  曲: 'qu',
  任: 'ren',
  散: 'san',
  少: 'shao',
  舍: 'she',
  省: 'sheng',
  盛: 'sheng',
  似: 'si',
  率: 'lv',
  弹: 'tan',
  提: 'ti',
  相: 'xiang',
  兴: 'xing',
  载: 'zai',
  占: 'zhan',
  折: 'zhe',
  种: 'zhong',
  系: 'xi',
  宿: 'su',
  解: 'jie',
  绿: 'lv',
  略: 'lue',
  女: 'nv',
  虐: 'nue',
}

// Build strictly monotonic sorted anchor list under the active ICU zh-CN-u-co-pinyin collator
const SORTED_ANCHORS: ReadonlyArray<readonly [string, string]> = (() => {
  const dedup = new Map<string, string>()
  for (const [syl, ch] of RAW_SYLLABLE_ANCHORS) {
    if (!dedup.has(ch)) dedup.set(ch, syl)
  }
  return [...dedup.entries()]
    .map(([ch, syl]) => [syl, ch] as const)
    .sort((a, b) => PINYIN_COLLATOR.compare(a[1], b[1]))
})()

const CJK_CHAR_RE = /^[\u3400-\u9FFF\uF900-\uFAFF]$/
const CHAR_SYLLABLE_CACHE = new Map<string, string>()
const MAX_CHAR_CACHE = 4096

/** Map a single CJK character to its tone-stripped Mandarin Pinyin syllable in O(log N) with O(1) cache. */
export function charToPinyinSyllable(ch: string): string {
  if (!ch || !CJK_CHAR_RE.test(ch)) return ''
  const override = CHAR_PINYIN_OVERRIDES[ch]
  if (override) return override
  const cached = CHAR_SYLLABLE_CACHE.get(ch)
  if (cached !== undefined) return cached

  let lo = 0
  let hi = SORTED_ANCHORS.length - 1
  let best = 0
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const cmp = PINYIN_COLLATOR.compare(SORTED_ANCHORS[mid]![1], ch)
    if (cmp <= 0) {
      best = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  const syl = SORTED_ANCHORS[best]?.[0] ?? ''
  if (CHAR_SYLLABLE_CACHE.size >= MAX_CHAR_CACHE) {
    const evictCount = Math.max(1, Math.floor(MAX_CHAR_CACHE * 0.2))
    let removed = 0
    for (const k of CHAR_SYLLABLE_CACHE.keys()) {
      CHAR_SYLLABLE_CACHE.delete(k)
      removed += 1
      if (removed >= evictCount) break
    }
  }
  CHAR_SYLLABLE_CACHE.set(ch, syl)
  return syl
}

/** Convert a continuous CJK run into an array of tone-stripped Mandarin Pinyin syllables. */
export function toPinyinSyllables(cjkRun: string): string[] {
  const out: string[] = []
  for (const ch of Array.from(cjkRun)) {
    const syl = charToPinyinSyllable(ch)
    if (syl) out.push(syl)
  }
  return out
}

export interface PhoneticPhraseProfile {
  /** 2-syllable bigrams extracted from >=2-char content segments (never 1-syllable). */
  readonly bigrams: readonly string[]
  /** 3~4-syllable full phrases extracted from >=3-char content segments. */
  readonly phrases: readonly string[]
  /** Union of bigrams + phrases for quick inspection. */
  readonly all: readonly string[]
  /** Max content term length in characters (used to decide 2-char vs >=3-char evidence threshold). */
  readonly maxTermLen: number
}

/**
 * Extract multi-syllable phonetic phrases from high-information CJK content terms.
 * Strictly excludes single-character syllables to prevent noisy false-positive homophone recall.
 */
export function extractPhoneticProfile(text: string): PhoneticPhraseProfile {
  const contentTerms = extractCjkContentTerms(text)
  const bigrams: string[] = []
  const phrases: string[] = []
  const seenBg = new Set<string>()
  const seenPh = new Set<string>()
  let maxTermLen = 0

  for (const term of contentTerms) {
    const syls = toPinyinSyllables(term)
    if (syls.length < 2) continue
    if (syls.length > maxTermLen) maxTermLen = syls.length

    for (let i = 0; i < syls.length - 1; i += 1) {
      const bg = `${syls[i]!}-${syls[i + 1]!}`
      if (!seenBg.has(bg)) {
        seenBg.add(bg)
        bigrams.push(bg)
      }
    }

    if (syls.length === 3 || syls.length === 4) {
      const full = syls.join('-')
      if (!seenPh.has(full)) {
        seenPh.add(full)
        phrases.push(full)
      }
    } else if (syls.length > 4) {
      for (let i = 0; i <= syls.length - 3; i += 1) {
        const tri = `${syls[i]!}-${syls[i + 1]!}-${syls[i + 2]!}`
        if (!seenPh.has(tri)) {
          seenPh.add(tri)
          phrases.push(tri)
        }
      }
      for (let i = 0; i <= syls.length - 4; i += 1) {
        const quad = `${syls[i]!}-${syls[i + 1]!}-${syls[i + 2]!}-${syls[i + 3]!}`
        if (!seenPh.has(quad)) {
          seenPh.add(quad)
          phrases.push(quad)
        }
      }
    }
  }

  return {
    bigrams,
    phrases,
    all: [...bigrams, ...phrases],
    maxTermLen,
  }
}

/** Extract multi-syllable phonetic phrases (2-syllable bigrams + 3~4-syllable chains) from CJK content terms. */
export function extractPhoneticPhrases(text: string): string[] {
  return extractPhoneticProfile(text).all.slice()
}
