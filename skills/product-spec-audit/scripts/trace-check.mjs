#!/usr/bin/env node
// trace-check.mjs —— 追溯矩阵机检（把矩阵文档与它引用的几个真源逐条对账）
//
// 解决的问题：追溯矩阵是手写的，真源（需求表、证据包、用例库、危害日志）是另外几份文档。
// 改了真源的任何一处，矩阵都可能是最后才知道的那一份——而矩阵恰恰是评审第一眼看的那张表。
// 人工对账不可重复，且总在下一次修订时失效。
//
// 做法：矩阵里凡是能由真源算出来的东西，全部复算一遍再与矩阵里的写法比对——
// 编号集合、状态、统计句、测试列、证据列、反向矩阵、缺口条数、§四 三段闭环、断点处置表、
// 落地形态分布。本脚本不生成、不修改任何文档，只报警。
//
// 为什么判据写在脚本里、词汇却必须从配置读：
// 「统计句要和逐行实数对上」这种判据是不变的；但「哪份文档是追溯矩阵」「需求编号用 FS 还是
// REQ」是项目自己的事。所以判据（C1–C12）写死在代码里，所有项目词汇都取自
// _spec-config.json 的 trace 段：换一个项目只换配置，不改代码。
//
// 用法:
//   node trace-check.mjs                              # 检查当前目录这份规格
//   node trace-check.mjs <规格目录>
//   node trace-check.mjs --dir <规格目录> --verbose    # 额外打印状态分布与附注
//   node trace-check.mjs --config <_spec-config.json> --json
//   node trace-check.mjs --lang zh|en                       # 输出语言（默认 zh，也可用环境变量 SPEC_LANG）
//
// 退出码：0 = 全部一致；1 = 有不一致；2 = 源文件读不到 / 配置或用法错
// --fail-on never 可以让「不一致」不返回 1（观察期用）；默认取 _spec-config.json 的 audit.failOn。
//
// 检查项（编号即矩阵缺口表里引用的编号）:
//   C1  需求集合     真源需求编号集合 = 矩阵主矩阵编号集合，且条数等于配置的文档口径
//   C2  状态一致     同一编号在矩阵与真源里的状态标记一致
//   C3  统计自洽     矩阵统计句里的分档数与「无实现／无测试／无证据」三个数都等于逐行实数
//   C4  测试列可解析 测试列里引用的用例号必须真在用例库里；case 名必须真在 CASES 里
//   C5  证据列可解析 证据列里的每个证据号必须真在证据包表里
//   C6  反向矩阵完整 CASES ⊆（反向矩阵 ∪ 附一分类），且反向矩阵与附一互斥
//   C7  缺口数一致   缺口表前四个编号写的条数 = 复算值；附一各类之和 = 未挂需求的 case 数
//   C8  缺口编号齐全 配置里的每个缺口编号都出现在缺口表里
//   C9  §四 三段闭环 §4.1 的 SR 集合、来源危害列、承接关系与 §4.2 反读、危害全覆盖都要对得上
//   C10 断点处置一致 复算出「今天仍成立的断点」必须与 §4.3 处置表逐条一致（标已补的不得仍是断点）
//   C11 闭合自查数字 §4.2 结尾的六类求和与危害覆盖数 = 复算值
//   C12 落地形态自洽 每行恰一个合法落地形态、不许复合写法、写「固件」的行要指得到锚点
//
// 跳过不是静默（每条跳过都会打印原因，--json 里进 skipped）:
//   · trace.matrix 或 trace.requirements 为空 → 整条规则不跑，退出 0
//   · trace.closureValues 或 trace.hazards 为空 → 跳过 C9–C11（不知道六类怎么归、危害日志在哪，
//     三段闭环就算不出来；硬跑只会产出满屏假缺口）
//   · trace.landingValues 为空 → 跳过 C12（不知道落地形态有哪几个合法值）
//   · trace.evidence / trace.tests / trace.cases 为空 → 对应列（C4 的用例号、C5）不查
//
// 三条口径边界（写死在这里，免得下一个人以为是 bug）:
//   · 「无」才是没做，「无（说明）」也算没做；「不适用」是文档交付物或架构口径，本来就没有代码
//     可指，不算没做；格子空着也不算没做。这条决定 C3 的三个计数和 C12 的固件锚点判据。
//   · ⚠️ 是 U+26A0 + VS16（两个码位），文档里也可能只写 U+26A0。取状态时统一归一成
//     U+26A0 + VS16，否则与统计句里的写法永远不相等（这是个静默假阴性，比报错更难查）。
//   · 状态五值（✅ ❌ 📐 🚫 + ⚠️）与「不声称」这类文档口径词不是项目词表，配置层没有对应键，
//     所以作为常量留在本文件并注明出处；项目词汇（文档名、编号前缀、六值表）一个都不写死。

import { existsSync, readFileSync } from 'node:fs'
import { basename, isAbsolute, relative, resolve } from 'node:path'
import { compile, describeConfig, exitCodeFor, loadSpecConfig, setConfigLang, takeOption } from '../../../lib/spec-config.mjs'
import { makeT, resolveLang, takeLang } from '../../../lib/i18n.mjs'
import { splitCellsRaw } from '../../../lib/table.mjs'

const usage = () =>
  [
    t('用法: node trace-check.mjs [<规格目录>] [--dir <规格目录>] [--verbose] [--json] [--config <_spec-config.json>] [--lang zh|en]', 'usage: node trace-check.mjs [<spec dir>] [--dir <spec dir>] [--verbose] [--json] [--config <_spec-config.json>] [--lang zh|en]'),
    '',
    t('目录优先级：--dir > 第一个非 - 参数 > 当前目录。', 'dir precedence: --dir > the first argument without a leading - > the current directory.'),
    '',
    t('trace 段配置（_spec-config.json，全部留空 = 整条规则不跑）:', 'trace config (_spec-config.json; leaving it empty means these rules do not run):'),
    '{',
    '  "trace": {',
    t('    "matrix": "14_追溯矩阵.md",          // 追溯矩阵本身（必需）', '    "matrix": "14_追溯矩阵.md",          // the matrix itself (required)'),
    t('    "requirements": "10_需求真源.md",    // 需求真源，唯一权威（必需）', '    "requirements": "10_需求真源.md",    // the requirements source, the single authority (required)'),
    t('    "evidence": "11_证据包.md",          // 证据真源（C5 用）', '    "evidence": "11_证据包.md",          // the evidence source (used by C5)'),
    t('    "tests": "12_用例库.md",             // 用例编号真源（C4 用）', '    "tests": "12_用例库.md",             // the test-id source (used by C4)'),
    t('    "hazards": "13_危害日志.md",         // 危害与安全要求真源（C9–C11 用）', '    "hazards": "13_危害日志.md",         // the hazard and safety-requirement source (used by C9–C11)'),
    t('    "cases": "tools/run_cases.py",       // 用例清单脚本，相对规格目录（C4/C6/C7 用）', '    "cases": "tools/run_cases.py",       // case-list script, relative to the spec directory (used by C4/C6/C7)'),
    '    "requirementPrefix": "REQ", "evidencePrefix": "EVID",',
    '    "testPrefix": "TEST", "hazardPrefix": "RISK", "safetyRequirementPrefix": "SAFE",',
    '    "caseName": "^[a-z][a-z0-9_]{1,30}$",',
    '    "toolAllow": ["audit", "tblchk"],',
    '    "expectedRequirements": 0,',
    t('    "landingValues": ["固件", "软件"],', '    "landingValues": ["firmware", "software"],'),
    t('    "closureValues": ["承载", "目标"],', '    "closureValues": ["carry", "goal"],'),
    '    "gapIds": ["TM-01", "TM-02"],',
    t('    "settledMark": "已补"', '    "settledMark": "settled"'),
    '  }',
    '}',
    '',
    t('文档里约定的结构（脚本靠这些切段，标题文字全可配）:', 'document structures the script sections on (all headings configurable):'),
    t('  主矩阵：| 编号 | 状态 | 落地形态 | 设计 | 实现 | 测试 | 证据 |', '  main matrix: | ID | status | landing form | design | implementation | tests | evidence |'),
    t('  反向矩阵：| case | 覆盖的需求 | 条数 |，附一分类行以 reverseCategoryMarks 开头', '  reverse matrix: | case | covered requirements | count |; appendix-1 category rows start with reverseCategoryMarks'),
    t('  §四闭环：§4.1 表 | SR | 来源 HZ | 由哪些需求承接 | 条数 |，§4.2 表 | 需求 | 状态 | 类别 | 承载 SR | 带出的 HZ | 直接 HZ | 说明 |', '  §4 closure: §4.1 table | SR | source HZ | carried by which requirements | count |; §4.2 table | requirement | status | category | carrying SR | carried HZ | direct HZ | note |'),
    t('  §4.3 处置表：| 类型 | 条目 | 状态 | 现状 | 补法 |（状态含 settledMark = 该断点已消除）', '  §4.3 disposition table: | type | item | status | current state | remedy | (a status containing settledMark means that break is already closed)'),
    t('  缺口表：| 编号 | 缺什么 | ... |，条数写成「| **34 条** |」这种形态', '  gap table: | ID | what is missing | ... |; the count is written in the form | **34 items** |'),
  ].join('\n')

