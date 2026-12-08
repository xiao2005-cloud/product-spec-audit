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

import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cellCount, splitCells } from '../lib/table.mjs'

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
  const cols = cellCount(line)      // 行首行尾各一个空段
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
    const cells = splitCells(allLines[e.lineNo - 1])
    const ruleCell = cells.length >= 4 ? cells[cells.length - 1] : ''
    for (const rule of expandRules(ruleCell)) {
      if (!namedInEntries.has(rule)) namedInEntries.set(rule, e.id)
    }
  }

  // 覆盖表里作为「规则」列出现过的规则（只认每行第一格，避免把「抓不到什么」里顺带提到的算进来）
  const listedRules = new Set()
  for (const line of coverLines) {
    if (!line.trimStart().startsWith('|')) continue
    const first = splitCells(line)[0] ?? ''
    for (const rule of expandRules(first)) listedRules.add(rule)
  }

  for (const [rule, exampleId] of namedInEntries) {
    if (!listedRules.has(rule)) {
      add('⚠️', catalogRel, `${exampleId} 说它由 \`${rule}\` 抓，但覆盖关系表里没有 \`${rule}\` 这一行`)
    }
  }
}

// ── 4) 规则号三处对账：脚本发的 / 脚本登记的 / 文档写的 ──────────────────
// 这类债是「改一处、忘另一处」的必然结果，而且机器完全能判，所以不该靠人盯：
//   ① audit.mjs 能 add/pass 出来的号，必须都在它的 KNOWN_RULES 里。漏一个，那个号就既跳不掉
//      （profile 的 skip 与 --skip 都不认它），又会被 CFG-04 报成「不是已知规则号」——跳过一条
//      不存在的规则，等于什么都没跳，而输出里看不出这件事。
//   ② 三个脚本能报出来的号，必须在中英文文档里都查得到。用户是拿着输出里的号来搜文档的；
//      搜不到就等于这条规则没有解释。
//   ③ SECTION_GROUPS 的号由表驱动发射（代码里没有字面量），静态扫不到，所以单独核对。
const RULE_ADD = /add\(\s*'[^']*'\s*,\s*'([A-Z]{2,4}-\d{1,2}[a-z]?)'/g
const RULE_PASS = /pass\(\s*'([A-Z]{2,4}-\d{1,2}[a-z]?)'/g
// 有些号不走 add()：合成一条 finding 直接写进结果（如 consistency-scan 的 AL-01 是 { rule: 'AL-01', … }）。
// 漏掉这种写法，规则就等于「能报但查不到」，正是这一节要防的事。
const RULE_LITERAL = /rule:\s*'([A-Z]{2,4}-\d{1,2}[a-z]?)'/g

function emittedRules(rel) {
  const text = read(rel)
  if (text == null) return null
  // 注释里的号不是发射点，先剥掉，否则「规则名写在注释里」会被当成已实现
  const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  const out = new Set()
  for (const re of [RULE_ADD, RULE_PASS, RULE_LITERAL]) {
    for (const m of code.matchAll(re)) out.add(m[1])
  }
  return out
}

const SCRIPTS = [
  'skills/product-spec-audit/scripts/audit.mjs',
  'skills/product-spec-define/scripts/consistency-scan.mjs',
  'skills/product-spec-audit/scripts/fact-guard.mjs',
]
const SKILL_DOCS = {
  zh: ['skills/product-spec-audit/SKILL.md', 'skills/product-spec-define/SKILL.md'],
  en: ['skills/product-spec-audit/SKILL.en.md', 'skills/product-spec-define/SKILL.en.md'],
}

const docIds = {}
for (const [lang, rels] of Object.entries(SKILL_DOCS)) {
  docIds[lang] = new Set()
  for (const rel of rels) {
    const text = read(rel)
    if (text == null) continue
    for (const id of expandRules(text)) docIds[lang].add(id)
  }
}

const allEmitted = new Set()
for (const rel of SCRIPTS) {
  const ids = emittedRules(rel)
  if (ids == null) continue
  for (const id of ids) allEmitted.add(id)
  for (const lang of ['zh', 'en']) {
    const miss = [...ids].filter((id) => !docIds[lang].has(id)).sort()
    if (miss.length > 0) {
      add('⚠️', rel, `${lang.toUpperCase()} 文档里查不到这些规则号：${miss.join(', ')}——用户拿着输出里的号去搜，搜不到`)
    }
  }
}

// ① audit.mjs 的登记表必须等于它实际能发射的号（表驱动的 SC-0x 除外，见 ③）
const auditRel = SCRIPTS[0]
const auditText = read(auditRel)
if (auditText != null) {
  const kr = auditText.match(/const KNOWN_RULES = new Set\(\[([\s\S]*?)\]\)/)
  if (!kr) {
    add('❌', auditRel, '找不到 KNOWN_RULES 登记表——CFG-04 的 skip 校验依赖它，结构可能变了')
  } else {
    const known = new Set([...kr[1].matchAll(/'([A-Z]{2,4}-\d{1,2}[a-z]?)'/g)].map((m) => m[1]))
    const emitted = emittedRules(auditRel) ?? new Set()
    for (const id of [...emitted].sort()) {
      if (!known.has(id)) {
        add('❌', auditRel, `${id} 会报出来但没登记进 KNOWN_RULES：profile 的 skip 与 --skip 都不认它，写了也跳不掉`)
      }
    }
  }
}

// ② consistency-scan 也一样：AL-01 用它判「这条豁免归不归我管」，漏登记就等于替别的脚本报假失效
const scanRel = 'skills/product-spec-define/scripts/consistency-scan.mjs'
const scanText = read(scanRel)
if (scanText != null) {
  const sr = scanText.match(/const SCAN_RULES = new Set\(\[([\s\S]*?)\]\)/)
  if (!sr) {
    add('❌', scanRel, '找不到 SCAN_RULES 登记表——AL-01 的归属判定依赖它，结构可能变了')
  } else {
    const known = new Set([...sr[1].matchAll(/'([A-Z]{2,4}-\d{1,2}[a-z]?)'/g)].map((m) => m[1]))
    const emitted = emittedRules(scanRel) ?? new Set()
    for (const id of [...emitted].sort()) {
      if (!known.has(id)) {
        add('❌', scanRel, `${id} 会报出来但没登记进 SCAN_RULES：它自己的豁免失效判不出来，也会替别的脚本报假失效`)
      }
    }
    for (const id of [...known].sort()) {
      if (!emitted.has(id)) {
        add('⚠️', scanRel, `${id} 登记进了 SCAN_RULES 但脚本从不发它：豁免失效判定会对一个永远不会出现的号生效`)
      }
    }
  }
}

// ③ 表驱动的章节规则号也要在登记表里
const cfgText = read('lib/spec-config.mjs')
if (cfgText != null && auditText != null) {
  const kr = auditText.match(/const KNOWN_RULES = new Set\(\[([\s\S]*?)\]\)/)
  if (kr) {
    const known = new Set([...kr[1].matchAll(/'([A-Z]{2,4}-\d{1,2}[a-z]?)'/g)].map((m) => m[1]))
    for (const m of cfgText.matchAll(/id:\s*'(SC-\d{2})'/g)) {
      if (!known.has(m[1])) {
        add('❌', 'lib/spec-config.mjs', `SECTION_GROUPS 里的 ${m[1]} 没登记进 audit.mjs 的 KNOWN_RULES`)
      }
    }
  }
}

// ── 4b) 编号正本表的声明完整性（IDREF-01）────────────────────────────────
// 这条规则的全部项目知识都在 audit.idSets 里：条目写错（正则缺 (?<id> 组、编不过）时，
// 规则会安静地什么都不做——「没查」看起来和「查过没问题」一模一样，所以声明本身要被机械核对。
if (cfgText != null) {
  if (!/idSets:\s*\[\]/.test(cfgText)) {
    add('❌', 'lib/spec-config.mjs', 'DEFAULTS.audit 里没有 idSets 键：IDREF-01 读不到配置，会按「本项目没有这个概念」永久不启用')
  }
  const exText = read('spec-config.example.json')
  if (exText != null) {
    let ex = null
    try {
      ex = JSON.parse(exText)
    } catch {
      add('❌', 'spec-config.example.json', '示例配置不是合法 JSON')
    }
    const sets = ex?.audit?.idSets
    if (Array.isArray(sets)) {
      sets.forEach((s, i) => {
        for (const [key, val] of [['source.rowPattern', s?.source?.rowPattern], ['refPattern', s?.refPattern]]) {
          if (typeof val !== 'string') {
            add('❌', 'spec-config.example.json', `audit.idSets[${i}].${key} 应该是正则源码字符串`)
            continue
          }
          if (!val.includes('(?<id>')) {
            add('❌', 'spec-config.example.json', `audit.idSets[${i}].${key} 缺 (?<id>…) 捕获组：规则只能从这一组拿编号，缺了它就永远报「没扫到引用」`)
          }
          try {
            new RegExp(val)
          } catch (e) {
            add('❌', 'spec-config.example.json', `audit.idSets[${i}].${key} 不是合法正则：${e.message}`)
          }
        }
      })
    }
  }
}

// ── 5) SKILL 文档里的表格：同一张表每行的列数必须等于表头 ────────────────
// 少一个竖线不会报错，只会让「级别」这类最后一列整体左移一格：读者看到的是「这一条没有级别」，
// 写的人以为写了。规则表是用户拿输出里的号来查解释的唯一入口，这类错必须机械核对——
// 本仓库自己就踩过：`RV-02` / `RV-02a` 两行漏了级别列，中英各一份，靠人眼看了很多轮没看出来。
for (const rel of Object.values(SKILL_DOCS).flat()) {
  const text = read(rel)
  if (text == null) continue
  const ls = text.split(/\r?\n/)
  let inFence = false
  for (let i = 0; i < ls.length; i += 1) {
    if (/^\s*(```|~~~)/.test(ls[i])) {
      inFence = !inFence
      continue
    }
    if (inFence) continue
    const isHeader = ls[i].startsWith('|') && /^\|[\s:|-]+\|$/.test((ls[i + 1] ?? '').trim())
    if (!isHeader) continue
    const want = (ls[i].match(/\|/g) ?? []).length
    let j = i + 2
    while (j < ls.length && ls[j].startsWith('|')) {
      const got = (ls[j].match(/\|/g) ?? []).length
      if (got !== want) {
        add('⚠️', `${rel}:${j + 1}`, `表格这一行有 ${got} 个竖线，表头是 ${want} 个——少一格会让最后一列整体左移`)
      }
      j += 1
    }
    i = j - 1
  }
}

// ── 项目痕迹 ─────────────────────────────────────────────────────────────
// 这个包是给任何产品规格集用的。文档、示例、注释里一旦出现某个具体项目的名字，
// 下一个人读到会以为自己进了别人的仓库，或者把示例当成自己的现状照抄。
// 只认「能指名道姓」的记号；行业通用缩写（SoC、TCM、DMA…）不算痕迹。
const PROJECT_TRACES = [
  [/V[0-9]+-[0-9]/, '块号前缀（如 Vx-nn）'],
  [/MODSPEC/, '某个项目的模块规格目录名'],
  [/\b(?:10[0-9]|11[0-9])_[^\s`|]/, '带编号的文档名（如 108_xxx.md）'],
  [/\b20_[^\s`|]*_v[0-9]/, '带版本号的文档名'],
  [/\b(?:I3C|CAN-?FD|GIRQ|PCLK|HCLK)\b/, '具体产品线或信号名'],
  [/(?:关节|伺服|电机|旋变)/, '具体行业术语'],
]
const TRACE_ALLOW = [
  // 章节归类词表里的协议名：任何规格集都可能用到，属于词表而非项目痕迹
  { file: 'lib/spec-config.mjs', contains: "'EtherCAT'" },
]
function walkRel(dir, rel, out) {
  for (const ent of readdirSync(join(root, dir), { withFileTypes: true })) {
    const name = ent.name
    if (ent.isDirectory()) {
      if (/^(?:node_modules|\.git|_bak|dist|build|\.cache)$/.test(name) || name.startsWith('.')) continue
      walkRel(join(dir, name), `${rel}${name}/`, out)
    } else if (/\.(?:md|mjs|js|json)$/.test(name)) {
      out.push(`${rel}${name}`)
    }
  }
  return out
}
for (const rel of walkRel('.', '', [])) {
  if (rel === 'scripts/check-docs.mjs') continue // 规则自身的词表不算痕迹
  const text = read(rel)
  if (text == null) continue
  const ls = text.split(/\r?\n/)
  for (let i = 0; i < ls.length; i += 1) {
    const line = ls[i]
    if (TRACE_ALLOW.some((a) => rel.endsWith(a.file) && line.includes(a.contains))) continue
    for (const [re, label] of PROJECT_TRACES) {
      const m = line.match(re)
      if (m) {
        add('❌', `${rel}:${i + 1}`, `出现了${label}「${m[0]}」——这个包要能脱离原项目独立使用，示例请换成占位名`)
        break
      }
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
