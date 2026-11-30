#!/usr/bin/env node
/**
 * 问题前置解码（product-spec-brief 技能自带脚本）
 *
 * 收到一个产品规划类问题后，先回答四件事再做答：
 *   1. 这是什么类型的问题（决定该走哪套必答清单）
 *   2. 这类问题的必答项是什么（防止答得漂亮但漏项）
 *   3. 文档里已经定过什么、还开着什么（防止重答已被推翻的结论）
 *   4. 这类问题我以前错过什么（防止重复踩坑）
 *
 * 用法（输出语言：--lang zh|en，或 SPEC_LANG=en，或 _spec-config.json 的 locale.lang）：
 *   node brief.mjs "问题原文"
 *   node brief.mjs --spec <规格文档.md> "问题原文"
 *   node brief.mjs --spec <规格文档.md> --lang en "问题原文"
 *
 * 不给 --spec 时，依次找 20_规格定义.md、product-spec/20_规格定义.md、
 * 00_决策台账.md。全部找不到就跳过历史部分，不报错。
 *
 * 只读、零依赖。输出上限约 40 行。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { compile, describeConfig, loadSpecConfig, setConfigLang, takeOption } from '../../../lib/spec-config.mjs'
import { makeT, resolveLang, takeLang } from '../../../lib/i18n.mjs'

let argv
let configArg
let langArg
try {
  const noConfig = takeOption(process.argv.slice(2), '--config')
  const noLang = takeLang(noConfig.rest)
  argv = noLang.rest
  configArg = noConfig.value
  langArg = noLang.lang
} catch (err) {
  process.stderr.write(`${err.message}\n`)
  process.exit(2)
}

// 配置还没读，先按 --lang / SPEC_LANG 定语言；读到配置后再按 locale.lang 覆盖一次。
let t = makeT(resolveLang({ explicit: langArg }))
setConfigLang(t.lang)

if (argv.length === 0 || argv.includes('-h') || argv.includes('--help')) {
  process.stdout.write(
    t(
      '用法: node brief.mjs [--spec <规格文档.md>] [--config <_spec-config.json>] [--lang zh|en] "问题原文"\n',
      'usage: node brief.mjs [--spec <spec.md>] [--config <_spec-config.json>] [--lang zh|en] "question"\n',
    ),
  )
  process.exit(argv.length === 0 ? 2 : 0)
}

let specArg = null
const specIdx = argv.indexOf('--spec')
if (specIdx >= 0) {
  specArg = argv[specIdx + 1] ?? null
  argv.splice(specIdx, 2)
}
const question = argv.join(' ').trim()
if (!question) {
  process.stderr.write(t('缺少问题原文\n', 'the question text is missing\n'))
  process.exit(2)
}

// ---------------------------------------------------------------- 词表与类型

const LEXICON = [
  '封装', '接口', '尺寸', '成本', '模块', '部件', '安全', '信息安全', '功能安全',
  '存储', '采样', '通信', '总线', '客户', '场景', '用户', '电源', '隔离',
  '散热', '性能', '算力', '带宽', '延迟', '认证', '量产', '价格', '毛利', '工艺',
  '试产', '模具', '良率', '测试', '产线', '外设', '协议', '集成', '裁剪',
  'SKU', '物料', '档位', '冗余', '失效', '诊断', '时序', '功耗', '体积', '包络',
]

const TYPES = [
  {
    id: 'architecture',
    label: '架构 / 集成边界',
    labelEn: 'Architecture / integration boundary',
    re: /架构|集成|边界|模块|平台|总线|互联|内置|外挂|拆分|合并|迁移/i,
    must: [
      '这条边界把哪个失效域、哪段延迟、哪份成本一起圈了进来？',
      '圈进来的东西，客户原来用几个部件实现？省下的钱与增加的代价（面积/成本/工期）各是多少？',
      '如果不这样划，替代方案是什么？切换成本（改设计/改软件/重新认证）有多大？',
      '这个决定什么时候会反过来（什么条件成立就要重开）？',
    ],
    mustEn: [
      'Which failure domain, which latency budget and which cost does this boundary pull inside together?',
      'How many parts did the customer use for what is now inside the boundary? How much money is saved, and what does it cost (area / cost / schedule)?',
      'If the boundary were drawn differently, what is the alternative? How large is the switching cost (redesign / software change / recertification)?',
      'When does this decision flip back — which condition forces it to reopen?',
    ],
    traps: [
      '把「单项性能多高」当边界——边界由接口/存储/生态决定，峰值性能通常不是瓶颈',
      '只算硬件代价不算论证成本：多一个模块，隔离论证/时序预算/认证的账也一起变',
      '换了架构却没回头查哪些论证依赖旧架构（安全论证、时序预算、成本归属）',
    ],
    trapsEn: [
      'Treating "how high one metric goes" as the boundary — boundaries come from interfaces, storage and ecosystem; peak performance is usually not the bottleneck',
      'Counting only hardware cost, not argumentation cost: one more module also changes the isolation argument, the timing budget and the certification bill',
      'Changing the architecture without rechecking which arguments depend on the old one (safety argument, timing budget, cost attribution)',
    ],
  },
  {
    id: 'tradeoff',
    label: '选型 / 方案取舍',
    labelEn: 'Selection / design trade-off',
    re: /改成|换成|替代|对比|选哪个|方案|评估|要不要|值得/i,
    must: [
      '被换掉的东西，现在承担哪几件事？换完之后每一件都有人接吗？',
      '收益落在哪个指标上（成本/性能/进度/质量），代价落在哪个指标上？',
      '失效域、认证等级、供应链（可得性/报价/生命周期）各受什么影响？',
      '有没有第三种选择：不换、少换一半、或留到下一版？',
    ],
    mustEn: [
      'Which jobs does the thing being replaced do today? Is every one of them still covered afterwards?',
      'Which metric gains (cost / performance / schedule / quality), and which metric pays?',
      'How are the failure domain, the certification level and the supply chain (availability / quote / lifecycle) affected?',
      'Is there a third option: do not switch, switch half of it, or defer to the next revision?',
    ],
    traps: [
      '只比单一指标（通常比成本或性能），忽略失效域与认证',
      '拿一个未验证的外部可得性当已成立（供应商资质/认证包/关键工艺）',
      '忽略「一个平台只能有一个架构族」这类结构性约束，导致方案要另开平台',
    ],
    trapsEn: [
      'Comparing a single metric (usually cost or performance) and ignoring failure domain and certification',
      'Treating an unverified external availability as settled (supplier qualification / certification package / key process)',
      'Ignoring structural constraints such as "one platform carries one architecture family", so the option needs a second platform',
    ],
  },
  {
    id: 'capability',
    label: '能力归属 / 资源分工',
    labelEn: 'Capability placement / resource split',
    re: /还能|可以做|能做什么|承担|处理什么|用途|复用|兼职|余量|空闲|任务|能不能做/i,
    must: [
      '这项功能属于哪个域（功能安全 / 信息安全 / 应用 / 实时）？跨域会不会破坏两域隔离？',
      '它进不进快速闭环（响应时间预算之内）？进不进安全功能？单次需要多大缓冲与带宽？',
      '放进去之后，认证范围、测试用例、隔离论证各增加多少？这些不进成本表，但进 NRE 与进度。',
      '这个模块自己失效时，这项功能的失效后果是什么？它会不会把安全功能一起拖下去？',
      '它依赖的共享资源（内存、总线、时钟、算力）从哪来？会不会挤占主职（主职被挤，主职的实时性论证要重做）？',
    ],
    mustEn: [
      'Which domain does this function belong to (functional safety / cybersecurity / application / real time)? Does crossing domains break the isolation between them?',
      'Does it join the fast control loop (inside the response-time budget)? Does it become part of a safety function? How much buffer and bandwidth per invocation?',
      'Once it is in, how much do the certification scope, the test cases and the isolation argument grow? None of that shows in the cost table, but all of it shows in NRE and schedule.',
      'When this module itself fails, what is the failure consequence for this function? Can it drag the safety function down with it?',
      'Where do the shared resources it needs (memory, bus, clock, compute) come from? Will it crowd out the primary job (and if so, the primary job\'s real-time argument must be redone)?',
    ],
    traps: [
      '把余量当免费：加一项功能就扩大认证范围与测试面，成本不进成本表',
      '把「能做」当「该做」：功能归属由失效域与认证边界决定，不由资源空闲决定',
      '只看单一资源余量，忽略内存/总线/共享通道的争用',
    ],
    trapsEn: [
      'Treating headroom as free: one more function widens the certification scope and the test surface, and that cost never reaches the cost table',
      'Treating "can do" as "should do": placement is decided by failure domain and certification boundary, not by idle resources',
      'Looking at the headroom of one resource only, ignoring memory / bus / shared-channel contention',
    ],
  },
  {
    id: 'data',
    label: '数据 / 口径核实',
    labelEn: 'Data / basis check',
    re: /多少|数字|占比|成本|价格|NRE|来源|口径|实测|估算|预算/i,
    must: [
      '这个数是实测、datasheet、还是推演？来源写在哪一行？',
      '手算一遍：分项之和等不等于合计？单位与量纲一致吗？',
      '同一个数在文档别处出现过吗？几处口径是否一致？',
      '这个数的误差范围是多少？结论对它的敏感度有多高（结论会不会被它翻掉）？',
    ],
    mustEn: [
      'Is this number measured, from a datasheet, or inferred? On which line is the source recorded?',
      'Hand-check it: do the line items add up to the total? Are the units and dimensions consistent?',
      'Does the same number appear elsewhere in the document? Do the basis and wording agree?',
      'What is the error range of this number, and how sensitive is the conclusion to it (could it flip the conclusion)?',
    ],
    traps: [
      '把一种规格/场景的经验比例套到另一种上（比如把一个封装的经验值套到另一个）',
      '分项加起来不等于合计（差多少都要改，评审一眼就看出来）',
      '同一数字多处副本，改了一处忘另一处（尤其"十年内只会更宽松"这类结论句）',
    ],
    trapsEn: [
      'Carrying an empirical ratio from one spec or scenario over to another (for example one package\'s empirical value applied to a different package)',
      'Line items that do not sum to the total (any gap must be fixed; a reviewer spots it at once)',
      'One number copied in several places, one copy edited and the other forgotten (especially conclusion sentences like "it only gets looser within ten years")',
    ],
  },
  {
    id: 'review',
    label: '评审 / 风险预判',
    labelEn: 'Review / risk forecast',
    re: /评审|风险|短板|鸡肋|会被否|质疑|站不住|挑刺|怎么反驳/i,
    must: [
      '最可能被否的三个点是什么？每个点用哪个数支撑？',
      '对方会问「那你为什么不这样做」——答案是什么？',
      '如果只能改三件事，改哪三件？为什么是这三件？',
      '哪些短板是必须承认的（不承认反而更被动）？',
    ],
    mustEn: [
      'What are the three points most likely to be rejected? Which number backs each one?',
      'The reviewer will ask "then why not do it this way" — what is the answer?',
      'If only three things could change, which three? Why those three?',
      'Which weaknesses must be admitted outright (denying them leaves you worse off)?',
    ],
    traps: [
      '只列优点不列短板，评审替你列的时候更难堪',
      '短板写了但没有「建议」列，等于把问题丢回给评审',
      '把「装不下/拿不到/证不出」三类硬伤混在一般风险里，被当成没想清楚',
    ],
    trapsEn: [
      'Listing only strengths and no weaknesses; it is worse when the reviewer writes them for you',
      'Writing the weaknesses but no "recommendation" column, which hands the problem back to the reviewer',
      'Mixing the three hard blockers (does not fit / cannot get / cannot prove) into ordinary risks, which reads as unclear thinking',
    ],
  },
  {
    id: 'business',
    label: '商业 / 量产',
    labelEn: 'Business / volume production',
    re: /客户|市场|价格|毛利|BOM|量产|订单|竞品|定价|回收|NRE/i,
    must: [
      '目标客户是谁？他的替代品是什么？切换要改什么？',
      '单位成本、售价、毛利、NRE 回收年数各是多少？依据是什么？',
      '年用量的依据是什么（客户产能/项目数/份额）？拿不到就说拿不到',
      '哪些数字是外部不可得的？缺它们会让结论变成什么强度？',
    ],
    mustEn: [
      'Who is the target customer? What is the alternative today? What must change for them to switch?',
      'What are the unit cost, the price, the gross margin and the NRE payback period, and what is each based on?',
      'What is the annual volume based on (customer capacity / number of projects / share)? If it is unavailable, say so.',
      'Which numbers are not obtainable externally? Without them, how strong can the conclusion be?',
    ],
    traps: [
      '用"量级正确"掩盖"没有年用量"——回收年数只有量级意义时要明说',
      '把 NRE 当一次性成本，忽略认证/软件/FAE 的持续投入',
      '拿竞品目录价当成交价',
    ],
    trapsEn: [
      'Using "the order of magnitude is right" to hide "there is no annual volume" — say so when the payback period is only an order-of-magnitude figure',
      'Treating NRE as a one-off cost and ignoring the ongoing certification / software / FAE effort',
      'Taking a competitor\'s list price as the actual transaction price',
    ],
  },
  {
    id: 'meta',
    label: '元问题 / 自省',
    labelEn: 'Meta question / self-review',
    re: /你|插件|为什么|评价|怎么想|是否帮|有没有用|介入/i,
    must: [
      '这个问题问的是「事实」还是「我的判断」？两者要分开答。',
      '我这次做对/做错了什么？有没有可验证的证据（文件、行号、数字）？',
      '如果工具/方法帮上了，帮在哪一步？没帮上的是哪一步？',
      '下一次遇到同类问题，我该多做哪一个动作？',
    ],
    mustEn: [
      'Does this question ask for a fact or for my judgement? Answer the two separately.',
      'What did I get right and wrong this time? Is there verifiable evidence (file, line number, number)?',
      'If the tool or the method helped, at which step? Which step did it not help with?',
      'Next time I meet the same kind of question, which single action should I add?',
    ],
    traps: [
      '把"工具参与了流程"说成"工具改变了结论"——要区分介入与生效',
      '只报命中数不报漏检数，等于自评虚高',
      '把系统性问题说成偶发失误，导致下次照犯',
    ],
    trapsEn: [
      'Reporting "the tool took part in the process" as "the tool changed the conclusion" — separate involvement from effect',
      'Reporting only hits and not misses, which inflates the self-assessment',
      'Calling a systematic problem an occasional slip, so it happens again next time',
    ],
  },
]

const score = (t) => (question.match(t.re) ?? []).length
let type = TYPES.reduce((best, t) => (score(t) > score(best) ? t : best), TYPES[0])
if (score(type) === 0) type = TYPES.find((t) => t.id === 'data')

// ---------------------------------------------------------------- 关键词抽取

const terms = new Set()
for (const w of LEXICON) if (question.includes(w)) terms.add(w)
for (const m of question.matchAll(/[A-Za-z][A-Za-z0-9+.\-]{1,12}/g)) {
  const w = m[0]
  if (!/^(node|mjs|the|and|for|with)$/i.test(w)) terms.add(w)
}
for (const m of question.matchAll(/\d+(?:\.\d+)?\s*(?:nm|mm|mm²|pin|MHz|GHz|W|MB|KB|GB|V|A|%|h)/gi)) {
  terms.add(m[0].replace(/\s+/g, ''))
}
// 问题里没有可检索的词（"评审会怎么否"这类）时，用该类型自己的锚词兜底。
if (terms.size === 0) {
  const fallback = {
    architecture: ['模块', '边界', '集成'],
    tradeoff: ['方案', '评估', '替代'],
    data: ['成本', '预算', '口径'],
    review: ['短板', '评审', '建议'],
    business: ['客户', '价格', 'NRE'],
    meta: ['决策', '插件', '答复'],
  }[type.id]
  for (const w of fallback ?? []) terms.add(w)
}

// ---------------------------------------------------------------- 历史检索

let specCfg
try {
  specCfg = loadSpecConfig({
    explicitPath: configArg,
    roots: [specArg ? dirname(resolve(specArg)) : null, process.cwd()],
  })
} catch (err) {
  process.stderr.write(`${err.message}\n`)
  process.exit(2)
}
// 配置到手后，让 locale.lang 有机会覆盖 --lang / SPEC_LANG 之上的默认值。
t = makeT(resolveLang({ explicit: langArg, config: specCfg.config }))
setConfigLang(t.lang)
const cfg = compile(specCfg.config)

const findSpec = () => {
  if (specArg) return resolve(specArg)
  const cwd = process.cwd()
  const guesses = [
    cfg.docs.spec,
    `product-spec/${cfg.docs.spec}`,
    cfg.docs.explore,
    `product-spec/${cfg.docs.explore}`,
  ]
  for (const g of guesses) {
    const p = resolve(cwd, g)
    if (existsSync(p)) return p
  }
  return null
}

const specPath = findSpec()
const decisions = []
const openItems = []
if (specPath) {
  const specLines = readFileSync(specPath, 'utf8').split(/\r?\n/)
  const hits = []
  specLines.forEach((line, i) => {
    if (!line.trim() || line.trim().length < 8) return
    if (/^#/.test(line.trim()) && line.trim().length < 12) return
    let n = 0
    for (const t of terms) if (line.includes(t)) n++
    if (n === 0) return
    hits.push({ line: i + 1, text: line.trim(), n })
  })
  const DECISION = /决策|定为|定案|改为|否决|不采用|红线|默认|Round\s*\d+|取舍|锁定/
  const OPEN = /待验证|开放问题|待定|截止|V-\d{2}|^\|\s*\d+\s*\|/
  // 表格行与短条目优先：整段散文命中关键词说明不了「已定过什么」。
  const prefersRow = (h) => (/^\|/.test(h.text) || /^[-*]\s/.test(h.text) ? 1 : 0)
  const rank = (a, b) => b.n - a.n || prefersRow(b) - prefersRow(a) || a.text.length - b.text.length
  const isOpen = (h) => OPEN.test(h.text) && !DECISION.test(h.text)
  const openSet = new Set(hits.filter(isOpen).sort(rank).slice(0, 40).map((h) => h.line))
  for (const h of hits.filter(isOpen).sort(rank).slice(0, 40)) openItems.push(h)
  for (const h of hits.filter((h) => DECISION.test(h.text) && !openSet.has(h.line)).sort(rank).slice(0, 40)) {
    decisions.push(h)
  }
  // 评审类、元问题类提问往往没有「决策行」可对账，退一步给最相关的段落，好过给空表。
  if (decisions.length === 0) {
    for (const h of hits.filter((h) => !openSet.has(h.line)).sort(rank).slice(0, 4)) {
      decisions.push({ ...h, fallback: true })
    }
  }
}

const top = (arr, k) => arr.sort((a, b) => b.n - a.n).slice(0, k)
const clip = (s, n = 96) => (s.length > n ? `${s.slice(0, n)}…` : s)

// ---------------------------------------------------------------- 输出

const out = []
out.push(t(`■ 问题类型：${t(type.label, type.labelEn)}`, `■ Question type: ${t(type.label, type.labelEn)}`))
out.push('')
out.push(
  t(
    `■ 必答清单（${type.must.length} 项，缺一项就是漏答）`,
    `■ Must answer (${type.must.length} items; missing one means an incomplete answer)`,
  ),
)
type.must.forEach((m, i) => out.push(`  ${i + 1}. ${t(m, type.mustEn[i])}`))

if (specPath) {
  const d = top(decisions, 6)
  const o = top(openItems, 5)
  const docName = specPath.split(/[\\/]/).pop()
  out.push('')
  out.push(t(`■ 已经定过的（${docName}）`, `■ Settled earlier (${docName})`))
  if (d.length === 0) out.push(t('  （没有与本次问题直接相关的历史决策）', '  (no earlier decision directly related to this question)'))
  for (const h of d)
    out.push(
      `  L${h.line} ${clip(h.text)}${h.fallback ? t('  ← 相关段落，非决策行', '  ← related passage, not a decision line') : ''}`,
    )
  out.push('')
  out.push(t('■ 还开着的（做答前先确认是否已被回答）', '■ Still open (check whether it has been answered before replying)'))
  if (o.length === 0) out.push(t('  （没有直接相关的开放项）', '  (no directly related open item)'))
  for (const h of o) out.push(`  L${h.line} ${clip(h.text)}`)
} else {
  out.push('')
  out.push(
    t(
      '■ 历史检索：未找到规格文档（可用 --spec 指定），本次跳过对账',
      '■ History check: no spec document found (pass --spec), reconciliation skipped',
    ),
  )
}

out.push('')
out.push(t('■ 这类问题我以前错过的', '■ How I got this kind of question wrong before'))
type.traps.forEach((trap, i) => out.push(`  - ${t(trap, type.trapsEn[i])}`))

out.push('')
out.push(t('■ 答复骨架（顺序别换）', '■ Answer skeleton (keep this order)'))
out.push(
  t(
    '  1. 结论一句话  2. 依据分级（✅实测 / 🔵二手 / 📐推演 / 🚫未取得）',
    '  1. Conclusion in one sentence  2. Evidence grade (✅ measured | 🔵 second-hand | 📐 inferred | 🚫 unavailable)',
  ),
)
out.push(
  t(
    '  3. 代价与失效域  4. 我不知道的  5. 如果我错了：最可能错在哪、什么证据能推翻',
    '  3. Cost and failure domain  4. What I do not know  5. If I am wrong: where most likely, and what evidence would overturn it',
  ),
)

process.stdout.write(`${out.join('\n')}\n`)