// ---------- 参数 ----------

let argv
let configArg
let dirArg
let failOnArg
let langArg
try {
  const conf = takeOption(process.argv.slice(2), '--config')
  configArg = conf.value
  const langOpt = takeLang(conf.rest)
  langArg = langOpt.lang
  const failOpt = takeOption(langOpt.rest, '--fail-on')
  failOnArg = failOpt.value
  const dirOpt = takeOption(failOpt.rest, '--dir')
  dirArg = dirOpt.value
  argv = dirOpt.rest
} catch (err) {
  console.error(err.message)
  process.exit(2)
}

// 语言：--lang > SPEC_LANG > 配置里的 locale.lang > zh；这时配置还没读，先按前两级定一版
let t = makeT(resolveLang({ explicit: langArg }))
setConfigLang(t.lang)
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(usage())
  process.exit(0)
}
const asJson = argv.includes('--json')
const verbose = argv.includes('--verbose')
// 目录优先级：--dir > 第一个非 - 参数 > 当前目录
const positional = argv.find((a) => !a.startsWith('-'))
const dir = resolve(dirArg ?? positional ?? process.cwd())

let spec
try {
  spec = loadSpecConfig({ explicitPath: configArg, roots: [dir] })
} catch (err) {
  console.error(err.message)
  process.exit(2)
}
const cfg = compile(spec.config)
const tr = cfg.trace
t = makeT(resolveLang({ explicit: langArg, config: spec.config }))
setConfigLang(t.lang)

// 只跑了部分检查时，结尾那行「全部一致（C1–C12）」会骗人，所以跳过原因必须逐条打出来
if (!cfg.traceEnabled) {
  if (asJson) {
    console.log(
      JSON.stringify(
        { ok: true, checks: [], findings: [], sources: {}, config: describeConfig(spec, t), skipped: [t('trace-check（未配置 trace.matrix / trace.requirements）', `trace-check (trace.matrix / trace.requirements not configured)`)] },
        null,
        2,
      ),
    )
  } else {
    console.log(describeConfig(spec, t))
    console.log(t('跳过：trace-check（未配置 trace.matrix / trace.requirements：不知道哪份是追溯矩阵、哪份是需求真源）', `skipped: trace-check (trace.matrix / trace.requirements not configured: the traceability matrix and the requirements source are unknown)`))
  }
  process.exit(0)
}

// ---------- 常量与词法 ----------

// 状态四符号（第五个 ⚠️ 是两个码位，单独处理）。这套记号是本包所有规格文档共用的一致性记号
// （✅ 有实物证据 / ⚠️ 机制在、证据不全 / ❌ 现在没有 / 📐 等外部条件 / 🚫 不适用），
// 不是某个项目的词表，配置层没有对应键，所以留在这里。
const STATUS_MARKS = ['✅', '❌', '📐', '🚫']
const WARN_MARK = '\u26A0\uFE0F'
// 行里没有任何状态标记时归类为「不声称」：文档里那种「禁止项」表本来就注明「不判状态」，
// 把它塞进 ✅ 或 ❌ 任何一档都会让统计句对不上账。口径词而非项目词表，故留在本文件。
const NO_STATUS = '不声称'
// 「无」才是没做；「不适用」是文档交付物或架构口径，本来就没有代码可指；空着不算没做。
const NONE_PREFIX = '无'
const NA_MARK = '不适用'

// 落地形态写「固件」的行必须指得到一个锚点，否则「将来谁按什么写」无从查：
//   · 实现位置里给了代码形态的路径（xxx.c / xxx.h / xxx.py，或 73_boot_chain_sim 这种目录名）
//   · 或者实现位置写「无」，但设计条目指向了某份文档锚点（`102` 这类）——实现规格已存在，
//     只是还没写代码
// 故意不写死「99／101／102／104」这几个文档号：那是项目词表，换个项目就得改代码。
// 这里只判「有没有锚点」，判据仍是「写固件却没有落点 = 缺口」。
const CODE_ANCHOR_RE = /[A-Za-z0-9_]+\.(?:c|cc|cpp|h|hpp|py)\b|\b\d{2}_[A-Za-z0-9_]+/
const DOC_ANCHOR_RE = /`[^`]+`/

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const splitRow = (line) =>
  splitCellsRaw(line)
    .filter((cell) => cell.trim() !== '')
    .map((c) => c.trim())
const backticked = (cell) => [...String(cell).matchAll(/`([^`]+)`/g)].map((m) => m[1].trim())
const isNone = (cell) => String(cell ?? '').trim().startsWith(NONE_PREFIX)

const reqPrefix = tr.requirementPrefix
const evPrefix = tr.evidencePrefix
const testPrefix = tr.testPrefix
const hzPrefix = tr.hazardPrefix
const srPrefix = tr.safetyRequirementPrefix
const landingValues = tr.landingValues.map(String)
const closureValues = tr.closureValues.map(String)
const gapIds = tr.gapIds.map(String)
const toolAllow = new Set(tr.toolAllow.map(String))
const caseRe = cfg.caseNameRe

