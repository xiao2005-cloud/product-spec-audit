#!/usr/bin/env node
// fact-guard.mjs —— 跨文档「事实对账」检查器
//
// 解决的问题：同一个事实（尺寸、基址、上限…）在多个文档里各有一份副本，
// 副本之间没有任何机械对账，于是拆模型 / 改名 / 改数字时总有几句留在原地，
// 后来的人（或下一轮的自己）又从这些化石句里抄出新错误。
//
// 做法：把「实体 → 允许的事实值 + 禁配动作」写进一份 _facts.json（单一来源），
// 本脚本扫全库 md，按「同格就近」把数字/地址绑到实体上，与事实表比对。
// 没写进事实表的实体不做精确检查，但 --suggest 会列出候选供人工确认。
//
// 用法:
//   node fact-guard.mjs .                       # 扫目录下所有 *.md（递归，跳过 _v1 等历史快照）
//   node fact-guard.mjs 20_规格定义.md 76_*.md   # 只扫指定文件
//   node fact-guard.mjs . --facts _facts.json    # 指定事实表（默认在扫描目录找 _facts.json）
//   node fact-guard.mjs . --suggest              # 只输出「候选实体」供扩充 _facts.json
//   node fact-guard.mjs . --json                 # 机器可读输出
//   node fact-guard.mjs . --lang en              # 英文输出（也可用 SPEC_LANG=en 或 _spec-config.json 的 locale.lang）
//
// 退出码：0 = 无 ❌（--fail-on warn 时连 ⚠️ 也没有）；1 = 有 ❌（或按 --fail-on 口径到线）；2 = 用法/配置错误
// --fail-on error|warn|never：只有达到这一级才返回 1；默认取 _spec-config.json 的 audit.failOn（error）。
//
// 三条规则的边界（故意保守，宁可漏报也不制造噪声）：
//   FX-01 尺寸：只认「实体名紧邻（同格内 ≤12 字符）的尺寸」，且必须落在 sizes 允许集里
//   FX-02 基址：同上，≤20 字符；成对出现的区间端点（0xA–0xB）不算基址，跳过
//   FX-03 动作：禁配动作只在「同格内距该动作最近的实体」上判定，不做全文共现
//   FX-05 引用：契约档（文件名前缀见配置 facts.implDocs）里地址只许引用单源，不许写字面量
//   FX-07 编号族：每个编号族的定义行只许出现在登记册（_facts.json 的 numbering.families）声明的
//        owner 文件里，别处只许写指针行（含「指针 / 详见 / 见 / →」）。判据：同一个编号只能有一个定义行。
//   FX-06 引文：台账里「原文关键句（逐字截取）」必须能在声明的抽件里逐字命中（配置 extracts.*）
//        来源靠「所在小节标题 + 同行的出处/来源列」认，索引里 file 留空＝该来源没有可用抽件（如扫描件）
// 结论：写进 _facts.json 的实体是「零噪声断言」；没写进去的靠 --suggest 逐步纳管。

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { resolve, join, basename, relative, dirname, isAbsolute } from 'node:path'
import { compile, describeConfig, exitCodeFor, isSkippedDir, loadSpecConfig, setConfigLang, takeOption } from '../../../lib/spec-config.mjs'
import { makeT, resolveLang, takeLang } from '../../../lib/i18n.mjs'

let argv
let configArg
let failOnArg
let langArg
try {
  let taken = takeOption(process.argv.slice(2), '--config')
  argv = taken.rest
  configArg = taken.value
  taken = takeOption(argv, '--fail-on')
  failOnArg = taken.value
  argv = taken.rest
  taken = takeLang(argv)
  langArg = taken.lang
  argv = taken.rest
} catch (err) {
  console.error(err.message)
  process.exit(2)
}

// 配置还没读，先按 --lang / SPEC_LANG 定语言；读到配置后再按 locale.lang 覆盖一次。
let t = makeT(resolveLang({ explicit: langArg }))
setConfigLang(t.lang)

// 帮助全文逐行双语：中文原文在前、英文在后，一行对一行，不合并成一段。
const USAGE = [
  t(
    '用法: node fact-guard.mjs <目录|文件...> [--facts <事实表>] [--suggest] [--json] [--config <_spec-config.json>] [--lang zh|en]',
    'usage: node fact-guard.mjs <dir|files...> [--facts <facts table>] [--suggest] [--json] [--config <_spec-config.json>] [--lang zh|en]',
  ),
  '',
  t(
    '事实表格式（默认文件名 _facts.json，可用本包配置 docs.facts 改；完整示例见包根 facts.example.json）:',
    "facts table format (default filename _facts.json, change it with this package's docs.facts; full example: facts.example.json in the package root):",
  ),
  '{',
  t('  "note": "单源说明",', '  "note": "single-source note",'),
  '  "entities": {',
  t('    "某实体": {', '    "some_entity": {'),
  t('      "aliases": ["别名1", "别名2"],', '      "aliases": ["alias1", "alias2"],'),
  t(
    '      "sizes": ["8KB"],           // 允许出现的尺寸（可省；按量纲取名：sizes/scales/forbidValues/forbidScales）',
    '      "sizes": ["8KB"],           // allowed sizes (optional; name by dimension: sizes/scales/forbidValues/forbidScales)',
  ),
  t(
    '      "bases": ["0x40000000"],    // 允许出现的基址（可省）',
    '      "bases": ["0x40000000"],    // allowed base addresses (optional)',
  ),
  t(
    '      "forbidActions": ["导出密钥"],  // 这些动作不可能由该实体执行',
    '      "forbidActions": ["export key"],  // actions this entity can never perform',
  ),
  t(
    '      "source": "地址映射 §某行"      // 出处，报错时随消息打印',
    '      "source": "address map §some row"      // provenance, printed with the message',
  ),
  '    }',
  '  },',
  t(
    '  "numbering": {                  // 编号族的归属（FX-07 用；省略＝不查这条）',
    '  "numbering": {                  // who owns each numbering family (used by FX-07; omit = rule not checked)',
  ),
  t(
    '    "pointerWords": ["指针", "详见", "参见", "见", "→"],',
    '    "pointerWords": ["pointer", "see also", "see", "→"],',
  ),
  '    "families": [',
  '      { "id": "X", "re": "X-\\d{2}", "owners": ["20_规格定义.md", "14_追溯矩阵.md"],',
  t(
    '        "exclude": ["R0", "R1"] }   // exclude：首格是这些值的行不算定义行（同形不同义，如核名）',
    '        "exclude": ["R0", "R1"] }   // exclude: rows whose first cell is one of these are not definition rows (same shape, different meaning, e.g. a core name)',
  ),
  '    ]',
  '  }',
  '}',
].join('\n')

