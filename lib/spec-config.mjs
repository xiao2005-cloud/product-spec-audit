/**
 * 项目配置层：把「某个项目自己的文件名与术语」从脚本里拿出来。
 *
 * 四个脚本（audit / fact-guard / consistency-scan / brief）原先各自硬编码了一套
 * 文档名与核名、机制名。换一个项目装上本包，这套名字往往对不上，脚本要么误报、
 * 要么整条规则静默失效。现在它们统一从这里读配置，查找顺序：
 *
 *   1. 命令行 --config <path>（给了就必须存在，写错直接报错，不静默回退）
 *   2. 被检查文档所在目录的 _spec-config.json
 *   3. 该目录下 product-spec/_spec-config.json
 *   4. 都没有 → DEFAULTS
 *
 * DEFAULTS 的原则：只保留跨项目通用的判定（空值、SIL/ASIL 等级、通用安全机制、
 * 通用来源标记）。凡「只有本项目才成立」的词表一律留空（attribution.values、
 * retirement.pairs、retirement.terms、citations.aliases），由项目自己的
 * _spec-config.json 填；词表为空时对应规则自动跳过并在输出里写明，不靠猜。
 *
 * 配置是扁平 JSON，键全部可选，缺省即默认值；未知键会报错（防拼错）。
 * 以 _ 开头的键与 $schema 视为注释，忽略。示例见包根 spec-config.example.json。
 *
 * 这是本包内部的共享模块，不对外承诺 API 稳定性。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { DEFAULT_LANG, makeT, normalizeLang } from './i18n.mjs'

/**
 * 配置层自己的错误消息语言。
 *
 * 配置写错时的消息是给「正在改 JSON 的人」看的，所以它要跟那人用的语言一致。
 * 但语言本身可能就写在配置文件里（`locale.lang`），而这份文件此刻正读不出来——
 * 所以由脚本决定：解析出语言后调 `setConfigLang()`，读到配置后再调一次覆盖。
 * 没调的场合一律中文（本包默认语言）。
 */
let T = makeT(DEFAULT_LANG)

/** 设置配置层错误消息的语言（`zh` / `en`，其它值忽略）。 */
export function setConfigLang(lang) {
  T = makeT(normalizeLang(lang) ?? DEFAULT_LANG)
}

// 环境变量在这里就能看到，先按它定语言；脚本解析出 `--lang` 后会再调一次覆盖。
setConfigLang(process.env?.SPEC_LANG)

export const CONFIG_FILENAME = '_spec-config.json'

/**
 * 递归扫描时默认跳过的目录名。备份与快照目录里是旧副本：
 * 扫进去会让每条规则把同一个问题报两遍，而且报的常常是已经改过的地方。
 */
export const SKIP_DIRS = new Set([
  '_bak',
  '_backup',
  '_backups',
  '_archive',
  '_snapshot',
  '_snapshots',
  '_preview',
  '_render',
  '_smoke',
  '_pp-staging',
  'node_modules',
  '.git',
  '.obsidian',
])

/** 目录名是否该跳过（点开头的隐藏目录一律跳过） */
export const isSkippedDir = (name) => SKIP_DIRS.has(name) || name.startsWith('.')

/**
 * exit code 口径。error 是默认：只让 error 决定的退出码，warn 需要人判断，
 * 不该在 CI 里拦人。`never` 用于「先观察一段时间，别拦」的接入阶段。
 */
export const FAIL_LEVELS = ['error', 'warn', 'never']

/**
 * 按口径算退出码。counts 形如 { error: 2, warn: 7, info: 9 }。
 * 返回 1 表示「该拦」，0 表示「不拦」。
 */
export function exitCodeFor(counts, failOn = 'error') {
  const level = FAIL_LEVELS.includes(failOn) ? failOn : 'error'
  if (level === 'never') return 0
  if (level === 'error') return (counts.error ?? 0) > 0 ? 1 : 0
  return (counts.error ?? 0) + (counts.warn ?? 0) > 0 ? 1 : 0
}

/**
 * 读 frontmatter 的 `type:`，给不解析 frontmatter 的脚本用（读不到返回 null）。
 * `audit.mjs` 自己解析 frontmatter；`consistency-scan.mjs` 这类只扫文本的脚本
 * 需要它来判断「这份文档是不是模块规格」（audit.docScopes.moduleSpec.types）。
 */