// 编号形态直接复用配置层（idRe / rowIdRe），不在这里另拼一套，免得两处口径分叉
const idBody = (prefix) => cfg.idRe(prefix, '').source.replace(/^\\b/, '').replace(/\\b$/, '')
// 编号正则没有捕获组（整段就是编号本身），所以取 m[0]；rowIdRe 有捕获组，取 m[1]
const idsIn = (text, prefix) => [...String(text).matchAll(cfg.idRe(prefix))].map((m) => m[0])
const isId = (tok, prefix) => new RegExp(`^${idBody(prefix)}$`).test(String(tok).trim())
const rowRe = (prefix) => cfg.rowIdRe(prefix)
// case 名正则自带 ^…$，嵌进「表格行首」或「反引号内」时要先剥掉两端锚点
const caseBody = String(tr.caseName).replace(/^\^/, '').replace(/\$$/, '')
const caseRowRe = new RegExp('^\\|\\s*`?(' + caseBody + ')`?\\s*\\|')
const caseTokenRe = new RegExp('`(' + caseBody + ')`', 'g')

// ---------- 输出收集 ----------

const findings = []
const skips = []
const skippedChecks = new Set()

// 规格目录内部的路径按规格目录相对显示（短、能一眼对应到文档）；目录外的给绝对路径，
// 否则从别处启动脚本时会看到一串 `..\..\` 看不出到底哪份
const rel = (p) => {
  const r = relative(dir, p)
  return r && !r.startsWith('..') && !isAbsolute(r) ? r : p
}

const fail = (check, message, filePath, line = 0) => {
  findings.push({ check, level: '❌', file: rel(filePath ?? matrixPath), line: line || 0, message })
}
const addNote = (message, filePath, line = 0) => {
  findings.push({ check: t('附注', `note`), level: 'ℹ️', file: rel(filePath ?? matrixPath), line: line || 0, message })
}
const skip = (checkIds, reason) => {
  for (const id of checkIds) skippedChecks.add(id)
  skips.push({ checks: checkIds, reason })
}

// ---------- 读真源 ----------

const docPath = (name) => resolve(dir, String(name))
let matrixPath = docPath(tr.matrix)