if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE)
  process.exit(argv.length === 0 ? 2 : 0)
}
const asJson = argv.includes('--json')
const suggestOnly = argv.includes('--suggest')
const factsArgIdx = argv.indexOf('--facts')
const factsArg = factsArgIdx >= 0 ? argv[factsArgIdx + 1] : null
const targets = argv.filter((a, i) => !a.startsWith('-') && !(factsArgIdx >= 0 && i === factsArgIdx + 1))

const SKIP_FILE = [/(^|[\\/])[^\\/]*_v\d+\.md$/i, /[\\/]_archive[\\/]/]
// 这些文档里出现「旧口径」是正常的，命中降级为提醒而不是错误；文件名来自本包配置
let HISTORY_DOC = []

const files = []
const walk = (p) => {
  const st = statSync(p, { throwIfNoEntry: false })
  if (!st) return
  if (st.isDirectory()) {
    for (const name of readdirSync(p)) {
      if (isSkippedDir(name)) continue
      walk(join(p, name))
    }
  } else if (/\.md$/i.test(p) && !SKIP_FILE.some((re) => re.test(p))) {
    files.push(p)
  }
}
for (const target of targets) walk(resolve(target))

let spec
try {
  spec = loadSpecConfig({
    explicitPath: configArg,
    roots: targets.map((t) => {
      const p = resolve(t)
      return statSync(p, { throwIfNoEntry: false })?.isDirectory() ? p : dirname(p)
    }),
  })
} catch (err) {
  console.error(err.message)
  process.exit(2)
}
t = makeT(resolveLang({ explicit: langArg, config: spec.config }))
setConfigLang(t.lang)
const cfg = compile(spec.config)
HISTORY_DOC = cfg.historyDocRe

const factsName = cfg.docs.facts
let factsPath = factsArg
  ? resolve(factsArg)
  : (() => {
      for (const target of targets) {
        const p = resolve(target)
        const cand = statSync(p, { throwIfNoEntry: false })?.isDirectory() ? join(p, factsName) : join(dirname(p), factsName)
        if (existsSync(cand)) return cand
      }
      return null
    })()

// 没有事实表不是错误：新项目第一次跑一定没有。这时把「依赖实体清单」的检查
// （FX-01 尺寸/基址/动作、FX-02 容量归属、FX-07 编号族）明说成跳过，
// 其余检查（FX-05 契约档地址、FX-06 引文）照常跑——它们不读事实表。
let hasFacts = Boolean(factsPath && existsSync(factsPath))
// 哪些「事实类」规则这次没跑。结论行要带上它：三条规则全跳过却写「对账：通过」，
// 等于把「没查」说成「查过没问题」。
const skippedFactRules = []
if (!hasFacts) {
  skippedFactRules.push('FX-01', 'FX-02', 'FX-07')
  factsPath = join(spec.baseDir ?? dirname(resolve(targets[0] ?? process.cwd())), factsName)
  console.log(
    t(
      `跳过：FX-01 / FX-02 / FX-07（没有事实表 ${factsName}${factsArg ? `（指定了 ${factsArg}）` : '（扫描目录里没有）'}：没有实体清单就没有可对账的尺寸、基址与编号族；用 spec-init --mode write 可生成一份空骨架）`,
      `skipped: FX-01 / FX-02 / FX-07 (no facts table ${factsName}${factsArg ? ` (${factsArg} was named)` : ' (none in the scanned directory)'}: without an entity list there are no sizes, base addresses or numbering families to reconcile; spec-init --mode write can generate an empty skeleton)`,
    ),
  )
}
const facts = hasFacts ? JSON.parse(readFileSync(factsPath, 'utf8')) : {}
const addrOwner = new Map(Object.entries(facts.addressMap ?? {}).map(([b, who]) => [normAddr(String(b).replace(/^0x/i, '')), who]))
const capOwner = new Map(Object.entries(facts.capacities ?? {}).map(([sz, who]) => [normSizeStr(sz), [].concat(who)]))
const entities = Object.entries(facts.entities ?? {}).map(([name, f]) => ({
  name,
  aliases: (f.aliases ?? [name]).map(String),
  sizes: new Set((f.sizes ?? (f.size ? [f.size] : [])).map((s) => normSizeStr(s))),
  bases: new Set((f.bases ?? (f.base ? [f.base] : [])).map((b) => normAddr(b.replace(/^0x/i, '')))),
  forbidValues: new Set((f.forbidValues ?? []).map((s) => normSizeStr(s)).filter((v) => v != null)),
  forbidBases: new Set((f.forbidBases ?? []).map((b) => normAddr(String(b).replace(/^0x/i, '')))),
  forbidActions: f.forbidActions ?? [],
  scales: new Set((f.scales ?? []).map((s) => normSizeStr(s)).filter((v) => v != null)),
  forbidScales: new Set((f.forbidScales ?? []).map((s) => normSizeStr(s)).filter((v) => v != null)),
  source: f.source ?? '_facts.json',
}))

const SIZE_RE = /(\d+(?:\.\d+)?)\s*(GB|MB|KB|kB|B)\b/g
const ADDR_RE = /0x([0-9A-Fa-f][0-9A-Fa-f_]{5,9})/g
const DASH = /[–—~～-]|至/

