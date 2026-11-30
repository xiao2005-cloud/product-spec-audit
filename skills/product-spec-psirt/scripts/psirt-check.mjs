#!/usr/bin/env node
// psirt-check.mjs —— 事件流留痕（PSIRT / CRA Art. 14）里机器可核的那部分
//
// 解决的问题：漏洞响应记录最后出事几乎总在同一个地方——「时间」和「对外」。
//   时间：受理、24 h 预警、72 h 通知、14 天最终报告这四段时限写在手册里，
//         每次事件都要重新算一遍，算错没人复核，超时也没人看得出来。
//   对外：一份还带着 ⟦待填⟧ 的草稿被当成正式件发出去；或者发出去了，
//         但没人记得收件范围与审批人是谁——而 CRA 要的恰恰是
//         「什么时候、谁、依据什么、发给了谁」。
// 这两件事都能机械判：判据不是「写得对不对」，而是「记录里有没有写」。
//
// 用法:
//   node psirt-check.mjs <规格目录>                      # 扫 psirt.dir 下所有匹配 psirt.caseName 的案件目录
//   node psirt-check.mjs <规格目录> --case PSIRT-2026-001 # 只查一个案件
//   node psirt-check.mjs --dir <规格目录> --json          # 机器可读输出
//   node psirt-check.mjs <规格目录> --config _spec-config.json
//   node psirt-check.mjs <规格目录> --lang zh|en           # 输出语言（默认 zh，也可用环境变量 SPEC_LANG）
//
// 退出码：0 = 没有 ❌（--fail-on warn 时连 ⚠️ 也没有）；1 = 到线；2 = 目录/配置读不到
// --fail-on error|warn|never：只有达到这一级才返回 1；默认取 _spec-config.json 的 audit.failOn（error）。
//
// 九条规则的判据（每条的「为什么这么定」写在对应代码上方）：
//   PR-01 目录完整性：必备件缺一件就是 ❌；没有基线快照只是 ⚠️；
//         出现不在必备清单里的编号件报 ℹ️（追加的更正说明本身是合规行为，不是缺陷）。
//   PR-02 时限算术：只用记录里写出来的时间戳算，读不到就报 ℹ️ 跳过，绝不猜。
//   PR-03 对外闸门：出现「已发送」这类标记，就必须同时有 时间 / 收件范围 / 审批人。
//   PR-04 占位符：占位符留在「已声明发出」的对外件里 = ❌（这才是真事故）；
//         自标「草稿/未发送」的对外件里留占位符是正常留痕，只报 ℹ️。
//   PR-05 72 h 通知分段：配置里给的每段标题片段都得出现在 72 h 件里，缺一段 ⚠️。
//   PR-06 越界词：对外件里出现内部用语 ⚠️（词表由项目给，默认空＝不查）。
//   PR-07 只追加：只在能证明「基线是某份记录的副本」时逐行比对删改，宁可少报。
//   PR-08 跨件一致：同一案件的 CVSS 基础分/定级声明出现两个值 ⚠️。
//   PR-09 索引层：记录库里有、台账（索引层）里没有的案件 ⚠️。
//
// 查不到什么（必须人工，本脚本一行都不判）：
//   定级是否合理、修复是否真有效、对外措辞是否合规。理由见 SKILL.md。

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { compile, describeConfig, exitCodeFor, loadSpecConfig, setConfigLang, takeOption } from '../../../lib/spec-config.mjs'
import { makeT, resolveLang, takeLang } from '../../../lib/i18n.mjs'

const usage = () =>
  [
    t('用法: node psirt-check.mjs [<规格目录>] [--dir <规格目录>] [--case <PSIRT-2026-001>] [--json] [--config <_spec-config.json>] [--lang zh|en]', 'usage: node psirt-check.mjs [<spec dir>] [--dir <spec dir>] [--case <PSIRT-2026-001>] [--json] [--config <_spec-config.json>] [--lang zh|en]'),
    '',
    t('默认扫描 psirt.dir 下所有匹配 psirt.caseName 的子目录（未配置 psirt.dir 则跳过，退出码 0）。', 'By default every subdirectory of psirt.dir matching psirt.caseName is scanned (without psirt.dir the check is skipped, exit 0).'),
    t('规则：PR-01 目录完整性 / PR-02 时限算术 / PR-03 对外闸门 / PR-04 占位符 /', 'rules: PR-01 directory completeness / PR-02 deadline arithmetic / PR-03 outbound gate / PR-04 placeholders /'),
    t('      PR-05 72 h 分段 / PR-06 越界词 / PR-07 只追加 / PR-08 跨件一致 / PR-09 索引层', '       PR-05 72 h segmentation / PR-06 out-of-scope words / PR-07 append-only / PR-08 cross-file agreement / PR-09 index layer'),
    t('退出码：0 = 无 ❌（--fail-on warn 时连 ⚠️ 也没有）；1 = 到线；2 = 目录或配置读不到', 'exit codes: 0 = no ❌ (not even ⚠️ with --fail-on warn); 1 = a line was crossed; 2 = directory or config unreadable'),
    '',
    t('选项：--fail-on error|warn|never（默认取 _spec-config.json 的 audit.failOn = error）', 'options: --fail-on error|warn|never (defaults to audit.failOn in _spec-config.json = error)'),
  ].join('\n')