export function docTypeOf(filePath) {
  try {
    const body = readFileSync(filePath, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/)
    if (!body) return null
    const line = body[1].match(/^type:\s*(.+?)\s*$/m)
    return line ? line[1].replace(/^["']|["']$/g, '') : null
  } catch {
    return null
  }
}

export const DEFAULTS = {
  docs: {
    ledger: '00_决策台账.md',
    glossary: '05_术语与缩语表.md',
    changelog: '90_变更史.md',
    explore: '10_探索纪要.md',
    spec: '20_规格定义.md',
    review: '30_评审与前瞻.md',
    facts: '_facts.json',
  },
  // 输出语言：zh / en。脚本里 --lang 与环境变量 SPEC_LANG 都比它优先。
  // 放在配置里是为了「同一个目录换机器换人」时不用记环境变量。
  locale: {
    lang: 'zh',
  },
  // 归属列允许的取值。留空 = 只查空值，不查取值集合。
  attribution: {
    values: [],
  },
  retirement: {
    // 停用动词：通用，中文里就这么几个
    verbs: ['不再', '改作', '删除', '废弃', '取消', '撤销', '停用'],
    // 「实体 × 机制」对：只有项目自己知道自己的核叫什么，留空
    pairs: [],
    // 已被裁掉、再被提到就说明跟踪对象不存在的配置名词，留空
    terms: [],
  },
  safety: {
    // 安全等级声明（正则源码）
    levels: '\\b(SIL\\s*[1-4]|ASIL\\s*[A-D]|PL\\s*[a-e])\\b',
    // 「靠什么机制达到这个等级」的机制词表（字面量，脚本负责转义）。
    // 这里只放机制「类别」的通用名（冗余 / 互验 / 通道 / 继电器 / 看门狗 /
    // 锁步这类），不放任何厂商、料号或项目内部的叫法——那些由项目在
    // _spec-config.json 的 safety.carriers 里补（这是并集：补进去不会顶掉这里）。
    carriers: [
      '锁步',
      '1oo1D',
      '1oo2D',
      '2oo3D',
      '双芯表决',
      '双核互验',
      '交叉比较',
      '安全继电器',
      '外部继电器',
      '看门狗',
      '独立通道',
      '冗余采样',
    ],
  },
  anchors: {
    // 来源行的外部锚点关键词（字面量）
    keywords: [
      '定稿',
      '讨论稿',
      'datasheet',
      '数据手册',
      '标准',
      'IEC',
      'ISO',
      '61508',
      '62443',
      '13849',
      '26262',
      '21434',
      '实测',
      '客户',
      '访谈',
      '询价',
      '拆解',
      '标杆',
      '报告',
      '认证',
      '第三方',
      // 厂商名/料号/白皮书这类锚点因行业而异，默认表不收；需要时在
      // _spec-config.json 的 anchors.keywords 里追加（追加不会顶掉这里的通用词，
      // 而默认表只减不增——增会让已经配好的项目在 CFG-03 上突然报「不是超集」）。
      '📐',
      '✅',
      '🔵',
      '🚫',
    ],
    // 需要按正则匹配的锚点（编号规则等）
    patterns: ['V-\\d{2}'],
    // 「只指向本文件/本项目内部轮次」的标记
    internal: ['Round', '轮次', '用户决策', '本表', '决策', '同上'],
  },
  citations: {
    // 「这段引用说的是源文档，不在本文件校验」的提示词
    markers: ['源文档', '源文件', '原文档', '讨论稿', '统一版'],
    // 项目内部对文档的简称（如 EI / DP / PRD），填了才参与判定
    aliases: [],
  },
  counts: {
    // 计数句的量词：只有「数字 + 这些量词」才被当成计数断言
    units: ['条', '项', '个', '处', '张', '份', '行', '列', '页', '台', '路', '版'],
    // 同一行出现这些词，说明作者已经在解释差额，不再报（宁可漏报，不要误报）
    suppress: [
      '实际',
      '不含',
      '除外',
      '另计',
      '另加',
      '其中',
      '约',
      '估计',
      '上限',
      '不少于',
      '至少',
      '最多',
      '未计入',
      '已收',
      '合并',
      '拆分',
    ],
    // 编号前缀清单，留空 = 按文档里出现的编号自动识别
    ids: [],
  },
  glossary: {
    // 术语表里哪一列是「不要写」列（列名包含其中之一即算）
    forbidColumns: ['不要写', '禁用', '不写', '别写'],
    // 命中行里出现这些词，说明它在讨论「不要这么写」，不算违规
    allowHints: ['不要写', '禁用', '不写', '别写', '避免', '不要用', '统一叫', '规范用词', '改写为'],
    // 只审长度不小于这个值的禁用词：两个字的通用词（通道/接口/链路）误报太高
    minLength: 3,
  },
  facts: {
    // 「实现契约档」：文件名以这些前缀开头的文档里，地址只许引用、不许写字面量。
    // 留空 = 不跑 FX-05（什么算契约档只有项目自己知道）
    implDocs: [],
    // 地址的单一来源叫什么（只用于报错文案，可省）
    addressSource: '',
    // 上一代口径的文档（文件名，精确匹配）：里面的尺寸/基址是「旧的」而不是「错的」，
    // 事实对账命中降级为提醒。规格换代时把旧档登记在这里，别把旧数字当选错去改
    historyDocs: [],
  },
  /**
   * 正本表（truth-table-check 的 TT-*）。`tables` 为空 = 本项目不查。
   * 一个数会被两处以上引用时，只放在一张表里写一次，其余章节只引用；
   * 这里登记「哪张表、哪些属性、怎么复算」，规则按「应该是什么」写，不按「现在是什么」写。
   *   { "tables": [{ "doc": "平台规格.md", "section": "容量正本表",
   *      "attrs": { "配置容量": { "rule": "pow2" },
   *                 "链接用量": { "rule": "eq", "to": "配置容量" } } }] }
   * 为什么是对象而不是数组：本配置的每个段都必须是对象（mergeSection 逐键覆盖），
   * 数组会被判成「配置项 truthTables 应该是对象」。
   */
  truthTables: { tables: [] },
  extracts: {
    // 原文抽件（PDF/图片转文本）放在哪个目录：相对规格目录或绝对路径。
    // 留空 = 不跑 FX-06（没有抽件就没法核引文，不猜）
    dir: '',
    // 抽件索引文件名（相对 extracts.dir）：
    //   { "documents": [{ "match": "IEC 61800-5-2", "file": "iec61800_5_2.txt" }] }
    // match 是「在小节标题里出现即认作该来源」的字符串。索引缺失时退回：目录下每个 .txt 的文件名即 match。
    index: '_extract_index.json',
    // 引文按 … / ... 切开后，短于这个长度的片段不参与比对（省略号两侧常只剩几个词）
    minFragment: 20,
    // OCR 抽件的容错上限（0–0.5，0 = 只认逐字/忽略空白与标点）。
    // 扫描件 OCR 出来的文本天然有噪声（IEC→1EC、词间丢空格、连字符断行），
    // 逐字比对会把「抽件有噪声」报成「引文被改写」。给了容错，这类命中报「近似」而不是「未命中」，
    // 由人看相似度决定要不要认。
    tolerance: 0,
  },
  openQuestions: {
    // 开放问题章节的条数下限：只在 authoritative 点名的文档里生效，默认 0 = 不设下限。
    // 「至少三条」这类阈值说不出误报来源，只会逼人把一条指针拆成三行填充内容；
    // 真源文档不空着就够了，数量多少由问题本身决定。
    minItems: 0,
    // 哪几份文档是开放问题的真源（文件名）。只有它们需要自己写出条目，
    // 其它文档写一行指针指过来即可——重复维护迟早漂移。
    authoritative: [],
  },
  /**
   * 置信度图例（audit 的 CF-*）。
   * 标记本身（✅/🔵/📐/🚫）是跨语言通用的，不需要配；只有「图例写在哪」的措辞要配：
   * 中文文档写「置信度」「图例」，英文文档写 Confidence / Legend。
   */
  confidence: {
    // 标题里含这些词之一，就算图例标题（按数组顺序优先匹配）。
    // 默认同时给中英两套，跨语言项目不用改；都不命中时才退回「正文里像图例的那一行」。
    headingWords: ['置信度', 'confidence', '图例', 'legend'],
    // 图例区里必须出现的档位（默认只要两档：定稿与推演）。
    // 只要求两档是因为只用两档的项目不该被逼着补齐四档，不是为了宽松。
    requiredMarks: ['✅', '📐'],
    // 图例标题往下看多少行算「图例区」。
    legendWindow: 8,
    // 档位登记表（标记 → 含义）。默认四档。项目需要第五档时（例：🟡＝已实现但证据未闭环）
    // 在这里加一行，CF-01 图例校验、CF-02 计数、CF-04「未使用」、CF-05「未登记标记」都按这张表走。
    // 不要在文档里另立标记：同一个记号出现在多份文档里却是各自的意思，比没有标记更糟。
    marks: {
      '✅': '已定／有外部证据可查',
      '🔵': '方向已定、待外部输入',
      '📐': '推演（非需求，待实测或待核）',
      '🚫': '未取得（缺输入，当前不可承诺）',
    },
  },
  /**
   * 追溯矩阵机检（trace-check）：矩阵文档与它引用的几个真源。
   * 全部留空 = 不跑；填了才对账。文档名、编号前缀、六值词表都只有项目自己知道，
   * 所以 DEFAULTS 里一个也不预设（宁可整条规则不跑，也不要拿别人的词表去误报）。
   */
  trace: {
    // 真源：需求（唯一权威）、证据、测试用例库、危害日志，以及矩阵本身
    requirements: '',
    evidence: '',
    tests: '',
    hazards: '',
    matrix: '',
    // 用例清单所在的脚本（相对规格目录），脚本里形如 CASES = [ "a", "b" ]。
    // 留空 = 不查「测试列引用的 case 是否真存在」
    cases: '',
    // 从用例脚本里抓清单的正则源码（第 1 个捕获组是列表体）
    casesPattern: 'CASES\\s*=\\s*\\[(.*?)\\]',
    // 编号前缀：FS-01-02 这种两段式需求号、EV-3 证据号、STL-7 用例号、HZ-01 危害号、SR-01 安全需求号
    requirementPrefix: 'FS',
    evidencePrefix: 'EV',
    testPrefix: 'STL',
    hazardPrefix: 'HZ',
    safetyRequirementPrefix: 'SR',
    // case 名形态（矩阵测试列里出现、又不是工具名的，按这个认）
    caseName: '^[a-z][a-z0-9_]{1,30}$',
    // 测试列里允许出现的「不是 case 的脚本名」
    toolAllow: [],
    // 文档口径写明的需求条数；0 = 不查
    expectedRequirements: 0,
    // 落地形态六值：每行恰一个，不许「RTL/固件」这种复合写法
    landingValues: [],
    // §四 闭环里每条需求的六类归属
    closureValues: [],
    // 缺口表编号：缺一个就报
    gapIds: [],
    // 章节标题前缀，脚本靠它切段
    sectionMatrix: '## 二、',
    sectionReverse: '## 三、',
    sectionClosure: '## 四、',
    sectionGaps: '## 五、',
    // 主矩阵里的统计句以这几个字开头
    statsPrefix: '**统计',
    // 反向矩阵「附一」分类行的行首标记
    reverseCategoryMarks: ['①', '②', '③'],
    // §四 里「FS → 危害」反读子表与「断点处置」子表的标题
    closureReverseHeader: '### 4.2',
    closureGapHeader: '### 4.3',
    // 断点处置表里表示「该断点已消除」的状态词
    settledMark: '已补',
  },
  /**
   * 事件流留痕（PSIRT / 漏洞响应）机检：记录库目录与每案的必备件。
   * 留空 dir = 不跑。时限、占位符、对外闸门词表都可配。
   */
  psirt: {
    dir: '',
    // 索引层文档（记录库外那份「正式留痕」台账）；留空 = 只查目录不查索引
    index: '',
    caseName: '^PSIRT-\\d{4}-\\d{3}$',
    // 每案必备的文件名前缀（01_ 02_ …），缺一个就报
    requiredPrefixes: [],
    // 基线快照文件名形态
    baselinePattern: '^baseline_v\\d+\\.md$',
    // 三段时限（小时）：受理、对外通知、最终报告
    acknowledgeHours: 24,
    notifyHours: 72,
    reportHours: 336,
    // 对外件「已发出」的标记词：标了就要求时间、收件范围、审批人都不空
    outboundMarkers: ['已发送'],
    // 出现即「不得发出」的占位符
    placeholders: ['⟦', 'TODO', 'TBD'],
    // 72 小时通知件必须写出的小节标题片段
    notifySections: [],
    // 对外件里不该出现的内部用语
    bannedWords: [],
  },
  /**
   * 已知豁免（扫描器的 allowlist）。
   * 有些告警是对的但不能修：追加式变更史里的历史行提到改名前/搬家前的文件名，按「只追加不回改」
   * 的规矩永远不该动它。这类告警每次扫描都出现，噪声一多，人就开始整体忽略告警。
   *
   * 每条写四样：文件、规则号、行内容指纹（子串）、理由。指纹用**行内容**而不是行号——
   * 行号会在前面插一行时整体错位，把豁免挂到另一条告警上。行内容一变，指纹就匹配不上，
   * 告警自己回来：豁免不是静音开关，是「这一行在它当前这个写法下我认下」。
   *
   * 配了但一条也没匹配到的豁免会被报出来（写完文档又改了、或规则名写错），
   * 这和「告警没消」是同一件事的两面：一边漏网、一边噪音。
   */
  allow: [],
  audit: {
    // 文档类型 profile。结构类规则（SC-0x 必备章节、PN-0x 引脚预算）是按「规格表」写的：
    // 证据包、流程手册、演练记录、追溯矩阵、台账、分析档的结构是另一套，对着它们报只会
    // 训练人忽略告警。这里登记后 audit.mjs 对匹配的文件不跑这些规则，并在结果里明写
    // 「按类型跳过」——跳过不等于通过。默认空数组：不配就是全规则照跑。
    profiles: [],
    // 「规格定义式文档」的显式登记（audit 的 RP-01 评审预演只对这类文档要求）。
    // 旧实现靠「有没有汇总/面积预算章节」推断：给某份文档补了一章汇总，它就突然变成
    // 规格定义、突然被要求写评审预演——类型由内容顺带决定，这是隐藏耦合。
    // 登记后类型是声明的；留空则沿用推断（向后兼容）。前缀写错由 CFG-04 抓。
    specDocs: [],
    // 文档自述类型（frontmatter type:）→ 跳过哪些规则号。
    // 不是所有文档都该按规格表检查：事件留痕要的是时限与留痕完整，工程说明要的是能照着做，
    // 决策记录要的是可追溯。对它们报「缺少存储章节」「缺少引脚预算」，只会训练人忽略告警。
    // 用 type 而不是文件名前缀：前缀会撞（01_ / 05_ / 10_）、README 又重名，收宽一点就放过了别的文档。
    types: {},
    // 寄存器类规则（RG-01…RG-06）对哪些 type 生效。只有「单模块规格」这类文档才有
    // 偏移表 + 位域表的结构，对别的文档跑只会把正文里的 `ABC_DEF` 当未定义位域名。
    // 默认只认「工程说明」——这是模块规格文件自述的标准类型；项目用自己的叫法就加在这里。
    registerTypes: ['工程说明'],
    // 「模块规格」这个文档角色由什么界定。模块规格是「§参数与时序 里定值、§判据 里逐条验」的那类文档；
    // 目录名（各项目不同：modules/、blocks/…）与 frontmatter type 都是项目自己的约定，
    // 所以两者都做成配置，脚本里不再写死任何目录名。
    //   types：留 null 表示沿用 audit.registerTypes（寄存器类规则认的那批类型，通常正是模块规格）
    //   paths：相对路径通配（`*` 不跨目录，`**` 跨目录），给「按目录而不是按 type 归类」的项目用
    // 两者是并集：命中任一即算。都为空 = 本项目没有「模块规格」这个概念，PAIR-01 不适用。
    docScopes: {
      moduleSpec: { types: null, paths: [] },
    },
    // 主频档：本项目自己定的几档工作频率（数字，单位见 unit）。NUM-01 只盯这些值——
    // 晶振频率、外部总线速率、器件手册里的数都不是主频的函数，全盯只会淹没真问题。
    // 留空 = 本项目没有「主频档」这个概念，NUM-01 不启用（结果里写一行说明，不是静默跳过）。
    clockTiers: { unit: 'MHz', values: [], labelHint: '' },
    // 已被某处跟踪的编号（正则源码）。行里带这些编号，说明这行已经挂在一条可追溯的记录上，
    // NUM-01 不再要求它额外写出频率出处。例：['\\bSUP-\\d+\\b', '\\bIN-\\d+\\b']。
    trackedIds: [],
    // 编号正本表（IDREF-01）：项目里「一类编号」的正本在哪张表、正文引用它们长什么样。
    // 规则本身不认识任何具体编号——中断号、引脚号、通道号、错误码、需求号都是同一个机制，
    // 差别全在这份配置里：
    //   name        只用于报错文案（「引脚号 120 不在「pin」这张表里」），规则不按它分支
    //   source.doc  放着正本表的文档（相对路径通配，可命中多份）
    //   source.rowPattern  ！！必须含 (?<id>…) 捕获组！！用它从表格行里取编号
    //   source.heading  可选：那一节的标题（给了就只在那一节里找表）
    //   source.expandRanges  可选，默认 true：捕获到的是「85–88」这种区间时，展开成 85…88 逐个登记。
    //                        表格里一个编号一格的写法不需要它；「一段号占一行」的写法需要。
    //   refPattern  正文里「引用这个编号」的写法，同样必须含 (?<id>…) 捕获组
    //   ignoreRows  逐行豁免的正则（表格自身的行、保留号段的描述句等）
    //   historyDocs 是否豁免变更史/台账这类历史文档（旧编号在那里是史实）
    // 留空 = 本项目没有「编号正本表」这个概念，IDREF-01 不启用（结果里写一行，不是静默跳过）。
    idSets: [],
  // 模块清单里「行首编号」的模式（FX-08 用它圈定模块清单行）。各项目的编号前缀不同。
  moduleRowId: '^[A-Z]{1,3}-\\d+$',
    // 修订表的约定：REV-01 查哪些文档、往哪个方向追加。
    // asc = 新行在表尾、轮次与版本号递增；desc = 新行在表头下方、递减。
    //   tables：按相对路径通配逐族声明方向（[{ "glob": "SECURITY/*.md", "order": "desc" }]）。
    //           命中哪一族就按那一族的方向查；有修订表却一族都没命中的文件报「未覆盖」，不静默跳过。
    //   scope / order：旧写法（按 docScopes 的名字圈定、一个方向），tables 为空时才生效。
    revision: { scope: 'moduleSpec', order: 'asc', tables: [] },
    // 文档是「一章草稿」还是「完整规格」：SC-0x 那套必备章节是按完整规格写的，
    // 拿它去要求一份刚起头的两章草稿，第一次跑就一堆「缺少 X 章节」，人只学会忽略告警。
    // auto = 二级标题少于等于 draftMaxSections 个时按草稿处理（只报一行说明，不逐条报缺章）。
    // 默认 4：一份「场景 + 需求 + 开放问题」的三节草稿是最常见的起点，按 2 判会把这类
    // 草稿当完整规格查，一次冒七条缺章 warn——噪声不会让人更仔细，只会让人关规则。
    sectionProfile: 'auto', // auto | full | chapter
    draftMaxSections: 4,
    // frontmatter（--- created/tags/状态 ---）是团队约定，不是规格缺陷：
    // 默认 warn，只在「所有规则都跑」的前提下提示；想让它算 error 就设成 error。
    frontmatter: 'warn', // error | warn | off
   // 表头词：默认给中英文两套——判据认的是「这一列叫什么」，只写中文就等于把一种语言的
    // 习惯当成规范。中文项目不受影响（多认几个词不会让中文表头失效）。
    headers: {
      // 归属列只认「归属 / Attribution」这一对，不敢收 Owner：英文文档里 Owner 常是「这条待办的
      // 负责人」，把它当归属列会让普通表格被当成规格表（实测在真实项目里多认出一张「翻转条件」表，
      // 三个负责人名字被报成归属越界）。英文项目用 Owner 列时，写进 audit.headers.attribution。
      attribution: ['归属', 'Attribution'],
      round: ['轮次', 'Round', 'Revision'],
      openSection: ['开放问题', '待决', '未决', '待验证', '验证清单', 'Open questions', 'Open issues', 'Pending questions'],
      // 决策台账的必需列：写成「组」的数组——任意一组里的词全在这张表里就算命中。
      // 中英文各自成组，而不是要求同一张表同时出现两种语言的列名。
      ledger: [
        ['决策', '依据', '状态'],
        ['Decision', 'Basis', 'Status'],
        ['Decision', 'Rationale', 'Status'],
      ],
    },
    // SC-01…08 的额外章节词：{ "SC-04": ["actuator drive", "drive stage"] }。
    // 内置词表覆盖常见中英文（场景/needs/scope、存储/memory…），但每个团队的章节名
    // 是自己的写法，穷举不出来；这里按组登记「额外算作该章」的词，按子串匹配标题
    // （大小写不敏感）。默认空对象：不配就只用内置词，行为与以前完全一致。
    sectionWords: {},
    // exit code 口径：error（默认）/ warn / never。CI 里想「先观察不拦」就用 never。
    failOn: 'error',
  },
}

const SECTIONS = [
  'docs',
  'locale',
  'attribution',
  'retirement',
  'safety',
  'anchors',
  'citations',
  'counts',
  'glossary',
  'facts',
  'truthTables',
  'extracts',
  'openQuestions',
  'confidence',
  'trace',
  'psirt',
  'audit',
  // 已知豁免是数组段，不走 mergeSection（那里要求每段都是对象），在 mergeConfig 里单独处理。
  'allow',
]

const escapeLiteral = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 把字面量词表拼成一个可选分支正则：(?:a|b|c) */
export const literalAlt = (list) => `(?:${list.map(escapeLiteral).join('|')})`

/**
 * SC 必备章节的内在词表：**唯一的真源**。
 * audit.mjs 用它拼标题正则，spec-init 用它判断「这个标题已经是某章了没」——
 * 两处各写一份词表的话，迟早出现「audit 认为认得出、spec-init 认为认不出」的分裂。
 * words 一律是**字面词**（按子串、大小写不敏感匹配）；要正则语义就在这里把它们拆成字面词。
 */
export const SECTION_GROUPS = [
  { id: 'SC-01', zh: '需求来源 / 场景', en: 'needs / scenarios', words: ['需求', '场景', 'need', 'needs', 'scenario', 'scenarios', 'requirement', 'requirements', 'use case', 'use cases', 'scope'] },
  { id: 'SC-02', zh: 'CPU / 算力', en: 'CPU / compute', words: ['CPU', '算力', '主控', '处理器', '计算平台', '锁步', 'compute', 'processor', 'performance'] },
  { id: 'SC-03', zh: '存储', en: 'storage', words: ['存储', '内存', 'Flash', 'MRAM', 'RRAM', 'SRAM', 'TCM', 'memory', 'storage'] },
  { id: 'SC-04', zh: '外设 / 模拟前端', en: 'peripherals / analog front end', words: ['外设', '模拟', 'ADC', 'AFE', 'PWM', '执行链', '传感', '驱动', 'peripheral', 'peripherals', 'analog', 'interface', 'I/O'] },
  { id: 'SC-05', zh: '通信', en: 'comms', words: ['通信', '总线', '以太网', 'EtherCAT', '网络', 'comm', 'comms', 'communication', 'communications', 'bus', 'ethernet', 'network'] },
  { id: 'SC-06', zh: '安全', en: 'safety', words: ['安全', 'SIL', 'ASIL', 'PL a', 'PL b', 'PL c', 'PL d', 'PL e', 'PLa', 'PLb', 'PLc', 'PLd', 'PLe', 'safety', 'security'] },
  { id: 'SC-07', zh: '汇总 / 面积预算', en: 'summary / area budget', words: ['汇总', '面积总', '面积预算', '面积占比', '合计', 'summar', 'summary', 'area budget', 'roll-up', 'rollup', 'cost budget'] },
  { id: 'SC-08', zh: '开放问题', en: 'open questions', words: ['开放问题', '待决', '未决', '风险', '待验证', '验证清单', 'open question', 'open questions', 'open issue', 'open issues', 'pending', 'todo'] },
]

/** 某一组的标题正则：内置词 + 配置里登记的额外词（都按子串、大小写不敏感）。 */
export const sectionGroupRe = (group, extraWords = []) => {
  const extra = extraWords.filter(Boolean)
  return new RegExp(literalAlt([...group.words, ...extra]), 'i')
}

const isPlainObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v)

/** 表头词表统一成「组」的形式：[['a','b'], …]。平铺数组视为单独一组（旧配置兼容）。 */
const ledgerSetList = (list) => (Array.isArray(list) && list.some((x) => Array.isArray(x)) ? list : [list])

const clone = (v) => (Array.isArray(v) ? [...v] : isPlainObject(v) ? { ...v } : v)

// 词表集合（audit.headers / audit.sectionWords）按**键**逐条覆盖，而不是整块替换：
// 只写一个 attribution 就把 round / openSection / ledger 一起抹掉，人只会看到
// 「audit.headers.round 应该是字符串数组」——他明明没动那一项。
// 其余段仍然整块替换（旧语义，改它会动到已配项目的实际行为）。
const WORD_SECTIONS = {
  'audit.headers': /./,
  'audit.sectionWords': /^SC-0[1-8]$/,
}
// 允许「只写其中几项」的对象段：未写的键沿用默认值（这里不需要键白名单，
// 未知键由 compile 之后的校验函数负责报错）。
const MERGE_OBJECT_SECTIONS = new Set(['audit.revision'])
// 这些段的「可用」清单不是 base 的键（sectionWords 默认是空对象），报错要自己给一句。
const WORD_SECTION_HINT = { 'audit.sectionWords': 'SC-01 … SC-08' }

function mergeWordSection(base, patch, label, keyPattern) {
  if (patch === undefined) return clone(base)
  if (!isPlainObject(patch)) {
    throw new Error(T(`配置项 ${label} 应该是对象`, `config section ${label} should be an object`))
  }
  const out = clone(base)
  const available = WORD_SECTION_HINT[label] || Object.keys(base).join(' / ')
  for (const [key, value] of Object.entries(patch)) {
    if (key === '$schema' || key.startsWith('_')) continue
    if (!(key in base) && !keyPattern.test(key)) {
      throw new Error(
        T(
          `配置项 ${label}.${key} 不是已知字段（可用：${available}）`,
          `${label}.${key} is not a known field (available: ${available})`,
        ),
      )
    }
    if (value === null) {
      out[key] = Array.isArray(base[key]) ? [] : base[key]
      continue
    }
    out[key] = clone(value)
  }
  return out
}

function mergeSection(base, patch, label) {
  if (patch === undefined) return clone(base)
  if (!isPlainObject(patch)) {
    throw new Error(T(`配置项 ${label} 应该是对象`, `config section ${label} should be an object`))
  }
  const out = clone(base)
  for (const [key, value] of Object.entries(patch)) {
    if (key === '$schema' || key.startsWith('_')) continue
    if (!(key in base)) {
      throw new Error(
        T(
          `配置项 ${label}.${key} 不是已知字段（可用：${Object.keys(base).join(' / ')}）`,
          `${label}.${key} is not a known field (available: ${Object.keys(base).join(' / ')})`,
        ),
      )
    }
    if (value === null) {
      // null = 显式清空成空表，效果同「不启用该规则」
      out[key] = Array.isArray(base[key]) ? [] : base[key]
      continue
    }
    const wordKey = `${label}.${key}`
    if (WORD_SECTIONS[wordKey] && isPlainObject(base[key]) && isPlainObject(value)) {
      out[key] = mergeWordSection(base[key], value, wordKey, WORD_SECTIONS[wordKey])
      continue
    }
    // 允许「只写其中几项」的对象段：未写的沿用 base。否则写了 {tables:[…]} 就会连
    // scope/order 一起丢掉，校验报「order 只能是 asc/desc」——报的是缺字段，却看着像填错了。
    if (MERGE_OBJECT_SECTIONS.has(wordKey) && isPlainObject(base[key]) && isPlainObject(value)) {
      const merged = clone(base[key])
      for (const [k2, v2] of Object.entries(value)) {
        if (k2.startsWith('_')) continue
        merged[k2] = clone(v2)
      }
      out[key] = merged
      continue
    }
    out[key] = clone(value)
  }
  return out
}

function mergeConfig(raw, sourcePath) {
  if (raw === null || raw === undefined) raw = {}
  if (!isPlainObject(raw)) {
    throw new Error(T(`${sourcePath ?? '配置'} 顶层应该是 JSON 对象`, `${sourcePath ?? 'config'} should be a JSON object at the top level`))
  }
  for (const key of Object.keys(raw)) {
    if (key === '$schema' || key.startsWith('_')) continue
    if (!SECTIONS.includes(key)) {
      throw new Error(
        T(
          `${sourcePath ?? '配置'} 顶层字段 ${key} 不是已知段（可用：${SECTIONS.join(' / ')}）`,
          `${sourcePath ?? 'config'}: unknown top-level section "${key}" (available: ${SECTIONS.join(' / ')})`,
        ),
      )
    }
  }
  const config = {}
  for (const section of SECTIONS) {
    config[section] =
      section === 'allow'
        ? raw.allow === undefined
          ? clone(DEFAULTS.allow)
          : Array.isArray(raw.allow)
            ? clone(raw.allow)
            : (() => {
                throw new Error(
                  T(
                    `${sourcePath ?? '配置'} 的 allow 应该是数组（每项 { file, rule, contains, reason }）`,
                    `${sourcePath ?? 'config'}: "allow" should be an array of { file, rule, contains, reason }`,
                  ),
                )
              })()
        : mergeSection(DEFAULTS[section], raw[section], section)
  }
  validate(config, sourcePath)
  return config
}

function validate(config, sourcePath) {
  const where = sourcePath ?? '配置'
  const asList = (v, label) => {
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || x === '')) {
      throw new Error(`${where} 的 ${label} 应该是字符串数组`)
    }
    return v
  }
  for (const key of Object.keys(DEFAULTS.docs)) {
    if (typeof config.docs[key] !== 'string' || config.docs[key] === '') {
      throw new Error(T(`${where} 的 docs.${key} 应该是非空字符串`, `${where}: docs.${key} should be a non-empty string`))
    }
  }
  asList(config.attribution.values, 'attribution.values')
  // 语言只认 zh / en：这里不 import i18n 是为了让配置模块保持零依赖，
  // 但规则要与 lib/i18n.mjs 的 normalizeLang 一致（zh-CN、EN 这类也接受）。
  if (typeof config.locale.lang !== 'string' || config.locale.lang.trim() === '') {
    throw new Error(T(`${where} 的 locale.lang 应该是 "zh" 或 "en"`, `${where}: locale.lang should be "zh" or "en"`))
  }
  if (!/^(zh|en)/i.test(config.locale.lang.trim())) {
    throw new Error(T(`${where} 的 locale.lang 只能是 "zh" 或 "en"（收到「${config.locale.lang}」）`, `${where}: locale.lang accepts only "zh" or "en" (got "${config.locale.lang}")`))
  }
  asList(config.retirement.verbs, 'retirement.verbs')
  asList(config.retirement.terms, 'retirement.terms')
  asList(config.safety.carriers, 'safety.carriers')
  asList(config.anchors.keywords, 'anchors.keywords')
  asList(config.anchors.patterns, 'anchors.patterns')
  asList(config.anchors.internal, 'anchors.internal')
  asList(config.citations.markers, 'citations.markers')
  asList(config.citations.aliases, 'citations.aliases')
  asList(config.counts.units, 'counts.units')
  asList(config.counts.suppress, 'counts.suppress')
  asList(config.counts.ids, 'counts.ids')
  asList(config.glossary.forbidColumns, 'glossary.forbidColumns')
  asList(config.glossary.allowHints, 'glossary.allowHints')
  if (!Number.isInteger(config.glossary.minLength) || config.glossary.minLength < 1) {
    throw new Error(`${where} 的 glossary.minLength 应该是正整数`)
  }
  asList(config.facts.implDocs, 'facts.implDocs')
  if (typeof config.facts.addressSource !== 'string') {
    throw new Error(`${where} 的 facts.addressSource 应该是字符串`)
  }
  if (typeof config.extracts.dir !== 'string') {
    throw new Error(`${where} 的 extracts.dir 应该是字符串（留空表示不跑 FX-06）`)
  }
  if (typeof config.extracts.index !== 'string' || config.extracts.index === '') {
    throw new Error(`${where} 的 extracts.index 应该是非空字符串`)
  }
  if (!Number.isInteger(config.extracts.minFragment) || config.extracts.minFragment < 1) {
    throw new Error(`${where} 的 extracts.minFragment 应该是正整数`)
  }
  if (
    typeof config.extracts.tolerance !== 'number' ||
    !(config.extracts.tolerance >= 0) ||
    config.extracts.tolerance > 0.5
  ) {
    throw new Error(`${where} 的 extracts.tolerance 应该是 0–0.5 之间的数（0 = 只认逐字）`)
  }
  if (!Number.isInteger(config.openQuestions.minItems) || config.openQuestions.minItems < 0) {
    throw new Error(`${where} 的 openQuestions.minItems 应该是非负整数（0 = 不设下限）`)
  }
  asList(config.openQuestions.authoritative, 'openQuestions.authoritative')
  asList(config.confidence.headingWords, 'confidence.headingWords')
  asList(config.confidence.requiredMarks, 'confidence.requiredMarks')
  if (config.confidence.headingWords.length === 0) {
    throw new Error(`${where} 的 confidence.headingWords 不能是空数组（至少给一个词，否则找不到图例标题）`)
  }
  if (!Number.isInteger(config.confidence.legendWindow) || config.confidence.legendWindow < 1) {
    throw new Error(`${where} 的 confidence.legendWindow 应该是正整数（图例标题往下看几行）`)
  }
  if (!config.confidence.marks || typeof config.confidence.marks !== 'object' || Array.isArray(config.confidence.marks)) {
    throw new Error(`${where} 的 confidence.marks 应该是「标记 → 含义」的对象（例：{"✅": "已定"}）`)
  }
  const markList = Object.keys(config.confidence.marks)
  if (markList.length === 0) {
    throw new Error(`${where} 的 confidence.marks 不能为空：图例校验与标记计数都按它走`)
  }
  for (const m of markList) {
    if (typeof config.confidence.marks[m] !== 'string' || config.confidence.marks[m].trim() === '') {
      throw new Error(`${where} 的 confidence.marks["${m}"] 含义不能为空（图例要能写出来）`)
    }
  }
  const lostRequired = config.confidence.requiredMarks.filter((m) => !markList.includes(m))
  if (lostRequired.length > 0) {
    throw new Error(`${where} 的 confidence.requiredMarks 里有未登记的档位：${lostRequired.join(' ')}——先写进 confidence.marks，再要求它在图例里出现`)
  }
  if (typeof config.safety.levels !== 'string' || config.safety.levels === '') {
    throw new Error(`${where} 的 safety.levels 应该是正则源码字符串`)
  }
  const asString = (v, label, { allowEmpty = true } = {}) => {
    if (typeof v !== 'string' || (!allowEmpty && v === '')) {
      throw new Error(`${where} 的 ${label} 应该是${allowEmpty ? '' : '非空'}字符串`)
    }
    return v
  }
  const asPositiveInt = (v, label) => {
    if (!Number.isInteger(v) || v < 1) throw new Error(`${where} 的 ${label} 应该是正整数`)
    return v
  }
  for (const key of ['requirements', 'evidence', 'tests', 'hazards', 'matrix', 'cases']) {
    asString(config.trace[key], `trace.${key}`)
  }
  for (const key of [
    'casesPattern',
    'requirementPrefix',
    'evidencePrefix',
    'testPrefix',
    'hazardPrefix',
    'safetyRequirementPrefix',
    'caseName',
    'sectionMatrix',
    'sectionReverse',
    'sectionClosure',
    'sectionGaps',
    'statsPrefix',
    'closureReverseHeader',
    'closureGapHeader',
    'settledMark',
  ]) {
    asString(config.trace[key], `trace.${key}`, { allowEmpty: false })
  }
  asList(config.trace.toolAllow, 'trace.toolAllow')
  asList(config.trace.landingValues, 'trace.landingValues')
  asList(config.trace.closureValues, 'trace.closureValues')
  asList(config.trace.gapIds, 'trace.gapIds')
  asList(config.trace.reverseCategoryMarks, 'trace.reverseCategoryMarks')
  if (!Number.isInteger(config.trace.expectedRequirements) || config.trace.expectedRequirements < 0) {
    throw new Error(`${where} 的 trace.expectedRequirements 应该是非负整数（0 = 不查条数）`)
  }
  asString(config.psirt.dir, 'psirt.dir')
  asString(config.psirt.index, 'psirt.index')
  // audit 段：文档类型、首跑噪声、表头词、exit code 口径
  // profiles 是对象数组（{ name, match: [前缀], skip: [规则号] }），不是字符串数组：
  // 一条 profile 要同时说「哪些文件」和「跳过哪些规则」，压成字符串就没法表达。
  if (!Array.isArray(config.audit.profiles)) {
    throw new Error(`${where} 的 audit.profiles 应该是数组（每条 { name, match: [文件名前缀], skip: [规则号] }）`)
  }
  config.audit.profiles.forEach((p, k) => {
    const label = `${where} 的 audit.profiles[${k}]`
    if (!p || typeof p !== 'object' || Array.isArray(p)) {
      throw new Error(`${label} 应该是对象（{ name, match, skip }）`)
    }
    if (p.name !== undefined && typeof p.name !== 'string') {
      throw new Error(`${label}.name 应该是字符串（给这条 profile 起个名字，报告里会写出来）`)
    }
    if (!Array.isArray(p.match) || p.match.length === 0 || p.match.some((m) => typeof m !== 'string' || m === '')) {
      throw new Error(`${label}.match 应该是非空字符串数组（文件名前缀；写错前缀＝这条 profile 永不生效）`)
    }
    if (p.skip !== undefined && (!Array.isArray(p.skip) || p.skip.some((m) => typeof m !== 'string' || m === ''))) {
      throw new Error(`${label}.skip 应该是字符串数组（要跳过的规则号）`)
    }
  })
  asList(config.audit.specDocs, 'audit.specDocs')
  if (!isPlainObject(config.audit.types)) {
    throw new Error(`${where} 的 audit.types 应该是对象（类型名 → 要跳过的规则号数组）`)
  }
  for (const [typeName, ids] of Object.entries(config.audit.types)) {
    // 以 _ 开头的是注释（JSON 没有注释语法，示例文件靠这个键放说明），不当成类型名。
    if (typeName.startsWith('_')) continue
    if (!Array.isArray(ids)) {
      throw new Error(`${where} 的 audit.types「${typeName}」应该是规则号数组（如 ["SC-01", "PN-01"]）`)
    }
  }
  if (
    !Array.isArray(config.audit.registerTypes) ||
    config.audit.registerTypes.some((m) => typeof m !== 'string' || m === '')
  ) {
    throw new Error(`${where} 的 audit.registerTypes 应该是字符串数组（哪些 type 的文档跑寄存器类规则，如 ["工程说明"]）`)
  }
  // docScopes：{ moduleSpec: { types: [...], paths: ["modules/*.md"] } }。写错 scope 名等于
  // 那条配置永不生效（规则静默改成「没有模块规格」），报出来比默默忽略好。
  if (!isPlainObject(config.audit.docScopes)) {
    throw new Error(`${where} 的 audit.docScopes 应该是对象（{ "moduleSpec": { "paths": ["modules/*.md"] } }）`)
  }
  for (const [scopeName, scope] of Object.entries(config.audit.docScopes)) {
    if (scopeName.startsWith('_')) continue
    if (!isPlainObject(scope)) {
      throw new Error(`${where} 的 audit.docScopes.${scopeName} 应该是对象（{ "types": [...], "paths": [...] }）`)
    }
    if (scope.types !== null && scope.types !== undefined) {
      asList(scope.types, `audit.docScopes.${scopeName}.types`)
      if (scope.types.some((t) => typeof t !== 'string' || t === '')) {
        throw new Error(`${where} 的 audit.docScopes.${scopeName}.types 应该是非空字符串数组（或 null 表示沿用 registerTypes）`)
      }
    }
    asList(scope.paths ?? [], `audit.docScopes.${scopeName}.paths`)
    if ((scope.paths ?? []).some((p) => typeof p !== 'string' || p === '')) {
      throw new Error(`${where} 的 audit.docScopes.${scopeName}.paths 应该是非空字符串数组（相对路径通配，如 "modules/*.md"）`)
    }
  }
  // clockTiers：档位必须是正整数（单位单一），单位是可打印的字面量。
  if (!isPlainObject(config.audit.clockTiers)) {
    throw new Error(`${where} 的 audit.clockTiers 应该是对象（{ "unit": "MHz", "values": [100, 200] }）`)
  }
  asString(config.audit.clockTiers.unit, 'audit.clockTiers.unit', { allowEmpty: false })
  if (!Array.isArray(config.audit.clockTiers.values)) {
    throw new Error(`${where} 的 audit.clockTiers.values 应该是数字数组（如 [100, 200]；单位由 unit 给，值里不要再写单位）`)
  }
  if (config.audit.clockTiers.values.some((v) => !Number.isFinite(v) || v <= 0)) {
    throw new Error(`${where} 的 audit.clockTiers.values 应该都是正数（单位由 unit 给，值里不要再写单位）`)
  }
  if (typeof config.audit.clockTiers.labelHint !== 'string') {
    throw new Error(`${where} 的 audit.clockTiers.labelHint 应该是字符串（写给自己看的一句：档位该怎么标注）`)
  }
  if (typeof config.audit.moduleRowId !== 'string' || config.audit.moduleRowId === '') {
    throw new Error(`${where} 的 audit.moduleRowId 应该是正则源码字符串（如 "^[A-Z]{1,3}-\\d+$"）`)
  }
  asList(config.audit.trackedIds, 'audit.trackedIds')
  for (const src of config.audit.trackedIds) {
    if (typeof src !== 'string' || src === '') {
      throw new Error(`${where} 的 audit.trackedIds 应该是正则源码字符串数组（如 ["\\\\bSUP-\\\\d+\\\\b"]）`)
    }
  }
  if (!Array.isArray(config.audit.idSets)) {
    throw new Error(`${where} 的 audit.idSets 应该是数组（每项声明一类编号的正本表与引用写法）`)
  }
  config.audit.idSets.forEach((s, i) => {
    const at = `audit.idSets[${i}]`
    if (!isPlainObject(s)) {
      throw new Error(`${where} 的 ${at} 应该是对象（{ "name": …, "source": { "doc": … }, "refPattern": … }）`)
    }
    if (typeof s.name !== 'string' || !s.name.trim()) {
      throw new Error(`${where} 的 ${at}.name 应该是非空字符串（只用于报错文案）`)
    }
    if (!isPlainObject(s.source) || typeof s.source.doc !== 'string' || !s.source.doc.trim()) {
      throw new Error(`${where} 的 ${at}.source.doc 应该是非空字符串（放着正本表的文档，相对路径通配）`)
    }
    if (s.source.heading !== undefined && typeof s.source.heading !== 'string') {
      throw new Error(`${where} 的 ${at}.source.heading 应该是字符串（那一节的标题；不给就在整份文档里找表）`)
    }
    for (const key of ['rowPattern', 'refPattern']) {
      const src = key === 'rowPattern' ? s.source.rowPattern : s.refPattern
      if (typeof src !== 'string' || src === '') {
        throw new Error(`${where} 的 ${at}.${key} 应该是正则源码字符串`)
      }
      if (!src.includes('(?<id>')) {
        throw new Error(`${where} 的 ${at}.${key} 必须含名为 id 的捕获组（(?<id>…)），规则只能从这一组拿到编号`)
      }
      try {
        // 不带 g 只编译一次，只为尽早报错；带 g 的版本在 compile() 里另编
        new RegExp(src)
      } catch (e) {
        throw new Error(`${where} 的 ${at}.${key} 不是合法正则：${e.message}`)
      }
    }
    if (s.ignoreRows !== undefined) {
      if (!Array.isArray(s.ignoreRows)) {
        throw new Error(`${where} 的 ${at}.ignoreRows 应该是正则源码字符串数组（逐行豁免）`)
      }
      for (const src of s.ignoreRows) {
        if (typeof src !== 'string' || src === '') {
          throw new Error(`${where} 的 ${at}.ignoreRows 里每一项都应该是非空正则源码字符串`)
        }
      }
    }
  })
  if (!isPlainObject(config.audit.revision)) {
    throw new Error(`${where} 的 audit.revision 应该是对象（{ "scope": "moduleSpec", "order": "asc" }）`)
  }
  if (!['asc', 'desc'].includes(config.audit.revision.order)) {
    throw new Error(`${where} 的 audit.revision.order 只能是 asc（新行在表尾、编号递增）或 desc（新行在表头下方、编号递减）`)
  }
  if (typeof config.audit.revision.scope !== 'string' || !config.audit.docScopes[config.audit.revision.scope]) {
    throw new Error(`${where} 的 audit.revision.scope 必须是 audit.docScopes 里已定义的 scope 名（现为 ${Object.keys(config.audit.docScopes).join(' / ') || '（空）'}）`)
  }
  if (!Array.isArray(config.audit.revision.tables)) {
    throw new Error(`${where} 的 audit.revision.tables 应该是数组（[{ "glob": "modules/*.md", "order": "asc" }]）`)
  }
  config.audit.revision.tables.forEach((t, i) => {
    if (!isPlainObject(t)) {
      throw new Error(`${where} 的 audit.revision.tables[${i}] 应该是对象（{ "glob": …, "order": … }）`)
    }
    if (typeof t.glob !== 'string' || !t.glob.trim()) {
      throw new Error(`${where} 的 audit.revision.tables[${i}].glob 应该是非空字符串（相对路径通配，如 "SECURITY/*.md"）`)
    }
    if (!['asc', 'desc'].includes(t.order)) {
      throw new Error(`${where} 的 audit.revision.tables[${i}].order 只能是 asc 或 desc`)
    }
  })
  if (!['auto', 'full', 'chapter'].includes(config.audit.sectionProfile)) {
    throw new Error(`${where} 的 audit.sectionProfile 只能是 auto / full / chapter`)
  }
  if (!Number.isInteger(config.audit.draftMaxSections) || config.audit.draftMaxSections < 0) {
    throw new Error(`${where} 的 audit.draftMaxSections 应该是非负整数（二级标题不超过几个就按草稿处理）`)
  }
  if (!['error', 'warn', 'off'].includes(config.audit.frontmatter)) {
    throw new Error(`${where} 的 audit.frontmatter 只能是 error / warn / off`)
  }
  if (!FAIL_LEVELS.includes(config.audit.failOn)) {
    throw new Error(`${where} 的 audit.failOn 只能是 ${FAIL_LEVELS.join(' / ')}`)
  }
  for (const key of Object.keys(DEFAULTS.audit.headers)) {
    const list = config.audit.headers[key]
    // ledger 是「组的数组」：[[词…], …] 或平铺的 [词…]（旧配置）都收。
    if (key === 'ledger' && Array.isArray(list) && list.some((x) => Array.isArray(x))) {
      for (const set of list) asList(set, `audit.headers.${key}`)
      if (list.length === 0 || list.some((set) => set.length === 0)) {
        throw new Error(`${where} 的 audit.headers.${key} 不能有空的词组（每组至少一个词）`)
      }
      continue
    }
    asList(list, `audit.headers.${key}`)
    if (list.length === 0) {
      throw new Error(`${where} 的 audit.headers.${key} 不能是空数组（至少给一个词，否则认不出那一列）`)
    }
  }
  // sectionWords：{ 'SC-04': ['actuator drive'] }。键必须是 SC-01…SC-08，
  // 值是词数组——写错组号等于这条配置永不生效，报出来比默默忽略好。
  if (!config.audit.sectionWords || typeof config.audit.sectionWords !== 'object' || Array.isArray(config.audit.sectionWords)) {
    throw new Error(`${where} 的 audit.sectionWords 应该是对象（{ "SC-04": ["actuator drive"] }）`)
  }
  for (const [group, words] of Object.entries(config.audit.sectionWords)) {
    if (!/^SC-0[1-8]$/.test(group)) {
      throw new Error(`${where} 的 audit.sectionWords.${group} 不是已知章节组（可用：SC-01 … SC-08）`)
    }
    asList(words, `audit.sectionWords.${group}`)
    if (words.length === 0) {
      throw new Error(`${where} 的 audit.sectionWords.${group} 不能是空数组（要么删掉这个键，要么给词）`)
    }
  }
  asString(config.psirt.caseName, 'psirt.caseName', { allowEmpty: false })
  asString(config.psirt.baselinePattern, 'psirt.baselinePattern', { allowEmpty: false })
  asList(config.psirt.requiredPrefixes, 'psirt.requiredPrefixes')
  asList(config.psirt.outboundMarkers, 'psirt.outboundMarkers')
  asList(config.psirt.placeholders, 'psirt.placeholders')
  asList(config.psirt.notifySections, 'psirt.notifySections')
  asList(config.psirt.bannedWords, 'psirt.bannedWords')
  asPositiveInt(config.psirt.acknowledgeHours, 'psirt.acknowledgeHours')
  asPositiveInt(config.psirt.notifyHours, 'psirt.notifyHours')
  asPositiveInt(config.psirt.reportHours, 'psirt.reportHours')
  if (!Array.isArray(config.allow)) {
    throw new Error(`${where} 的 allow 应该是数组（每项 { file, rule, contains, reason }）`)
  }
  for (const [i, a] of config.allow.entries()) {
    if (!isPlainObject(a)) throw new Error(`${where} 的 allow[${i}] 应该是对象`)
    if (typeof a.file !== 'string' || a.file === '') {
      throw new Error(`${where} 的 allow[${i}].file 应该是文件名（如 90_变更史.md）`)
    }
    if (typeof a.rule !== 'string' || a.rule === '') {
      throw new Error(`${where} 的 allow[${i}].rule 应该是规则号（如 IMG-01）；不写规则号等于按文件静音，不接受`)
    }
    if (typeof a.contains !== 'string' || a.contains === '') {
      throw new Error(`${where} 的 allow[${i}].contains 应该是行内容子串（指纹）；不写指纹就只能靠行号，插一行就豁免错位`)
    }
    if (typeof a.reason !== 'string' || a.reason.trim() === '') {
      throw new Error(`${where} 的 allow[${i}].reason 应该写为什么这一条不修（半年后会有人问）`)
    }
  }
  if (!Array.isArray(config.retirement.pairs)) {
    throw new Error(`${where} 的 retirement.pairs 应该是 [[实体, 机制], ...] 数组`)
  }  for (const pair of config.retirement.pairs) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      pair.some((x) => typeof x !== 'string' || x === '')
    ) {
      throw new Error(`${where} 的 retirement.pairs 每项应该是 [实体, 机制] 两个非空字符串`)
    }
  }
}