function normSize(n, unit) {
  const mult = { B: 1, KB: 1024, kB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 }[unit] ?? 1
  return Math.round(parseFloat(n) * mult)
}
function normSizeStr(s) {
  const m = String(s).match(/(\d+(?:\.\d+)?)\s*(GB|MB|KB|kB|B)/)
  return m ? normSize(m[1], m[2]) : null
}
function fmtBytes(bytes) {
  for (const [u, m] of [['GB', 1024 ** 3], ['MB', 1024 ** 2], ['KB', 1024]]) {
    if (bytes >= m && bytes % m === 0) return `${bytes / m}${u}`
  }
  return `${bytes}B`
}
function normAddr(hex) { return '0x' + hex.replace(/_/g, '').toUpperCase().replace(/^0+(?=.)/, '') }
const aliasRe = (a) =>
  /^[A-Za-z0-9_]+$/.test(a)
    ? new RegExp(`(?<![A-Za-z0-9_])${a}(?![A-Za-z0-9_])`, 'g')
    : new RegExp(a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')

/** 把一行按 | 切成格，逐格做归属判定：同一格里「就近」才是真的就近 */
const cellsOf = (line) => {
  const out = []
  let start = 0
  for (let i = 0; i <= line.length; i++) {
    if (i === line.length || line[i] === '|') {
      out.push({ text: line.slice(start, i), at: start })
      start = i + 1
    }
  }
  return out
}

const entityHits = (cell) => {
  const hits = []
  for (const e of entities) {
    for (const a of e.aliases) {
      for (const m of cell.text.matchAll(aliasRe(a))) hits.push({ entity: e, at: m.index, len: m[0].length })
    }
  }
  return hits.sort((x, y) => x.at - y.at)
}

const nearestWithin = (hits, pos, maxDist) => {
  let best = null
  for (const h of hits) {
    const d = h.at < 0 ? pos + 2 : (h.at <= pos ? pos - (h.at + h.len) : h.at - pos)
    if (d <= maxDist && (!best || d < best.d)) best = { h, d }
  }
  return best ? best.h.entity : null
}

// 「64KB ITCM + 128KB DTCM」这种并列写法里，尺寸属于紧跟其后的那个实体。
// 后随距离 ≤4 时优先按后随判，否则退回前邻最近。
const entityFor = (hits, pos, maxDist, afterMax = 4) => {
  let best = null
  for (const h of hits) {
    if (h.at <= pos) continue
    const d = h.at - pos
    if (d <= afterMax && (!best || d < best.d)) best = { h, d }
  }
  if (best) return best.h.entity
  return nearestWithin(hits, pos, maxDist)
}

const findings = []
const seen = new Set()
const add = (level, rule, file, line, message) => {
  const key = `${file}:${line}:${rule}:${message}`
  if (seen.has(key)) return
  seen.add(key)
  findings.push({ level, rule, file: relative(process.cwd(), file), line, message })
}
const levelFor = (file) => (HISTORY_DOC.some((re) => re.test(basename(file))) ? '⚠️' : '❌')

const suggestions = new Map()
const TOKEN_RE = /(?<![A-Za-z0-9_])([A-Z][A-Z0-9_]{2,15})(?![A-Za-z0-9_])/g // 通用大写标识符，不依赖事实表

for (const file of files) {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/)
  lines.forEach((line, i) => {
    const n = i + 1
    if (!line.trim()) return
    if (/fg-off/.test(line)) return // 行内声明：本行引用的是错例/历史原样，跳过对账
    // FX-05：实现契约档里不得出现地址字面量（哪些文件算契约档由配置 facts.implDocs 给）。
    // 判据：地址的唯一来源是事实表（与项目自己的地址构建脚本）；
    // 契约档里写死一个地址，就等于在「单源」旁边造了第二份副本。
    // 尺寸字面量不在此列——散文里说「24KB 的 ROM」是必要的交流，地址才是硬契约。
    // 哨兵值也不是地址：0xDEAD00xx / 0xFFFFFFFF / 0xBEEF… 这类「毒值 / 掩码 / 未初始化标记」
    // 写进契约档正是为了让它们可辨认，把它们当成地址副本只会制造噪声。
    if (cfg.isImplDoc(basename(file))) {
      for (const m of line.matchAll(/0x[0-9A-Fa-f]{6,8}/g)) {
        const after = line.slice(m.index + m[0].length, m.index + m[0].length + 2)
        if (/^0x(?:DEAD|BEEF|CAFE|FEED|BADD|BAD0|FFFF|A5A5|5A5A)/i.test(m[0]) || /^[xX]{2}$/.test(after)) continue
        add(
          '❌',
          'FX-05',
          file,
          n,
          t(
            `实现契约档里出现了地址字面量 ${m[0]}——地址只许引用（${cfg.addressSourceHint}），不许复写`,
            `an address literal ${m[0]} appears in an implementation contract document — addresses may only be referenced (${cfg.addressSourceHint}), never copied`,
          ),
        )
      }
    }
    let lastSingle = null // 上一格的「唯一实体」——表格行读法：主语常常只写在第一格
    for (const cell of cellsOf(line)) {
      const own = entityHits(cell)
      let hits = own
      if (own.length === 0 && lastSingle) hits = [{ entity: lastSingle, at: -2, len: 0 }]
      const distinct = new Set(hits.map((h) => h.entity.name))
      lastSingle = distinct.size === 1 ? hits[0].entity : null
      if (hits.length === 0) continue

      for (const m of cell.text.matchAll(SIZE_RE)) {
        const got = normSize(m[1], m[2])
        // 通用候选：尺寸前面 12 字符内的大写 token（不要求已在事实表里）
        const head = cell.text.slice(Math.max(0, m.index - 14), m.index)
        for (const tk of head.matchAll(TOKEN_RE)) {
          const name = tk[1]
          if (!suggestions.has(name)) suggestions.set(name, new Set())
          suggestions.get(name).add(fmtBytes(got))
        }
        const owner = entityFor(hits, m.index, 12)
        if (!owner) continue
        if (!suggestions.has(owner.name)) suggestions.set(owner.name, new Set())
        suggestions.get(owner.name).add(fmtBytes(got))
        // 容量归属只在「定义式紧邻」时判（`HIRAM 128KB` / `HIRAM（128KB）`），
        // 且该格必须只有一个实体：散文里「不拷 SRAM」「AON RAM 4KB 与 RRAM 保留」
        // 这类并列句一旦参与判定就全是误报。
        const capWho = capOwner.get(got)
        const capHit = own.length === 1 ? entityFor(own, m.index, 3) : null
        if (capWho && capHit && !capWho.includes(capHit.name)) {
          add(
            levelFor(file),
            'FX-01',
            file,
            n,
            t(
              `${capHit.name} 被写成了 ${m[0]}，但 ${fmtBytes(got)} 是 ${capWho.join(' / ')} 的容量（源：${capHit.source}）`,
              `${capHit.name} is written as ${m[0]}, but ${fmtBytes(got)} is the capacity of ${capWho.join(' / ')} (source: ${capHit.source})`,
            ),
          )
        } else if (owner.forbidScales.has(got)) {
          add(
            levelFor(file),
            'FX-04',
            file,
            n,
            t(
              `${owner.name} 的模块规模被写成了 ${m[0]}，但它量级是 ${[...owner.scales].map(fmtBytes).join(' / ') || '（未登记）'}（源：${owner.source}）`,
              `${owner.name} is written with module scale ${m[0]}, but its scale is ${[...owner.scales].map(fmtBytes).join(' / ') || '(not registered)'} (source: ${owner.source})`,
            ),
          )
        } else if (owner.forbidValues.has(got)) {
          add(
            levelFor(file),
            'FX-01',
            file,
            n,
            t(
              `${owner.name} 被写成了 ${m[0]}，但那是别的实体的尺寸——它的容量是 ${[...owner.sizes].map(fmtBytes).join(' / ') || '（未登记）'}（源：${owner.source}）`,
              `${owner.name} is written as ${m[0]}, but that is another entity's size — its capacity is ${[...owner.sizes].map(fmtBytes).join(' / ') || '(not registered)'} (source: ${owner.source})`,
            ),
          )
        }
      }

      for (const m of cell.text.matchAll(ADDR_RE)) {
        const before = cell.text.slice(Math.max(0, m.index - 2), m.index)
        const after = cell.text.slice(m.index + m[0].length, m.index + m[0].length + 2)
        if (DASH.test(before) || DASH.test(after)) continue // 区间端点，不是基址
        const owner = entityFor(hits, m.index, 20)
        if (!owner) continue
        const key = normAddr(m[1])
        // 不用 addressMap 做反向断言：散文里「某实体在 0x1200_0000 写 80 B」
        // 与「另一实体的基址是 0x1200_0000」在文本形态上无法区分，做了全是误报。
        // addressMap 只作为文档与 forbidBases 的来源保留。
        if (owner.forbidBases.size && owner.forbidBases.has(key)) {
          add(
            levelFor(file),
            'FX-02',
            file,
            n,
            t(
              `${owner.name} 被写成了 ${m[0]}，但那是别的实体的基址——它在 ${[...owner.bases].join(' / ') || '（未登记）'}（源：${owner.source}）`,
              `${owner.name} is written as ${m[0]}, but that is another entity's base address — it sits at ${[...owner.bases].join(' / ') || '(not registered)'} (source: ${owner.source})`,
            ),
          )
        }
      }

      for (const h of hits) {
        if (h.entity.forbidActions.length === 0) continue
        for (const act of h.entity.forbidActions) {
          let from = 0
          for (;;) {
            const at = cell.text.indexOf(act, from)
            if (at < 0) break
            from = at + act.length
            const owner = nearestWithin(hits, at, 40)
            if (owner !== h.entity) continue
            add(
              levelFor(file),
              'FX-03',
              file,
              n,
              t(
                `${h.entity.name} 被写成了「${act}」的执行者，但「${act}」不属于它（源：${h.entity.source}）`,
                `${h.entity.name} is written as the actor of "${act}", but "${act}" is not its action (source: ${h.entity.source})`,
              ),
            )
          }
        }
      }
    }
  })
}