let argv = process.argv.slice(2)
let configArg
let dirArg
let caseArg
let failOnArg
let langArg
try {
  let taken = takeOption(argv, '--config')
  configArg = taken.value
  argv = taken.rest
  taken = takeLang(argv)
  langArg = taken.lang
  argv = taken.rest
  taken = takeOption(argv, '--dir')
  dirArg = taken.value
  argv = taken.rest
  taken = takeOption(argv, '--case')
  caseArg = taken.value
  argv = taken.rest
  taken = takeOption(argv, '--fail-on')
  failOnArg = taken.value
  argv = taken.rest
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
const positional = argv.filter((a) => !a.startsWith('-'))
const rootDir = resolve(dirArg ?? positional[0] ?? process.cwd())
if (!existsSync(rootDir)) {
  console.error(t(`规格目录不存在：${rootDir}`, `spec directory not found: ${rootDir}`))
  process.exit(2)
}

let spec
try {
  spec = loadSpecConfig({ explicitPath: configArg, roots: [rootDir] })
} catch (err) {
  console.error(err.message)
  process.exit(2)
}
const cfg = compile(spec.config)
const P = cfg.psirt
t = makeT(resolveLang({ explicit: langArg, config: spec.config }))
setConfigLang(t.lang)

if (!cfg.psirtEnabled) {
  // 没配记录库目录就等于「这个项目还没有 PSIRT 记录库」，不是错误，什么都不查
  console.log(t('跳过：PSIRT-留痕（未配置 psirt.dir：不知道记录库在哪）', `skipped: PSIRT trail (psirt.dir not configured: the record library location is unknown)`))
  if (asJson) console.log(JSON.stringify({ skipped: t('未配置 psirt.dir', `psirt.dir not configured`) }, null, 2))
  process.exit(0)
}

/**
 * psirt.dir / psirt.index 写成相对路径时，相对谁？配置可能放在别处（--config），
 * 所以按「配置文件所在目录 → 被扫描的规格目录 → 当前目录」依次试，先命中先用。
 * 都不命中返回 null，由调用方决定报错还是跳过。
 */
const resolveMaybe = (p, extra = []) => {
  if (!p) return null
  if (isAbsolute(p)) return existsSync(p) ? p : null
  for (const base of [spec.baseDir, rootDir, ...extra, process.cwd()]) {
    const cand = join(base, p)
    if (existsSync(cand)) return cand
  }
  return null
}

const recordDir = resolveMaybe(P.dir)
if (!recordDir) {
  console.error(t(`记录库读不到：psirt.dir = ${P.dir}（在配置目录、规格目录、当前目录下都没找到）`, `record library not found: psirt.dir = ${P.dir} (not found under the config directory, the spec directory, or the current directory)`))
  process.exit(2)
}
// 台账通常就摆在记录库里（也可能在规格目录根，两种摆法都遇到过），
// 所以索引层多试一次「相对记录库目录」——否则最常见的摆法会被误报成「索引层找不到」。
const indexPath = resolveMaybe(P.index, [recordDir])

const show = (p) => {
  const rel = relative(rootDir, p)
  return rel && !rel.startsWith('..') ? rel : p
}

// ---------- 文件读取缓存：同一次运行里每个文件只读一遍，规则之间共用 ----------
const cache = new Map()
const contentOf = (p) => {
  if (!cache.has(p)) {
    const text = readFileSync(p, 'utf8').replace(/^\uFEFF/, '')
    cache.set(p, { text, lines: text.split(/\r?\n/) })
  }
  return cache.get(p)
}
/** 文档标题行：判「这份文件是不是对外件」只看文件名与 H1，不看正文（正文里到处都在讨论对外） */
const titleOf = (p) => contentOf(p).lines.find((l) => /^#\s+/.test(l)) ?? ''

// ---------- 时间戳 ----------
// 接受四种写法，因为 PSIRT 记录里的时间来自四个不同地方：
//   1. 正文表格「2026-11-24 15:48（+08:00）」/「2026-11-24T15:47:00+08:00」/「2026/11/24 15:47」
//   2. 中文「2026 年 11 月 24 日 15:47」
//   3. 报告原文的 RFC 2822 头：「Tue, 24 Nov 2026 15:47:00 +0800」
//   4. frontmatter 的 created
// 只有日期没有时刻的（2026-11-24）算低精度：可以用来算「跨天」，但绝不拿它去算小时级时限。
const TZ_OFFSET_MIN = -new Date().getTimezoneOffset() // 本机时区，仅用于「没写时区」的时间
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
const DATE_TIME_RE =
  /(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?/g
const RFC2822_RE = /(\d{1,2})\s+([A-Z][a-z]{2})\s+(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{4})/g

/** 时区串 '+08:00' / '+0800' / 'Z' → 分钟偏移；没写返回 null（调用方再决定按谁算） */
const offsetOf = (raw) => {
  if (!raw) return null
  if (raw === 'Z') return 0
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(raw)
  if (!m) return null
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3]))
}

/** 时间只存「墙上时间 + 时区」，ms 等比对时再算——两侧一方写了时区一方没写时才不会算错 8 小时 */
const mkTime = (y, mo, d, h, mi, s, offMin, precision, raw) => ({
  y,
  mo,
  d,
  h,
  mi,
  s,
  offMin,
  precision,
  raw,
})
const msOf = (t, fallbackOff) =>
  Date.UTC(t.y, t.mo - 1, t.d, t.h, t.mi, t.s) - (t.offMin ?? fallbackOff ?? TZ_OFFSET_MIN) * 60000
/** 两个时点之差（分钟）。一侧写了时区、另一侧没写时，让没写的那侧沿用同一时区。 */
const deltaMin = (from, to) => {
  const shared = from.offMin ?? to.offMin
  return (msOf(to, shared) - msOf(from, shared)) / 60000
}