/**
 * 与 loadSpecConfig 配套的正则/词表，脚本里直接用这些，不要再自己拼。
 * 词表为空时对应正则为 null，脚本据此跳过该规则并说明原因。
 */
export function compile(config) {
  const safe = (source, label, flags = '') => {
    try {
      return new RegExp(source, flags)
    } catch (err) {
      throw new Error(`配置项 ${label} 不是合法正则：${err.message}`)
    }
  }
  const docRe = (name, { versioned = false } = {}) =>
    safe(`^${escapeLiteral(name)}${versioned ? '(?:_v\\d+)?' : ''}$`, 'docs')
  // 相对路径通配 → 正则：`*` 不跨目录，`**/` 表示零或多级目录，裸 `**` 表示任意字符。
  // 匹配用「路径尾部 + 边界」，所以配置里写 `modules/*.md` 还是 `**/modules/*.md` 效果一样。
  const globRe = (pat) => {
    const norm = String(pat).replace(/\\/g, '/').replace(/^\.?\//, '')
    let out = ''
    for (let i = 0; i < norm.length; i += 1) {
      const c = norm[i]
      if (c === '*') {
        if (norm[i + 1] === '*' && norm[i + 2] === '/') {
          out += '(?:.*/)?'
          i += 2
        } else if (norm[i + 1] === '*') {
          out += '.*'
          i += 1
        } else {
          out += '[^/]*'
        }
      } else if ('\\^$.|?+()[]{}'.includes(c)) {
        out += `\\${c}`
      } else {
        out += c
      }
    }
    return new RegExp(`(^|/)${out}$`)
  }
  const docScopes = Object.fromEntries(
    Object.entries(config.audit.docScopes)
      .filter(([k]) => !k.startsWith('_'))
      .map(([k, v]) => [k, { types: v.types ?? null, pathRes: (v.paths ?? []).map(globRe) }]),
  )
  const tierValues = [...new Set(config.audit.clockTiers.values.map(Number))].sort((a, b) => a - b)
  const tierUnit = String(config.audit.clockTiers.unit)
  const tierBody = tierValues.length ? `\\b(?:${tierValues.map((n) => String(n).replace('.', '\\.')).join('|')})\\s*${escapeLiteral(tierUnit)}` : null
  const pairs = config.retirement.pairs
  return {
    docs: config.docs,
    // 输出语言（配置文件里的值）。脚本最终用 lib/i18n.mjs 的 resolveLang
    // 把 --lang 与 SPEC_LANG 压在上面，所以这里只作「最低优先级的那一个来源」。
    locale: config.locale,
    lang: config.locale.lang,
    docRe,
    // 文档角色（audit.docScopes）。模块规格这类「按角色而不是按目录」的判定都走这里，
    // 脚本里不再出现任何项目目录名。type 由调用方给（没有 frontmatter 的场景传 null）。
    docScopes: Object.keys(docScopes),
    inScope: (name, absPath, type) => {
      const scope = docScopes[name]
      if (!scope) return false
      const p = String(absPath ?? '').replace(/\\/g, '/')
      if (scope.pathRes.some((re) => re.test(p))) return true
      const types = scope.types ?? config.audit.registerTypes
      return Boolean(type) && types.includes(type)
    },
    // 主频档（audit.clockTiers）：re 为 null 表示没配置，NUM-01 不启用。
    clockTiers: {
      unit: tierUnit,
      values: tierValues,
      labelHint: config.audit.clockTiers.labelHint,
      re: tierBody ? safe(tierBody, 'audit.clockTiers') : null,
      allRe: tierBody ? safe(tierBody, 'audit.clockTiers', 'g') : null,
    },
    // 已被跟踪的编号：re 为 null 表示没配置。
    moduleRowId: safe(config.audit.moduleRowId, 'audit.moduleRowId'),
  trackedIdRe: config.audit.trackedIds.length
      ? safe(config.audit.trackedIds.join('|'), 'audit.trackedIds')
      : null,
    revisionScope: config.audit.revision.scope,
    revisionOrder: config.audit.revision.order,
    // 编号正本表（audit.idSets）：每一项都编译成正则，空数组表示本项目没有这个概念。
    //   glob     source.doc 编译后的正则（用来找哪些文件放着正本表）
    //   rowRe    source.rowPattern（带 g，逐行取 (?<id>…)）
    //   refRe    refPattern（带 g，逐行扫引用）
    //   ignore   逐行豁免正则（表格自身的行、保留号段的描述句）
    idSets: config.audit.idSets.map((s) => ({
      name: s.name,
      glob: s.source.doc,
      globRe: globRe(s.source.doc),
      heading: s.source.heading ?? null,
      expandRanges: s.source.expandRanges !== false,
      rowRe: safe(s.source.rowPattern, `audit.idSets[${s.name}].source.rowPattern`, 'g'),
      refRe: safe(s.refPattern, `audit.idSets[${s.name}].refPattern`, 'g'),
      ignore: (s.ignoreRows ?? []).map((src, i) => safe(src, `audit.idSets[${s.name}].ignoreRows[${i}]`)),
      historyDocs: s.historyDocs !== false,
    })),
    // 逐族声明的修订表方向（audit.revision.tables）。空数组表示沿用 scope/order 的旧写法。
    revisionTables: config.audit.revision.tables.map((t) => ({ glob: t.glob, re: globRe(t.glob), order: t.order })),
    // 变更史 / 探索纪要 / 决策台账 / 评审与前瞻：这些文件里出现旧口径是正常的
    historyDocRe: [
      docRe(config.docs.changelog),
      docRe(config.docs.explore),
      docRe(config.docs.ledger, { versioned: true }),
      docRe(config.docs.review),
    ],
    attributionValues: config.attribution.values,
    attributionRe: config.attribution.values.length
      ? safe(literalAlt(config.attribution.values), 'attribution.values')
      : null,
    safetyLevelRe: safe(config.safety.levels, 'safety.levels', 'i'),
    carrierRe: config.safety.carriers.length
      ? safe(literalAlt(config.safety.carriers), 'safety.carriers')
      : null,
    retireVerbRe: safe(literalAlt(config.retirement.verbs), 'retirement.verbs'),
    retirePairs: pairs,
    retireEntityAlt: pairs.length
      ? safe(literalAlt([...new Set(pairs.map((p) => p[0]))]), 'retirement.pairs')
      : null,
    retireTermRe: config.retirement.terms.length
      ? safe(literalAlt(config.retirement.terms), 'retirement.terms')
      : null,
    anchorRe: safe(
      [...config.anchors.patterns, literalAlt(config.anchors.keywords)].join('|'),
      'anchors',
    ),
    internalRe: safe(literalAlt(config.anchors.internal), 'anchors.internal'),
    citationRe: safe(
      [...config.citations.markers, ...config.citations.aliases].map(escapeLiteral).join('|'),
      'citations',
    ),
    // 计数句：「共 41 项」「合计 17 处」——声明值与实数对账用
    countUnitAlt: literalAlt(config.counts.units),
    countRe: safe(
      `(?:共|合计|总计)\\s*(\\d+)\\s*(${literalAlt(config.counts.units)})`,
      'counts.units',
      'g',
    ),
    countSuppressRe: config.counts.suppress.length
      ? safe(literalAlt(config.counts.suppress), 'counts.suppress')
      : null,
    countIdPrefixes: config.counts.ids,
    // 术语表「不要写」列的反向检查用
    glossaryForbidColumns: config.glossary.forbidColumns,
    glossaryAllowRe: config.glossary.allowHints.length
      ? safe(literalAlt(config.glossary.allowHints), 'glossary.allowHints')
      : null,
    glossaryMinLength: config.glossary.minLength,
    // 实现契约档：命中前缀的文件里地址只许引用，不许写字面量（FX-05）
    implDocs: config.facts.implDocs,
    isImplDoc: (fileName) =>
      config.facts.implDocs.length > 0 &&
      config.facts.implDocs.some((prefix) => String(fileName).startsWith(prefix)),
    addressSourceHint: config.facts.addressSource
      ? `\`${config.docs.facts}\` / \`${config.facts.addressSource}\``
      : `\`${config.docs.facts}\``,
    // 原文抽件：台账里的「原文关键句（逐字截取）」要能回到抽件里（FX-06）
    extracts: {
      dir: config.extracts.dir,
      index: config.extracts.index,
      minFragment: config.extracts.minFragment,
      tolerance: config.extracts.tolerance,
    },
    // 开放问题：条数下限只在真源文档里生效；指针指向别处的写法则一律合法（OP-02）
    openQuestions: config.openQuestions,
    isOpenAuthoritative: (fileName) =>
      config.openQuestions.authoritative.some((name) => String(fileName) === name),
    // 置信度图例（audit 的 CF-*）：标题词与必须出现的档位
    confidence: config.confidence,
    confidenceHeadingRe: safe(literalAlt(config.confidence.headingWords), 'confidence.headingWords', 'i'),
    confidenceRequiredMarks: config.confidence.requiredMarks,
    confidenceLegendWindow: config.confidence.legendWindow,
    confidenceMarks: config.confidence.marks,
    confidenceMarkList: Object.keys(config.confidence.marks),
    // 追溯矩阵机检（trace-check）：见 scripts/trace-check.mjs
    trace: config.trace,
    traceEnabled: Boolean(config.trace.matrix && config.trace.requirements),
    // 编号形态：FS-01-02 / EV-3 / STL-7 —— 前缀由项目给，段数放宽到 1–3
    idRe: (prefix, flags = 'g') =>
      safe(`\\b${escapeLiteral(prefix)}-\\d{1,3}(?:-\\d{1,3})?\\b`, 'trace 编号前缀', flags),
    // 表格行首的编号（可选反引号）
    rowIdRe: (prefix) =>
      safe(`^\\|\\s*\`?(${escapeLiteral(prefix)}-\\d{1,3}(?:-\\d{1,3})?)\`?\\s*\\|`),
    caseNameRe: safe(config.trace.caseName, 'trace.caseName'),
    casesRe: safe(config.trace.casesPattern, 'trace.casesPattern', 's'),
    // 事件流留痕（psirt-check）
    psirt: config.psirt,
    psirtEnabled: Boolean(config.psirt.dir),
    psirtCaseRe: safe(config.psirt.caseName, 'psirt.caseName'),
    psirtBaselineRe: safe(config.psirt.baselinePattern, 'psirt.baselinePattern'),
    // audit 段：文档类型判定、首跑噪声、表头词、exit code 口径
    audit: config.audit,
    auditSectionProfile: config.audit.sectionProfile,
    auditDraftMaxSections: config.audit.draftMaxSections,
    auditFrontmatter: config.audit.frontmatter,
    // 寄存器类规则（RG-xx）生效的类型名。空数组＝不跑（老项目不受影响）。
    auditRegisterTypes: [...new Set(config.audit.registerTypes.map((s) => s.trim()).filter(Boolean))],
    // 章节组 → 额外词（已 trim、去空、去重）。audit 里按组把词并进标题正则。
    auditSectionWords: Object.fromEntries(
      Object.entries(config.audit.sectionWords || {}).map(([group, words]) => [
        group,
        [...new Set(words.map((w) => String(w).trim()).filter(Boolean))],
      ]),
    ),
    attributionColumnRe: safe(
      literalAlt(config.audit.headers.attribution),
      'audit.headers.attribution',
    ),
    roundColumnRe: safe(literalAlt(config.audit.headers.round), 'audit.headers.round'),
    openSectionRe: safe(literalAlt(config.audit.headers.openSection), 'audit.headers.openSection'),
    ledgerColumnWords: [].concat(...ledgerSetList(config.audit.headers.ledger)),
    ledgerColumnSets: ledgerSetList(config.audit.headers.ledger),
    failOn: config.audit.failOn,
  }
}

/**
 * 读配置。explicitPath 来自 --config；roots 按优先级给出「应该在哪儿找」的目录
 * （一般是被检查文档所在目录、当前目录）。返回的 baseDir 用于解析 docs 里的相对文件名。
 */
export function loadSpecConfig({ explicitPath, roots = [] } = {}) {
  const candidates = []
  if (explicitPath) candidates.push(resolve(explicitPath))
  for (const root of roots) {
    if (!root) continue
    candidates.push(join(resolve(root), CONFIG_FILENAME))
    candidates.push(join(resolve(root), 'product-spec', CONFIG_FILENAME))
  }
  const tried = []
  const seen = new Set()
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue
    seen.add(candidate)
    tried.push(candidate)
    if (!existsSync(candidate)) continue
    let raw
    try {
      // 去掉 BOM：Windows 记事本/PowerShell 存出来的 UTF-8 常带 BOM，JSON.parse 会直接报错
      raw = JSON.parse(readFileSync(candidate, 'utf8').replace(/^\uFEFF/, ''))
    } catch (err) {
      throw new Error(T(`配置文件 ${candidate} 不是合法 JSON：${err.message}`, `config file ${candidate} is not valid JSON: ${err.message}`))
    }
    const config = mergeConfig(raw, candidate)
    return { config, sourcePath: candidate, baseDir: dirname(candidate), tried }
  }
  if (explicitPath) {
    throw new Error(T(`--config 指定的配置文件不存在：${resolve(explicitPath)}`, `--config points at a file that does not exist: ${resolve(explicitPath)}`))
  }
  const fallbackRoot = roots.find((r) => r)
  return {
    config: mergeConfig({}, null),
    sourcePath: null,
    baseDir: fallbackRoot ? resolve(fallbackRoot) : process.cwd(),
    tried,
  }
}

/**
 * 一行说明配置来源，脚本输出里带上它，读者才知道这次用的是谁的词表。
 * `t` 是 lib/i18n.mjs 的 makeT 产物；不传就按中文（老调用点不用改）。
 */
export function describeConfig(loaded, t = (zh) => zh) {
  if (loaded.sourcePath) return t(`配置：${loaded.sourcePath}`, `config: ${loaded.sourcePath}`)
  return t(
    `配置：默认值（在规格目录放一份 ${CONFIG_FILENAME} 可指定文档名与术语）`,
    `config: defaults (drop a ${CONFIG_FILENAME} into the spec directory to name its documents and terms)`,
  )
}

/** 从 argv 里取走 `--flag value`，返回取值与剩下的参数。 */
export function takeOption(argv, flag) {
  const index = argv.indexOf(flag)
  if (index === -1) return { value: undefined, rest: argv }
  const value = argv[index + 1]
  if (value === undefined || value.startsWith('-')) {
    throw new Error(`${flag} 后面缺少取值`)
  }
  return { value, rest: argv.filter((_, i) => i !== index && i !== index + 1) }
}
