#!/usr/bin/env node
// check-docs.mjs —— 本包自己的文档自检（不是给用户规格文档用的，那是 skills/ 下的脚本）
//
// 为什么有这个脚本：docs/DEFECT-CATALOG.md 的条数如果靠手写、靠每次增补时在
// 「## 版本」里累加，它迟早会和目录里的条目行脱钩——并行编辑加进去的条目不会进账，
// 而读者只看得到那个总数。这恰好就是本目录第一类归档的那件事（手写的数与实数脱钩）。
// 所以：条数的唯一真值改为「目录里的条目行」，其它地方写的数一律由本脚本核对。
//
// 用法：
//   node scripts/check-docs.mjs [--root <包根>] [--json] [--quiet]
// 退出码：0 一致 / 1 不一致 / 2 读不到文件

import { readFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const argv = process.argv.slice(2)
const asJson = argv.includes('--json')
const quiet = argv.includes('--quiet')
const rootArg = argv.indexOf('--root')
const root = resolve(rootArg >= 0 ? argv[rootArg + 1] : join(HERE, '..'))

const findings = []
const add = (level, where, message) => findings.push({ level, where, message })

function read(rel) {
  const abs = join(root, rel)
  if (!existsSync(abs)) {
    add('❌', rel, '文件不存在')
    return null
  }
  try {
    return readFileSync(abs, 'utf8').replace(/^\uFEFF/, '')
  } catch (err) {
    add('❌', rel, `读不了：${err.message}`)
    return null
  }
}

// ── 1) 从目录本身数出条目：表格首列就是编号的那些行 ──────────────────────
const catalogRel = 'docs/DEFECT-CATALOG.md'
const catalog = read(catalogRel)
if (!catalog) {
  console.log('读不到缺陷目录，退出')
  process.exit(2)
}

const ID_RE = /^\|\s*([A-Z]{1,2})-(\d{1,2})\s*\|/
const entries = []           // { id, cls, num, lineNo, cols }
catalog.split(/\r?\n/).forEach((line, i) => {
  const m = line.match(ID_RE)
  if (!m) return
  const cols = line.split('|').length - 2      // 行首行尾各一个空段
  entries.push({ id: `${m[1]}-${m[2]}`, cls: m[1], num: Number(m[2]), lineNo: i + 1, cols })
})

if (entries.length === 0) {
  add('❌', catalogRel, '一条条目都没数到——判据是「表格首列就是编号」，目录结构可能变了')
}

// 编号唯一
const seen = new Map()
for (const e of entries) {
  if (seen.has(e.id)) {
    add('❌', `${catalogRel}:${e.lineNo}`, `编号 ${e.id} 与 ${catalogRel}:${seen.get(e.id)} 重复`)
  } else {
    seen.set(e.id, e.lineNo)
  }
}

// 每类从 1 开始、不跳号（跳号往往是删了条目却没留记录）
const byClass = new Map()
for (const e of entries) {
  if (!byClass.has(e.cls)) byClass.set(e.cls, [])
  byClass.get(e.cls).push(e)
}
for (const [cls, list] of byClass) {
  const nums = list.map((e) => e.num).sort((a, b) => a - b)
  for (let k = 0; k < nums.length; k++) {
    if (nums[k] !== k + 1) {
      add('⚠️', `${catalogRel}:${list[0].lineNo}`, `${cls} 类编号不连续：期望 ${k + 1}，实到 ${nums[k]}（删过条目就要在「## 版本」里写清）`)
      break
    }
  }
}

// 每条条目至少四列（编号 / 症状 / 根因 / 能抓它的规则）——照 CN-01 的同型病：少一列读起来像有、其实缺
for (const e of entries) {
  if (e.cols < 4) {
    add('⚠️', `${catalogRel}:${e.lineNo}`, `${e.id} 这一行只有 ${e.cols} 列，应该是 4 列（编号 / 症状 / 根因 / 能抓它的规则）`)
  }
}

const total = entries.length
const order = ['A', 'S', 'C', 'T', 'R', 'G', 'P', 'W', 'X', 'L']
const className = { A: '算术', S: '结构', C: '口径', T: '术语', R: '溯源', G: '论证', P: '图文', W: '流程', X: '追溯', L: '留痕' }
const breakdown = [...byClass.keys()]
  .sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99))
  .map((c) => `${className[c] ?? c} ${byClass.get(c).length}`)
  .join(' / ')

// ── 2) 其它地方写的条数必须等于实数 ─────────────────────────────────────
const CLAIMS = [
  { rel: 'README.md', re: /十类\s*(\d+)\s*条真实缺陷/g },
  { rel: 'docs/METHODOLOGY.md', re: /完整清单（(\d+)\s*条真实缺陷/g },
  { rel: 'skills/product-spec-define/SKILL.md', re: /十类共\s*(\d+)\s*条/g },
  { rel: 'locale/zh.json', re: /(\d+)\s*条真实缺陷的十类归档/g },
  { rel: 'locale/en.json', re: /(\d+)\s*real defects/g },
  { rel: catalogRel, re: /本文件共\s*\*\*(\d+)\s*条\*\*/g },
]