/** 在文本里找最精确的一个时间：有「时:分」的优先于只有日期的，同精度取先出现的 */
const pickTime = (text) => {
  const found = []
  for (const m of text.matchAll(DATE_TIME_RE)) {
    const hasClock = m[4] !== undefined
    const t = mkTime(
      Number(m[1]),
      Number(m[2]),
      Number(m[3]),
      hasClock ? Number(m[4]) : 0,
      hasClock ? Number(m[5]) : 0,
      hasClock && m[6] ? Number(m[6]) : 0,
      offsetOf(m[7]),
      hasClock ? 2 : 1,
      m[0],
    )
    if (t.mo < 1 || t.mo > 12 || t.d < 1 || t.d > 31 || t.h > 23 || t.mi > 59) continue
    found.push(t)
  }
  for (const m of text.matchAll(RFC2822_RE)) {
    const mo = MONTHS[m[2].toLowerCase()]
    if (!mo) continue
    found.push(
      mkTime(Number(m[3]), mo, Number(m[1]), Number(m[4]), Number(m[5]), m[6] ? Number(m[6]) : 0, offsetOf(m[7]), 2, m[0]),
    )
  }
  if (found.length === 0) return null
  return found.sort((a, b) => b.precision - a.precision)[0]
}

/** 在「带某个标签的行」上取时间：受理时间、内部拟定时点这类字段，比全文第一个时间可靠得多 */
const timeNearLabel = (lines, labelRe) => {
  for (let i = 0; i < lines.length; i++) {
    if (!labelRe.test(lines[i])) continue
    const t = pickTime(lines[i])
    if (t) return { ...t, line: i + 1 }
  }
  return null
}

/** 按标签优先级取值：先找语义标签，再退回 frontmatter 的 created，都没有就是「读不到」 */
const timeOfFile = (file, labelRes) => {
  const { lines } = contentOf(file.path)
  for (const re of labelRes) {
    const t = timeNearLabel(lines, re)
    if (t) return { ...t, file: file.path }
  }
  return null
}

const fmtDur = (min) => {
  const abs = Math.abs(min)
  if (abs < 1) return t(`${Math.round(abs * 60)} 秒`, `${Math.round(abs * 60)} s`)
  if (abs < 120) return t(`${Math.round(abs)} 分钟`, `${Math.round(abs)} min`)
  if (abs < 60 * 48) return t(`${(abs / 60).toFixed(1)} 小时`, `${(abs / 60).toFixed(1)} h`)
  return t(`${(abs / 1440).toFixed(1)} 天`, `${(abs / 1440).toFixed(1)} d`)
}

// ---------- findings ----------
const findings = []
const add = (level, rule, file, line, message) => {
  findings.push({ level, rule, file: typeof file === 'string' ? show(file) : show(file.path), line, message })
}

// 对外件的识别：文件名或 H1 里出现这些词 = 公告类对外件。
// 为什么不看正文：正文里到处在讨论「对外」，只有标题区是作者对文件性质的声明。
// 另外任何含 outboundMarkers 的文件也算（配置驱动的那一半）。
const OUTBOUND_RE = /对外|通告|预警|通知|公告|Art\.?\s*14/i
// 72 h 通知件、14 天最终报告件的识别（同样只看文件名与 H1）
const NOTIFY_RE = /72\s*h|72\s*小时|正式通知/i
const FINAL_RE = /最终报告|14\s*天|14\s*日/i
// 「本件还是草稿」的自声明。草稿里留占位符是正常留痕，不算事故（PR-04 判据的一半）
const DRAFT_RE = /草稿|未发送|未发出|待发送|待定稿|未会签|演练草稿/