// ---------- FX-06 引文可验：台账里「逐字截取」的原文，必须能在抽件里原样找到 ----------
// 台账是最容易被当成证据引用的文档，也最容易失真：引文被顺手改写一两个词、
// 抽件换了版本、或者整句是凭记忆写的，肉眼都看不出来。
// 做法：把每行引文按 … / ... 切段，逐段在「该小节标题指向的抽件」里找字面子串。
// 边界：只核字面、不核页码（页码口径各项目自己声明，规则只把声明写进报告）；
//       小节标题没指向任何已声明抽件的行不猜，只计数。
const FX06_QUOTE_COL = /原文关键句|逐字截取|原文引|引文|原文（摘）|原文摘录/
const FX06_SOURCE_COL = /出处|来源|引自|依据文档/
const fx06 = {
  rows: 0,
  fragments: 0,
  strict: 0,
  loose: 0,
  approx: 0,
  partial: 0,
  missing: 0,
  missingOcr: 0,
  unattributed: 0,
  noExtract: 0,
  docs: 0,
  sources: 0,
  unreadable: [],
}
const fx06NoExtract = new Map()
const normQuote = (s) =>
  s
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u00A0\u2007\u202F]/g, ' ')
    .replace(/\*\*|`/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

if (cfg.extracts.dir) {
  const extractDir = isAbsolute(cfg.extracts.dir) ? cfg.extracts.dir : join(spec.baseDir, cfg.extracts.dir)
  const docMap = []
  const indexPath = join(extractDir, cfg.extracts.index)
  if (existsSync(indexPath)) {
    try {
      const raw = JSON.parse(readFileSync(indexPath, 'utf8').replace(/^\uFEFF/, ''))
      for (const item of Array.isArray(raw) ? raw : raw.documents ?? []) {
        // file 留空的条目也要收下：它声明的是「这个来源我认得，但没有可用抽件」
        // （典型：标准原册是扫描件、无文本层）。丢掉它，这些行的引文会被错算成「未声明的来源」。
        if (!item || !item.match) continue
        docMap.push({
          match: String(item.match),
          file: item.file ? String(item.file) : '',
          note: item.note ? String(item.note) : '',
          // ocr: true 表示这份抽件是扫描件 OCR 出来的。它同时改变两件事：
          // 容错默认放宽（OCR 一定有错字），以及「找不到」只报 ⚠️ 不报 ❌——
          // OCR 会把整行吃掉（版式里被图盖住的文字、跨栏断行），
          // 所以「OCR 文本里找不到」不等于「引文被改写过」。查到是证据，查不到不是。
          ocr: Boolean(item.ocr),
        })
      }
    } catch (err) {
      add(
        '⚠️',
        'FX-06',
        indexPath,
        0,
        t(
          `抽件索引读不了（${err.message}），FX-06 本次跳过`,
          `the extract index cannot be read (${err.message}); FX-06 skipped this run`,
        ),
      )
    }
  } else if (existsSync(extractDir)) {
    // 没有索引就退回约定：抽件目录里每个 .txt/.md 的文件名即来源名
    for (const name of readdirSync(extractDir)) {
      if (/\.(txt|md)$/i.test(name)) docMap.push({ match: name.replace(/\.(txt|md)$/i, ''), file: name })
    }
  } else {
    add(
      '⚠️',
      'FX-06',
      extractDir,
      0,
      t(
        'extracts.dir 指向的抽件目录不存在，FX-06 本次跳过',
        'the extract directory named by extracts.dir does not exist; FX-06 skipped this run',
      ),
    )
  }
  fx06.sources = docMap.length
  fx06.docs = docMap.filter((d) => d.file).length
  const cache = new Map()
  const extractOf = (file) => {
    if (!cache.has(file)) {
      const abs = join(extractDir, file)
      cache.set(file, existsSync(abs) ? normQuote(readFileSync(abs, 'utf8')) : null)
    }
    return cache.get(file)
  }
  // 三级比对。抽件有两个来源：干净的文本层，和 OCR（扫描件只能 OCR）。
  // OCR 文本天然有噪声——IEC 认成 1EC、词间丢空格、连字符断行——
  // 逐字比对会把这些噪声报成「引文被改写」，那是最坏的一种误报：
  // 报几次之后人就再也不信这条规则了。所以逐级放宽，并在报告里写明是哪一级命中的：
  //   逐字 → 忽略空白与标点 → 容错比对（相似度 ≥ 1 - tolerance，只对 OCR 抽件开）
  const tolerance = cfg.extracts.tolerance
  const clip = (s) => (s.length > 60 ? `${s.slice(0, 59)}…` : s)
  const flatten = (s) => s.replace(/[^a-z0-9]+/g, '')
  const distance = (a, b) => {
    if (a === b) return 0
    const m = a.length
    const n = b.length
    if (m === 0) return n
    if (n === 0) return m
    let prev = Array.from({ length: n + 1 }, (_, j) => j)
    let cur = new Array(n + 1)
    for (let i = 1; i <= m; i++) {
      cur[0] = i
      const ca = a.charCodeAt(i - 1)
      for (let j = 1; j <= n; j++) {
        const cost = ca === b.charCodeAt(j - 1) ? 0 : 1
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      }
      const swap = prev
      prev = cur
      cur = swap
    }
    return prev[n]
  }
  const flatCache = new Map()
  const flatOf = (file) => {
    if (!flatCache.has(file)) flatCache.set(file, flatten(extractOf(file) ?? ''))
    return flatCache.get(file)
  }
  // 片段有多少比例真的出现在抽件里（按 24 字符窗口、12 字符步长取子串）。
  // 用途：扫描件的 OCR 常把一行的后半截吃掉或串到别的行上，此时「整段匹配不上」
  // 但「大部分对得上」——这两种情况给同一句告警，读的人就没法判断了。
  const coverageOf = (lf, flat) => {
    const win = 24
    const step = 12
    if (lf.length < win) return flat.includes(lf) ? 1 : 0
    let hit = 0
    let total = 0
    for (let at = 0; at + win <= lf.length; at += step) {
      total += 1
      if (flat.includes(lf.slice(at, at + win))) hit += 1
    }
    const tail = lf.length - win
    if (tail % step !== 0) {
      total += 1
      if (flat.includes(lf.slice(tail))) hit += 1
    }
    return total > 0 ? hit / total : 0
  }
  const fx06Match = (frag, file, tol) => {
    if ((extractOf(file) ?? '').includes(frag)) return { kind: 'strict' }
    const lf = flatten(frag)
    if (lf.length < 12) return { kind: 'missing' }
    const flat = flatOf(file)
    if (flat.includes(lf)) return { kind: 'loose' }
    if (tol > 0) {
      const anchor = lf.slice(0, 12)
      let best = 0
      for (let at = flat.indexOf(anchor); at >= 0; at = flat.indexOf(anchor, at + 1)) {
        const sim = 1 - distance(lf, flat.slice(at, at + lf.length)) / lf.length
        if (sim > best) best = sim
        if (best >= 1 - tol) break
      }
      if (best >= 1 - tol) return { kind: 'approx', sim: best }
    }
    return { kind: 'missing' }
  }
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/)
    const heads = new Array(lines.length).fill('')
    const stack = []
    lines.forEach((text, i) => {
      const m = /^(#{1,6})\s+(.*)$/.exec(text)
      if (m) {
        stack[m[1].length - 1] = m[2]
        stack.length = m[1].length
      }
      heads[i] = stack.filter(Boolean).join(' › ')
    })
    let quoteCol = -1
    let sourceCol = -1
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (!line.trimStart().startsWith('|')) {
        quoteCol = -1
        sourceCol = -1
        continue
      }
      const cells = cellsOf(line)
      if (quoteCol < 0) {
        const at = cells.findIndex((c) => FX06_QUOTE_COL.test(c.text))
        quoteCol = at
        // 同一张表里若有「出处/来源」列，用它认来源（比只看小节标题准：
        // 一张表常常同时引两本标准，标题只写了其中一本）
        sourceCol = at < 0 ? -1 : cells.findIndex((c) => FX06_SOURCE_COL.test(c.text))
        continue
      }
      const cell = cells[quoteCol]
      if (!cell) continue
      // 引文常被反引号包着；一格里有几段反引号引文时逐段核，
      // 否则「；」连起来的两个句子拼成一整串，永远匹配不上（误报）。
      const ticked = [...cell.text.matchAll(/`([^`]+)`/g)].map((m) => m[1])
      const pieces = (ticked.length ? ticked : [cell.text]).flatMap((s) => s.split(/\.\.\.|…/))
      const fragments = pieces
        .map((s) => normQuote(s))
        // 拉丁字母少于 12 个的片段不核：那多半是中文转述/译句，
        // 拿去和外文抽件比对只会产生误报（本规则只管「逐字」，不管「意思对」）
        .filter((s) => s.length >= cfg.extracts.minFragment && (s.match(/[a-z]/g) || []).length >= 12)
        // 带汉字的片段也不核：中文译文不可能出现在外文抽件里，
        // 一格「英文原文 + 中文说明」是常见写法，不该被当成改写
        .filter((s) => !/[\u4e00-\u9fff]/.test(s))
      if (fragments.length === 0) continue
      const sourceText = sourceCol >= 0 && cells[sourceCol] ? cells[sourceCol].text : ''
      const here = `${heads[i]} ${sourceText}`.toLowerCase()
      const source = docMap.find((d) => here.includes(d.match.toLowerCase()))
      if (!source) {
        fx06.unattributed += 1
        continue
      }
      const body = source.file ? extractOf(source.file) : null
      if (body === null) {
        fx06.noExtract += 1
        const key = source.file || source.match
        const rec = fx06NoExtract.get(key) ?? { match: source.match, file: source.file, note: source.note, count: 0 }
        rec.count += 1
        fx06NoExtract.set(key, rec)
        if (source.file && !fx06.unreadable.includes(source.file)) fx06.unreadable.push(source.file)
        continue
      }
      fx06.rows += 1
      // OCR 抽件默认给一点容错：OCR 一定有错字，零容错只会把噪声报成改写
      const tol = source.ocr ? Math.max(tolerance, 0.05) : tolerance
      for (const frag of fragments) {
        fx06.fragments += 1
        const hit = fx06Match(frag, source.file, tol)
        if (hit.kind === 'strict') {
          fx06.strict += 1
          continue
        }
        if (hit.kind === 'loose') {
          fx06.loose += 1
          continue
        }
        if (hit.kind === 'approx') {
          fx06.approx += 1
          add(
            'ℹ️',
            'FX-06',
            file,
            i + 1,
            t(
              `引文近似命中（相似度 ${(hit.sim * 100).toFixed(0)}%，容错上限 ${(tol * 100).toFixed(0)}%）：「${clip(frag)}」——来源 ${source.match}（抽件 ${source.file}）：差值可能来自 OCR 噪声，也可能是被改写过，看原文定`,
              `quote matched approximately (similarity ${(hit.sim * 100).toFixed(0)}%, tolerance ceiling ${(tol * 100).toFixed(0)}%): "${clip(frag)}" — source ${source.match} (extract ${source.file}): the difference may be OCR noise or a rewrite; check the original wording`,
            ),
          )
          continue
        }
        if (source.ocr) {
          // 查到是证据，查不到不是：OCR 会把整行吃掉（版式里被图压住的文字、跨栏断行），
          // 所以「OCR 抽件里找不到」只能算待核，不能判成「引文被改写」
          const cov = coverageOf(flatten(frag), flatOf(source.file))
          if (cov >= 0.5) {
            fx06.partial += 1
            add(
              'ℹ️',
              'FX-06',
              file,
              i + 1,
              t(
                `引文在 OCR 抽件里只对上 ${(cov * 100).toFixed(0)}%：「${clip(frag)}」——来源 ${source.match}（抽件 ${source.file}）：对得上的是被 OCR 认出来的那部分，剩下那截多半被 OCR 吃掉或串到别行了，看原件定`,
                `quote matched only ${(cov * 100).toFixed(0)}% of the way in the OCR extract: "${clip(frag)}" — source ${source.match} (extract ${source.file}): what matched is the part OCR recognised; the rest was most likely swallowed by OCR or carried over from another line; check the source document`,
              ),
            )
            continue
          }
          fx06.missingOcr += 1
          add(
            '⚠️',
            'FX-06',
            file,
            i + 1,
            t(
              `引文片段在 OCR 抽件里找不到：「${clip(frag)}」——来源 ${source.match}（抽件 ${source.file}）：可能是引文被改写，也可能是 OCR 丢了这一行（扫描件常见），看原件定`,
              `quote fragment not found in the OCR extract: "${clip(frag)}" — source ${source.match} (extract ${source.file}): either the quote was rewritten or OCR dropped this line (common with scans); check the source document`,
            ),
          )
          continue
        }
        fx06.missing += 1
        add(
          levelFor(file),
          'FX-06',
          file,
          i + 1,
          t(
            `引文片段在抽件里找不到逐字匹配：「${clip(frag)}」——来源 ${source.match}（抽件 ${source.file}）：引文被改写过，或抽件不是同一版`,
            `no verbatim match for the quote fragment in the extract: "${clip(frag)}" — source ${source.match} (extract ${source.file}): the quote was rewritten, or the extract is not the same edition`,
          ),
        )
      }
    }
  }

  // 来源认得、但没有可用抽件的行：一次说清，不逐行刷屏
  for (const rec of fx06NoExtract.values()) {
    add(
      'ℹ️',
      'FX-06',
      rec.file ? join(extractDir, rec.file) : indexPath,
      0,
      t(
        `来源 ${rec.match} 的 ${rec.count} 行引文无法核验：${
          rec.file ? `抽件 ${rec.file} 读不到` : rec.note || '索引声明该来源没有可用抽件'
        }`,
        `${rec.count} quote row(s) from source ${rec.match} cannot be verified: ${
          rec.file ? `extract ${rec.file} is unreadable` : rec.note || 'the index declares no usable extract for this source'
        }`,
      ),
    )
  }
}