const claims = []
for (const { rel, re } of CLAIMS) {
  const text = rel === catalogRel ? catalog : read(rel)
  if (text == null) continue
  let hit
  let found = false
  while ((hit = re.exec(text)) !== null) {
    found = true
    const n = Number(hit[1])
    const lineNo = text.slice(0, hit.index).split(/\r?\n/).length
    claims.push({ rel, lineNo, stated: n })
    if (n !== total) {
      add('❌', `${rel}:${lineNo}`, `写的是 ${n} 条，目录里有 ${total} 条`)
    }
  }
  if (!found) {
    add('⚠️', rel, '没找到条数声明——文案改了就把这里同步改，否则本脚本失去意义')
  }
}

// ── 3) 条目里点名的规则，覆盖关系表里必须有对应行 ──────────────────────
// 判据要的是「规则 → 条目」这个方向，不是「每条条目都被列进表里」：
// 覆盖表按规则编排，**只能人工**的条目本来就不会出现在表里（它们靠的是「七道人工闸」那一节）。
// 第一版要求「每个条目的编号都要出现在覆盖表里」，报了 24 条永不可满足的警告；
// 第二版按规则方向查，又漏了表里的合并写法（`AR-00…03`、`RS-01/02/03`、`OP-02/02b/02c/02d/04`、
// `PR-01–PR-09`、`FS-01/02`），再报 14 条。所以规则名必须先展开成一个个具体代号再比对。
const RULE_TOKEN = /\b[A-Z]{2,4}-\d{1,2}[a-z]?\b|\bimpact\.mjs\b|\btrace-check\b|\bpsirt-check\b|\bspec-init\.mjs\b|\bconsistency-scan\b|\bfact-guard\b|\baudit\.mjs\b/g

// 把「合并写法」展开成具体规则代号：AR-00…03 / RS-01/02/03 / OP-02/02b/02c/02d/04 / PR-01–PR-09 / FS-01/02
function expandRules(cell) {
  const out = new Set()
  for (const t of cell.matchAll(RULE_TOKEN)) out.add(t[0])

  // 区间：PREFIX-AA … BB  或  PREFIX-AA–PREFIX-BB（只有纯数字且同前缀才展开）
  const rangeRe = /([A-Z]{2,4})-(\d{1,2})([a-z]?)\s*(?:…|\.{3}|\.{2}|–|—|~|～|至|到)\s*(?:([A-Z]{2,4})-)?(\d{1,2})([a-z]?)/g
  for (const m of cell.matchAll(rangeRe)) {
    const [, p1, a, sa, p2, b, sb] = m
    if (p2 && p2 !== p1) continue
    if (sa || sb) continue
    for (let n = Number(a); n <= Number(b); n++) out.add(`${p1}-${String(n).padStart(2, '0')}`)
  }

  // 并列：PREFIX-01/02/03、PREFIX-02/02b、PREFIX-01、03
  const listRe = /([A-Z]{2,4})-(\d{1,2}[a-z]?)((?:\s*[\/、,，]\s*\d{1,2}[a-z]?)+)/g
  for (const m of cell.matchAll(listRe)) {
    out.add(`${m[1]}-${m[2]}`)
    for (const tail of m[3].matchAll(/\d{1,2}[a-z]?/g)) out.add(`${m[1]}-${tail[0]}`)
  }
  return out
}

const coverStart = catalog.indexOf('## 规则与缺陷的覆盖关系')
if (coverStart < 0) {
  add('⚠️', catalogRel, '找不到「## 规则与缺陷的覆盖关系」一节')
} else {
  const coverLines = catalog.slice(coverStart).split(/\r?\n/)
  const allLines = catalog.split(/\r?\n/)

  // 条目第四列（能抓它的规则）里点到的规则
  const namedInEntries = new Map()          // rule → 首个提到的条目编号
  for (const e of entries) {
    const cells = allLines[e.lineNo - 1].split('|')
    const ruleCell = cells.length >= 5 ? cells[cells.length - 2] : ''
    for (const rule of expandRules(ruleCell)) {
      if (!namedInEntries.has(rule)) namedInEntries.set(rule, e.id)
    }
  }

  // 覆盖表里作为「规则」列出现过的规则（只认每行第一格，避免把「抓不到什么」里顺带提到的算进来）
  const listedRules = new Set()
  for (const line of coverLines) {
    if (!line.trimStart().startsWith('|')) continue
    const first = line.split('|')[1] ?? ''
    for (const rule of expandRules(first)) listedRules.add(rule)
  }

  for (const [rule, exampleId] of namedInEntries) {
    if (!listedRules.has(rule)) {
      add('⚠️', catalogRel, `${exampleId} 说它由 \`${rule}\` 抓，但覆盖关系表里没有 \`${rule}\` 这一行`)
    }
  }
}

// ── 输出 ────────────────────────────────────────────────────────────────
const errors = findings.filter((f) => f.level === '❌').length
const warns = findings.filter((f) => f.level === '⚠️').length

if (asJson) {
  console.log(JSON.stringify({ root, total, breakdown, entries: entries.length, claims, findings, errors, warns }, null, 2))
} else if (!quiet) {
  console.log(`文档自检：${root}`)
  console.log(`条目实数：${total} 条（${breakdown}）｜声明处 ${claims.length} 个`)
  for (const f of findings) console.log(`  ${f.level} ${f.where}  ${f.message}`)
  console.log(
    errors === 0 && warns === 0
      ? '结论：一致（条数与声明、编号唯一且连续、覆盖关系表齐全）'
      : `结论：❌ ${errors}  ⚠️ ${warns}`
  )
}

process.exit(errors > 0 ? 1 : 0)