const readDoc = (label, name) => {
  const p = docPath(name)
  if (!existsSync(p)) {
    console.error(t(`源文件读不到：${p}（配置 trace.${label} = "${name}"）`, `source not found: ${p} (config trace.${label} = "${name}")`))
    process.exit(2)
  }
  return { path: p, text: readFileSync(p, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') }
}

// 先读矩阵：矩阵不存在是最常见的误用（跑错目录），报错先报它，读者才知道该改哪个路径
const matrixDoc = readDoc('matrix', tr.matrix)
matrixPath = matrixDoc.path
const reqDoc = readDoc('requirements', tr.requirements)
const evDoc = tr.evidence ? readDoc('evidence', tr.evidence) : null
const testDoc = tr.tests ? readDoc('tests', tr.tests) : null
const hzDoc = tr.hazards ? readDoc('hazards', tr.hazards) : null

let casesPath = null
let caseNames = []
if (tr.cases) {
  casesPath = docPath(tr.cases)
  if (!existsSync(casesPath)) {
    console.error(t(`源文件读不到：${casesPath}（配置 trace.cases = "${tr.cases}"）`, `source not found: ${casesPath} (config trace.cases = "${tr.cases}")`))
    process.exit(2)
  }
  const src = readFileSync(casesPath, 'utf8').replace(/^\uFEFF/, '')
  const m = cfg.casesRe.exec(src)
  if (!m) {
    // 找不到清单就不能静默当成「零条 case」——那会让 C6/C7 全过，是最坏的假阴性
    console.error(t(`在 ${casesPath} 里找不到 CASES 列表（配置 trace.casesPattern = ${JSON.stringify(tr.casesPattern)}）`, `no CASES list found in ${casesPath} (config trace.casesPattern = ${JSON.stringify(tr.casesPattern)})`))
    process.exit(2)
  }
  caseNames = [...m[1].matchAll(/"([A-Za-z0-9_]+)"/g)].map((x) => x[1])
}

// ---------- 解析：状态与单元格 ----------

// ⚠️ 单独认：文档里可能只写 U+26A0，也可能写 U+26A0+VS16。两者归一成后者，
// 否则「文档写 ⚠️、统计句也写 ⚠️」却因为码位不同判成不一致。
function pickStatus(cells) {
  for (const cell of cells) {
    for (const mark of STATUS_MARKS) {
      if (String(cell).startsWith(mark)) return mark
    }
    if (String(cell).startsWith('\u26A0')) return WARN_MARK
  }
  return null
}

function parseRequirements() {
  const out = new Map()
  const lines = reqDoc.text.split('\n')
  const re = rowRe(reqPrefix)
  for (let i = 0; i < lines.length; i += 1) {
    const m = re.exec(lines[i])
    if (!m) continue
    const cells = splitRow(lines[i])
    const st = pickStatus(cells.slice(1))
    out.set(m[1], { status: st ?? NO_STATUS, line: i + 1, cells: cells.slice(1) })
  }
  return out
}

function parseEvidence() {
  const ids = new Set()
  const cover = new Map()
  const lineOf = new Map()
  const lines = evDoc.text.split('\n')
  const re = rowRe(evPrefix)
  for (let i = 0; i < lines.length; i += 1) {
    const m = re.exec(lines[i])
    if (!m) continue
    ids.add(m[1])
    cover.set(m[1], new Set(idsIn(lines[i], reqPrefix)))
    lineOf.set(m[1], i + 1)
  }
  return { ids, cover, lineOf }
}

// 用例库只取编号集合：编号写法以文档为准，不再做零位归一（改了编号写法就会被 C4 抓到）
function parseTests() {
  return new Set(idsIn(testDoc.text, testPrefix))
}

function parseHazards() {
  const hz = []
  const srs = new Map()
  const lines = hzDoc.text.split('\n')
  const hzRe = rowRe(hzPrefix)
  const srRe = rowRe(srPrefix)
  for (let i = 0; i < lines.length; i += 1) {
    const mh = hzRe.exec(lines[i])
    if (mh && !hz.includes(mh[1])) hz.push(mh[1])
    const ms = srRe.exec(lines[i])
    if (ms) {
      const cells = splitRow(lines[i])
      srs.set(ms[1], { hz: idsIn(cells[1] ?? '', hzPrefix), line: i + 1 })
    }
  }
  return { hz, srs }
}

function parseMatrix() {
  const lines = matrixDoc.text.split('\n')
  const main = new Map()
  const reverse = new Map()
  const cats = new Map()
  let stats = { text: '', line: 0 }
  let sec = null
  let gapsStart = -1
  const mainRe = rowRe(reqPrefix)
  const catRes = tr.reverseCategoryMarks.map((mark) => [String(mark), new RegExp('^\\|\\s*' + escapeRe(mark))])
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    // 段标题只管「从哪一段开始收」，不靠它判断段内结构，所以标题文字可配
    if (line.startsWith(tr.sectionMatrix)) {
      sec = 'main'
      continue
    }
    if (line.startsWith(tr.sectionReverse)) {
      sec = 'rev'
      continue
    }
    if (line.startsWith(tr.sectionClosure)) {
      sec = 'sr'
      continue
    }
    if (line.startsWith(tr.sectionGaps)) {
      if (gapsStart < 0) gapsStart = i
      sec = 'gaps'
      continue
    }
    if (sec === 'main') {
      const m = mainRe.exec(line)
      if (m) {
        main.set(m[1], { cells: splitRow(line).slice(1), line: i + 1 })
      } else if (line.startsWith(tr.statsPrefix)) {
        stats = { text: line, line: i + 1 }
      }
    } else if (sec === 'rev') {
      const m = caseRowRe.exec(line)
      if (m) {
        const cells = splitRow(line)
        if (cells[0] !== 'case') reverse.set(m[1], { cell: cells[1] ?? '', line: i + 1 })
      }
      for (const [mark, re] of catRes) {
        if (!re.test(line)) continue
        const cells = splitRow(line)
        const list = [...String(cells[1] ?? '').matchAll(caseTokenRe)].map((x) => x[1])
        cats.set(mark, { cases: new Set(list), line: i + 1 })
      }
    }
  }
  const gapText = gapsStart >= 0 ? lines.slice(gapsStart).join('\n') : ''
  return { lines, main, reverse, cats, stats, gapsStart, gapText }
}

// §四：先按「§四 → §五」切出正文，再按 §4.2 / §4.3 两个子标题切三段
function parseClosure(lines) {
  const r41 = new Map()
  const r42 = []
  const i0 = lines.findIndex((l) => l.startsWith(tr.sectionClosure))
  const i1 = lines.findIndex((l) => l.startsWith(tr.sectionGaps))
  if (i0 < 0) {
    return { r41, r42, sec42: '', sec43: '', sec42Line: 0 }
  }
  const end = i1 > i0 ? i1 : lines.length
  const body = lines.slice(i0, end)
  const k42 = body.findIndex((l) => l.startsWith(tr.closureReverseHeader))
  const k43 = body.findIndex((l) => l.startsWith(tr.closureGapHeader))
  const seg41 = k42 < 0 ? body : body.slice(0, k42)
  const seg42 = k42 < 0 ? [] : body.slice(k42, k43 > k42 ? k43 : body.length)
  const seg43 = k43 < 0 ? [] : body.slice(k43)
  const srRe = rowRe(srPrefix)
  const reqRe = rowRe(reqPrefix)
  for (let i = 0; i < seg41.length; i += 1) {
    const m = srRe.exec(seg41[i])
    if (!m) continue
    const c = splitRow(seg41[i])
    r41.set(m[1], {
      hz: idsIn(c[1] ?? '', hzPrefix),
      fs: backticked(c[2] ?? '').filter((tok) => isId(tok, reqPrefix)),
      count: /^\d+$/.test(c[3] ?? '') ? Number(c[3]) : -1,
      line: i0 + i + 1,
    })
  }
  for (let i = 0; i < seg42.length; i += 1) {
    const m = reqRe.exec(seg42[i])
    if (!m) continue
    const c = splitRow(seg42[i])
    r42.push({
      fs: m[1],
      cat: c[2] ?? '',
      srs: backticked(c[3] ?? '').filter((tok) => isId(tok, srPrefix)),
      carried: idsIn(c[4] ?? '', hzPrefix),
      direct: idsIn(c[5] ?? '', hzPrefix),
      note: c[6] ?? '',
      line: i0 + k42 + i + 1,
    })
  }
  return {
    r41,
    r42,
    sec42: seg42.join('\n'),
    sec43: seg43.join('\n'),
    sec42Line: k42 < 0 ? 0 : i0 + k42 + 1,
    sec43Lines: seg43.map((text, i) => ({ text, line: i0 + k43 + i + 1 })),
  }
}

const reqs = parseRequirements()
const evs = evDoc ? parseEvidence() : { ids: new Set(), cover: new Map(), lineOf: new Map() }
const testIds = testDoc ? parseTests() : new Set()
const hzInfo = hzDoc ? parseHazards() : { hz: [], srs: new Map() }
const matrix = parseMatrix()
const closure = parseClosure(matrix.lines)

const main103 = matrix.main
const reverse = matrix.reverse
const cats = matrix.cats
const statsText = matrix.stats.text
const statsLine = matrix.stats.line
const caseSet = new Set(caseNames)
const catUnion = new Set()
for (const { cases } of cats.values()) for (const c of cases) catUnion.add(c)
// 「未挂需求的 case」＝ 出现在附一分类里、却没进反向矩阵的那些：它们才是缺口
const orphan = new Set([...catUnion].filter((c) => !reverse.has(c)))

// 找不到某编号所在行时返回 0（输出里就不打印 :0，避免读者去找第 0 行）
const lineInGaps = (token) => {
  if (matrix.gapsStart < 0) return 0
  for (let i = matrix.gapsStart; i < matrix.lines.length; i += 1) {
    if (matrix.lines[i].includes(token)) return i + 1
  }
  return 0
}
const lineInCases = (name) => {
  if (!casesPath) return 0
  const idx = readFileSync(casesPath, 'utf8').split('\n').findIndex((l) => l.includes(`"${name}"`))
  return idx >= 0 ? idx + 1 : 0
}

// ---------- C1 需求集合 ----------

for (const fs of [...reqs.keys()].filter((x) => !main103.has(x)).sort()) {
  fail('C1', t(`需求真源有而矩阵缺：${fs}`, `requirements source has it, matrix lacks: ${fs}`), reqDoc.path, reqs.get(fs).line)
}
for (const fs of [...main103.keys()].filter((x) => !reqs.has(x)).sort()) {
  fail('C1', t(`矩阵有而需求真源无：${fs}`, `matrix has it, requirements source lacks: ${fs}`), matrixPath, main103.get(fs).line)
}
// 条数口径要和文档自己写的对上：改需求表最容易忘的就是「共 N 条」那句话
if (tr.expectedRequirements > 0 && reqs.size !== tr.expectedRequirements) {
  fail('C1', t(`需求真源的编号行数 = ${reqs.size}，文档口径是 ${tr.expectedRequirements}`, `requirements source has ${reqs.size} id rows, the document says ${tr.expectedRequirements}`), reqDoc.path, 0)
}

// ---------- C2 状态一致 ----------

for (const fs of [...main103.keys()].filter((x) => reqs.has(x)).sort()) {
  const row = main103.get(fs)
  // 矩阵里「不声称」这种行不判状态：它写的是禁止项，真源那边也没有状态标记
  let st103 = pickStatus(row.cells)
  if (String(row.cells[0] ?? '').startsWith(NO_STATUS)) st103 = NO_STATUS
  const st88 = reqs.get(fs).status
  if (st103 !== st88) {
    const shown = st103 ?? t('（空）', ' (empty)')
    fail('C2', t(`${fs} 状态不一致：真源=${st88}，矩阵=${shown}`, `${fs} status mismatch: requirements source=${st88}, matrix=${shown}`), matrixPath, row.line)
  }
}

// ---------- C3 统计自洽 ----------

// 判据：统计句是手写的汇总，最容易在改了行之后忘改，所以逐项与逐行实数对账
const statusCount = new Map()
for (const { status } of reqs.values()) statusCount.set(status, (statusCount.get(status) ?? 0) + 1)
// 统计句只汇总这五档（🚫「不适用」不进统计句：不适用是口径，不是需求状态）；顺序也照文档的写法
const statusBuckets = [...STATUS_MARKS.filter((m) => m !== '🚫'), WARN_MARK, NO_STATUS]
const statsNorm = statsText.replace(/ /g, '').replace(/「/g, '').replace(/」/g, '')
for (const key of statusBuckets) {
  const want = statusCount.get(key) ?? 0
  if (!statsNorm.includes(`${key}${want}条`)) {
    fail('C3', t(`统计句里找不到「${key} ${want} 条」（复算值）`, `stats line has no "${key} ${want}" count (recounted value)`), matrixPath, statsLine)
  }
}
const nImpl = [...main103.values()].filter((r) => r.cells.length > 3 && isNone(r.cells[3])).length
const nTest = [...main103.values()].filter((r) => r.cells.length > 4 && isNone(r.cells[4])).length
const nEv = [...main103.values()].filter((r) => r.cells.length > 5 && isNone(r.cells[5])).length
for (const [want, label] of [
  [nImpl, t('实现位置为「无」', `implementation location marked none`)],
  [nTest, t('测试为「无」', `test marked none`)],
  [nEv, t('证据为「无」', `evidence marked none`)],
]) {
  if (!statsText.includes(`${want} 条`)) {
    fail('C3', t(`统计句里找不到${label}的复算值 ${want} 条`, `stats line lacks the recounted value for ${label}: ${want}`), matrixPath, statsLine)
  }
}

// ---------- C4 测试列可解析 ----------

for (const fs of [...main103.keys()].sort()) {
  const row = main103.get(fs)
  // cells = [状态, 落地形态, 设计, 实现, 测试, 证据]
  if (row.cells.length < 5) {
    fail('C4', t(`${fs} 行的列数不足（${row.cells.length + 1}）`, `${fs} row has too few columns (${row.cells.length + 1})`), matrixPath, row.line)
    continue
  }
  for (const raw of backticked(row.cells[4])) {
    const tok = raw.trim()
    if (tok === NONE_PREFIX || tok === NA_MARK) continue
    if (tok.startsWith(`${testPrefix}-`)) {
      if (testDoc && !testIds.has(tok)) {
        fail('C4', t(`${fs} 的测试列引用了用例库里没有的 ${tok}`, `${fs} test column references ${tok}, which is not in the test case library`), matrixPath, row.line)
      }
      continue
    }
    // 白名单里的工具名不是 case（文档红线扫描这类动作），配置说了才算放行
    if (toolAllow.has(tok)) continue
    if (caseRe.test(tok) && casesPath && !caseSet.has(tok)) {
      fail('C4', t(`${fs} 的测试列引用了 CASES 里没有的 case「${tok}」`, `${fs} test column references case "${tok}", which is not in CASES`), matrixPath, row.line)
    }
  }
}

// ---------- C5 证据列可解析 ----------

// 没配证据包就没有可比对的集合：这时「每个 EV 都不在集合里」全是假阳性，只能整项跳过
if (!evDoc) {
  skip(['C5'], t('未配置 trace.evidence：不知道证据包在哪份，证据列无从核对', `trace.evidence is not configured: the evidence pack is unknown, so the evidence column cannot be checked`))
} else {
  for (const fs of [...main103.keys()].sort()) {
    const row = main103.get(fs)
    if (row.cells.length < 6) continue
    const cell = row.cells[5]
    // 反引号里的和裸写的都要认：同一条证据在矩阵里两种写法都出现过
    const toks = new Set([...backticked(cell).filter((x) => isId(x, evPrefix)), ...idsIn(cell, evPrefix)])
    for (const tok of toks) {
      if (!evs.ids.has(tok)) {
        fail('C5', t(`${fs} 的证据列引用了证据包里没有的 ${tok}`, `${fs} evidence column references ${tok}, which is not in the evidence pack`), matrixPath, row.line)
      }
    }
  }
}

// ---------- C6 反向矩阵完整 ----------

// 判据：CASES 里的每条 case 必须恰好被登记一次——要么在反向矩阵（挂了需求），要么在附一（分类登记），
// 两处都登或都不登都是台账漏洞，评审会问「这条 case 到底证了什么」
const revKeys = new Set([...reverse.keys(), ...catUnion])
if (!casesPath) {
  skip(['C6'], t('未配置 trace.cases：不知道用例清单在哪个脚本里，反向矩阵无法与 CASES 对账', `trace.cases is not configured: the case list script is unknown, so the reverse matrix cannot be reconciled with CASES`))
} else {
  for (const name of [...caseSet].filter((x) => !revKeys.has(x)).sort()) {
    fail('C6', t(`CASES 里的「${name}」既不在反向矩阵也不在附一分类里`, `"${name}" from CASES is in neither the reverse matrix nor the appendix-one categories`), casesPath, lineInCases(name))
  }
  for (const name of [...revKeys].filter((x) => !caseSet.has(x)).sort()) {
    // 指回它在矩阵里的那一行：反向矩阵或附一，取登记它的那处
    let at = reverse.get(name)?.line ?? 0
    if (!at) {
      for (const v of cats.values()) if (!at && v.cases.has(name)) at = v.line
    }
    fail('C6', t(`反向矩阵/附一里的「${name}」不在 CASES 里`, `"${name}" is listed in the reverse matrix or appendix one but not in CASES`), matrixPath, at)
  }
  for (const name of [...reverse.keys()].filter((x) => catUnion.has(x)).sort()) {
    fail('C6', t(`「${name}」同时出现在反向矩阵与附一分类里（应互斥）`, `"${name}" appears in both the reverse matrix and the appendix-one categories (they must be disjoint)`), matrixPath, reverse.get(name).line)
  }
}

// ---------- C7 缺口数一致 + 附一分类求和 ----------

// gapIds 按顺序前四个对应「无实现／无测试／无证据／未挂需求的 case」，与缺口表的固定口径一致；
// 条数写成「| **34 条** |」这种形态，所以这里只抓编号后面第一个加粗数字
const gapCountSpecs = [
  [nImpl, t('无实现', `no implementation`)],
  [nTest, t('无测试', `no test`)],
  [nEv, t('无证据', `no evidence`)],
  [orphan.size, t('未挂需求', `no requirement attached`)],
]
for (let i = 0; i < Math.min(gapIds.length, gapCountSpecs.length); i += 1) {
  const [want, label] = gapCountSpecs[i]
  const id = gapIds[i]
  const m = new RegExp(escapeRe(id) + '`? \\| \\*\\*(\\d+) 条').exec(matrix.gapText)
  if (!m) {
    fail('C7', t(`缺口表里找不到 ${id}（${label}）的条数`, `gap table has no count row for ${id} (${label})`), matrixPath, lineInGaps(id))
  } else if (Number(m[1]) !== want) {
    fail('C7', t(`${id}（${label}）写的是 ${m[1]} 条，复算是 ${want} 条`, `${id} (${label}) says ${m[1]}, the recount says ${want}`), matrixPath, lineInGaps(id))
  }
}
const catSum = [...cats.values()].reduce((n, v) => n + v.cases.size, 0)
if (catSum !== orphan.size) {
  fail('C7', t(`附一分类共 ${catSum} 条，复算未挂需求的 case 是 ${orphan.size} 条`, `appendix-one categories total ${catSum}, the recount of cases with no requirement is ${orphan.size}`), matrixPath, matrix.cats.values().next().value?.line ?? 0)
}
for (const [mark, v] of [...cats.entries()].sort()) {
  const bad = [...v.cases].filter((x) => !orphan.has(x)).sort()
  if (bad.length) {
    fail('C7', t(`附一 ${mark} 类里混进了不属于未挂集合的 case：${bad.join(', ')}`, `appendix-one category ${mark} contains cases outside the unattached set: ${bad.join(', ')}`), matrixPath, v.line)
  }
}

// ---------- C8 缺口编号齐全 ----------

for (const id of gapIds) {
  if (!matrix.gapText.includes(id)) {
    fail('C8', t(`缺口表缺 ${id}`, `gap table is missing ${id}`), matrixPath, matrix.gapsStart >= 0 ? matrix.gapsStart + 1 : 0)
  }
}

// ---------- C9–C11 §四 三段闭环 ----------

const closureReady = closureValues.length > 0 && hzDoc !== null
if (!closureReady) {
  const why = []
  if (!closureValues.length) why.push('trace.closureValues')
  if (!hzDoc) why.push('trace.hazards')
  skip(['C9', 'C10', 'C11'], t(`未配置 ${why.join(' / ')}：不知道闭环有哪几类归属、危害日志在哪份，三段闭环无法复算`, `${why.join(' / ')} is not configured: the closure categories and the hazard log are unknown, so the three-part closure cannot be recomputed`))
} else {
  const { r41, r42 } = closure
  const hz95 = hzInfo.hz
  const sr95 = hzInfo.srs

  // C9：§4.1 的 SR 集合必须与危害日志 §五 的 SR 集合一一对应
  const onlyHz = [...sr95.keys()].filter((x) => !r41.has(x)).sort()
  const onlyMap = [...r41.keys()].filter((x) => !sr95.has(x)).sort()
  if (onlyHz.length || onlyMap.length) {
    fail('C9', t(`§4.1 的 ${srPrefix} 集合与危害日志不一致：缺 ${onlyHz.join(', ') || '—'}；多 ${onlyMap.join(', ') || '—'}`, `§4.1 ${srPrefix} set does not match the hazard log: missing ${onlyHz.join(', ') || '—'}; extra ${onlyMap.join(', ') || '—'}`), matrixPath, closure.sec42Line)
  }
  // §4.2 反读：每条 SR 被哪些需求承接
  const inv = new Map()
  for (const row of r42) {
    for (const sr of row.srs) {
      if (!inv.has(sr)) inv.set(sr, [])
      inv.get(sr).push(row.fs)
    }
  }
  for (const sr of [...r41.keys()].filter((x) => sr95.has(x)).sort()) {
    const row = r41.get(sr)
    const want = sr95.get(sr).hz
    // 顺序敏感：来源危害列是照抄危害日志的，顺序变了说明是重排而不是照抄
    if (row.hz.join('|') !== want.join('|')) {
      fail(
        'C9',
        t(
          `§4.1 的 ${sr} 来源危害写成 ${row.hz.join('、') || '—'}，危害日志是 ${want.join('、') || '—'}`,
          `§4.1 says ${sr} comes from ${row.hz.join(', ') || '—'}, the hazard log says ${want.join(', ') || '—'}`,
        ),
        matrixPath,
        row.line,
      )
    }
    const got = (inv.get(sr) ?? []).slice().sort()
    if (row.fs.slice().sort().join('|') !== got.join('|')) {
      fail(
        'C9',
        t(
          `§4.1 说 ${sr} 由 ${row.fs.join('、') || '无'} 承接，§4.2 反读是 ${got.join('、') || '无'}`,
          `§4.1 says ${sr} is carried by ${row.fs.join(', ') || 'nothing'}, §4.2 reads back ${got.join(', ') || 'nothing'}`,
        ),
        matrixPath,
        row.line,
      )
    }
    if (row.count !== row.fs.length) {
      fail('C9', t(`§4.1 的 ${sr} 承接条数写 ${row.count}，实际 ${row.fs.length} 条`, `§4.1 says ${sr} is carried by ${row.count} items, actually ${row.fs.length}`), matrixPath, row.line)
    }
  }
  // §4.2 必须与需求真源逐条对应：少一行 = 有条需求没有危害归属
  if (r42.length !== reqs.size) {
    fail('C9', t(`§4.2 有 ${r42.length} 行，需求真源有 ${reqs.size} 条（应一一对应）`, `§4.2 has ${r42.length} rows, the requirements source has ${reqs.size} (they must correspond one to one)`), matrixPath, closure.sec42Line)
  }
  const covered = new Set()
  for (const row of r42) {
    if (!reqs.has(row.fs)) {
      fail('C9', t(`§4.2 出现需求真源里没有的 ${row.fs}`, `§4.2 mentions ${row.fs}, which is not in the requirements source`), matrixPath, row.line)
    }
    if (!closureValues.includes(row.cat)) {
      fail(
        'C9',
        t(
          `${row.fs} 的类别写成「${row.cat}」，不在配置的闭环六值之内（${closureValues.join('／')}）`,
          `${row.fs} category is "${row.cat}", not one of the configured closure values (${closureValues.join(' / ')})`,
        ),
        matrixPath,
        row.line,
      )
    }
    for (const sr of row.srs) {
      if (!sr95.has(sr)) {
        fail('C9', t(`${row.fs} 承载列引用了危害日志里没有的 ${sr}`, `${row.fs} carrying column references ${sr}, which is not in the hazard log`), matrixPath, row.line)
      }
    }
    // 「由 SR 带出的危害」是闭合值，不手写：按 §4.1/危害日志 的 SR→HZ 推出来
    const want = []
    for (const sr of row.srs) {
      for (const h of sr95.get(sr)?.hz ?? []) if (!want.includes(h)) want.push(h)
    }
    if (row.carried.join('|') !== want.join('|')) {
      fail(
        'C9',
        t(
          `${row.fs} 的「由 ${srPrefix} 带出的危害」写成 ${row.carried.join('、') || '—'}，闭合推算应是 ${want.join('、') || '—'}`,
          `${row.fs} "hazards carried by ${srPrefix}" is written ${row.carried.join(', ') || '—'}, the closure implies ${want.join(', ') || '—'}`,
        ),
        matrixPath,
        row.line,
      )
    }
    for (const h of row.direct) {
      if (!hz95.includes(h)) {
        fail('C9', t(`${row.fs} 的直接危害引用了危害日志里没有的 ${h}`, `${row.fs} direct-hazard column references ${h}, which is not in the hazard log`), matrixPath, row.line)
      }
    }
    for (const h of [...row.carried, ...row.direct]) covered.add(h)
  }
  const unCov = hz95.filter((h) => !covered.has(h))
  if (unCov.length) {
    fail('C9', t(`这些危害没有任何需求覆盖：${unCov.join(', ')}`, `no requirement covers these hazards: ${unCov.join(', ')}`), matrixPath, closure.sec42Line)
  }

  // C10：断点集合 = 需求侧「既无 SR 承载、也无直接危害」，加上「有 SR 却没有需求落点」
  // 类别不需要自己 SR 的那几类（证据／边界／目标这类）不参与判：它们在 §4.2 里整类都没有
  // SR 也没有直接危害，本该如此。哪些类别算这一类不写死词表，而是从矩阵里算：
  // 整类都没有 SR 且整类都没有直接危害的类别，就是「不承载危害」的类别。
  const catRows = new Map()
  for (const row of r42) {
    if (!catRows.has(row.cat)) catRows.set(row.cat, [])
    catRows.get(row.cat).push(row)
  }
  const selfContained = new Set(
    [...catRows.entries()]
      .filter(([, rows]) => rows.every((r) => r.srs.length === 0 && r.direct.length === 0))
      .map(([cat]) => cat),
  )
  const broken = new Set()
  for (const row of r42) {
    if (row.srs.length || row.direct.length) continue
    if (selfContained.has(row.cat)) continue
    // 说明列里已经点到某个 SR 的，按「随别的 SR 一并验收」处理，不算断点
    if (row.note.includes(`${srPrefix}-`)) continue
    broken.add(row.fs)
  }
  const srOrphan = [...sr95.keys()].filter((sr) => !inv.get(sr) || inv.get(sr).length === 0)
  const live = new Set([...broken, ...srOrphan])
  const settled = new Map()
  for (const { text, line } of closure.sec43Lines ?? []) {
    if (!text.trim().startsWith('|')) continue
    const c = splitRow(text)
    if (c.length < 3) continue
    // 表头与分隔行不是数据行
    if (c[2] === '状态' || c[2] === '' || /^[-: ]*$/.test(c[2])) continue
    const ids = backticked(c[1]).filter((tok) => isId(tok, reqPrefix) || isId(tok, srPrefix))
    if (!ids.length) continue
    for (const id of ids) settled.set(id, { status: c[2].trim(), line })
  }
  for (const b of [...live].sort()) {
    const hit = settled.get(b)
    if (!hit) {
      fail('C10', t(`${b} 仍是断点，但 §4.3 没登记它`, `${b} is still a break, but §4.3 does not list it`), matrixPath, 0)
    } else if (hit.status.includes(tr.settledMark)) {
      // 标了「已补」却还能复算出断点，说明补的是文档没补上真源
      fail('C10', t(`${b} 在 §4.3 被标成「${hit.status}」，但复算它仍是断点`, `${b} is marked "${hit.status}" in §4.3, but the recount still finds it broken`), matrixPath, hit.line)
    }
  }
  for (const b of [...settled.keys()].filter((x) => !live.has(x)).sort()) {
    const hit = settled.get(b)
    if (!hit.status.includes(tr.settledMark)) {
      fail('C10', t(`§4.3 把 ${b} 标成「${hit.status}」，但复算它已不是断点（应标「${tr.settledMark}」）`, `§4.3 marks ${b} as "${hit.status}", but the recount says it is no longer broken (mark it "${tr.settledMark}")`), matrixPath, hit.line)
    }
  }
  // 处置项必须是真实存在的编号，不能凭空写一个
  for (const b of [...settled.keys()].filter((x) => !inv.has(x) && !sr95.has(x) && !reqs.has(x)).sort()) {
    fail('C10', t(`§4.3 处置表出现不认识的编号 ${b}`, `§4.3 handling table mentions an unknown id ${b}`), matrixPath, settled.get(b).line)
  }

  // C11：§4.2 结尾的闭合自查句。六类的词与顺序都从配置取，句子里换了措辞也能抓
  const catCount = new Map()
  for (const row of r42) catCount.set(row.cat, (catCount.get(row.cat) ?? 0) + 1)
  const head = '需求侧\\s*\\d+\\s*条\\s*=\\s*'
  const wantExpr = closureValues
    .map((v, i) => `${escapeRe(v)}\\s*(\\d+)`)
    .join('\\s*/\\s*')
  const selfCheck = new RegExp(head + wantExpr).exec(closure.sec42 + '\n' + closure.sec43)
  if (!selfCheck) {
    fail('C11', t(`§4.2 结尾找不到闭合自查句（形如「需求侧 N 条 = ${closureValues.join(' / ')}」）`, `no closure self-check sentence at the end of §4.2 (expected the requirements-side total = ${closureValues.join(' / ')})`), matrixPath, closure.sec42Line)
  } else {
    const got = selfCheck.slice(1).map(Number)
    const want = closureValues.map((v) => catCount.get(v) ?? 0)
    if (got.join(',') !== want.join(',')) {
      fail('C11', t(`闭合自查写 ${got.join('/')}，复算是 ${want.join('/')}（按 ${closureValues.join(' / ')} 顺序）`, `closure self-check says ${got.join('/')}, the recount says ${want.join('/')} (in ${closureValues.join(' / ')} order)`), matrixPath, closure.sec42Line)
    }
  }
  const covCheck = /危害侧\s*(\d+)\s*条里被至少一条需求覆盖\s*\*\*(\d+)\s*条\*\*/.exec(closure.sec42 + '\n' + closure.sec43)
  if (!covCheck) {
    fail('C11', t('§4.2 结尾找不到危害覆盖数（形如「危害侧 N 条里被至少一条需求覆盖 **M 条**」）', `no hazard coverage count at the end of §4.2 (expected the hazard-side total and the covered count)`), matrixPath, closure.sec42Line)
  } else if (Number(covCheck[1]) !== hz95.length || Number(covCheck[2]) !== covered.size) {
    fail('C11', t(`危害覆盖写 ${covCheck[1]}/${covCheck[2]}，复算是 ${hz95.length}/${covered.size}`, `hazard coverage says ${covCheck[1]}/${covCheck[2]}, the recount says ${hz95.length}/${covered.size}`), matrixPath, closure.sec42Line)
  }
}

// ---------- C12 落地形态 ----------

if (!landingValues.length) {
  skip(['C12'], t('未配置 trace.landingValues：不知道落地形态有哪几个合法值，无法判断某一行写得对不对', `trace.landingValues is not configured: the legal landing-form values are unknown, so no row's landing form can be judged`))
} else {
  const landCount = new Map()
  for (const row of main103.values()) {
    if (row.cells.length > 1) landCount.set(row.cells[1].trim(), (landCount.get(row.cells[1].trim()) ?? 0) + 1)
  }
  for (const fs of [...main103.keys()].sort()) {
    const row = main103.get(fs)
    if (row.cells.length < 2) {
      fail('C12', t(`${fs} 行没有落地形态列`, `${fs} row has no landing-form column`), matrixPath, row.line)
      continue
    }
    const land = row.cells[1].trim()
    if (!landingValues.includes(land)) {
      fail(
        'C12',
        t(
          `${fs} 的落地形态写成「${land}」，不在配置的合法值之内（${landingValues.join('／')}）`,
          `${fs} landing form is "${land}", which is not one of the configured legal values (${landingValues.join(' / ')})`,
        ),
        matrixPath,
        row.line,
      )
      continue
    }
    // 复合写法等于没定归属：一条要求只允许一个交付侧
    if (/[/+与]/.test(land)) {
      fail('C12', t(`${fs} 的落地形态「${land}」是复合写法`, `${fs} landing form "${land}" is a compound form`), matrixPath, row.line)
    }
    const design = (row.cells[2] ?? '').trim()
    const impl = (row.cells[3] ?? '').trim()
    if (land === 'RTL' && impl.includes(NA_MARK)) {
      fail('C12', t(`${fs} 的落地形态是 RTL，但实现位置写「${NA_MARK}」（RTL 未做要写「${NONE_PREFIX}」）`, `${fs} landing form is RTL but implementation location says "${NA_MARK}" (an undone RTL item must say "${NONE_PREFIX}")`), matrixPath, row.line)
    }
    if (land === '固件') {
      const codeHit = CODE_ANCHOR_RE.test(impl)
      const docHit = isNone(impl) && DOC_ANCHOR_RE.test(design)
      if (!codeHit && !docHit) {
        fail('C12', t(`${fs} 的落地形态是固件，但既指不到代码、实现位置写「${NONE_PREFIX}」时设计条目也没指到任何文档锚点：${impl.slice(0, 40)}`, `${fs} landing form is firmware, but it points to no code and, with implementation location "${NONE_PREFIX}", the design item points to no document anchor either: ${impl.slice(0, 40)}`), matrixPath, row.line)
      }
    }
  }
  for (const key of landingValues) {
    // 统计句里同一段话列出全部六值，所以从「落地形态」四个字往后懒匹配到该值即可
    const m = new RegExp('落地形态[^。]*?' + escapeRe(key) + '\\s*(\\d+)\\s*条').exec(statsText)
    const want = landCount.get(key) ?? 0
    if (!m) {
      fail('C12', t(`统计句里找不到落地形态「${key}」的条数`, `stats line has no count for landing form "${key}"`), matrixPath, statsLine)
    } else if (Number(m[1]) !== want) {
      fail('C12', t(`落地形态「${key}」统计句写 ${m[1]}，复算是 ${want}`, `landing form "${key}" says ${m[1]} in the stats line, the recount says ${want}`), matrixPath, statsLine)
    }
  }
}

// ---------- 附注（不阻塞） ----------

for (const ev of [...evs.cover.keys()].sort()) {
  const cov = evs.cover.get(ev)
  if (!cov.size) {
    addNote(t(`${ev} 在证据包里没写覆盖哪条需求`, `${ev} does not say which requirement it covers in the evidence pack`), evDoc.path, evs.lineOf.get(ev) ?? 0)
    continue
  }
  for (const fs of [...cov].sort()) {
    const row = main103.get(fs)
    if (row && row.cells.length > 5 && !row.cells[5].includes(ev)) {
      // 证据的反向声明以证据包为准；矩阵证据列没写它就是评审时的第一个问题
      addNote(t(`${ev} 声明覆盖 ${fs}，但 ${fs} 的证据列没写它`, `${ev} claims to cover ${fs}, but the ${fs} evidence column does not list it`), matrixPath, row.line)
    }
  }
}

// ---------- 输出 ----------

const CHECKS = [
  ['C1', t('需求集合', `requirement set`)],
  ['C2', t('状态一致', `status agreement`)],
  ['C3', t('统计自洽', `stats self-consistent`)],
  ['C4', t('测试列可解析', `test column parses`)],
  ['C5', t('证据列可解析', `evidence column parses`)],
  ['C6', t('反向矩阵完整', `reverse matrix complete`)],
  ['C7', t('缺口数一致', `gap counts agree`)],
  ['C8', t('缺口编号齐全', `all gap ids present`)],
  ['C9', t('§四 三段闭环', `§4 three-part closure`)],
  ['C10', t('断点处置一致', `break handling agrees`)],
  ['C11', t('闭合自查数字', `closure self-check numbers`)],
  ['C12', t('落地形态自洽', `landing form self-consistent`)],
]
const badList = findings.filter((f) => f.level === '❌')
const ok = badList.length === 0

const checks = CHECKS.map(([id, title]) => {
  const mine = findings.filter((f) => f.check === id)
  return {
    id,
    title,
    skipped: skippedChecks.has(id),
    ok: !mine.some((f) => f.level === '❌'),
    findings: mine.length,
  }
})

const sources = {
  requirements: { path: rel(reqDoc.path), count: reqs.size },
  evidence: evDoc ? { path: rel(evDoc.path), count: evs.ids.size } : null,
  tests: testDoc ? { path: rel(testDoc.path), count: testIds.size } : null,
  cases: casesPath ? { path: rel(casesPath), count: caseNames.length } : null,
  hazards: hzDoc ? { path: rel(hzDoc.path), count: hzInfo.hz.length } : null,
  matrix: {
    path: rel(matrixPath),
    main: main103.size,
    reverse: reverse.size,
    orphans: orphan.size,
    closure: closure.r42.length,
  },
}

if (asJson) {
  console.log(
    JSON.stringify(
      {
        ok,
        checks,
        findings: findings.map((f) => ({ check: f.check, level: f.level, file: f.file, line: f.line, message: f.message })),
        sources,
        config: describeConfig(spec, t),
        skipped: skips.map((s) => t(`${s.checks.join(',')}：${s.reason}`, `${s.checks.join(',')}: ${s.reason}`)),
      },
      null,
      2,
    ),
  )
  process.exit(exitCodeFor({ error: ok ? 0 : 1, warn: 0 }, failOnArg ?? cfg.failOn))
}

console.log(t(`== trace-check：${basename(matrixPath)} 与真源对账 ==`, `== trace-check: ${basename(matrixPath)} vs. its sources ==`))
console.log(describeConfig(spec, t))
// 没配置的真源打「—」而不是 0：0 条会被读成「文档里真的一条都没有」，与「没告诉我哪份」是两回事
console.log(
  t(`真源：需求（${reqPrefix}）${reqs.size} 条 ｜ 证据（${evPrefix}）${evDoc ? evs.ids.size : '—'} 条`, `sources: requirements (${reqPrefix}) ${reqs.size} | evidence (${evPrefix}) ${evDoc ? evs.ids.size : '—'}`) +
    t(` ｜ 用例（${testPrefix}）${testDoc ? testIds.size : '—'} 个编号 ｜ CASES ${casesPath ? caseNames.length : '—'} 条`, ` | tests (${testPrefix}) ${testDoc ? testIds.size : '—'} ids | CASES ${casesPath ? caseNames.length : '—'}`),
)
console.log(
  t(`矩阵：主矩阵 ${main103.size} 行 ｜ 反向矩阵 ${reverse.size} 行 ｜ 未挂需求的 case ${orphan.size} 条`, `matrix: main ${main103.size} rows | reverse ${reverse.size} rows | cases with no requirement ${orphan.size}`) +
    t(` ｜ §四 ${srPrefix} ${closure.r41.size} ／ 需求 ${closure.r42.length} 行`, ` | §4 ${srPrefix} ${closure.r41.size} / requirements ${closure.r42.length} rows`),
)
for (const s of skips) {
  console.log(t(`跳过：${s.checks.join('、')}（${s.reason}）`, `skipped: ${s.checks.join(', ')} (${s.reason})`))
}
if (verbose) {
  // 附注与状态分布只在 --verbose 打：默认输出要让「改文档的人」一眼看到结论，不给噪声
  const dist = statusBuckets.map((k) => `${k} ${statusCount.get(k) ?? 0}`).join(t(' ｜ ', ` | `))
  console.log(t(`状态分布（以 ${basename(reqDoc.path)} 为准）：${dist}`, `status distribution (per ${basename(reqDoc.path)}): ${dist}`))
  for (const note of findings.filter((f) => f.level !== '❌')) {
    console.log(`ℹ️ [${note.check}] ${note.file}${note.line ? ':' + note.line : ''}  ${note.message}`)
  }
}
for (const f of badList) {
  console.log(`${f.level} [${f.check}] ${f.file}${f.line ? ':' + f.line : ''}  ${f.message}`)
}
// 结论里要把跳过的项点名：只写「全部一致」会让人以为 12 项都跑过了
const skippedIds = [...skippedChecks]
console.log(
  ok
    ? skippedIds.length
      ? t(`结论：已跑项全部一致（跳过 ${skippedIds.join('、')}，原因见上）`, `verdict: everything that ran is consistent (skipped ${skippedIds.join(', ')}, reasons above)`)
      : t('结论：全部一致（C1–C12）', `verdict: all consistent (C1–C12)`)
    : t(`结论：不一致 ${badList.length} 条（先改文档，不要改脚本）`, `verdict: ${badList.length} inconsistencies (fix the documents, not the script)`),
)
process.exit(exitCodeFor({ error: ok ? 0 : 1, warn: 0 }, failOnArg ?? cfg.failOn))