if (suggestOnly) {
  const covered = new Set(entities.map((e) => e.name))
  const rows = [...suggestions.entries()]
    .filter(([name, sizes]) => !covered.has(name) && sizes.size > 0)
    .sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))
  if (asJson) {
    console.log(JSON.stringify(Object.fromEntries(rows.map(([k, v]) => [k, [...v]])), null, 2))
  } else {
    console.log(
      t(
        `未纳入事实表的实体（候选 ${rows.length} 个，按出现尺寸数排序）:`,
        `entities not yet in the facts table (${rows.length} candidate(s), ordered by number of distinct sizes):`,
      ),
    )
    for (const [name, sizes] of rows) {
      const list = [...sizes]
      console.log(
        `  ${name.padEnd(18)} ${list.join(' / ')}${
          list.length > 1 ? t('  ← 同名多个尺寸，优先核对', '  ← several sizes under one name, verify these first') : ''
        }`,
      )
    }
    console.log(
      t(
        `\n把确认过的实体写进 ${relative(process.cwd(), factsPath)} 的 entities 即可纳入精确检查。`,
        `\nadd the confirmed entities to entities in ${relative(process.cwd(), factsPath)} to bring them under exact checking.`,
      ),
    )
  }
  process.exit(0)
}

// ---------- FX-07 编号族的家：定义行只许出现在 owner 文件，别处只能写指针行 ----------
// 解决的是「同一个编号有两个定义行」：编号一旦分族（A 族在甲文档、B 族在乙文档），同一个短号会在
// 两处各被定义一遍，而人写的时候只看得到手上这份文件；早期往往只在决策台账里留一句 prose 提醒。
// 这里把它变成可查：族与家写在 _facts.json 的 numbering；指针行必须同时给出指针词与家的名字。
const NUM = facts.numbering ?? {}
const NUM_POINTER_WORDS = Array.isArray(NUM.pointerWords) && NUM.pointerWords.length
  ? NUM.pointerWords.map(String)
  : ['指针', '详见', '参见', '见', '→']