const skips = []
const caseDirs = readdirSync(recordDir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
  .map((e) => join(recordDir, e.name))
  .filter((p) => cfg.psirtCaseRe.test(basename(p)))
  .filter((p) => (caseArg ? basename(p) === caseArg : true))
  .sort()

if (caseArg && caseDirs.length === 0) {
  console.error(t(`案件 ${caseArg} 在 ${recordDir} 下不存在（或名字不匹配 psirt.caseName）`, `case ${caseArg} does not exist under ${recordDir} (or its name does not match psirt.caseName)`))
  process.exit(2)
}

// 索引层存在性只查一次（它是记录库外面的台账，不属于任何一个案件）
if (!P.index) {
  skips.push(t('跳过：PR-09 索引层（未配置 psirt.index：不知道台账在哪）', `skipped: PR-09 index layer (psirt.index not configured: the ledger location is unknown)`))
} else if (!indexPath) {
  findings.push({
    level: '⚠️',
    rule: 'PR-09',
    file: P.index,
    line: 0,
    message: t(`索引层文档找不到：${P.index}——记录库里的案件在台账里没有出口，审核时等于「没发生」`, `index layer document not found: ${P.index} — a case in the record library with no ledger entry reads as never having happened in an audit`),
  })
}

const caseSummaries = []
for (const caseDir of caseDirs) {
  const caseId = basename(caseDir)
  const names = readdirSync(caseDir)
    .filter((n) => !n.startsWith('.'))
    .sort()
  const files = names.map((n) => ({ name: n, path: join(caseDir, n) }))
  const mdFiles = files.filter((f) => /\.md$/i.test(f.name))
  const baselines = mdFiles.filter((f) => cfg.psirtBaselineRe.test(f.name))
  const records = mdFiles.filter((f) => !cfg.psirtBaselineRe.test(f.name))
  const byPrefix = (prefix) => files.find((f) => f.name.startsWith(prefix))
  const isOutbound = (f) =>
    OUTBOUND_RE.test(f.name) ||
    OUTBOUND_RE.test(titleOf(f.path)) ||
    P.outboundMarkers.some((m) => contentOf(f.path).text.includes(m))
  const outbound = mdFiles.filter((f) => !cfg.psirtBaselineRe.test(f.name) && isOutbound(f))

  // ---------- PR-01 目录完整性 ----------
  // 必备件缺一件就是 ❌：十件套里任何一件缺失，都会让「什么时候、谁、依据什么、发给了谁」
  // 这条链断掉一环，而且是事后无法补的（补出来的记录与当时不一致）。
  if (P.requiredPrefixes.length === 0) {
    if (!skips.some((s) => s.includes('PR-01'))) {
      skips.push(t('跳过：PR-01 必备件（未配置 psirt.requiredPrefixes：不知道每案该有几件）', `skipped: PR-01 required files (psirt.requiredPrefixes not configured: the per-case file set is unknown)`))
    }
  } else {
    let present = 0
    for (const prefix of P.requiredPrefixes) {
      if (byPrefix(prefix)) {
        present += 1
        continue
      }
      add(
        '❌',
        'PR-01',
        caseDir,
        0,
        t(`${caseId} 缺少必备件 ${prefix}*（配置 psirt.requiredPrefixes 要求每案齐全）——缺的那一环事后补不出来`, `${caseId} is missing required file ${prefix}* (psirt.requiredPrefixes requires the full set per case) — that link in the chain cannot be recreated afterwards`),
      )
    }
  }
  if (!baselines.length) {
    add(
      '⚠️',
      'PR-01',
      caseDir,
      0,
      t(`${caseId} 没有基线快照（psirt.baselinePattern = ${P.baselinePattern}）：下次事件无法比对「影响面是否扩散」`, `${caseId} has no baseline snapshot (psirt.baselinePattern = ${P.baselinePattern}): the next event cannot be compared for spread of impact`),
    )
  }
  // 不认识的编号件只报 ℹ️：追加一份「NN_更正说明」正是只追加纪律要求的做法，
  // 把它当缺陷会让「老老实实追加」的人挨骂。
  const knownPrefixes = new Set(P.requiredPrefixes)
  for (const f of files) {
    const m = /^(\d{2,3})_/.exec(f.name)
    if (!m || knownPrefixes.has(`${m[1]}_`)) continue
    add(
      'ℹ️',
      'PR-01',
      f.path,
      0,
      t(`编号件 ${f.name} 不在 psirt.requiredPrefixes 里：若是更正说明/附件则正常；若是新的一类记录，请把它加进配置`, `numbered file ${f.name} is not in psirt.requiredPrefixes: fine if it is a correction note or attachment; if it is a new record type, add it to the config`),
    )
  }

  // ---------- PR-02 时限算术 ----------
  // 只从记录里写出来的时间戳出发算，读不到就报 ℹ️ 跳过——瞎猜一个时间点比不查更糟：
  // 报一次假的超时，之后就没人信这条规则了。
  const timing = []
  const f01 = byPrefix('01_')
  const f02 = byPrefix('02_')
  const received = f01
    ? timeOfFile(f01, [/收到[^\n]{0,8}时间|报告时间|发现时间/, /^\s*Date:/, /^created:/])
    : null
  const acknowledged = f02 ? timeOfFile(f02, [/受理时间/, /^created:/]) : null

  const limitCheck = (label, hours, from, to, toNote) => {
    if (!from || !to) {
      add(
        'ℹ️',
        'PR-02',
        from ? to ?? caseDir : f01 ?? caseDir,
        0,
        t(`${caseId} 读不到「${label}」的时间${from ? `（有收到时间，但找不到${toNote}的时点）` : '（事件原文里没有收到时间字段、Date 头或 created）'}，本段跳过——不猜`, `${caseId}: cannot read the "${label}" time${from ? ` (receipt time exists, but no ${toNote} point)` : ' (the event text has no receipt-time field, Date header, or created stamp)'}, so this segment is skipped — no guessing`),
      )
      return null
    }
    const min = deltaMin(from, to)
    if (min < -1) {
      add(
        'ℹ️',
        'PR-02',
        to.file,
        to.line,
        t(`${caseId}「${label}」的时点 ${to.raw} 早于收到时间 ${from.raw}：多半是两处记录的日期精度不同（只写了日期）或时区不同，需人工看，本段不判超时`, `${caseId} "${label}" timestamp ${to.raw} is earlier than the receipt time ${from.raw}: usually a date-precision (date-only) or time-zone difference between the two records — needs a human, this segment is not judged`),
      )
      return null
    }
    const ok = min <= hours * 60
    if (!ok) {
      add(
        '❌',
        'PR-02',
        to.file,
        to.line,
        t(`${caseId}「${label}」用了 ${fmtDur(min)}，超出 ${hours} h 上限（${fmtDur(hours * 60)}）——这是对外时限的硬约束，超时是不可补救的合规缺陷`, `${caseId} "${label}" took ${fmtDur(min)}, over the ${hours} h limit (${fmtDur(hours * 60)}) — outbound deadlines are a hard constraint; an overrun is an unrecoverable compliance defect`),
      )
    }
    return { label, min, hours, ok }
  }

  const ack = limitCheck(t('受理（收到→受理回执）', `ack (received → ack receipt)`), P.acknowledgeHours, received, acknowledged, t('受理回执', `ack receipt`))
  if (ack) timing.push(t(`受理 ${fmtDur(ack.min)}/${P.acknowledgeHours} h ${ack.ok ? '✅' : '❌'}`, `ack ${fmtDur(ack.min)}/${P.acknowledgeHours} h ${ack.ok ? '✅' : '❌'}`))

  // 「首次对外」取所有对外件里最早的那个时点（精度到分钟的才算）：
  // 用最早值是最保守的读法——对外通知的时限从第一份对外文本产出的时刻起算。
  const outboundTimes = outbound
    .map((f) => timeOfFile(f, [/内部拟定时点|拟定时点|发送时间|发出时间/, /^created:/]))
    .filter((t) => t && t.precision >= 2)
    .sort((a, b) => deltaMin(b, a))
  const firstOut = outboundTimes[0] ?? null
  const firstOutFile = firstOut ? records.find((f) => f.path === firstOut.file) : null
  const notify = limitCheck(
    t('首次对外通知（收到→第一份对外件）', `first outbound notification (received → first outbound file)`),
    P.notifyHours,
    received,
    firstOut,
    firstOutFile ? firstOutFile.name : t('对外件', `outbound file`),
  )
  if (notify) timing.push(t(`首次对外 ${fmtDur(notify.min)}/${P.notifyHours} h ${notify.ok ? '✅' : '❌'}`, `first outbound ${fmtDur(notify.min)}/${P.notifyHours} h ${notify.ok ? '✅' : '❌'}`))

  const finalFile = files.find((f) => FINAL_RE.test(f.name) || FINAL_RE.test(titleOf(f.path)))
  const finalTime = finalFile ? timeOfFile(finalFile, [/拟定时点|发送时间|发出时间|提交时间/, /^created:/]) : null
  const report = limitCheck(t('最终报告（收到→最终报告）', `final report (received → final report)`), P.reportHours, received, finalTime, t('最终报告', `final report`))
  if (report) timing.push(t(`最终报告 ${fmtDur(report.min)}/${P.reportHours} h ${report.ok ? '✅' : '❌'}`, `final report ${fmtDur(report.min)}/${P.reportHours} h ${report.ok ? '✅' : '❌'}`))

  // ---------- PR-03 对外闸门 ----------
  // 「已发送」三个字一出现，就必须能回答三个问题：什么时候、发给了谁、谁批准的。
  // 这不是格式要求——CRA 审核时问的就是这三样，答不上来等于没发过。
  const unnegatedMarkerHits = (file) => {
    const hits = []
    contentOf(file.path).lines.forEach((line, i) => {
      for (const marker of P.outboundMarkers) {
        let from = 0
        for (;;) {
          const at = line.indexOf(marker, from)
          if (at < 0) break
          from = at + marker.length
          // 「未发送」「待发出」不是「已发出」的声明，别把它们算成闸门触发
          if (/[未不尚待无没]/.test(line.slice(Math.max(0, at - 2), at))) continue
          hits.push({ line: i + 1, marker, text: line })
        }
      }
    })
    return hits
  }
  const sendRecordScope = (file) => {
    const { lines, text } = contentOf(file.path)
    const at = lines.findIndex((l) => /发[送出]记录|发出记录|已发出/.test(l))
    // 有「发送记录」小表就用它，没有就退回全文关键词——宁可放过，不要因为表格版式不同就报 ❌
    return at >= 0 ? lines.slice(at, at + 10).join('\n') : text
  }
  if (P.outboundMarkers.length === 0) {
    skips.push(t('跳过：PR-03 对外闸门（未配置 psirt.outboundMarkers：不知道什么词算「已发出」）', `skipped: PR-03 outbound gate (psirt.outboundMarkers not configured: the sent markers are unknown)`))
  } else {
    for (const f of outbound) {
      const hits = unnegatedMarkerHits(f)
      if (hits.length === 0) continue
      const scope = sendRecordScope(f)
      const missing = []
      if (!/时间/.test(scope)) missing.push(t('时间', `time`))
      if (!/收件|抄送|分发|收件人/.test(scope)) missing.push(t('收件范围', `recipient scope`))
      if (!/审批|授权|会签/.test(scope)) missing.push(t('审批人', `approver`))
      if (missing.length === 0) continue
      add(
        '❌',
        'PR-03',
        f.path,
        hits[0].line,
        t(`${f.name} 声明了「${hits[0].marker}」，但发送记录缺 ${missing.join(' / ')}——对外件发出前必须能回答「什么时候、发给了谁、谁批准」`, `${f.name} claims "${hits[0].marker}" but the send record lacks ${missing.join(' / ')} — before an outbound file goes out it must answer when, to whom, and who approved`),
      )
    }
  }

  // ---------- PR-04 占位符 ----------
  // 判据分两档，因为「草稿里有 ⟦X⟧」和「正式件里有 ⟦X⟧」是完全不同的两件事：
  //   已声明发出（或既不自标草稿也不声明发出）→ ❌ 不得发出；
  //   自标草稿/未发送 → ℹ️ 正常留痕，但发出前必须清零。
  // 这一档是本脚本最容易误报的地方：认真写的演练记录里，草稿带着 ⟦MAILBOX⟧ 恰恰是
  // 诚实的写法（缺什么就标什么），把它报成 ❌ 会让人把整条规则当噪声。
  if (P.placeholders.length === 0) {
    skips.push(t('跳过：PR-04 占位符（未配置 psirt.placeholders：不知道哪些符号算待填）', `skipped: PR-04 placeholders (psirt.placeholders not configured: the fill-in markers are unknown)`))
  } else {
    for (const f of outbound) {
      const { lines } = contentOf(f.path)
      const found = []
      lines.forEach((line, i) => {
        for (const ph of P.placeholders) {
          let from = 0
          for (;;) {
            const at = line.indexOf(ph, from)
            if (at < 0) break
            from = at + ph.length
            found.push({ line: i + 1, ph })
          }
        }
      })
      if (found.length === 0) continue
      const tally = new Map()
      for (const h of found) tally.set(h.ph, (tally.get(h.ph) ?? 0) + 1)
      const tallyText = [...tally].map(([ph, n]) => `${ph} ×${n}`).join(t('、', `, `))
      const sent = unnegatedMarkerHits(f).length > 0
      const draft = DRAFT_RE.test(contentOf(f.path).text)
      if (sent) {
        add(
          '❌',
          'PR-04',
          f.path,
          found[0].line,
          t(`${f.name} 里仍有占位符（${tallyText}），但本件已声明发出——占位符随对外件发出即对方拿到一份填不出的通知，不得发出`, `${f.name} still has placeholders (${tallyText}) but the file claims it was sent — sending it hands the recipient a notification they cannot fill in, so it must not go out`),
        )
      } else if (draft) {
        add(
          'ℹ️',
          'PR-04',
          f.path,
          found[0].line,
          t(`${f.name} 里仍有占位符（${tallyText}）：本件自标草稿/未发送，留痕合规；真实发出前必须清零（这一条是人闸）`, `${f.name} still has placeholders (${tallyText}): the file marks itself draft or unsent, so the trail is fine; they must be cleared before it really goes out (this one is a human gate)`),
        )
      } else {
        add(
          '❌',
          'PR-04',
          f.path,
          found[0].line,
          t(`${f.name} 是对外件、含占位符（${tallyText}），但既没自标草稿也没声明发出——状态不明，按「不得发出」处理；请标明本件是草稿还是已发`, `${f.name} is an outbound file with placeholders (${tallyText}) but marks itself neither draft nor sent — status unknown, treated as must-not-go-out; state whether it is a draft or sent`),
        )
      }
    }
  }

  // ---------- PR-05 72 h 通知分段 ----------
  // 72 h 件的分段是 Art. 14(2) 的要素清单：缺一段不是排版问题，是对方法定要求没覆盖。
  // 判据只看「这一段标题/要素名有没有出现」，判不了「填得对不对」（后者是人工）。
  const notifyFile = files.find((f) => NOTIFY_RE.test(f.name) || NOTIFY_RE.test(titleOf(f.path)))
  if (P.notifySections.length === 0) {
    skips.push(t('跳过：PR-05 72 h 分段（未配置 psirt.notifySections：不知道本项目的通知件分几段）', `skipped: PR-05 72 h notice sections (psirt.notifySections not configured: the notice section list is unknown)`))
  } else if (!notifyFile) {
    add(
      'ℹ️',
      'PR-05',
      caseDir,
      0,
      t(`${caseId} 里找不到 72 h 通知件（文件名或标题里没有「72h / 正式通知」），分段检查跳过`, `no 72 h notice file in ${caseId} (no 72h or formal notification in the file name or title); section check skipped`),
    )
  } else {
    const text = contentOf(notifyFile.path).text
    const missing = P.notifySections.filter((s) => !text.includes(s))
    if (missing.length) {
      add(
        '⚠️',
        'PR-05',
        notifyFile.path,
        0,
        t(`${notifyFile.name} 缺 ${missing.length} 段：${missing.map((s) => `「${s}」`).join(' ')}——72 h 件分段对应 Art. 14(2) 的要素清单，缺一段就是要素没覆盖`, `${notifyFile.name} is missing ${missing.length} section(s): ${missing.map((s) => `"${s}"`).join(' ')} — the 72 h notice sections map to the Art. 14(2) element list, so a missing section means an uncovered element`),
      )
    }
  }

  // ---------- PR-06 越界词 ----------
  if (P.bannedWords.length === 0) {
    skips.push(t('跳过：PR-06 越界词（未配置 psirt.bannedWords：不知道本项目哪些词不许对外）', `skipped: PR-06 out-of-bounds wording (psirt.bannedWords not configured: no restricted word list for this project)`))
  } else {
    for (const f of outbound) {
      const { lines } = contentOf(f.path)
      const hit = new Map()
      lines.forEach((line, i) => {
        for (const w of P.bannedWords) {
          if (!line.includes(w)) continue
          if (!hit.has(w)) hit.set(w, { line: i + 1, n: 0 })
          hit.get(w).n += 1
        }
      })
      for (const [w, rec] of hit) {
        add(
          '⚠️',
          'PR-06',
          f.path,
          rec.line,
          t(`${f.name} 出现了内部/越界用语「${w}」（${rec.n} 处）：对外件不得含内部用语，改写成可对外承诺的措辞`, `${f.name} contains internal wording ${w} (${rec.n} hits): outbound files must not carry internal language — rewrite it as something you can commit to externally`),
        )
      }
    }
  }

  // ---------- PR-07 只追加 ----------
  // 判据故意保守：只有在能证明「基线文件确实是某份记录的副本」时才逐行比对。
  // 本项目的 baseline_vN.md 是版本指纹基线（记录的是镜像字节、符号地址），
  // 与记录正文没有逐行对应关系；拿它逐行 diff 只会把整个基线表报成「被删的行」。
  // 判据：基线里 ≥60% 的实质行能在这份记录里找到（且至少 5 行）才算副本。
  const isSeparator = (l) => !l || l === '---' || /^[-|:\s]+$/.test(l)
  if (baselines.length && records.length) {
    let compared = 0
    for (const b of baselines) {
      const bLines = contentOf(b.path).lines.map((l) => l.trim()).filter((l) => !isSeparator(l))
      const bSet = new Set(bLines)
      let partner = null
      for (const r of records) {
        const rLines = contentOf(r.path).lines.map((l) => l.trim()).filter((l) => !isSeparator(l))
        if (rLines.length < 5) continue
        const common = rLines.filter((l) => bSet.has(l)).length
        if (common >= 5 && common / rLines.length >= 0.6) {
          partner = { r, rLines, common }
          break
        }
      }
      if (!partner) continue
      compared += 1
      const rSet = new Set(partner.rLines)
      // 只比「有信息的行」：短行（表格分隔、单字标签）差异太多，不是删改证据。
      // 元数据行也要排除：frontmatter 的 created/tags/状态、H1 标题、发送记录表头与三行，
      // 在每次另存/复制时本来就不同；不排除的话「只删了 2 行」会被报成 9 行。
      const META_RE = /^(created|updated|tags|title|状态|作者)\s*[:：]|^#{1,2}\s|^\|\s*(项|发送时间|收件范围|审批人|收件人|时点)\s*\|/
      const removed = bLines.filter((l) => !rSet.has(l) && l.length >= 6 && !META_RE.test(l))
      if (removed.length === 0) continue
      const explained = records.some((r) => /更正|撤回|删除说明|作废|改以|勘误/.test(contentOf(r.path).text))
      if (explained) {
        add(
          'ℹ️',
          'PR-07',
          b.path,
          0,
          t(`${b.name} 与 ${partner.r.name} 有 ${removed.length} 行差异，目录内已有更正/撤回说明——需人确认说明覆盖的就是这些行`, `${b.name} differs from ${partner.r.name} in ${removed.length} lines, and the directory has a correction or retraction note — a human must confirm the note covers exactly these lines`),
        )
      } else {
        add(
          '⚠️',
          'PR-07',
          b.path,
          0,
          t(`${b.name} 里这 ${removed.length} 行在 ${partner.r.name} 中不见了（如「${removed[0].slice(0, 30)}」），且目录内没有「更正 / 撤回 / 删除说明」——只追加纪律要求删改必须有解释，否则读者分不清是删了还是没写`, `${removed.length} lines of ${b.name} are gone from ${partner.r.name} (e.g. ${removed[0].slice(0, 30)}) and the directory has no correction, retraction, or deletion note — append-only discipline requires an explanation for every deletion, otherwise a reader cannot tell a deletion from an omission`),
        )
      }
    }
    if (compared === 0) {
      add(
        'ℹ️',
        'PR-07',
        baselines[0].path,
        0,
        t(`${baselines.map((b) => b.name).join('、')} 与本目录记录没有足够的逐行重合（它是版本指纹基线，不是记录副本），PR-07 不做逐行删改比对——这条判据宁可少报`, `${baselines.map((b) => b.name).join(', ')} share too little line-by-line overlap with the records in this directory (this is a version-fingerprint baseline, not a copy of the records), so PR-07 does no line-level add/remove comparison — this criterion prefers to under-report`),
      )
    }
  }

  // ---------- PR-08 跨件一致 ----------
  // 只查两个「对外必须一致」的量：CVSS 基础分与定级声明。
  // 不查「等级词」全文共现：记录里讨论「若如何则应升 L1」是正常的假设推理，
  // 按全文共现查会把每一处假设都报成矛盾（实测过的误报形态）。
  const scores = new Map()
  const levels = new Map()
  // 「基础分」后面必须紧跟 = : 为 是 才算一次分数断言。
  // 不能写成「基础分后面 12 字内出现小数」——「CVSS 4.0 的基础分不由本工具计算」这句里
  // 12 字内的 4.0 是版本号，实测就是这么误报出「两个不同值」的。
  // 另一路是「分数 + 评级词」（3.9（低）），对外件里最稳的写法。
  const SCORE_RES = [/基础分\s*[=:：为是]\s*[-*`\s]{0,4}(\d{1,2}\.\d)/g, /(\d{1,2}\.\d)\s*（(?:低|中|高|严重|紧急|无)）/g]
  const LEVEL_RE = /(?:级别|定级|分级)[\s|：:]*\**\s*L(\d)/g
  for (const f of records) {
    contentOf(f.path).lines.forEach((line, i) => {
      for (const re of SCORE_RES) {
        re.lastIndex = 0
        for (const m of line.matchAll(re)) {
          const v = m[1]
          if (!scores.has(v)) scores.set(v, [])
          const rec = scores.get(v)
          if (!rec.some((x) => x.file === f.path && x.line === i + 1)) rec.push({ file: f.path, line: i + 1 })
        }
      }
      LEVEL_RE.lastIndex = 0
      for (const m of line.matchAll(LEVEL_RE)) {
        const v = `L${m[1]}`
        if (!levels.has(v)) levels.set(v, [])
        const rec = levels.get(v)
        if (!rec.some((x) => x.file === f.path && x.line === i + 1)) rec.push({ file: f.path, line: i + 1 })
      }
    })
  }
  if (scores.size >= 2) {
    const list = [...scores].map(([v, locs]) => `${v}（${locs.map((l) => `${basename(l.file)}:${l.line}`).join('、')}）`)
    add(
      '⚠️',
      'PR-08',
      caseDir,
      0,
      t(`${caseId} 的 CVSS 基础分出现了 ${scores.size} 个不同值：${list.join(' / ')}——对外三件（预警/72 h/最终报告）的同一关键值必须一致，客户会拿两份文件对比`, `${caseId} shows ${scores.size} different CVSS base scores: ${list.join(' / ')} — the same key figure must match across the three outbound files (early warning, 72 h, final report); customers put them side by side`),
    )
  }
  if (levels.size >= 2) {
    const list = [...levels].map(([v, locs]) => `${v}（${locs.map((l) => `${basename(l.file)}:${l.line}`).join('、')}）`)
    add(
      '⚠️',
      'PR-08',
      caseDir,
      0,
      t(`${caseId} 的定级声明出现了 ${levels.size} 个不同值：${list.join(' / ')}——定级只能有一个当前值，改级要留更正说明`, `${caseId} shows ${levels.size} different severity statements: ${list.join(' / ')} — there can be only one current severity; a change needs a correction note`),
    )
  }

  // ---------- PR-09 索引层登记 ----------
  // 记录库里有、台账（索引层）里没有 = 审核时看不见的一起事件。
  if (indexPath) {
    if (!contentOf(indexPath).text.includes(caseId)) {
      add(
        '⚠️',
        'PR-09',
        indexPath,
        0,
        t(`索引层 ${basename(indexPath)} 没有提到案件 ${caseId}：记录库里有、台账里没有，周期性审核时等于「这起事件没发生」`, `index layer ${basename(indexPath)} does not mention case ${caseId}: it is in the record library but not in the ledger, so a periodic audit reads the event as never having happened`),
      )
    }
  }

  const caseFindings = findings.filter((f) => f.file.startsWith(show(caseDir)) || f.file === caseId)
  caseSummaries.push({
    id: caseId,
    dir: caseDir,
    files: files.length,
    required: P.requiredPrefixes.length,
    requiredPresent: P.requiredPrefixes.filter((p) => byPrefix(p)).length,
    outbound: outbound.map((f) => f.name),
    timing,
    findings: caseFindings,
  })
}

// ---------- 输出 ----------
const errs = findings.filter((f) => f.level === '❌').length
const warns = findings.filter((f) => f.level === '⚠️').length
const infos = findings.filter((f) => f.level === 'ℹ️').length

if (asJson) {
  console.log(
    JSON.stringify(
      {
        root: rootDir,
        config: spec.sourcePath ?? '(defaults)',
        recordDir,
        index: indexPath,
        psirt: P,
        cases: caseSummaries,
        findings,
        summary: { error: errs, warn: warns, info: infos },
      },
      null,
      2,
    ),
  )
} else {
  console.log(t(`== PSIRT 留痕检查：${rootDir} ==`, `== PSIRT trail check: ${rootDir} ==`))
  console.log(describeConfig(spec, t))
  console.log(t(`记录库：${recordDir}`, `record library: ${recordDir}`))
  console.log(
    P.index
      ? t(`索引层：${indexPath ?? `（找不到）${P.index}`}`, `index layer: ${indexPath ?? `(not found) ${P.index}`}`)
      : t('索引层：（未配置 psirt.index，PR-09 跳过）', 'index layer: (psirt.index not configured, PR-09 skipped)'),
  )
  for (const s of [...new Set(skips)]) console.log(s)
  if (caseDirs.length === 0) {
    console.log(t(`记录库里没有匹配 psirt.caseName（${P.caseName}）的案件目录——没有事件可查`, `no case directory under the record library matches psirt.caseName (${P.caseName}) — nothing to check`))
  }
  for (const c of caseSummaries) {
    console.log(
      t(`\n${c.id}｜件 ${c.files}`, `\n${c.id} | files ${c.files}`) +
        (c.required ? t(`（必备 ${c.requiredPresent}/${c.required}）`, ` (required ${c.requiredPresent}/${c.required})`) : '') +
        (c.timing.length
          ? t(`｜时限 ${c.timing.join('｜')}`, ` | timing ${c.timing.join(' | ')}`)
          : t('｜时限：（读不到时间，跳过）', ' | timing: (timestamps unreadable, skipped)')) +
        t(`｜对外件 ${c.outbound.length ? c.outbound.join('、') : '无'}`, ` | outbound files ${c.outbound.length ? c.outbound.join(', ') : 'none'}`),
    )
    const own = findings.filter((f) => f.rule && f.line !== undefined && c.findings.includes(f))
    for (const f of own) {
      console.log(`  ${f.level} [${f.rule}] ${f.file}${f.line ? `:${f.line}` : ''}  ${f.message}`)
    }
    if (own.length === 0) console.log(t('  （本案件没有机械可判的问题）', `  (no machine-decidable problems in this case)`))
  }
  // 不属于任何案件的发现（索引层那条）单独列，避免读者以为它漏了
  const outside = findings.filter((f) => !caseSummaries.some((c) => c.findings.includes(f)))
  for (const f of outside) {
    console.log(`\n${f.level} [${f.rule}] ${f.file}${f.line ? `:${f.line}` : ''}  ${f.message}`)
  }
  console.log(
    t(`\n结论：❌ ${errs}  ⚠️ ${warns}  ℹ️ ${infos}｜`, `\nverdict: ❌ ${errs}  ⚠️ ${warns}  ℹ️ ${infos} | `) +
      (errs === 0
        ? t('机械可判的都过了；定级是否合理、修复是否有效、对外措辞是否合规仍须人工', `everything machine-decidable passed; whether the severity call is sound, the fix effective and the outbound wording compliant still needs a human`)
        : t(`${errs} 条 ❌ 必须先修（对外件与时限不可补救）`, `${errs} ❌ must be fixed first (outbound files and deadlines cannot be repaired after the fact)`)),
  )
}

process.exit(exitCodeFor({ error: errs, warn: warns }, failOnArg ?? cfg.failOn))