// 这些是手写的配置：正则写错或 owners 写成字符串，会让整条规则失效甚至直接崩栈。
// 在入口一次校验并给出能照做的话，比让人去读 SyntaxError 栈好。
const NUM_FAMILIES = (() => {
  const list = NUM.families ?? []
  if (!Array.isArray(list)) {
    console.error(
      t(
        'FX-07 配置错误：_facts.json 的 numbering.families 应该是数组',
        'FX-07 config error: numbering.families in _facts.json must be an array',
      ),
    )
    process.exit(2)
  }
  return list.map((f, k) => {
    const where = `numbering.families[${k}]`
    const id = String(f?.id ?? '').trim()
    if (!id) {
      console.error(
        t(
          `FX-07 配置错误：${where}.id 不能为空（族名，报错时会写出来）`,
          `FX-07 config error: ${where}.id must not be empty (the family name, printed in findings)`,
        ),
      )
      process.exit(2)
    }
    const owners = f?.owners
    if (!Array.isArray(owners) || owners.length === 0) {
      console.error(
        t(
          `FX-07 配置错误：${where}（${id}）.owners 应该是非空的文件名数组（这个族的家）`,
          `FX-07 config error: ${where} (${id}).owners must be a non-empty array of filenames (the home of this family)`,
        ),
      )
      process.exit(2)
    }
    let re
    try {
      re = new RegExp(`^${f.re}$`)
    } catch (e) {
      console.error(
        t(
          `FX-07 配置错误：${where}（${id}）.re 不是合法正则「${f.re}」—— ${e.message}`,
          `FX-07 config error: ${where} (${id}).re is not a valid regular expression "${f.re}" — ${e.message}`,
        ),
      )
      process.exit(2)
    }
    return {
      ...f,
      id,
      re,
      owners: owners.map(String),
      exclude: (f.exclude ?? []).map(String),
      shortOwners: owners.map((o) => String(o).replace(/\.md$/i, '')),
    }
  })
})()
// CFG-05：owners 是手写的文件名。改一次名，那一族的定义行判定就会静默放过一切
// （owners 里没有这个文件 → 谁都不是 owner → 谁写定义行都不报）。与 CFG-01 防的是同一类事故。
if (NUM_FAMILIES.length > 0) {
  const missingOwners = []
  for (const fam of NUM_FAMILIES) {
    for (const o of fam.owners) {
      if (!existsSync(join(spec.baseDir, o))) missingOwners.push(`${fam.id}→${o}`)
    }
  }
  if (missingOwners.length > 0) {
    add(
      '⚠️',
      'CFG-05',
      factsPath,
      0,
      t(
        `numbering.families 的 owners 指向不存在的文件：${missingOwners.join(t('、', ', '))}（在 ${spec.baseDir}）——` +
          '那一族的定义行会静默放过一切；改名后请同步 _facts.json，或把该族整条删掉让它不参与检查',
        `numbering.families owners point at files that do not exist: ${missingOwners.join(', ')} (in ${spec.baseDir}) — ` +
          "definition rows of that family will silently pass everything; after a rename, update _facts.json or delete the family so it stops taking part",
      ),
    )
  }
}

const numStats = { rows: 0, pointers: 0 }
const familyLabel = (f) => `${f.id}→${f.owners.map((o) => o.replace(/_.*$/, '')).join('/')}`
if (NUM_FAMILIES.length > 0) {
  for (const file of files) {
    const name = basename(file)
    const lines = readFileSync(file, 'utf8').split(/\r?\n/)
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]
      if (!line.trimStart().startsWith('|')) continue
      const first = (line.split('|')[1] ?? '').replace(/[*`\s]/g, '')
      if (!first) continue
      const fam = NUM_FAMILIES.find((f) => f.re.test(first) && !(f.exclude ?? []).includes(first))
      if (!fam) continue
      if (fam.owners.includes(name)) {
        numStats.rows += 1
        continue
      }
      // 指针行的判据是「指向家」：既要指针词，也要把家的名字写出来（文件名、去掉 .md 的名字，或 §号）。
      // 只看「有没有『见』字」会把定义行放过去——备注里恰好写「不再见 3 月」也能过。
      const mentionsHome =
        fam.shortOwners.some((o) => line.includes(o)) || /§/.test(line)
      if (mentionsHome && NUM_POINTER_WORDS.some((w) => line.includes(w))) {
        numStats.pointers += 1
        continue
      }
      add(
        '❌',
        'FX-07',
        file,
        i + 1,
        t(
          `${first} 的定义行出现在 ${name}，但 ${fam.id} 族的家是 ${fam.owners.join(' / ')}——` +
            `别处只许写指针行（指针词 + 家的名字，例：\`${first}\` 定义见 ${fam.owners[0]}）`,
          `${first} has its definition row in ${name}, but the home of family ${fam.id} is ${fam.owners.join(' / ')} — ` +
            `elsewhere only pointer rows are allowed (pointer word + home name, e.g. \`${first}\` defined in ${fam.owners[0]})`,
        ),
      )
    }
  }
}

const byFile = new Map()
for (const f of findings) {
  if (!byFile.has(f.file)) byFile.set(f.file, [])
  byFile.get(f.file).push(f)
}

if (asJson) {
  console.log(JSON.stringify({ facts: relative(process.cwd(), factsPath), config: spec.sourcePath ?? '(defaults)', extracts: fx06, numbering: { families: NUM_FAMILIES.length, rows: numStats.rows, pointers: numStats.pointers }, scanned: files.length, findings }, null, 2))
} else {
  const errs = findings.filter((f) => f.level === '❌').length
  const warns = findings.filter((f) => f.level === '⚠️').length
  const byRule = {}
  for (const f of findings) byRule[f.rule] = (byRule[f.rule] ?? 0) + 1
  console.log(
    hasFacts
      ? t(
          `事实表 ${relative(process.cwd(), factsPath)}｜扫描 ${files.length} 个 md｜实体 ${entities.length} 个` +
            `（尺寸 ${entities.filter((e) => e.sizes.size).length}、规模 ${entities.filter((e) => e.scales.size).length}、基址 ${entities.filter((e) => e.bases.size).length}、动作 ${entities.filter((e) => e.forbidActions.length).length}）`,
          `facts table ${relative(process.cwd(), factsPath)} | scanned ${files.length} md file(s) | ${entities.length} entities` +
            ` (sizes ${entities.filter((e) => e.sizes.size).length}, scales ${entities.filter((e) => e.scales.size).length}, bases ${entities.filter((e) => e.bases.size).length}, actions ${entities.filter((e) => e.forbidActions.length).length})`,
        )
      : t(
          `事实表 无（${factsName} 还没建）｜扫描 ${files.length} 个 md｜实体检查整体跳过`,
          `facts table: none (${factsName} not created yet) | scanned ${files.length} md file(s) | entity checks skipped entirely`,
        ),
  )
  console.log(describeConfig(spec, t))
  if (cfg.implDocs.length === 0) {
    skippedFactRules.push('FX-05')
    console.log(
      t(
        '跳过：FX-05（未配置 facts.implDocs：不知道哪些文档是实现契约档）',
        'skipped: FX-05 (facts.implDocs not configured: no way to tell which documents are implementation contracts)',
      ),
    )
  }
  if (!cfg.extracts.dir) {
    skippedFactRules.push('FX-06')
    console.log(
      t(
        '跳过：FX-06（未配置 extracts.dir：不知道原文抽件放在哪，引文核不了）',
        'skipped: FX-06 (extracts.dir not configured: the source extracts are unknown, quotes cannot be verified)',
      ),
    )
  } else if (fx06.sources === 0) {
    skippedFactRules.push('FX-06')
    console.log(
      t(
        '跳过：FX-06（抽件索引为空：没有声明任何「来源 → 抽件文件」）',
        'skipped: FX-06 (the extract index is empty: no "source → extract file" declared)',
      ),
    )
  } else {
    console.log(
      t(
        `引文核验（FX-06）：抽件 ${fx06.docs} 份 / 声明 ${fx06.sources} 个来源｜核 ${fx06.rows} 行 / ${fx06.fragments} 个片段` +
          `｜逐字 ${fx06.strict}｜忽略空白标点 ${fx06.loose}｜近似 ${fx06.approx}（容错 ${(cfg.extracts.tolerance * 100).toFixed(0)}%）｜未命中 ${fx06.missing}` +
          (fx06.partial ? `｜OCR 抽件里只对上一部分 ${fx06.partial}（看原件）` : '') +
          (fx06.missingOcr ? `｜OCR 抽件里找不到 ${fx06.missingOcr}（可能是 OCR 丢行，看原件）` : ''),
        `quote verification (FX-06): ${fx06.docs} extract(s) / ${fx06.sources} declared source(s) | checked ${fx06.rows} row(s) / ${fx06.fragments} fragment(s)` +
          ` | verbatim ${fx06.strict} | whitespace-and-punctuation-insensitive ${fx06.loose} | approximate ${fx06.approx} (tolerance ${(cfg.extracts.tolerance * 100).toFixed(0)}%) | not found ${fx06.missing}` +
          (fx06.partial ? ` | partly matched in OCR extract ${fx06.partial} (check the source document)` : '') +
          (fx06.missingOcr ? ` | not found in OCR extract ${fx06.missingOcr} (OCR may have dropped lines, check the source document)` : ''),
      ),
    )
    if (fx06.noExtract) {
      console.log(
        t(
          `  无法核验 ${fx06.noExtract} 行：来源认得、但没有可用抽件（下面单列）`,
          `  ${fx06.noExtract} row(s) could not be verified: the source is recognised but has no usable extract (listed separately below)`,
        ),
      )
    }
    if (fx06.unattributed) {
      console.log(
        t(
          `  跳过 ${fx06.unattributed} 行：所在小节标题与出处列都没有匹配到抽件索引（未声明的来源不猜）`,
          `  skipped ${fx06.unattributed} row(s): neither the section heading nor the source column matched the extract index (undeclared sources are not guessed)`,
        ),
      )
    }
    if (fx06.unreadable.length) {
      console.log(
        t(
          `  抽件文件缺失或读不了 —— ${fx06.unreadable.join('、')}`,
          `  extract files missing or unreadable — ${fx06.unreadable.join(', ')}`,
        ),
      )
    }
  }
  if (NUM_FAMILIES.length === 0) {
    skippedFactRules.push('FX-07')
    console.log(
      t(
        '跳过：FX-07（_facts.json 里没有 numbering.families：不知道编号族归谁）',
        'skipped: FX-07 (no numbering.families in _facts.json: no way to tell who owns the numbering families)',
      ),
    )
  } else {
    console.log(
      t(
        `编号族（FX-07）：${NUM_FAMILIES.length} 个族｜定义行 ${numStats.rows} 行｜指针行 ${numStats.pointers} 行｜` +
          NUM_FAMILIES.map(familyLabel).join('、'),
        `numbering families (FX-07): ${NUM_FAMILIES.length} families | definition rows ${numStats.rows} | pointer rows ${numStats.pointers} | ` +
          NUM_FAMILIES.map(familyLabel).join(', '),
      ),
    )
  }
  for (const [file, list] of byFile) {
    console.log(`\n${file}`)
    for (const f of list) console.log(`  ${f.level} [${f.rule}]${f.line ? ` L${f.line}` : ''}  ${f.message}`)
  }
  console.log(
    t(
      `\n结果：❌ ${errs}  ⚠️ ${warns}` +
        (Object.keys(byRule).length ? `（${Object.entries(byRule).map(([k, v]) => `${k}×${v}`).join(' ')}）` : ''),
      `\nresult: ❌ ${errs}  ⚠️ ${warns}` +
        (Object.keys(byRule).length ? ` (${Object.entries(byRule).map(([k, v]) => `${k}×${v}`).join(' ')})` : ''),
    ),
  )
  if (errs === 0 && warns === 0) {
    const uniqSkipped = [...new Set(skippedFactRules)]
    const suffixZh =
      uniqSkipped.length > 0 ? `（跳过 ${uniqSkipped.length} 条：${uniqSkipped.join(' / ')}——这几条这次没查，别当成查过了）` : ''
    const suffixEn =
      uniqSkipped.length > 0
        ? ` (${uniqSkipped.length} skipped: ${uniqSkipped.join(' / ')} — these were not checked this run, do not read this as "checked and clean")`
        : ''
    console.log(
      t(
        `跨文档事实对账：通过${suffixZh}`,
        `cross-document fact reconciliation: pass${suffixEn}`,
      ),
    )
  }
}
process.exit(
  exitCodeFor(
    {
      error: findings.filter((f) => f.level === '❌').length,
      warn: findings.filter((f) => f.level === '⚠️').length,
    },
    failOnArg ?? cfg.failOn,
  ),
)
