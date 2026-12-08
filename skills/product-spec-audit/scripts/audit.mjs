#!/usr/bin/env node
/**
 * 规格文档一致性检查（product-spec-audit 技能自带脚本）
 *
 * 只检查可机械判定的部分：章节完整性、归属列、面积合计自洽、表内重复行、
 * 置信度图例、开放问题、修订记录、引脚预算是否存在。
 * 语义类判据（边界同构性、并集是否重叠、数字含义是否矛盾）仍须人工审查。
 *
 * 用法：
 *   node audit.mjs <规格文档.md> [--lang zh|en]
 *   node audit.mjs <规格文档.md> --json [--lang zh|en]
 *
 * 一次只核一份文档（判据都是「文档内部是否自洽」）。整目录的跨节/跨文档一致性用
 * consistency-scan.mjs（它可以直接收目录）；传目录给本脚本会明确报错并指路。
 *
 * 退出码：0 = 无 error 级问题；1 = 有 error；2 = 用法/文件错误。
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { compile, DEFAULTS, describeConfig, exitCodeFor, FAIL_LEVELS, loadSpecConfig, SECTION_GROUPS, sectionGroupRe, setConfigLang, takeOption } from '../../../lib/spec-config.mjs'
import { makeT, resolveLang, takeLang } from '../../../lib/i18n.mjs'
import { splitCells, splitCellsRaw } from '../../../lib/table.mjs'

let argv
let configArg
let failOnArg
let langArg
try {
  const withConfig = takeOption(process.argv.slice(2), '--config')
  const withFailOn = takeOption(withConfig.rest, '--fail-on')
  const noLang = takeLang(withFailOn.rest)
  argv = noLang.rest
  configArg = withConfig.value
  failOnArg = withFailOn.value
  langArg = noLang.lang
} catch (err) {
  process.stderr.write(`${err.message}\n`)
  process.exit(2)
}

// 配置还没读，先按 --lang / SPEC_LANG 定语言；读到配置后再按 locale.lang 覆盖一次。
let t = makeT(resolveLang({ explicit: langArg }));
setConfigLang(t.lang);

if (failOnArg !== undefined && !FAIL_LEVELS.includes(failOnArg)) {
  process.stderr.write(
    `${t(
      `--fail-on 只能是 ${FAIL_LEVELS.join(' / ')}（收到「${failOnArg}」）`,
      `--fail-on must be one of ${FAIL_LEVELS.join(' / ')} (got "${failOnArg}")`,
    )}\n`,
  )
  process.exit(2)
}

// 用法逐行双语：中文那一参原样保留（--lang zh 时逐字不变），英文按检查工具的口吻重写。
const USAGE =
  [
    t(
      '用法: node audit.mjs <规格文档.md> [--json] [--config <_spec-config.json>] [--fail-on error|warn|never] [--lang zh|en]',
      'usage: node audit.mjs <spec doc.md> [--json] [--config <_spec-config.json>] [--fail-on error|warn|never] [--lang zh|en]',
    ),
    '',
    t(
      '一次核一份文档。整目录（跨节、跨文档）用 consistency-scan.mjs，它可以直接传目录。',
      'One document per run. For a whole directory (across sections and documents) use consistency-scan.mjs, which takes a directory.',
    ),
    '',
    t(
      '--fail-on  多少级算「该拦」：error（默认）/ warn / never。观察期接 CI 用 never，先看输出不拦人。',
      '--fail-on  which level counts as blocking: error (default) / warn / never. Use never while wiring up CI: read the output, block nobody.',
    ),
    t(
      '           不写则取 _spec-config.json 的 audit.failOn。',
      '           Omitted, it takes audit.failOn from _spec-config.json.',
    ),
    '',
    t('检查规则：', 'rules:'),
    t('  FM-*  frontmatter 完整性（created / tags / 状态）', '  FM-*  frontmatter completeness (created / tags / status)'),
    t(
      '  SC-*  必备章节（场景、算力、存储、模拟前端、通信、安全、汇总、开放问题）',
      '  SC-*  required sections (scenarios, compute, storage, analog front end, comms, safety, summary, open questions)',
    ),
    t('  AT-*  规格表每一行的「归属」列', '  AT-*  the attribution column on every spec table row'),
    t('  AR-*  面积合计与分项之和是否自洽', '  AR-*  whether the area total agrees with the sum of its parts'),
    t('  DU-*  同一张表内的重复行', '  DU-*  duplicate rows inside one table'),
    t('  CF-*  置信度图例与标记使用', '  CF-*  confidence legend and marker usage'),
    t('  PN-*  引脚预算表是否存在', '  PN-*  whether a pin budget table exists'),
    t(
      '  OP-*  开放问题：条目与「指向真源的指针」二选一，都没有才算空；条目须绑定「决定哪个数」',
      '  OP-*  open questions: an item or a pointer to the source of truth, empty only when both are missing; each item must bind "which number this decides"',
    ),
    t('  RV-*  修订记录', '  RV-*  revision log'),
    t(
      '  FS-*  安全等级有没有机制支撑、机制停用后论证是否悬空',
      '  FS-*  does the safety level rest on a mechanism, and does the argument dangle once that mechanism is retired',
    ),
    t(
      '  RS-*  来源是否有外部锚点、假设是否标「（推演，非需求）」、同值数字副本',
      '  RS-*  external anchors on sources, the required literal marker （推演，非需求） on assumptions, same-value number copies',
    ),
    t('  RP-*  评审预演与反事实检查是否留下痕迹', '  RP-*  any trace of review rehearsal and counterfactual checks'),
    t(
      '  WC-*  未采纳的警告是否登记了理由与批准人',
      '  WC-*  are unadopted warnings logged with a reason and an approver',
    ),
    t(
      '  CH-*  是否与同目录的决策台账对过账（文件名见 docs.ledger）',
      '  CH-*  reconciled against the decision ledger in the same directory (file name in docs.ledger)',
    ),
    t(
      '  CFG-* 词表配置自检：docs 文件是否存在、载体与停用词是否冲突、锚点词表覆盖是否丢词',
      '  CFG-* config self-check: do the docs files exist, do carriers collide with retired terms, does the anchor list lose words',
    ),
    '',
    t(
      '文档类型（audit.profiles）：结构类规则（SC-0x 必备章节、PN-0x 引脚预算）是按「规格表」写的，',
      'document types (audit.profiles): structural rules (SC-0x required sections, PN-0x pin budget) are written for a spec table,',
    ),
    t(
      '证据包、流程手册、演练记录、追溯矩阵的结构是另一套。配置里给某类文件登记 skip 规则号后，',
      'evidence packs, process manuals, drill records and trace matrices are structured differently. Once a file type registers skip rule ids in config,',
    ),
    t(
      '本脚本对它们不跑、并在结果里明写「按类型跳过」——跳过不等于通过。',
      'this script does not run them for it, and the output says "skipped by type" — skipped is not passed.',
    ),
    '',
    t(
      '项目配置（文档名、归属取值、核/机制对、锚点词表）从 _spec-config.json 读，',
      'project config (document names, attribution values, core/mechanism pairs, anchor word lists) comes from _spec-config.json,',
    ),
    t(
      '找不到就用通用默认值；示例见包根 spec-config.example.json。',
      'falling back to generic defaults when it is absent; see spec-config.example.json at the package root.',
    ),
  ].join('\n') + '\n'

if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
  process.stdout.write(USAGE)
  process.exit(argv.length === 0 ? 2 : 0)
}

const targetArg = argv.find((a) => !a.startsWith('-'))
const asJson = argv.includes('--json')
if (!targetArg) {
  process.stderr.write(USAGE)
  process.exit(2)
}

const targetPath = resolve(targetArg)

// audit 的判据都是「同一份文档内部是否自洽」，一次只吃一份。传目录进来时给个明确出路，
// 而不是让 readFileSync 抛 EISDIR 栈（栈里的人看不出自己该换哪个工具）。
try {
  if (statSync(targetPath).isDirectory()) {
    process.stderr.write(
      t(`传入的是目录：${targetPath}\n`, `that is a directory: ${targetPath}\n`) +
        t(
          'audit 一次核一份文档（它自身是否自洽：章节、归属、合计、置信度、引脚、开放问题、安全论证）。\n',
          'audit checks one document at a time (whether it is self-consistent: sections, attribution, totals, confidence, pins, open questions, safety argument).\n',
        ) +
        t(
          '整目录的跨节/跨文档一致性请用 consistency-scan（可以直接传目录）：\n',
          'for whole-directory consistency across sections and documents use consistency-scan (it takes a directory):\n',
        ) +
        t(
          `  node <本 bundle>/skills/product-spec-define/scripts/consistency-scan.mjs "${targetPath}"\n`,
          `  node <this bundle>/skills/product-spec-define/scripts/consistency-scan.mjs "${targetPath}"\n`,
        ),
    )
    process.exit(2)
  }
} catch {
  // 文件不存在的情况交给下面的读取分支报同一句话
}

let spec
try {
  // 配置按「最近的祖先目录」找。原来只往上找两级：文档放在子目录里（PSIRT 记录库、
  // 代码工程 README 下面还有一层）时，配置根本没被读进来，那份文档就静默退回默认词表——
  // 于是同一份文档在根目录跑和在子目录跑，判据不一样，而输出只说「本目录没有 _spec-config.json」，
  // 看不出是「找得不够深」。向上走到盘根为止，最近的配置生效（子项目自带配置时仍然是它自己说了算）。
  const configRoots = (() => {
    const out = []
    let d = dirname(targetPath)
    for (let i = 0; i < 8; i += 1) {
      out.push(d)
      const up = dirname(d)
      if (up === d) break
      d = up
    }
    return out
  })()
  spec = loadSpecConfig({ explicitPath: configArg, roots: configRoots })
} catch (err) {
  process.stderr.write(`${err.message}\n`)
  process.exit(2)
}
const cfg = compile(spec.config)

// 配置读到了：语言优先级里多了 locale.lang（--lang > SPEC_LANG > locale.lang > 中文）。
t = makeT(resolveLang({ explicit: langArg, config: spec.config }));
setConfigLang(t.lang);

// ---------------------------------------------------------------- 文档类型（profile）
// 结构类规则是按「规格表」写的：必备章节、引脚预算、面积汇总对证据包/流程手册/演练记录/追溯矩阵
// 一律报，只会训练人忽略告警。配置里登记 skip 规则号后对这些文件不跑，并在输出里明写「按类型跳过」。
const PROFILES = spec.config.audit?.profiles ?? []
const docName = basename(targetPath)
const hitProfile = PROFILES.find((p) => (p.match ?? []).some((m) => docName.startsWith(m))) ?? null
const SPEC_DOCS = spec.config.audit?.specDocs ?? []
const skippedRules = new Set(hitProfile?.skip ?? [])
const skipRule = (id) => skippedRules.has(id)

// 文档自述类型（frontmatter 的 type:）：事件留痕 / 工程说明 / 决策记录这类文档不是规格表，
// 章节完整性与置信度分级都不适用。可信的做法是「文档自己说它是什么」，不是靠文件名前缀猜——
// 前缀会撞（01_/05_/10_）、README 又重名，写宽一点就把别的文档一起放过了。
const AUDIT_TYPES = spec.config.audit?.types ?? {}
let docType = null
let typeSkipped = []

// CFG-04 用：本脚本能报出的规则号全集。新增规则时要把号加进这里，否则 profile 的 skip 里写它会被告知
// 「不是已知规则号」——这正好也提醒：跳过一条不存在的规则，等于什么都没跳。
// 这份清单必须等于「实际能 add/pass 出来的号」：漏一个，那个号就既跳不掉（profile 与 --skip 都不认），
// 又会被 CFG-04 报成未知号。`scripts/check-docs.mjs` 现在会机械核对这两者相等。
const KNOWN_RULES = new Set([
  'FM-01','FM-02','FM-03',
  'SC-00','SC-01','SC-02','SC-03','SC-04','SC-05','SC-06','SC-07','SC-08',
  'AT-00','AT-01','AT-01a','AT-01b','AT-02',
  'AR-00','AR-01','AR-02','AR-03','AR-04',
  'DU-01',
  'PL-01',
  'CF-00','CF-01','CF-02','CF-03','CF-04','CF-05',
  'PN-00','PN-01','PN-02',
  'OP-01','OP-02','OP-02b','OP-02c','OP-02d','OP-03','OP-03a','OP-04',
  'RV-01',
  'RV-02',
  'RV-02a',
  'FS-01','FS-02',
  'RS-01','RS-02','RS-03',
  'RP-01','RP-02',
  'WC-01',
  'CH-01','CH-02',
  'CFG-00','CFG-01','CFG-02','CFG-03','CFG-04',
  'RG-00','RG-01','RG-02','RG-03','RG-04','RG-05','RG-06','RG-07','RG-08',
  'NUM-01','NUM-02','IDREF-01','REF-01','PAIR-01',
  'AL-01',
])

let raw
try {
  raw = readFileSync(targetPath, 'utf8')
} catch (err) {
  process.stderr.write(t(`无法读取文件：${targetPath}\n${err.message}\n`, `cannot read file: ${targetPath}\n${err.message}\n`))
  process.exit(2)
}

const lines = raw.split(/\r?\n/)
const findings = []
const passes = []
const add = (level, rule, line, message) => findings.push({ level, rule, line, message })
const pass = (rule, message) => passes.push({ rule, message })

// ---------------------------------------------------------------- CFG 词表配置自检
// 配置是手写的第二份事实：写错不报错，只会让依赖它的规则静默失效或静默变宽。
// 这三条只查「配置 ↔ 目录」「配置 ↔ 配置」的内部一致性，不评价配置是否够全。

if (!spec.sourcePath) {
  pass('CFG-00', t('本目录没有 _spec-config.json，全部走默认词表（无需自检）', 'no _spec-config.json in this directory: everything uses the default word lists (nothing to self-check)'))
} else {
  // 缺文件分两种，别混着报：
  // ① 显式配了名字、文件却不在 = 配置漂移（改名没同步 / 路径写错）→ 规则会静默失效，warn；
  // ② 名字还是内置默认值、文件也不在 = 这个项目根本没有那份文档（新项目必然如此：
  //    一次报五六条「00_决策台账.md 不存在」只会让人在第一分钟就学会忽略告警）→ info 合成一条。
  const DEFAULT_DOCS = DEFAULTS.docs
  const missingDocs = Object.entries(spec.config.docs).filter(
    ([, name]) => !existsSync(join(spec.baseDir, name)),
  )
  const driftedDocs = missingDocs.filter(([k, name]) => name !== DEFAULT_DOCS[k])
  const notYetDocs = missingDocs.filter(([k, name]) => name === DEFAULT_DOCS[k])
  if (driftedDocs.length > 0) {
    add(
      'warn',
      'CFG-01',
      0,
      t(
        `docs 显式指向的文件不存在：${driftedDocs.map(([k, v]) => `${k}→${v}`).join(t('、', ', '))}（在 ${spec.baseDir}）——依赖它的规则会静默失效；改名后请同步这里，或删掉该键让它继承默认`,
        `docs points at files that do not exist: ${driftedDocs.map(([k, v]) => `${k}→${v}`).join(', ')} (under ${spec.baseDir}) — rules that depend on them fail silently; after a rename sync it here, or drop the key to inherit the default`,
      ),
    )
  }
  if (notYetDocs.length > 0) {
    add(
      'info',
      'CFG-01',
      0,
      t(
        `用默认文档名的这几份文档还没建：${notYetDocs.map(([k, v]) => `${k}→${v}`).join(t('、', ', '))}——建了同名文件就会自动接上，不需要改配置`,
        `documents still on default names are not created yet: ${notYetDocs.map(([k, v]) => `${k}→${v}`).join(', ')} — create a file with that name and it wires up automatically, no config change needed`,
      ),
    )
  }
  if (missingDocs.length === 0) {
    pass(
      'CFG-01',
      t(
        `docs 的 ${Object.keys(spec.config.docs).length} 个文件名都指向真实文件`,
        `all ${Object.keys(spec.config.docs).length} docs file names point at real files`,
      ),
    )
  }

  const retiredTerms = spec.config.retirement.terms
  const carrierWords = spec.config.safety.carriers
  const contradictory = carrierWords.filter((c) =>
    retiredTerms.some((r) => c === r || c.includes(r) || r.includes(c)),
  )
  if (contradictory.length > 0) {
    add(
      'error',
      'CFG-02',
      0,
      t(
        `safety.carriers 里有已停用的机制：${contradictory.join(t('、', ', '))}——同一份配置里「已否决」与「合法安全载体」不能共存，FS-01 会据此放过或误报`,
        `safety.carriers lists retired mechanisms: ${contradictory.join(', ')} — "rejected" and "valid safety carrier" cannot coexist in one config; FS-01 will either wave things through or misfire on it`,
      ),
    )
  } else {
    pass(
      'CFG-02',
      t(
        `safety.carriers ${carrierWords.length} 个载体与 retirement.terms 无交集`,
        `safety.carriers: ${carrierWords.length} carriers, no overlap with retirement.terms`,
      ),
    )
  }

  const keywords = spec.config.anchors.keywords
  if (keywords.join('\u0000') !== DEFAULTS.anchors.keywords.join('\u0000')) {
    const lost = DEFAULTS.anchors.keywords.filter((w) => !keywords.includes(w))
    if (lost.length > 0) {
      add(
        'warn',
        'CFG-03',
        0,
        t(
          `anchors.keywords 覆盖后比默认少了 ${lost.length} 个词：${lost.join(t('、', ', '))}——数组是整体替换不是追加；补成并集，或删掉该键让它继承默认`,
          `the anchors.keywords override drops ${lost.length} default words: ${lost.join(', ')} — the array replaces, it does not append; make it a union, or drop the key to inherit the default`,
        ),
      )
    } else {
      pass(
        'CFG-03',
        t(
          `anchors.keywords 覆盖是默认的超集（多 ${keywords.filter((w) => !DEFAULTS.anchors.keywords.includes(w)).length} 个项目词）`,
          `the anchors.keywords override is a superset of the default (${keywords.filter((w) => !DEFAULTS.anchors.keywords.includes(w)).length} extra project words)`,
        ),
      )
    }

  // CFG-04：profiles 是手写配置，写错不报错——match 前缀写错 = 那条 profile 永不生效，
  // skip 里规则号写错 = 以为跳过了、其实照跑。两种都只能靠对目录与对规则号查出来。
  if (PROFILES.length === 0 && SPEC_DOCS.length === 0) {
    pass('CFG-04', t('未配 audit.profiles / audit.specDocs（全规则照跑、文档类型按内容推断）', 'no audit.profiles / audit.specDocs configured (every rule runs, document type inferred from content)'))
  } else {
    // 前缀对的是「文件名开头」，而文档会按分层放子目录（safety/、security/…）。
    // 只读顶层目录时，凡是搬进子目录的文档都配不上，报出一串「前缀写错」的假警告——
    // 真错（比如把 85_ 写成 58_）就淹在里面了。所以这里递归收集所有 .md 的 basename。
    const mdFiles = (() => {
      const out = []
      const walk = (dir) => {
        let entries
        try {
          entries = readdirSync(dir, { withFileTypes: true })
        } catch {
          return
        }
        for (const e of entries) {
          if (e.isDirectory()) {
            if (e.name === '.git' || e.name === 'node_modules') continue
            walk(join(dir, e.name))
          } else if (e.name.endsWith('.md')) {
            out.push(e.name)
          }
        }
      }
      walk(spec.baseDir)
      return out
    })()
    const bad = []
    PROFILES.forEach((p, k) => {
      const name = p?.name ?? `profiles[${k}]`
      const match = p?.match
      if (!Array.isArray(match) || match.length === 0) {
        bad.push(
          t(
            `${name}.match 为空或不是数组（这条 profile 永远不会命中）`,
            `${name}.match is empty or not an array (this profile can never match)`,
          ),
        )
      } else {
        for (const m of match) {
          if (!mdFiles.some((f) => f.startsWith(String(m)))) {
            bad.push(
              t(
                `${name}.match 里的「${m}」没有任何文档以它开头（前缀写错＝这条 profile 只是没生效）`,
                `${name}.match entry "${m}": no document starts with it (a wrong prefix just means the profile never applies)`,
              ),
            )
          }
        }
      }
      for (const s of p?.skip ?? []) {
        if (!KNOWN_RULES.has(String(s))) {
          bad.push(
            t(
              `${name}.skip 里的「${s}」不是已知规则号（写错了等于没跳过，那条规则照跑）`,
              `${name}.skip entry "${s}": not a known rule id (a typo means nothing is skipped and the rule still runs)`,
            ),
          )
        }
      }
    })
    // audit.types 也是手写：type 名要与文档 frontmatter 对得上，skip 号要真实存在，
    // 否则要么这份文档没被按类型跳过，要么跳过的是个不存在的号（等于什么都没跳）。
    for (const [typeName, ids] of Object.entries(AUDIT_TYPES)) {
      // 显式写 [] 是合法的：意思是「这类文档已登记，但不跳过任何规则」。
      // 这比「不登记」好——不登记会被当成 typo 报出来，而 [] 说明这是想过的。
      if (!Array.isArray(ids)) {
        bad.push(
          t(
            `audit.types 的「${typeName}」应该是规则号数组（不跳过就写 []）`,
            `audit.types "${typeName}" should be an array of rule ids (use [] to skip nothing)`,
          ),
        )
        continue
      }
      for (const s of ids) {
        if (!KNOWN_RULES.has(String(s))) {
          bad.push(
            t(
              `audit.types 的「${typeName}」里「${s}」不是已知规则号`,
              `audit.types "${typeName}" entry "${s}": not a known rule id`,
            ),
          )
        }
      }
    }
    // audit.specDocs 同样是手写前缀：写错一个字，那份文档就悄悄退回「按内容推断」的类型。
    for (const m of SPEC_DOCS) {
      if (!mdFiles.some((f) => f.startsWith(String(m)))) {
        bad.push(
          t(
            `audit.specDocs 里的「${m}」没有任何文档以它开头（前缀写错＝这份文档退回按内容推断）`,
            `audit.specDocs entry "${m}": no document starts with it (a wrong prefix sends this document back to content-based inference)`,
          ),
        )
      }
    }
    if (bad.length > 0) {
      add(
        'warn',
        'CFG-04',
        0,
        t(
          `audit 配置有 ${bad.length} 处配不上：${bad.join(t('；', '; '))}`,
          `audit config has ${bad.length} mismatches: ${bad.join('; ')}`,
        ),
      )
    } else {
      pass(
        'CFG-04',
        t(
          `audit.profiles ${PROFILES.length} 条（match 都命中真实文档、skip 都是已知规则号）；audit.specDocs ${SPEC_DOCS.length} 条前缀都命中`,
          `audit.profiles: ${PROFILES.length} entries (every match hits a real document, every skip is a known rule id); audit.specDocs: all ${SPEC_DOCS.length} prefixes hit`,
        ),
      )
    }
  }
  } else {
    pass('CFG-03', t('anchors.keywords 未覆盖，直接用默认词表', 'anchors.keywords not overridden: using the default word list'))
  }
}

// ---------------------------------------------------------------- 基础解析

const headings = []
lines.forEach((line, i) => {
  const m = /^(#{1,6})\s+(.+?)\s*$/.exec(line)
  if (m) headings.push({ level: m[1].length, text: m[2], line: i + 1 })
})

const parseCells = (line) => {
  const t = line.trim()
  if (!t.startsWith('|')) return null
  const parts = splitCellsRaw(t)
  parts.shift()
  if (parts.length > 0 && parts[parts.length - 1].trim() === '') parts.pop()
  return parts.map((s) => s.trim())
}

const isSeparator = (cells) =>
  cells.length > 0 && cells.every((c) => /^:?-{1,}:?$/.test(c.replace(/\s+/g, '')))

const blocks = []
let current = null
for (let i = 0; i < lines.length; i++) {
  const cells = parseCells(lines[i])
  if (!cells) {
    if (current) {
      blocks.push(current)
      current = null
    }
    continue
  }
  if (!current) {
    current = { header: cells, headerLine: i + 1, rows: [] }
    continue
  }
  if (current.rows.length === 0 && isSeparator(cells)) continue
  current.rows.push({ cells, line: i + 1 })
}
if (current) blocks.push(current)

// ---------------------------------------------------------------- FM frontmatter

let fmEnd = -1
if (lines[0] !== undefined && lines[0].trim() === '---') {
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      fmEnd = i
      break
    }
  }
}

if (fmEnd === -1) {
  // frontmatter 是团队约定，不是规格缺陷：判据（FM-02/03）只在写了之后才生效。
  // 默认 warn，让「刚起草的文档」不至于第一次跑就 exit 1；要它算 error 见 audit.frontmatter。
  const level = cfg.auditFrontmatter === 'off' ? null : cfg.auditFrontmatter
  if (level) {
    add(
      level,
      'FM-01',
      1,
      t('缺少 YAML frontmatter（文件首行应为 --- 并在其后闭合）。', 'missing YAML frontmatter (line 1 should be --- and close further down).') +
        (level === 'warn'
          ? t('要在 CI 里当错误处理，设 audit.frontmatter = "error"', 'to treat it as an error in CI, set audit.frontmatter = "error"')
          : ''),
    )
  }
} else {
  const fm = lines.slice(1, fmEnd).join('\n')
  const missing = ['created', 'tags', '状态'].filter(
    (key) => !new RegExp(`^${key}\\s*:`, 'm').test(fm),
  )
  for (const key of missing) {
    add('warn', 'FM-02', 1, t(`frontmatter 缺少字段：${key}`, `frontmatter missing field: ${key}`))
  }
  if (missing.length === 0) {
    pass('FM-01', t('frontmatter 含 created / tags / 状态', 'frontmatter has created / tags / status'))
  }
  const status = /^状态\s*:\s*(.+)$/m.exec(fm)
  if (status) {
    const value = status[1].trim()
    if (!/草案|讨论稿|待评审|已定稿|作废/.test(value)) {
      add(
        'info',
        'FM-03',
        1,
        t(
          `状态值为「${value}」，建议限于 草案/讨论稿/待评审/已定稿/作废`,
          `status is "${value}"; expected one of 草案/讨论稿/待评审/已定稿/作废`,
        ),
      )
    }
  }
}

// 文档自述类型 → 按类型跳过。未登记的 type 要报出来：否则写错一个字，
// 这份文档就悄悄退回「按规格表检查」，下次跑还是一堆结构类告警，谁也不知道为什么。
if (fmEnd !== -1) {
  const fmType = /^type\s*:\s*(\S+)\s*$/m.exec(lines.slice(1, fmEnd).join('\n'))
  if (fmType) {
    docType = fmType[1]
    const extra = AUDIT_TYPES[docType]
    if (!extra) {
      add(
        'warn',
        'CFG-04',
        1,
        t(
          `frontmatter 的 type「${docType}」没在 audit.types 里登记：本文档按规格表检查，结构类规则会一直报`,
          `frontmatter type "${docType}" is not declared in audit.types: this document is checked as a spec table`,
        ),
      )
    } else {
      for (const id of extra) if (KNOWN_RULES.has(String(id))) skippedRules.add(String(id))
      typeSkipped = [...extra]
      // 两种说法不能同时对：frontmatter 说「我不是规格表」，audit.specDocs 的前缀却说「你是」。
      // 这种冲突不会自己暴露——按 type 跳过的规则不跑了，按规格表该查的也不查了，
      // 结果是一份谁都没认真查过的文档，而报告全绿。（前缀误收别的类型文档，就是这么发现的）
      // 只在「这个 type 真的豁免了规则」时才算冲突：登记一个空的类型（如 note）只是给旧字段一个
      // 名字，它并没有声明「我不是规格表」，不能和 audit.specDocs 打架。
      if (extra.length > 0 && SPEC_DOCS.some((m) => docName.startsWith(String(m)))) {
        add(
          'warn',
          'CFG-04',
          1,
          t(
            `frontmatter 的 type「${docType}」说本文档不是规格表，但 audit.specDocs 的某条前缀把它算成了规格表：两者只能有一个对`,
            `frontmatter type "${docType}" says this is not a spec table, but an audit.specDocs prefix claims it is: only one can be right`,
          ),
        )
      }
    }
  }
}

// ---------------------------------------------------------------- SC 必备章节

// SECTION_GROUPS 与词表住在 lib/spec-config.mjs：audit 拼标题正则、spec-init 判断
// 「这个标题已经算某章了吗」用的是同一份词表。两处各写一份，迟早出现「audit 认得出、
// spec-init 认不出」的分裂。label 中英两份也放在那张表里，用的时候才取，locale.lang 才生效。
//
// 内置词覆盖常见中英文写法，但章节名是每个团队自己的习惯（"Actuator drive"、"功耗预算"…），
// 穷举不出来。audit.sectionWords 按组登记额外词，由 sectionGroupRe 一起并进正则；
// 按「字面词 + 子串」匹配，不做词边界——章节标题本来就是一整句，边界判定只会漏。
const groupRe = (group) => sectionGroupRe(group, (cfg.auditSectionWords || {})[group.id] || [])

// 只看二级到四级标题：一级标题是文档名，用它匹配会得到假的「章节存在」。
const headingHit = (re) => headings.find((h) => h.level >= 2 && h.level <= 4 && re.test(h.text))

// 「一章草稿」还是「完整规格」：SC-0x 是按完整规格写的判据。拿它去要求一份两章草稿，
// 第一次跑就七八条「缺少 X 章节」，人从此只学会忽略告警——噪声不会让人更仔细，只会让人关规则。
// 所以先判文档形态：二级标题数 ≤ draftMaxSections 视为草稿，缺章不逐条报，只报一行说明。
const h2Count = headings.filter((h) => h.level === 2).length
const chapterMode =
  cfg.auditSectionProfile === 'chapter' ||
  (cfg.auditSectionProfile === 'auto' && h2Count <= cfg.auditDraftMaxSections)

// 这份文档根本不被当作规格表时（profile 跳过 SC-0x），「按草稿处理」那句话是纯噪声：
// 规则本来就不查，说「本次不查 SC-01…08」会让人以为少查了什么。
const scRulesActive = SECTION_GROUPS.some((g) => !skipRule(g.id))

if (chapterMode && scRulesActive) {
  add(
    'info',
    'SC-00',
    0,
    t(
      `按「章节草稿」处理（二级标题 ${h2Count} 个 ≤ audit.draftMaxSections = ${cfg.auditDraftMaxSections}）：`,
      `treating this as a "chapter draft" (${h2Count} level-2 headings ≤ audit.draftMaxSections = ${cfg.auditDraftMaxSections}): `,
    ) +
      t(
        '本次不查 SC-01…08 的必备章节——缺章是「还没写到」，不是「写错了」。',
        'SC-01…08 required sections are not checked this round — a missing section means "not written yet", not "wrong". ',
      ) +
      t(
        '要按完整规格检查，加够章节或设 audit.sectionProfile = "full"',
        'to check it as a full spec, add the sections or set audit.sectionProfile = "full"',
      ),
  )
}

for (const group of SECTION_GROUPS) {
  if (chapterMode) break
  if (skipRule(group.id)) continue
  const label = t(group.zh, group.en)
  const hit = headingHit(groupRe(group))
  if (hit) {
    pass(group.id, t(`${label} → 章节「${hit.text}」`, `${label} → section "${hit.text}"`))
    continue
  }
  if (groupRe(group).test(raw)) {
    add(
      'info',
      group.id,
      0,
      t(
        `正文涉及「${label}」，但没有独立章节（评审时不好定位）`,
        `the body covers "${label}" but has no section of its own (hard to point at in review)`,
      ),
    )
  } else {
    add('warn', group.id, 0, t(`缺少「${label}」章节`, `missing the "${label}" section`))
  }
}

// 占位符以字母或汉字开头才算；`<50ns 变成 >1µs` 这类大小写比较不是占位。
const PLACEHOLDER = /<([A-Za-z\u4e00-\u9fa5][^<>\n]{0,30})>/g
// 行内代码里的尖括号是命令行实参记法（`<pdf>` / `-o <out.txt>`），不是模板占位。
// 判据与 fact-guard 的 fg-off 同源：代码片段里的字面量不等于散文里的待填项。
// 围栏代码块同理：`<exe> <input.bin> <子命令>`、`--out <输出.md>` 是命令行记法，
// 不是待填模板；模板若真没填，通常出现在散文或表格里，那两处照旧报。
const rawNoInlineCode = raw
  .replace(/```[\s\S]*?```/g, '')
  .replace(/`[^`\n]*`/g, '')
const placeholderCount = (rawNoInlineCode.match(PLACEHOLDER) ?? []).length
if (placeholderCount > 0) {
  add(
    'warn',
    'PL-01',
    0,
    t(
      `仍有 ${placeholderCount} 处 <占位> 未填：模板未落成实值，不要送评审`,
      `${placeholderCount} <placeholders> still unfilled: the template has not become real values, do not send it to review`,
    ),
  )
}

// ---------------------------------------------------------------- AT 归属列

// 列名词用配置里的第一个词：报错时说人自己写的那一列，而不是代码里的默认中文
const AT_WORD = cfg.audit.headers.attribution[0]

let specTables = 0
let attributionRows = 0
const missingAttribution = []

for (const block of blocks) {
  const idx = block.header.findIndex((c) => cfg.attributionColumnRe.test(c))
  if (idx === -1) continue
  specTables += 1
  for (const row of block.rows) {
    attributionRows += 1
    const cell = (row.cells[idx] ?? '').trim()
    if (/^<.*>$/.test(cell) || cell.includes('<')) continue
    if (cell === '') {
      missingAttribution.push(
        t(
          `L${row.line} ${AT_WORD}列为空：${(row.cells[0] ?? '').slice(0, 24)}`,
          `L${row.line} ${AT_WORD} column is empty: ${(row.cells[0] ?? '').slice(0, 24)}`,
        ),
      )
    } else if (cfg.attributionRe && !cfg.attributionRe.test(cell)) {
      missingAttribution.push(
        t(
          `L${row.line} ${AT_WORD}值「${cell}」不在约定集合（${cfg.attributionValues.join('/')}）内`,
          `L${row.line} ${AT_WORD} value "${cell}" is outside the agreed set (${cfg.attributionValues.join('/')})`,
        ),
      )
    }
  }
}

if (specTables === 0) {
  add(
    'info',
    'AT-00',
    0,
    t(
      `未找到「${AT_WORD}」列。若改用「A/B/C 需求列」表达归属，视为等价；否则多场景并集无法核对。表头用别的词（如 Owner）时，把词写进 _spec-config.json 的 audit.headers.attribution`,
      `no "${AT_WORD}" column found. Separate A/B/C requirement columns count as equivalent; otherwise the multi-scenario union cannot be checked. If your table uses another header word (e.g. Owner), add it to audit.headers.attribution in _spec-config.json`,
    ),
  )
} else if (missingAttribution.length === 0) {
  pass(
    'AT-01',
    t(
      `${specTables} 张规格表、${attributionRows} 行的${AT_WORD}列均有效`,
      `${specTables} spec tables, ${attributionRows} rows: every ${AT_WORD} cell is valid`,
    ),
  )
} else {
  add(
    'error',
    'AT-01',
    0,
    t(
      `${missingAttribution.length}/${attributionRows} 行${AT_WORD}缺失或不合约定`,
      `${missingAttribution.length}/${attributionRows} rows have a missing or non-conforming ${AT_WORD}`,
    ),
  )
  for (const item of missingAttribution.slice(0, 8)) add('error', 'AT-01a', 0, item)
  if (missingAttribution.length > 8) {
    add(
      'error',
      'AT-01b',
      0,
      t(
        `…其余 ${missingAttribution.length - 8} 行同类问题未逐条列出`,
        `…${missingAttribution.length - 8} more rows with the same problem are not listed one by one`,
      ),
    )
  }
}

if (specTables > 0 && !cfg.attributionRe) {
  add(
    'info',
    'AT-02',
    0,
    t(
      `未配置 attribution.values，本次只查${AT_WORD}列为空的行；把本项目的${AT_WORD}取值（如 共用/A/B）写进 _spec-config.json 的 attribution.values 才能查出「写了但不在集合内」`,
      `attribution.values not configured: only empty ${AT_WORD} cells are checked this round; put this project's ${AT_WORD} values (e.g. 共用/A/B) into attribution.values in _spec-config.json to also catch "written but outside the set"`,
    ),
  )
}

// ---------------------------------------------------------------- AR 面积合计

const RANGE_MM2 = /(\d+(?:\.\d+)?)\s*(?:–|—|−|-|~|～|至|to)\s*(\d+(?:\.\d+)?)\s*mm²/i
const SINGLE_MM2 = /(\d+(?:\.\d+)?)\s*mm²/i

let totalRow = null
let totalBlock = null
for (const block of blocks) {
  for (const row of block.rows) {
    const label = (row.cells[0] ?? '').replace(/[*`_\s]/g, '')
    if (/^(合计|总计|total|小计)$/i.test(label) && /mm²/i.test(row.cells.join(' '))) {
      totalRow = row
      totalBlock = block
      break
    }
  }
  if (totalRow) break
}

const sumRange = (text) => {
  const m = RANGE_MM2.exec(text)
  if (m) return { min: Number(m[1]), max: Number(m[2]) }
  const s = SINGLE_MM2.exec(text)
  if (s) return { min: Number(s[1]), max: Number(s[1]) }
  return null
}

if (!totalRow) {
  add(
    'info',
    'AR-00',
    0,
    t(
      '未找到带 mm² 的「合计」行（若文档只用百分比口径，可忽略；否则面积预算缺一个可核对的锚点）',
      'no "total" row carrying mm² (ignore this if the document only uses percentages; otherwise the area budget lacks an anchor anyone can check)',
    ),
  )
} else {
  const total = sumRange(totalRow.cells.join(' '))
  let sumMin = 0
  let sumMax = 0
  let counted = 0
  const broken = []
  for (const row of totalBlock.rows) {
    if (row.line === totalRow.line) continue
    const value = sumRange(row.cells.join(' '))
    if (!value) continue
    const label = (row.cells[0] ?? '').replace(/[*`_\s]/g, '')
    if (label === '') continue
    sumMin += value.min
    sumMax += value.max
    counted += 1
    if (value.min > value.max) broken.push(t(`L${row.line} 区间颠倒：${label}`, `L${row.line} range is inverted: ${label}`))
  }
  for (const item of broken) add('error', 'AR-03', 0, item)

  const TOL = 0.1
  if (!total) {
    if (/<[^>]*>\s*mm²/.test(totalRow.cells.join(' '))) {
      add(
        'info',
        'AR-01',
        totalRow.line,
        t(
          '合计行仍是占位，未填数值：填完后脚本才能核自洽',
          'the total row is still a placeholder with no value: fill it in and the script can check the arithmetic',
        ),
      )
    } else {
      add(
        'error',
        'AR-01',
        totalRow.line,
        t('合计行里没有可解析的 mm² 数值', 'no parseable mm² value in the total row'),
      )
    }
  } else if (counted === 0) {
    add(
      'warn',
      'AR-02',
      totalRow.line,
      t('合计行上方没有可解析的分项区间，无法核对', 'no parseable line-item ranges above the total row: nothing to check it against'),
    )
  } else {
    const round = (n) => Math.round(n * 10) / 10
    const driftMin = Math.abs(sumMin - total.min)
    const driftMax = Math.abs(sumMax - total.max)
    if (driftMin <= TOL && driftMax <= TOL) {
      pass(
        'AR-01',
        t(
          `面积合计自洽：分项 ${round(sumMin)}–${round(sumMax)} mm²（${counted} 块） = 合计 ${total.min}–${total.max} mm²`,
          `area total is self-consistent: line items ${round(sumMin)}–${round(sumMax)} mm² (${counted} blocks) = total ${total.min}–${total.max} mm²`,
        ),
      )
    } else {
      add(
        'error',
        'AR-02',
        totalRow.line,
        t(
          `面积合计与分项不符：分项和为 ${round(sumMin)}–${round(sumMax)} mm²（${counted} 块），合计行写 ${total.min}–${total.max} mm²，差 ${round(driftMin)}/${round(driftMax)} mm²`,
          `area total disagrees with the line items: they sum to ${round(sumMin)}–${round(sumMax)} mm² (${counted} blocks), the total row says ${total.min}–${total.max} mm², off by ${round(driftMin)}/${round(driftMax)} mm²`,
        ),
      )
    }
  }
}

// ---------------------------------------------------------------- AR 余量项必须写成物理对象

const RESIDUAL = /^(?![^|]*窗口)[^|]*(未分解|未分配|未明确|其他项|余量|杂项|预留项|待分解)/
const PHYSICAL = /pad|引脚|球|环|布线|去耦|测试结构|ESD|系数|几何|周长/i
const ANY_RANGE = /(\d+(?:\.\d+)?)\s*(?:[–\-~—]|至)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)/
const anyRange = (text) => {
  const m = ANY_RANGE.exec(text)
  if (!m) return null
  if (m[1] !== undefined) return { min: Number(m[1]), max: Number(m[2]) }
  return { min: Number(m[3]), max: Number(m[3]) }
}
let residualChecked = 0
// 每条一行、带行号：豁免要能精确到行。聚合成一条的话，豁免某一行会连带压掉同表新冒出来的另一行。
const residualFindings = []
for (const block of blocks) {
  const totalRowLocal = block.rows.find((r) => /合计|总计/.test(r.cells[0] ?? ''))
  const totalVal = totalRowLocal ? sumRange(totalRowLocal.cells.join(' ')) ?? anyRange(totalRowLocal.cells.slice(1).join(' ')) : null
  for (const row of block.rows) {
    const label = (row.cells[0] ?? '').replace(/[*`_\s]/g, '')
    if (!RESIDUAL.test(label)) continue
    const value = anyRange(row.cells.slice(1).join(' '))
    if (!value) continue
    residualChecked += 1
    const detail = row.cells.slice(1).join(' ')
    if (PHYSICAL.test(detail)) continue
    // 该表有合计行时，占比 ≤10% 的残余可以留（跑冒滴漏），超过就是「没算清」而不是「余量」
    if (totalVal && value.max <= totalVal.max * 0.1) continue
    const share = totalVal ? `，占该表合计 ${totalVal.max} mm² 的 ${Math.round((value.max / totalVal.max) * 100)}%` : ''
    const shareEn = totalVal ? `, i.e. ${Math.round((value.max / totalVal.max) * 100)}% of the table's ${totalVal.max} mm² total` : ''
    residualFindings.push({
      line: row.line,
      msg: t(
        `「${label}」${value.min}–${value.max} mm²${share}：余量项必须能指认实体（如「IO 环 × 引脚数 2.1–2.9」）——只要表里有一行叫「余量/未分解」，「合计 = 分项之和」就永远是同义反复`,
        `"${label}" ${value.min}–${value.max} mm²${shareEn}: a residual row must point at something real (e.g. "IO ring × pin count 2.1–2.9") — as long as one row is called "residual / undecomposed", "total = sum of items" is a tautology`,
      ),
    })
  }
}
for (const r of residualFindings) add('warn', 'AR-04', r.line, r.msg)
if (residualFindings.length === 0 && residualChecked > 0) {
  pass('AR-04', t(`余量项均已写出物理对象（${residualChecked} 处）`, `every residual row names a physical object (${residualChecked} of them)`))
}

// ---------------------------------------------------------------- DU 表内重复行

let duplicateCount = 0
for (const block of blocks) {
  if (block.rows.length < 2) continue
  const head0 = (block.header[0] ?? '').replace(/[*`_\s]/g, '')
  // 修订记录表天然每轮一行且轮次重复，不是复制粘贴遗留。
  if (cfg.roundColumnRe.test(head0) || /版本|日期|Round/i.test(head0)) continue
  const seen = new Map()
  // 判重按整行：分组表（子系统/模块/场景/类别）本就多行共用同一个首格，按首列判重会把它们全报成重复。
  // 真正的复制粘贴遗留是「整行一模一样」，所以把每个单元格去噪后拼成键。
  const rowKey = (row) => {
    const cells = row.cells.map((c) => c.replace(/[*`_\s]/g, ''))
    while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop()
    return cells.join(t('｜', ' | '))
  }
  for (const row of block.rows) {
    const key = rowKey(row)
    if (key === '' || key.length < 2) continue
    if (seen.has(key)) {
      duplicateCount += 1
      add(
        'error',
        'DU-01',
        row.line,
        t(
          `表内重复行：「${key}」与 L${seen.get(key)} 重复（合并，或说明两者差异）`,
          `duplicate row in the same table: "${key}" repeats L${seen.get(key)} (merge them, or state how they differ)`,
        ),
      )
    } else {
      seen.set(key, row.line)
    }
  }
}
if (duplicateCount === 0) pass('DU-01', t('各表无重复行', 'no duplicate rows within any table'))

// ---------------------------------------------------------------- RG 寄存器结构
// 单模块规格是唯一「表本身就是契约」的文档：偏移表决定地址，位域表决定每一位叫什么。
// 这两张表一旦错位，写出来的东西在纸面上完全通顺、在硅上完全不成立——
// 真实案例：把 ADDR[31:0] 与 LEN[47:32] 写进同一个 32 位偏移（48 位塞一个槽），
// 以及正文三处引用 `IBI_OVR` 而位域表里根本没有这一位。这两类都没有任何规则管过。
//
// 只在「文档自己说它是模块规格」的 type 上跑：别的文档正文里到处是 `E_TAMPER`、`SEC-04-01`
// 这类形状相同的标识符，对它们跑等于制造假警报。类型名在 audit.registerTypes 里配。

const REGISTER_TYPES = new Set(cfg.auditRegisterTypes ?? [])
const rgEnabled = docType !== null && REGISTER_TYPES.has(docType)
const colIndex = (block, re) => block.header.findIndex((h) => re.test(h.replace(/[*`]/g, '')))

// 偏移表：首列是偏移（`0x014`），另有一列叫「名称／寄存器」。
const offsetTable = blocks
  .filter((b) => b.rows.length > 0)
  .map((b) => ({ b, off: colIndex(b, /偏移|地址|Offset|Addr/i), name: colIndex(b, /名称|寄存器|Name|Register/i), use: colIndex(b, /用途|描述|说明|Description|功能/i) }))
  .find((x) => x.off >= 0 && x.name >= 0)

// 位域表：列里有「寄存器」「位」「字段」三样。
const bitTable = blocks
  .filter((b) => b.rows.length > 0)
  .map((b) => ({ b, reg: colIndex(b, /寄存器|Register/i), bit: colIndex(b, /^位$|^Bit/i), field: colIndex(b, /字段|位域|Field/i) }))
  .find((x) => x.reg >= 0 && x.bit >= 0 && x.field >= 0)

if (!rgEnabled && (offsetTable || bitTable)) {
  add(
    'info',
    'RG-00',
    0,
    t(
      `本文档有寄存器表，但 type${docType ? `「${docType}」` : '（未写）'} 不在 audit.registerTypes（${[...REGISTER_TYPES].join('、') || '空'}）里：寄存器类规则 RG-01…06 本轮没跑。这是「没查」，不是「查过通过」。`,
      `this document has register tables, but its type${docType ? ` "${docType}"` : ' (unset)'} is not in audit.registerTypes (${[...REGISTER_TYPES].join(', ') || 'empty'}): register rules RG-01…06 did not run this round. That means "not checked", not "checked and passed".`,
    ),
  )
}

if (rgEnabled && offsetTable) {
  const strip = (s) => s.replace(/[*`]/g, '').trim()
  const regRows = offsetTable.b.rows.map((row) => ({
    line: row.line,
    off: strip(row.cells[offsetTable.off] ?? ''),
    name: strip(row.cells[offsetTable.name] ?? ''),
    desc: strip(row.cells[offsetTable.use] ?? ''),
  }))
  const definedRegs = new Set(regRows.map((r) => r.name.toUpperCase()).filter(Boolean))

  // RG-03：偏移重复 / 不对齐。区间写法（`0x040–0x07F` 配 `FILTER0–15`）按「占一段」处理，
  // 不参与重复判定——那类表本来就是一段一行。
  const seenOffsets = new Map()
  let dupOffsets = 0
  let unaligned = 0
  for (const r of regRows) {
    const range = /(0x[0-9a-f]+)\s*[–—-]\s*(0x[0-9a-f]+)/i.exec(r.off)
    const single = range ? null : /^(0x[0-9a-f]+)$/i.exec(r.off)
    if (!range && !single) continue
    const val = Number.parseInt((range ? range[1] : single[1]), 16)
    if (seenOffsets.has(val)) {
      dupOffsets += 1
      add(
        'error',
        'RG-03',
        r.line,
        t(
          `偏移 ${r.off} 与 L${seenOffsets.get(val)} 重复：一个偏移只能是一个寄存器，两个名字落在同一地址必有一个是错的`,
          `offset ${r.off} repeats L${seenOffsets.get(val)}: one offset holds one register; if two names share an address, one of them is wrong`,
        ),
      )
    } else {
      seenOffsets.set(val, r.line)
    }
    if (!range && val % 4 !== 0) {
      unaligned += 1
      add(
        'warn',
        'RG-03',
        r.line,
        t(
          `偏移 ${r.off} 不是 4 字节对齐：32 位总线上非对齐地址要么被拆成两次访问，要么在桥里被拒`,
          `offset ${r.off} is not 4-byte aligned: on a 32-bit bus an unaligned address is either split into two accesses or rejected by the bridge`,
        ),
      )
    }
  }
  if (dupOffsets === 0 && unaligned === 0) pass('RG-03', t('偏移表无重复、均 4 字节对齐', 'offset table has no duplicates and every offset is 4-byte aligned'))

  // RG-01 / RG-02 / RG-04：逐行看位域。位号一律按 `[hi:lo]` 或 `[n]` 解析。
  if (bitTable) {
    const fields = new Map() // reg → { name → [lo,hi] }
    let widthErr = 0
    let overlap = 0
    let dangling = 0
    for (const row of bitTable.b.rows) {
      const reg = strip(row.cells[bitTable.reg] ?? '')
      const bitCell = strip(row.cells[bitTable.bit] ?? '')
      const fname = strip(row.cells[bitTable.field] ?? '')
      if (!reg || !bitCell) continue
      const m = /^\[\s*(\d+)\s*(?::\s*(\d+)\s*)?\]$/.exec(bitCell)
      if (!m) continue
      const hi = Number(m[1])
      const lo = m[2] === undefined ? hi : Number(m[2])
      if (hi > 31 || lo > 31 || hi < lo) {
        widthErr += 1
        add(
          'error',
          'RG-01',
          row.line,
          t(
            `${reg}${bitCell} 不是一个 32 位字里的位段（最高位 ${hi}）：≥33 位要拆成两个偏移，并写明「哪一次写才算启动」以及半写时硬件怎么办`,
            `${reg}${bitCell} is not a bit range inside one 32-bit word (top bit ${hi}): anything ≥33 bits must be split into two offsets, stating which write starts it and what the hardware does on a half write`,
          ),
        )
        continue
      }
      const key = reg.toUpperCase()
      if (!definedRegs.has(key)) {
        dangling += 1
        add(
          'warn',
          'RG-04',
          row.line,
          t(
            `位域表里的寄存器「${reg}」在偏移表里没有定义：要么偏移表漏了一行，要么这一行的寄存器名写错`,
            `register "${reg}" in the bit-field table has no row in the offset table: either the offset table is missing a row or this register name is wrong`,
          ),
        )
      }
      if (!fields.has(key)) fields.set(key, [])
      const arr = fields.get(key)
      const clash = arr.find((f) => !(hi < f.lo || lo > f.hi))
      if (clash) {
        overlap += 1
        add(
          'error',
          'RG-02',
          row.line,
          t(
            `${reg}${bitCell} 与 L${clash.line} 的 ${clash.name}${clash.range} 重叠：同一位被两个字段占用，读回值的含义取决于谁最后写`,
            `${reg}${bitCell} overlaps ${clash.name}${clash.range} at L${clash.line}: one bit owned by two fields means the read-back value depends on who wrote last`,
          ),
        )
      } else {
        arr.push({ name: fname, lo, hi, line: row.line, range: bitCell })
      }
    }
    if (widthErr === 0) pass('RG-01', t('所有位域都落在 32 位内', 'every bit range sits inside one 32-bit word'))
    if (overlap === 0) pass('RG-02', t('同址位域互不重叠', 'no two fields share bits within a register'))

    // RG-06：整字寄存器提示——没有位域明细不一定是错（`DATA`／`RESULT` 就是整字），
    // 但一列里混着「有位域」与「无位域」时，人容易以为后者漏写了。
    // 用途列标了「整字：」或「位图：」的，是作者已经声明过类别，不再提示。
    const tagged = new Set(
      regRows
        .filter((r) => /^\s*(整字|位图)\s*[:：]/.test(r.desc ?? ''))
        .map((r) => r.name.toUpperCase()),
    )
    const wholeWord = [...definedRegs].filter((r) => !fields.has(r) && !tagged.has(r))
    if (wholeWord.length > 0) {
      add(
        'info',
        'RG-06',
        0,
        t(
          `整字寄存器（无位域明细）：${wholeWord.join('、')}。若其中有该拆位的寄存器，位域表漏了；若确实是整字数据口，这行可忽略`,
          `whole-word registers (no bit fields listed): ${wholeWord.join(', ')}. If any of them should have fields, the bit-field table is missing them; if they really are whole-word data ports, ignore this line`,
        ),
      )
    }

    // RG-05：正文引用了位域名，位域表里没有定义。这是「引用与定义不闭环」——
    // 判据、错误表、状态机里都在用这个名字，唯独没有一句说它是第几位。
    // 只认「带下划线的大写标识符」，且要求它挂在某个已定义寄存器名下（`IBI_OVR` 挂在 `IBI`）
    // 或同一行里出现别的已定义寄存器名：别的文档里到处是形状相同的枚举名，收宽了全是假警报。
    const definedFields = new Set()
    for (const list of fields.values()) for (const f of list) definedFields.add(f.name.toUpperCase())
    // 参考实现对照那一节里的名字是别人的（`PERIOD_S`、`TX_L`、`TIMEOUT_SEL`…），
    // 那些名字在本块没有位号是正常的——它们从来不属于本块。按标题划出这一节跳过。
    const sectionOf = new Array(lines.length + 1).fill('')
    {
      let cur = ''
      const byLine = new Map(headings.map((h) => [h.line, h.text]))
      for (let i = 1; i <= lines.length; i++) {
        if (byLine.has(i)) cur = byLine.get(i)
        sectionOf[i] = cur
      }
    }
    const REFERENCE_SECTION = /参考|对照|Reference/i
    const suspicious = new Map()
    lines.forEach((line, i) => {
      if (!line.includes('`')) return
      if (REFERENCE_SECTION.test(sectionOf[i + 1] ?? '')) return
      for (const m of line.matchAll(/`([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)`/g)) {
        const token = m[1]
        if (definedFields.has(token) || definedRegs.has(token)) continue
        // 只认「挂在已定义寄存器名下」的形状：`IBI_OVR` 挂在 `IBI` 上。
        // 收宽到「同一行出现过别的寄存器名」时，`EN_KEY`（口令值）、`FX-06`（规则号）这类
        // 都会被卷进来——宁可漏，不可让一条规则变成噪声源。
        const prefixed = [...definedRegs].some((r) => r.length >= 3 && token.startsWith(`${r}_`))
        if (!prefixed) continue
        if (!suspicious.has(token)) suspicious.set(token, [])
        suspicious.get(token).push(i + 1)
      }
    })
    if (suspicious.size === 0) {
      pass('RG-05', t('正文引用的位域名都在位域表里有定义', 'every field name cited in the prose is defined in the bit-field table'))
    } else {
      for (const [token, at] of suspicious) {
        add(
          'warn',
          'RG-05',
          at[0],
          t(
            `正文引用了「${token}」（L${at.join('、L')}），但位域表里没有这个名字：要么补一行位域给它编号，要么把正文改成已有的名字`,
            `the prose cites "${token}" (L${at.join(', L')}) but the bit-field table has no such name: either add a bit-field row giving it a bit number, or change the prose to an existing name`,
          ),
        )
      }
    }

    // RG-07：位域表要交代这个 32 位字里每一位的去向。
    // 未列出的位若真是「保留」，文档必须明说（读回 0、写忽略）——否则软件读到什么、写进去会怎样，
    // 实现与驱动两边各有各的假设。夹在字段中间的空洞比尾部更危险：那正是「本该有位号却掉了」的样子。
    {
      const reservedRe = /保留位|预留位|reserved/i
      const lastRow = bitTable.b.rows.at(-1).line
      const tail = []
      for (let i = lastRow; i < lines.length; i++) {
        if (/^##\s/.test(lines[i])) break
        tail.push(lines[i])
      }
      const reservedText = tail.join('\n')
      const hasStatement = reservedRe.test(reservedText)
      const span = (bits) => {
        const out = []
        for (const b of bits) {
          if (out.length > 0 && out.at(-1)[1] === b - 1) out.at(-1)[1] = b
          else out.push([b, b])
        }
        return out.map(([a, b]) => (a === b ? `[${a}]` : `[${b}:${a}]`)).join('、')
      }
      const interiorGaps = []
      const named = []
      const unnamed = []
      for (const [reg, arr] of fields) {
        const covered = new Set()
        for (const f of arr) for (let b = f.lo; b <= f.hi; b++) covered.add(b)
        const top = Math.max(...arr.map((f) => f.hi))
        const gaps = []
        for (let b = 0; b < top; b++) if (!covered.has(b)) gaps.push(b)
        if (gaps.length === 0) continue
        interiorGaps.push(`${reg}${span(gaps)}`)
        if (new RegExp(`${reg}\\s*\\[`).test(reservedText)) named.push(reg)
        else unnamed.push(`${reg}${span(gaps)}`)
      }
      if (interiorGaps.length > 0 && !hasStatement) {
        add(
          'error',
          'RG-07',
          0,
          t(
            `位域表有未列出的位夹在字段中间（${interiorGaps.join('、')}），而本文没有一句说明这些位是保留位还是漏写的字段：软件读到什么、写进去会怎样，实现与驱动两边各有各的假设。补一句「未列出的位为保留位，读 0、写忽略」，并把中间的空洞点名`,
            `the bit-field table leaves bits unlisted between fields (${interiorGaps.join(', ')}) and the document never says whether they are reserved or a missing field: implementation and driver will each invent their own answer. Add "unlisted bits are reserved: read 0, write ignored" and name the interior holes`,
          ),
        )
      } else if (unnamed.length > 0) {
        add(
          'warn',
          'RG-07',
          0,
          t(
            `有「保留位」声明，但没点名这些寄存器的中间空洞：${unnamed.join('、')}。读者分不清是保留还是漏写，位号就该逐个写出来`,
            `there is a reserved-bit statement, but it does not name these registers' interior holes: ${unnamed.join(', ')}. A reader cannot tell reserved from missing — write the bit numbers out`,
          ),
        )
      } else if (interiorGaps.length > 0) {
        pass('RG-07', t(`中间空洞已点名（${interiorGaps.join('、')}）并声明为保留位`, `interior holes are named (${interiorGaps.join(', ')}) and declared reserved`))
      } else {
        pass('RG-07', t('位域表在每个寄存器的最高位以下没有空洞', 'no register has a hole below its top bit'))
      }
    }

    // RG-08：复位值必须与逐位描述对得上。
    // 寄存器表给一个字，位域表逐位说含义——两处都能表达「缺省是几」，一旦不一致，
    // 软件按表写、验证按描述写，两边在复位那一刻就分叉。真实发生过：SPI 的 `CTL0` 表里写
    // `0x0000_0000`，而 `[16] RXEN` 的描述写「缺省 1」——接收默认到底是开还是关，没人说得准。
    {
      const resetCol = colIndex(offsetTable.b, /复位|Reset/i)
      const meaningCol = colIndex(bitTable.b, /含义|说明|描述|Meaning|Description/i)
      if (resetCol >= 0 && meaningCol >= 0) {
        const resetOf = new Map()
        for (const row of offsetTable.b.rows) {
          const nm = strip(row.cells[offsetTable.name] ?? '').toUpperCase()
          const cell = strip(row.cells[resetCol] ?? '')
          const hex = /0x([0-9A-Fa-f_]+)/.exec(cell)
          if (!nm || !hex) continue
          resetOf.set(nm, { val: Number.parseInt(hex[1].replace(/_/g, ''), 16), line: row.line })
        }
        const covered = new Map()
        let mismatch = 0
        for (const row of bitTable.b.rows) {
          const reg = strip(row.cells[bitTable.reg] ?? '').toUpperCase()
          const bitCell = strip(row.cells[bitTable.bit] ?? '')
          const fname = strip(row.cells[bitTable.field] ?? '')
          const desc = strip(row.cells[meaningCol] ?? '')
          const m = /^\[\s*(\d+)\s*(?::\s*(\d+)\s*)?\]$/.exec(bitCell)
          if (!m || !resetOf.has(reg)) continue
          const hi = Number(m[1])
          const lo = m[2] === undefined ? hi : Number(m[2])
          if (!covered.has(reg)) covered.set(reg, new Set())
          for (let b = lo; b <= hi; b++) covered.get(reg).add(b)
          const val = resetOf.get(reg).val
          let ones = 0
          let zeros = 0
          for (let b = lo; b <= hi; b++) ((val >>> b) & 1) === 1 ? ones++ : zeros++
          const saysOne = /缺省\s*(?:为)?\s*1|默认\s*(?:为)?\s*1|复位(?:值|后)?\s*(?:为)?\s*1|缺省使能|reset\s*(?:value\s*)?(?:is\s*)?1/i.test(desc)
          const saysZero = /缺省\s*(?:为)?\s*0|默认\s*(?:为)?\s*0|复位(?:值|后)?\s*(?:为)?\s*0|reset\s*(?:value\s*)?(?:is\s*)?0/i.test(desc)
          if (saysOne && ones !== hi - lo + 1) {
            mismatch += 1
            add(
              'error',
              'RG-08',
              row.line,
              t(
                `${reg} 的复位值是 \`0x${val.toString(16).toUpperCase()}\`，但 ${fname}${bitCell} 的描述写着「缺省 1」：两处都在表达默认值，软件按表写、验证按描述写，在复位那一刻就分叉。改表或改描述，选定一个`,
                `${reg} resets to \`0x${val.toString(16).toUpperCase()}\` but ${fname}${bitCell} says "default 1": both places express a default, so software follows the table while verification follows the description and they disagree at reset. Change one — decide which`,
              ),
            )
          } else if (saysZero && zeros !== hi - lo + 1) {
            mismatch += 1
            add(
              'warn',
              'RG-08',
              row.line,
              t(
                `${reg} 的复位值是 \`0x${val.toString(16).toUpperCase()}\`，而 ${fname}${bitCell} 的描述写着「缺省 0」：确认表里那个 1 是不是漏改`,
                `${reg} resets to \`0x${val.toString(16).toUpperCase()}\` while ${fname}${bitCell} says "default 0": check whether the 1 in the table is stale`,
              ),
            )
          }
        }
        // 复位值为 1 的位必须有位域定义，否则「为什么这一位复位是 1」无从回答
        for (const [reg, info] of resetOf) {
          if (!covered.has(reg)) continue
          const cov = covered.get(reg)
          const orphan = []
          for (let b = 0; b < 32; b++) if (((info.val >>> b) & 1) === 1 && !cov.has(b)) orphan.push(b)
          if (orphan.length > 0) {
            mismatch += 1
            add(
              'error',
              'RG-08',
              0,
              t(
                `${reg} 的复位值里有位为 1（bit ${orphan.join('、')}），但位域表没有定义那一位：读者无法知道复位时那个 1 代表什么`,
                `${reg} resets with bits set (bit ${orphan.join(', ')}) that the bit-field table never defines: a reader cannot tell what that 1 means`,
              ),
            )
          }
        }
        if (mismatch === 0) pass('RG-08', t('复位值与非零位的描述一致', 'reset values agree with the per-bit descriptions'))
      }
    }
  }
}


// ---------------------------------------------------------------- CF 置信度

// 档位不是写死的四档：登记表在配置里（confidence.marks）。项目加了第五档（如 🟡＝已实现但证据未闭环），
// 计数、图例校验、「未使用」「未登记」全部按那张表走——否则同一个记号在不同文档里各有一套含义。
const MARK_LIST = cfg.confidenceMarkList
const MARKERS = Object.fromEntries(MARK_LIST.map((m) => [m, 0]))
for (const key of Object.keys(MARKERS)) {
  MARKERS[key] = raw.split(key).length - 1
}
const markerTotal = Object.values(MARKERS).reduce((a, b) => a + b, 0)

if (markerTotal === 0) {
  add(
    'warn',
    'CF-00',
    0,
    t(
      `正文未使用置信度标记（${MARK_LIST.join('/')}）：来源强度无法区分`,
      `the body uses no confidence markers (${MARK_LIST.join('/')}): source strength cannot be told apart`,
    ),
  )
} else {
  // 图例锚点要先找**标题**：正文里随便一句「补了一轮置信度图例」的修订记录不该被当成图例本身
  // （修订表常有这种句子，而且位置往往在正文图例之前，于是 CF-01 会反咬一口）。
  // 标题词与窗口来自配置（confidence.headingWords / confidence.legendWindow），默认中英两套都有。
  const LEGEND_HEAD = /^#{1,6}\s/
  const LEGEND_WINDOW = cfg.confidenceLegendWindow
  const requiredMarks = cfg.confidenceRequiredMarks
  const legendIndex = (() => {
    const heads = lines.map((l, i) => ({ l, i })).filter(({ l }) => LEGEND_HEAD.test(l))
    // 按配置里词的顺序找标题：「置信度」优先于「图例」（前者更具体）。
    // 大小写不敏感——英文文档里 Confidence / confidence / CONFIDENCE 都该认。
    for (const word of cfg.confidence.headingWords) {
      const needle = word.toLowerCase()
      const hit = heads.find(({ l }) => l.toLowerCase().includes(needle))
      if (hit) return hit.i
    }
    // 不再退回「正文里像图例的那一行」。理由不是「严格」，而是它让判据随行文风格漂移：
    // 一行 blockquote（`> 置信度图例：✅ = …`）能被认、散文能靠「带两档标记」被认，于是
    // 「有没有图例」取决于作者怎么写，而不是文档有没有这个结构。图例一律以标题锚定。
    return -1
  })()
  const windowLines = legendIndex === -1 ? [] : lines.slice(legendIndex, legendIndex + LEGEND_WINDOW)
  // 「图例区」只认表格行、列表项，或「标记 = 含义」这种对照写法。
  // 只在这一段里数标记：散文里写「我们用 ✅ 和 📐 表示强弱」不算图例——
  // 它恰恰是「用了标记但从没定义过档位」的那种文档，旧判据放过它。
  const LEGEND_ROW = /^\s*(?:\||[-*+]|\d+[.)])\s/
  const MARK_PAIR = new RegExp(`[${MARK_LIST.join('')}]\\s*(?:=|＝|：|:|—|–|-)\\s*\\S`)
  const legendText = windowLines.filter((l) => LEGEND_ROW.test(l) || MARK_PAIR.test(l)).join('\n')
  // 判据只要求 requiredMarks（默认 ✅ 定稿 与 📐 推演 两档）在场：只用两档的项目不该被逼着补齐四档，
  // 但文案必须说清是哪几档，否则就成了「文案写的和判据做的不是一件事」。
  const missingMarks = requiredMarks.filter((m) => !legendText.includes(m))
  if (missingMarks.length > 0) {
    add(
      'warn',
      'CF-01',
      0,
      t(
        `使用了置信度标记，但没有图例区（「${cfg.confidence.headingWords[0]}」这类标题下 ${LEGEND_WINDOW} 行内至少要有 ${requiredMarks.join(t(' 与 ', ' and '))} 的说明；缺 ${missingMarks.join(' ')}）`,
        `confidence markers are used but there is no legend (within ${LEGEND_WINDOW} lines under a heading like "${cfg.confidence.headingWords[0]}" you need at least ${requiredMarks.join(' and ')} defined; missing ${missingMarks.join(' ')})`,
      ),
    )
  } else {
    pass(
      'CF-01',
      t(`置信度图例存在（标题在 L${legendIndex + 1}）`, `confidence legend found (heading at L${legendIndex + 1})`),
    )
  }
  const unused = Object.entries(MARKERS)
    .filter(([, n]) => n === 0)
    .map(([k]) => k)
  pass(
    'CF-02',
    t(
      `置信度标记 ${markerTotal} 处（${MARK_LIST.map((m) => `${m}${MARKERS[m]}`).join(' ')}）`,
      `${markerTotal} confidence markers (${MARK_LIST.map((m) => `${m}${MARKERS[m]}`).join(' ')})`,
    ),
  )
  if ((MARKERS['🚫'] ?? 0) > 0) {
    add(
      'info',
      'CF-03',
      0,
      t(
        `有 ${MARKERS['🚫']} 处 🚫 未取得：确认这些项不阻塞当前门禁`,
        `${MARKERS['🚫']} items are marked 🚫 not obtained: confirm none of them blocks the current gate`,
      ),
    )
  }
  if (unused.length > 0 && markerTotal > 3) {
    add(
      'info',
      'CF-04',
      0,
      t(
        `以下标记未使用：${unused.join(' ')}（${MARK_LIST.length} 档齐用才分得清强弱）`,
        `unused markers: ${unused.join(' ')} (use all ${MARK_LIST.length} levels to make strong vs weak visible)`,
      ),
    )
  }
  // CF-05：图例里出现了没登记的标记。这种情况最坏——读者会按「跟别处一样的记号」去理解，
  // 而它在这份文档里的含义谁都没定义过。要么写进 confidence.marks，要么改用已登记的档位。
  const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2190}-\u{2BFF}\u{2700}-\u{27BF}]/gu
  // ❌ / ⚠️ 是同一条目上的「合规状态」轴（缺口未闭合 / 有风险），不是置信度档：
  // 台账类文档的图例里常把两轴并排写，那不是「未登记的档位」。
  const NON_CONFIDENCE = new Set(['❌', '⭕', '⚠', '❗', '❓', 'ℹ', '🔒', '🔑', '📌', '🛑', '🔧', '🔍', '📝', '📊', '🎯', '⏳', '✔', '✖', '➕', '➖'])
  const legendMarks = [...new Set((legendText.match(EMOJI) ?? []).filter((m) => !NON_CONFIDENCE.has(m)))]
  const unknownMarks = legendMarks.filter((m) => !MARK_LIST.includes(m))
  if (unknownMarks.length > 0) {
    add(
      'warn',
      'CF-05',
      legendIndex + 1,
      t(
        `图例里出现了未登记的标记：${unknownMarks.join(' ')}——已登记的是 ${MARK_LIST.join(' ')}。`,
        `the legend uses unregistered markers: ${unknownMarks.join(' ')} — registered: ${MARK_LIST.join(' ')}. `,
      ) +
        t(
          '把它写进 _spec-config.json 的 confidence.marks（含含义），或改用已登记的档位',
          'Add it to confidence.marks in _spec-config.json (with its meaning), or switch to a registered level',
        ),
    )
  }
}

// ---------------------------------------------------------------- PN 引脚预算

const pinHeading = headings.find((h) => /引脚|pin|封装/.test(h.text))
// 只有「引脚数 / 引脚预算 / 球数」这类计数列才算引脚预算表；
// 「硬件操作（寄存器/引脚）」这种人名列只是提到引脚，不是引脚表。
const PIN_TABLE_COL = /引脚数|引脚预算|引脚合计|球数|pin\s*count|ball\s*count/i
const pinTable = blocks.find((b) => b.header.some((c) => PIN_TABLE_COL.test(c)))
const pinMentioned = /引脚|pin count|球数/i.test(raw)

if (skipRule('PN-01')) {
  // 该文档类型不要求引脚预算（见 _spec-config.json 的 audit.profiles）
} else if (!pinHeading && !pinTable) {
  if (pinMentioned) {
    add(
      'info',
      'PN-00',
      0,
      t(
        '正文提到引脚，但没有引脚预算表（容易漏算 PHY/电源/地）',
        'the body mentions pins but there is no pin budget table (easy to forget PHY / power / ground)',
      ),
    )
  } else {
    add(
      'warn',
      'PN-01',
      0,
      t(
        '完全未涉及引脚预算：封装方案无法与功能集核对（历史上最高频的漏项）',
        'pin budget is not addressed at all: the package cannot be checked against the feature set (historically the most frequent omission)',
      ),
    )
  }
} else {
  pass(
    'PN-01',
    t(
      `引脚预算已涉及${pinTable ? '（有引脚表）' : ''}`,
      `pin budget is covered${pinTable ? ' (pin table present)' : ''}`,
    ),
  )
  const pinTotal = pinTable
    ? pinTable.rows.find((r) => /合计|满配|总计/.test((r.cells[0] ?? '') + (r.cells[1] ?? '')))
    : null
  if (pinTable && !pinTotal) {
    if (/满配[^\n]{0,24}?\d{2,3}\s*(?:pin|引脚)/i.test(raw)) {
      pass(
        'PN-02',
        t('满配引脚数在正文给出（非表格合计行）', 'the full-configuration pin count is given in the body (not in a table total row)'),
      )
    } else {
      add(
        'warn',
        'PN-02',
        0,
        t(
          '引脚表没有「合计/满配」行，正文也没给满配引脚数：无法与封装对比',
          'the pin table has no "total / full config" row and the body gives no full-configuration pin count: nothing to compare against the package',
        ),
      )
    }
  }
}

// ---------------------------------------------------------------- OP 开放问题

// 「开放问题」是唯一允许用指针满足的章节：真源写条目，别处写「详见 X.md §三」。
// 指针必须可解析——文件在、章节能落到一个标题上；指不出去的指针和空章节一样糟，
// 因为它让人以为「这儿有答案，只是不在这页」。规则判的是「读者能不能找到」，
// 不是「这份文档有没有自己抄一遍」，所以复述与指针不必二选一。
// 指针里的文件名允许带目录（`sub/70_某矩阵.md`、`../10_探索纪要.md`）：文档按「是什么」
// 分进子目录后，只认裸文件名的正则会把对的指针判成「没有指针」，再让人去补一条假的。
const POINTER_RE =
  /(详见|参见|另见|见)\s*[`「]?\s*([\w.\-\u4e00-\u9fff/\\]{1,120}\.md)\s*[`」]?\s*(?:的)?\s*(§\s*[\d一二三四五六七八九十]+(?:\.\d+)*|第\s*[\d一二三四五六七八九十]+\s*[章节])?/

const CN_DIGITS = { 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9' }

/** 指针里的章节号能不能落到那份文档的某个标题上（接受「## 三、」「### 3.2」「§3」几种写法） */
function hasAnchor(file, anchor) {
  const raw = anchor.replace(/^§/, '').replace(/^第/, '').replace(/[章节]$/, '').replace(/\s+/g, '')
  const want = raw.replace(/[一二三四五六七八九十]+/g, (s) => CN_DIGITS[s] ?? s)
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return false
  }
  for (const line of text.split(/\r?\n/)) {
    const m = /^#{1,6}\s+(.+)$/.exec(line)
    if (!m) continue
    const title = m[1]
    const cn = /^([一二三四五六七八九十]+)\s*[、.]/.exec(title)?.[1]
    const got = cn ? (CN_DIGITS[cn] ?? cn) : /(\d+(?:\.\d+)*)/.exec(title)?.[1]
    if (got && got === want) return true
  }
  return false
}

const opHeading = headings.find((h) => cfg.openSectionRe.test(h.text))
if (!opHeading) {
  add('warn', 'OP-01', 0, t('没有「开放问题」章节：风险无处沉淀', 'no "open questions" section: risks have nowhere to settle'))
} else {
  const nextIndex = lines.findIndex(
    (l, i) =>
      i > opHeading.line - 1 &&
      (() => {
        const m = /^(#{1,6})\s+/.exec(l)
        return m !== null && m[1].length <= opHeading.level
      })(),
  )
  const section = lines.slice(opHeading.line, nextIndex === -1 ? lines.length : nextIndex)
  // 「开放问题条目」= 列表项或表行。章节里的导语散文不是条目，别拿条目标准去要求它。
  const ITEM_RES = [
    /^\s*(\d+[.、)]|[-*+])\s+\S/,
    // 表格里的开放问题既有「| 3 |」也有「| 第 3 条（已关闭） |」两种写法，后者同样可寻址；
    // 编号也可能被反引号包着（`| \`SP-1\` |`），反引号是排版不是内容，一并认
    /^\|\s*`?(\d+|第\s*\d+\s*条|[A-Z]{1,2}-\d+)`?\s*[|（(]/,
  ]
  const items = section.filter((l) => ITEM_RES.some((re) => re.test(l.trim())))
  const pointerLine = section.find((l) => POINTER_RE.test(l))

  // 既复述又指针：两处会各自演化，最后说的不是一回事。这是「去重」诉求的反面提醒。
  if (items.length > 0 && pointerLine) {
    add(
      'info',
      'OP-04',
      lines.indexOf(pointerLine) + 1,
      t(
        '这一节既写了条目、又给了指向别处的指针：同一件事维护两份，迟早对不上；留一处，另一处只放指针',
        'this section both lists items and points elsewhere: the same thing is maintained twice and will drift; keep one, leave only a pointer at the other',
      ),
    )
  }

  if (items.length === 0) {
    if (!pointerLine) {
      add(
        'error',
        'OP-02',
        opHeading.line,
        t(
          `「${opHeading.text}」章节既没有条目，也没有指向真源的指针——读者在这里什么也拿不到`,
          `the "${opHeading.text}" section has neither items nor a pointer to the source of truth — a reader gets nothing here`,
        ),
      )
    } else {
      const m = POINTER_RE.exec(pointerLine)
      const targetName = m[2]
      const anchor = (m[3] ?? '').replace(/\s+/g, '')
      const lineNo = lines.indexOf(pointerLine) + 1
      const targetFile = join(dirname(targetPath), targetName)
      if (!existsSync(targetFile)) {
        // 指不出去的指针比空章节更坏：空章节至少没骗人
        add(
          'error',
          'OP-02b',
          lineNo,
          t(
            `指针指向 ${targetName}，但本目录没有这个文件——指不出去的指针等于没写`,
            `the pointer names ${targetName}, but this directory has no such file — a pointer that leads nowhere is no pointer at all`,
          ),
        )
      } else if (anchor && !hasAnchor(targetFile, anchor)) {
        add(
          'warn',
          'OP-02c',
          lineNo,
          t(
            `指针指向 ${targetName} 的 ${anchor}，那份文档里找不到这一节（多半是改版后编号变了）`,
            `the pointer names ${anchor} in ${targetName}, but that document has no such section (likely renumbered after a revision)`,
          ),
        )
      } else {
        pass(
          'OP-02',
          anchor
            ? t(
                `本节是指针 → ${targetName} ${anchor}（真源在那里，不在本地复述）`,
                `this section is a pointer → ${targetName} ${anchor} (the source of truth lives there, not restated locally)`,
              )
            : t(
                `本节是指针 → ${targetName}（真源在那里，不在本地复述）`,
                `this section is a pointer → ${targetName} (the source of truth lives there, not restated locally)`,
              ),
        )
      }
    }
  } else {
    // 探索纪要里的「待验证清单」用 编号|验证项|验证方式|影响 四列，检验的是能否落地验证，
    // 而不是「决定哪个数」——所以按列数校验，别套规格表的严格度。
    const isVerify = !cfg.openSectionRe.test(opHeading.text)
    const weak = isVerify
      ? items.filter((l) => splitCells(l).filter((c) => c.trim() !== '').length < 4)
      : items.filter(
          (l) =>
            !l.includes('<') &&
            // 「决定哪个数」的等价写法：写出影响（→/挡/不挡）、给出二选一、给出区间，或已关闭。
            // 散文条目：出现「待定」类词却没说影响，才算没收敛。
            ((/待定|待确认|后续确认|视情况/.test(l) && !/决定|挡|→|二选一|区间/.test(l)) ||
              // 表行条目：编号行必须写出决定/影响（挡或不挡），已关闭的不再要求。
              (/^\|\s*\d+\s*\|/.test(l.trim()) &&
                !/决定|挡/.test(l) &&
                !/[（(]已关闭[）)]/.test(l))),
        )
    if (weak.length > 0) {
      add(
        'warn',
        'OP-03',
        opHeading.line,
        t(
          `${weak.length} 条开放问题没有写明「决定哪个数」（收敛律：决定不了任何数的条目不是问题）`,
          `${weak.length} open questions do not say which number they decide (convergence rule: an item that decides no number is not a question)`,
        ),
      )
      for (const l of weak.slice(0, 3)) {
        const idx = lines.indexOf(l) + 1
        add('warn', 'OP-03a', idx, l.trim().slice(0, 80))
      }
    } else {
      pass(
        'OP-02',
        isVerify
          ? t(
              `待验证项 ${items.length} 条，均给出验证方式与影响面`,
              `${items.length} to-verify items, each with a verification method and impact`,
            )
          : t(
              `开放问题 ${items.length} 条，均绑定「决定哪个数」`,
              `${items.length} open questions, each tied to the number it decides`,
            ),
      )
    }
    // 条数下限只在真源文档里问：别处可以只放指针，真源自己不空着就够了。
    // 下限默认 0（不设），因为「至少三条」这类阈值会说不出误报来源，只会逼人填充。
    if (cfg.isOpenAuthoritative(basename(targetPath)) && items.length < cfg.openQuestions.minItems) {
      add(
        'warn',
        'OP-02d',
        opHeading.line,
        t(
          `这是开放问题的真源文档，只写了 ${items.length} 条，低于 openQuestions.minItems = ${cfg.openQuestions.minItems}`,
          `this is the authoritative open-questions document but lists only ${items.length} items, below openQuestions.minItems = ${cfg.openQuestions.minItems}`,
        ),
      )
    }
  }
}

// ---------------------------------------------------------------- RV 修订记录

const rvHeading = headings.find((h) => /修订|变更记录|版本历史|版本记录/.test(h.text))
if (rvHeading) {
  pass('RV-01', t(`修订记录 → 「${rvHeading.text}」`, `revision log → "${rvHeading.text}"`))
} else {
  add(
    'info',
    'RV-01',
    0,
    t(
      '没有修订记录章节：看不出这一版改了什么、为什么改',
      'no revision log section: what changed in this version, and why, is invisible',
    ),
  )
}

// ---------------------------------------------------------------- RV-02 正文里的轮次号
//
// 轮次号（Rnnn）只有两种正当用法：①说明「为什么有这条规则／这处口径为什么和上一版相反」；
// ②台账的「来源／依据」列里当证据链。写成「缺省全开（R123）」这种只标新鲜度的，属于噪音：
// 读者不看变更史也知道「缺省全开」是他的规格，看得懂轮次号的人反而要去翻那一轮。
// 这条规则不改文档，只把「没有解释的轮次号」列成清单，让清理有依据——
// 直接批量删有风险：把「起因」和「新鲜度」一起删掉，下一轮就会有人好心把规则删了。

const causeRe = /起因|因为|原|上一版|推翻|曾|来自|依据|见|裁决|登记|来源|改成|改为|只在/
const rvStart = rvHeading ? rvHeading.line : Infinity
const rvEnd = rvHeading
  ? (headings.find((h) => h.line > rvHeading.line)?.line ?? Infinity)
  : Infinity

// 用上面算好的 fmEnd（frontmatter 结束行号，无 frontmatter 时为 -1）：正文从它之后开始
const rrefStart = fmEnd > 0 ? fmEnd + 1 : 0

const rrefCause = []
const rrefNoise = []
for (let i = rrefStart; i < lines.length; i += 1) {
  const ln = lines[i]
  if (!ln || !/\bR\d{3,4}\b/.test(ln)) continue
  if (ln.trimStart().startsWith('|')) continue // 表格：来源／依据列是正当用法
  const lineNo = i + 1
  if (lineNo >= rvStart && lineNo < rvEnd) continue // 修订记录本体
  ;(causeRe.test(ln) ? rrefCause : rrefNoise).push({ lineNo, text: ln.trim() })
}

if (rrefCause.length === 0 && rrefNoise.length === 0) {
  pass('RV-02', t('正文没有轮次号引用', 'no round numbers cited in prose'))
} else if (rrefNoise.length === 0) {
  pass(
    'RV-02',
    t(
      `正文 ${rrefCause.length} 处轮次号都写明了它解释什么`,
      `all ${rrefCause.length} prose round-number references say what they explain`,
    ),
  )
} else {
  add(
    'info',
    'RV-02',
    0,
    t(
      `正文有 ${rrefNoise.length} 处轮次号只标「哪一轮改的」，没写它解释什么；另有 ${rrefCause.length} 处属于「说明为什么」，应当保留`,
      `${rrefNoise.length} prose round-number references only mark which round changed it, without saying what they explain; ${rrefCause.length} more do explain why and should stay`,
    ),
  )
  for (const r of rrefNoise.slice(0, 40)) {
    add('info', 'RV-02a', r.lineNo, r.text.slice(0, 90))
  }
}

// ---------------------------------------------------------------- FS 安全论证链

const hasAttribution = blocks.some((b) => b.header.some((c) => cfg.attributionColumnRe.test(c)))
const SAFETY_LEVEL = cfg.safetyLevelRe
const CARRIER = cfg.carrierRe
const safetyDeclared = SAFETY_LEVEL.test(raw)

if (hasAttribution && safetyDeclared && CARRIER) {
  const carrierTable = blocks.find((b) => b.rows.some((r) => CARRIER.test(r.cells.join('｜'))))
  if (carrierTable) {
    pass(
      'FS-01',
      t(
        `安全等级声明有对应论证机制（见 L${carrierTable.headerLine} 起的表）`,
        `the safety-level claim has a supporting mechanism (see the table starting at L${carrierTable.headerLine})`,
      ),
    )
  } else {
    add(
      'warn',
      'FS-01',
      0,
      t(
        '声明了 SIL/ASIL 等级，却没有任何一行说明靠什么机制达到（冗余通道、互验、看门狗这类）：等级是结论，机制才是可评审的东西',
        'a SIL/ASIL level is claimed yet no row says which mechanism achieves it (redundant channel, cross-check, watchdog…): the level is a conclusion, the mechanism is what can be reviewed',
      ),
    )
  }
} else if (hasAttribution && safetyDeclared) {
  add(
    'info',
    'FS-01',
    0,
    t(
      '未配置 safety.carriers（机制词表），跳过安全论证链检查',
      'safety.carriers (mechanism vocabulary) is not configured: the safety argument chain check is skipped',
    ),
  )
}

// 「某实体不再用某机制」的扫描：实体与机制的词表由项目配置给出（safety/retirement）
const RETIRE = cfg.retireVerbRe
const MECHANISM_PAIRS = cfg.retirePairs
const retired = []
for (let i = 0; i < lines.length; i++) {
  const text = lines[i]
  for (const [core, mech] of MECHANISM_PAIRS) {
    let idx = text.indexOf(core)
    while (idx !== -1) {
      // 停用动词必须紧挨着这颗核（±12/14 字），否则「A 核不再做某机制」会误伤同一行里的 B 核
      const win = text.slice(Math.max(0, idx - 12), idx + core.length + 14)
      if (RETIRE.test(win) && win.includes(mech)) {
        retired.push({ core, mech, line: i + 1 })
        break
      }
      idx = text.indexOf(core, idx + core.length)
    }
  }
}

let danglingReported = 0
const danglingLines = new Set()
for (const r of retired) {
  for (const b of blocks) {
    for (const row of b.rows) {
      if (row.line === r.line || danglingLines.has(row.line)) continue
      const text = row.cells.join('｜')
      if (!text.includes(r.core) || !text.includes(r.mech)) continue
      if (RETIRE.test(text) || /Round|轮次|修订|变更记录/.test(text)) continue
      danglingLines.add(row.line)
      danglingReported += 1
      add(
        'warn',
        'FS-02',
        row.line,
        t(
          `L${r.line} 声明「${r.core} 不再用${r.mech}」，这一行仍把 ${r.core} 的 ${r.mech} 当规格或来源：论证悬空。要么改这行，要么在 L${r.line} 写清转移到了哪里`,
          `L${r.line} says "${r.core} no longer uses ${r.mech}", yet this row still treats ${r.core}'s ${r.mech} as spec or source: the argument dangles. Either fix this row or state at L${r.line} where it moved to`,
        ),
      )
    }
  }
}
if (danglingReported === 0) {
  if (MECHANISM_PAIRS.length === 0) {
    add(
      'info',
      'FS-02',
      0,
      t(
        '未配置 retirement.pairs（[[实体, 机制], ...]），跳过「机制停用后论证悬空」扫描；把本项目的核名与机制填进去才会生效',
        'retirement.pairs ([[entity, mechanism], ...]) is not configured: the "argument dangles after a mechanism is retired" scan is skipped; fill in this project\'s core names and mechanisms to enable it',
      ),
    )
  } else {
    pass(
      'FS-02',
      retired.length === 0
        ? t('没有机制停用声明，无需检查悬空论证', 'no mechanism retirements declared: no dangling argument to check')
        : t(
            `检测到 ${retired.length} 处机制停用声明，无残留引用`,
            `${retired.length} mechanism retirements found, no leftover references`,
          ),
    )
  }
}

// ---------------------------------------------------------------- RS 来源锚点 / 推演标注

const ANCHOR = cfg.anchorRe
const INTERNAL = cfg.internalRe
// 推演内容必须显式标注「（推演，非需求）」——假设性小节的标题与假设性表格行
const MARK = /推演，非需求/
const selfCited = []
for (const b of blocks) {
  if (!b.header.some((c) => cfg.attributionColumnRe.test(c))) continue
  const srcIdx = b.header.findIndex((c) => /来源/.test(c))
  if (srcIdx === -1) continue
  for (const row of b.rows) {
    const src = row.cells[srcIdx] ?? ''
    if (!src || !INTERNAL.test(src) || ANCHOR.test(src)) continue
    if (MARK.test(row.cells.join('｜'))) continue // 已明确标为推演的行，不需要再补锚点
    selfCited.push(row.line)
  }
}
if (selfCited.length > 0) {
  const nSelf = selfCited.length
  const shown = selfCited.slice(0, 6).join(t('、', ', '))
  add(
    'info',
    'RS-01',
    selfCited[0],
    t(
      `${nSelf} 行的来源只指向内部轮次（L${shown}${nSelf > 6 ? ' 等' : ''}），没有器件 / 标准 / 实测 / 客户锚点：若是推演，请标「（推演，非需求）」并进待验证；若是决策，补日期或决策记录号`,
      `${nSelf} row${nSelf === 1 ? '' : 's'} cite${nSelf === 1 ? 's' : ''} only an internal round (L${shown}${nSelf > 6 ? ' and more' : ''}), with no part / standard / measurement / customer anchor: if it is an extrapolation, mark it "（推演，非需求）" and add it to the to-verify list; if it is a decision, add the date or decision record id`,
    ),
  )
} else if (hasAttribution) {
  pass(
    'RS-01',
    t('规格表的来源列都能追到外部锚点', 'every source cell in the spec tables traces to an external anchor'),
  )
}

// 推演内容必须显式标注「（推演，非需求）」——假设性小节的标题与假设性表格行
const HYPOTHESIS = /假设|若客户|如果|预判|假定/
const hypothesisHeadings = headings.filter((h) => HYPOTHESIS.test(h.text) || /推演/.test(h.text))
let unmarked = 0
for (const h of hypothesisHeadings) {
  const window = [h.text, ...lines.slice(h.line, h.line + 3)].join('\n')
  if (MARK.test(window)) continue
  unmarked += 1
  add(
    'warn',
    'RS-02',
    h.line,
    t(
      `小节「${h.text}」是假设 / 推演内容，但没标「（推演，非需求）」：评审会把它当需求`,
      `the "${h.text}" subsection is hypothetical / extrapolated, but is not marked "（推演，非需求）": reviewers will read it as a requirement`,
    ),
  )
}
for (const b of blocks) {
  if (!b.header.some((c) => cfg.attributionColumnRe.test(c))) continue
  if (/轮次|版本|日期|Round|^#|编号/.test(b.header[0])) continue
  for (const row of b.rows) {
    const text = row.cells.join('｜')
    if (!HYPOTHESIS.test(text) || MARK.test(text)) continue
    unmarked += 1
    add(
      'warn',
      'RS-02',
      row.line,
      t(
        '这一行写的是假设 / 若…则，但没标「（推演，非需求）」：需求与推演混在一张表里，就是后面所有争论的源头',
        'this row is a hypothesis / if-then, but is not marked "（推演，非需求）": mixing requirements and extrapolations in one table is where every later argument starts',
      ),
    )
  }
}
if (unmarked === 0 && (hasAttribution || hypothesisHeadings.length > 0)) {
  pass(
    'RS-02',
    t('推演内容都带「（推演，非需求）」标记', 'every extrapolated item carries the "（推演，非需求）" marker'),
  )
}

// ---------------------------------------------------------------- RS-03 数字副本

// 同一个带量纲的数值在多节反复出现时，改了一处忘另一处是最常见的矛盾来源。
// 只汇总成一条 info，避免刷屏。
const NUM_PAIR = /(\d+(?:\.\d+)?)\s*[–\-~—]\s*(\d+(?:\.\d+)?)\s*(mm²|mm2|pin|球|万美元|美元|W|%|ch)/g
const copyMap = new Map()
const sectionAt = (lineNo) => {
  let cur = t('（文首）', '(top of document)')
  for (const h of headings) {
    if (h.line <= lineNo && h.level >= 2) cur = h.text
    if (h.line > lineNo) break
  }
  return cur
}
lines.forEach((line, i) => {
  const lineNo = i + 1
  for (const m of line.matchAll(NUM_PAIR)) {
    const key = `${m[1]}–${m[2]}${m[3]}`
    if (!copyMap.has(key)) copyMap.set(key, { lines: [], sections: new Set() })
    const rec = copyMap.get(key)
    rec.lines.push(lineNo)
    rec.sections.add(sectionAt(lineNo))
  }
})
const copies = [...copyMap.entries()]
  .filter(([, v]) => v.lines.length >= 3 && v.sections.size >= 2)
  .sort((a, b) => b[1].lines.length - a[1].lines.length)
if (copies.length === 0) {
  pass(
    'RS-03',
    t('同值数字没有跨节重复到需要核对的程度', 'no repeated same-value number crosses sections enough to need checking'),
  )
} else {
  const sample = copies
    .slice(0, 4)
    .map(([k, v]) =>
      t(`${k} ×${v.lines.length}（${v.sections.size} 节）`, `${k} ×${v.lines.length} (${v.sections.size} sections)`),
    )
    .join(t('；', '; '))
  add(
    'info',
    'RS-03',
    copies[0][1].lines[0],
    t(
      `有 ${copies.length} 组同值带量纲数字跨节出现：${sample}。改其中一处时，其余几处要一起确认口径`,
      `${copies.length} groups of same-value dimensioned numbers appear across sections: ${sample}. When you change one, confirm the others against the same basis`,
    ),
  )
}

// ---------------------------------------------------------------- RP 评审预演

const sectionSpan = (h) => {
  const next = headings.find((x) => x.line > h.line && x.level <= h.level)
  return { start: h.line, end: next ? next.line : lines.length + 1 }
}

const reviewHead = headings.find((h) => h.level >= 2 && h.level <= 3 && /评审预演|短板|评审关注/.test(h.text))
// 探索纪要没有汇总/面积预算章节，不该被要求写评审预演——那是规格定义该做的事。
// 类型优先按 audit.specDocs 声明；没配时才退回「有汇总/面积预算章节」的推断。
const isSpecDoc =
  SPEC_DOCS.length > 0
    ? SPEC_DOCS.some((m) => docName.startsWith(m))
    : Boolean(headingHit(/汇总|面积预算|面积占比/))
if (!isSpecDoc) {
  add(
    'info',
    'RP-01',
    0,
    t(
      '不是规格定义式文档（无汇总/面积预算章节），跳过评审预演检查',
      'not a spec-definition document (no summary / area budget section): the review rehearsal check is skipped',
    ),
  )
} else if (placeholderCount > 0) {
  add(
    'info',
    'RP-01',
    0,
    t(
      '文档仍含模板占位，跳过评审预演的实填检查（PL-01 已在提示）',
      'the document still holds template placeholders: the review rehearsal content check is skipped (PL-01 already flags it)',
    ),
  )
} else if (!reviewHead) {
  // 允许把评审预判放在配套文件里，但本文件必须显式指路（否则等于没写）。
  const pointer = /评审预判[^\n]{0,60}\.md|评审预演[^\n]{0,60}\.md/
  if (pointer.test(raw)) {
    add(
      'info',
      'RP-01',
      0,
      t(
        '评审预判已移至配套文件（本文件已指路），不在此检查',
        'the review forecast moved to a companion file (this document points at it), so it is not checked here',
      ),
    )
  } else {
    add(
      'warn',
      'RP-01',
      0,
      t(
        '缺少「评审预演 / 短板」章节：不替评审先说短板，评审就会替你说',
        'no "review rehearsal / weaknesses" section: if you do not name the weaknesses first, the reviewers will name them for you',
      ),
    )
  }
} else {
  const span = sectionSpan(reviewHead)
  const tables = blocks.filter((b) => b.headerLine > span.start && b.headerLine < span.end)
  const rows = tables.flatMap((b) => b.rows.map((r) => ({ cells: r.cells, line: r.line, header: b.header })))
  const adviceIdx = tables.findIndex((b) => b.header.some((c) => /建议|回应|处理|改法/.test(c)))
  const numIdx = tables.findIndex((b) => b.header.some((c) => /数字|依据|指标/.test(c)))
  const adviceCount =
    adviceIdx >= 0
      ? tables[adviceIdx].rows.filter((r) => (r.cells[tables[adviceIdx].header.findIndex((c) => /建议|回应|处理|改法/.test(c))] ?? '').length >= 2).length
      : 0
  if (rows.length < 3) {
    add(
      'warn',
      'RP-01',
      reviewHead.line,
      t(
        `「${reviewHead.text}」只有 ${rows.length} 条，至少 3 条才能覆盖主要短板`,
        `"${reviewHead.text}" has only ${rows.length} rows; at least 3 are needed to cover the main weaknesses`,
      ),
    )
  } else if (adviceIdx < 0 || adviceCount < 3) {
    add(
      'warn',
      'RP-01',
      reviewHead.line,
      t(
        '评审预演表缺「建议 / 回应」列或该列少于 3 条实填：只列问题不给改法，等于把问题丢回给评审',
        'the rehearsal table lacks a "suggestion / response" column, or it has fewer than 3 filled entries: listing problems without fixes hands them back to the reviewers',
      ),
    )
  } else if (numIdx < 0) {
    add(
      'info',
      'RP-01',
      reviewHead.line,
      t(
        '评审预演表没有「手里的数字」列：质疑没有数字支撑，回应会显得空',
        'the rehearsal table has no "numbers in hand" column: doubts will have no figures behind them, and responses will sound hollow',
      ),
    )
  } else {
    pass(
      'RP-01',
      t(
        `评审预演 ${rows.length} 条，建议列实填 ${adviceCount} 条`,
        `${rows.length} rehearsal rows, ${adviceCount} with a filled suggestion`,
      ),
    )
  }
}

// RP-02：反事实三问是纸面流程，只在完全没痕迹时提醒，不阻塞交付。
if (/反事实|反过来|对手|三年后|如果只能改/.test(raw)) {
  pass('RP-02', t('有反事实 / 优先级痕迹', 'traces of counterfactual / priority thinking found'))
} else {
  add(
    'info',
    'RP-02',
    0,
    t(
      '没有反事实三问的痕迹（反过来会怎样 / 对手这么做会怎样 / 三年后需求变了会怎样）',
      'no trace of the three counterfactual questions (what if the opposite holds / what if a competitor did this / what if demand changes in three years)',
    ),
  )
}

// ---------------------------------------------------------------- WC-01 警告闭环

const warnTables = blocks.filter((b) => b.header.some((c) => /规则|警告/.test(c)) && b.header.some((c) => /为什么不改|理由|处置/.test(c)))
if (warnTables.length === 0) {
  add(
    'info',
    'WC-01',
    0,
    t(
      `没有登记「未采纳的警告」：本次若有明确不改的 warn，请记进 ${cfg.docs.ledger} 的「未采纳的警告」表`,
      `no "warnings not adopted" register: if this round has a warn you deliberately will not fix, record it in the "未采纳的警告" table of ${cfg.docs.ledger}`,
    ),
  )
} else {
  let missing = 0
  for (const b of warnTables) {
    const iReason = b.header.findIndex((c) => /为什么不改|理由|处置/.test(c))
    const iWho = b.header.findIndex((c) => /谁批准|批准|Owner|责任人/.test(c))
    for (const r of b.rows) {
      if (iReason >= 0 && (r.cells[iReason] ?? '').length < 2) missing++
      else if (iWho >= 0 && (r.cells[iWho] ?? '').length < 1) missing++
    }
  }
  if (missing > 0) {
    add(
      'warn',
      'WC-01',
      0,
      t(
        `${missing} 行「未采纳的警告」缺理由或缺批准人`,
        `${missing} rows of "warnings not adopted" lack a reason or an approver`,
      ),
    )
  } else {
    pass(
      'WC-01',
      t(
        `未采纳的警告已登记 ${warnTables.reduce((n, b) => n + b.rows.length, 0)} 条，均带理由`,
        `${warnTables.reduce((n, b) => n + b.rows.length, 0)} warnings not adopted are registered, each with a reason`,
      ),
    )
  }
}

// ---------------------------------------------------------------- CH 决策台账

const ledgerPath = join(existsSync(join(dirname(targetPath), cfg.docs.ledger)) ? dirname(targetPath) : (spec.baseDir ?? dirname(targetPath)), cfg.docs.ledger)
if (!existsSync(ledgerPath)) {
  add(
    'info',
    'CH-01',
    0,
    t(
      `同目录没有 ${cfg.docs.ledger}：决策只活在修订记录里，换一份文档就会丢`,
      `no ${cfg.docs.ledger} in the same directory: decisions live only in the revision log and are lost the moment the document is replaced`,
    ),
  )
} else {
  const ledgerRaw = readFileSync(ledgerPath, 'utf8')
  const ledgerSets = cfg.ledgerColumnSets
  // 任意一组词全在这张表里就算命中：中英文各成一组，不必同一张表出现两种语言的列名。
  const hitSet = ledgerSets.find((set) => set.every((w) => ledgerRaw.includes(w)))
  const hasCols = Boolean(hitSet)
  const ledgerRows = ledgerRaw.split(/\r?\n/).filter((l) => /^\|\s*D\d+\s*\|/.test(l.trim())).length
  if (!hasCols) {
    // 报「最接近的那一组还缺什么」——把三组都列出来会让人不知道该对哪一组。
    const nearest = ledgerSets
      .map((set) => ({ set, lost: set.filter((w) => !ledgerRaw.includes(w)) }))
      .sort((a, b) => a.lost.length - b.lost.length)[0]
    add(
      'warn',
      'CH-01',
      0,
      t(
        `${cfg.docs.ledger} 缺列：${nearest.lost.join(' / ')}（列名词见 audit.headers.ledger）`,
        `${cfg.docs.ledger} is missing columns: ${nearest.lost.join(' / ')} (column names: see audit.headers.ledger)`,
      ),
    )
  } else if (ledgerRows === 0) {
    add(
      'warn',
      'CH-01',
      0,
      t(
        `${cfg.docs.ledger} 还没有登记任何决策（D1 起编号）`,
        `${cfg.docs.ledger} has no decisions registered yet (numbering starts at D1)`,
      ),
    )
  } else {
    pass('CH-01', t(`决策台账 ${ledgerRows} 条`, `decision ledger: ${ledgerRows} entries`))
  }
}

// ---------------------------------------------------------------- CH-02 变更史完整性
// 触发场景：一次性补丁脚本把别的文档写回了变更史，139 行 R 行全部丢失，
// 而当时没有任何规则会因此报错——结构、表格、计数都还「通过」。
// 判据：变更史必须有 R 行；最大编号必须等于标题里声明区间的上界；行内编号必须严格递增。

const changelogPath = join(existsSync(join(dirname(targetPath), cfg.docs.changelog)) ? dirname(targetPath) : (spec.baseDir ?? dirname(targetPath)), cfg.docs.changelog)
if (!existsSync(changelogPath)) {
  add(
    'info',
    'CH-02',
    0,
    t(
      `同目录没有 ${cfg.docs.changelog}：没有变更史，本轮之前的决策依据无从查起`,
      `no ${cfg.docs.changelog} in the same directory: without a change history there is no way to trace the basis of earlier decisions`,
    ),
  )
} else {
  const chRaw = readFileSync(changelogPath, 'utf8')
  const chLines = chRaw.split(/\r?\n/)
  const chNums = []
  chLines.forEach((l, i) => {
    const m = /^\|\s*R(\d+)\s*\|/.exec(l.trim())
    if (m) chNums.push({ n: Number(m[1]), line: i + 1 })
  })
  const rangeM = /R1\s*[–—-]\s*R(\d+)/.exec(chRaw)
  const upper = rangeM ? Number(rangeM[1]) : null
  if (chNums.length === 0) {
    add(
      'error',
      'CH-02',
      1,
      t(
        `${cfg.docs.changelog} 里一条 R 行都没有——变更史要么被清空、要么被别的文件覆盖了`,
        `${cfg.docs.changelog} has no R rows at all — the change history was either emptied or overwritten by another file`,
      ),
    )
  } else {
    const maxN = Math.max(...chNums.map((r) => r.n))
    if (upper !== null && maxN !== upper) {
      add(
        'error',
        'CH-02',
        1,
        t(
          `${cfg.docs.changelog} 声明区间上界是 R${upper}，但实际最大 R 行是 R${maxN}（区间与内容不一致）`,
          `${cfg.docs.changelog} declares an upper bound of R${upper}, but the highest R row is R${maxN} (range and content disagree)`,
        ),
      )
    }
    for (let i = 1; i < chNums.length; i += 1) {
      if (chNums[i].n <= chNums[i - 1].n) {
        add(
          'error',
          'CH-02',
          chNums[i].line,
          t(
            `R 行编号未严格递增：R${chNums[i - 1].n} 之后出现 R${chNums[i].n}`,
            `R row numbers are not strictly increasing: R${chNums[i].n} follows R${chNums[i - 1].n}`,
          ),
        )
        break
      }
    }
    if (chNums.length && (upper === null || maxN === upper)) {
      pass('CH-02', t(`变更史 ${chNums.length} 行 R，最大 R${maxN}`, `change history has ${chNums.length} R rows, highest R${maxN}`))
    }
  }
}

// ---------------------------------------------------------------- NUM/REF/PAIR：数字出处与指针
// 这四条补的是「形状对、算术或指向不对」这个缺口——结构机检抓不到，只能靠人临场看。
// NUM-01：正文出现频率常量却不说它是谁的函数（改主频时漏改的根因）。
// NUM-02：正文出现「数字 + 时间单位」的换算结果，却没有上游符号（无法复核）。
// REF-01：写「见 X.md §N」或「X.md 的『Y』」时，N 与 Y 必须在 X 里真实存在。
// PAIR-01：模块规格的 §五（参数与时序）每个定值都要在 §七（判据）有对应验证。
{
  const docDir = dirname(targetPath)
  let repoRoot = docDir
  for (let i = 0; i < 4; i += 1) {
    if (existsSync(join(repoRoot, cfg.docs.ledger))) break
    repoRoot = dirname(repoRoot)
  }
  const cache = new Map()
  const readCached = (p) => {
    if (!cache.has(p)) cache.set(p, readFileSync(p, 'utf8'))
    return cache.get(p)
  }
  // 指针落点：先按「同目录 → 仓库根」直拼，再退回全仓按文件名索引。
  // 早先这里写死了一串目录名（模块规格、安全、信息安全、FPGA……）——那不是通用知识，
  // 是某个项目的目录习惯；按文件名索引对谁都成立，也能找到嵌了几层的文件。
  let fileIndex = null
  const indexOf = () => {
    if (fileIndex) return fileIndex
    fileIndex = new Map()
    const skip = new Set(['node_modules', '.git', '.svn', '_bak', 'dist', 'build', '.cache'])
    const walk = (dir, depth) => {
      if (depth > 6) return
      let entries = []
      try {
        entries = readdirSync(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const e of entries) {
        const p = join(dir, e.name)
        if (e.isDirectory()) {
          if (!skip.has(e.name) && !e.name.startsWith('.')) walk(p, depth + 1)
        } else if (e.isFile()) {
          const list = fileIndex.get(e.name)
          if (list) list.push(p)
          else fileIndex.set(e.name, [p])
        }
      }
    }
    walk(repoRoot, 0)
    return fileIndex
  }
  const resolveRef = (name) => {
    for (const b of [docDir, repoRoot]) {
      const c = join(b, name)
      if (existsSync(c)) return c
    }
    const hits = indexOf().get(basename(String(name).replace(/\\/g, '/')))
    if (!hits || !hits.length) return null
    // 重名时取层数最少、路径最短的那个：越浅越可能是「唯一正本」。
    return [...hits].sort((a, b) => a.split(/[\\/]/).length - b.split(/[\\/]/).length || a.length - b.length)[0]
  }
  // 「是不是模块规格」由 audit.docScopes 决定（默认看 frontmatter type，见 lib/spec-config.mjs），
  // 脚本里不再出现任何项目目录名。
  const isModuleSpec = cfg.inScope('moduleSpec', targetPath, docType)
  const inFence = []
  {
    let fenced = false
    for (let i = 0; i < lines.length; i += 1) {
      if (/^\s*(```|~~~)/.test(lines[i])) fenced = !fenced
      inFence[i] = fenced
    }
  }

  // ---- NUM-01：主频链上的频率常量必须带出处（只查模块规格：派生常量都住在那儿）
  // 档位值来自 audit.clockTiers.values——本项目自己定哪几档。没配置就等于没启用：
  // 晶振、外部总线、器件手册里的频率不是主频的函数，判不了就别猜。
  const TIER_FREQ = cfg.clockTiers.re
  const TIER_ALL = cfg.clockTiers.allRe
  const tableHeaderOf = (idx) => {
    for (let k = idx; k >= 0; k -= 1) {
      if (!/^\s*\|/.test(lines[k])) {
        if (k < idx && /^\s*$/.test(lines[k])) break
        continue
      }
      if (k + 1 < lines.length && /^\s*\|[\s:|-]*-[\s:|-]*\|/.test(lines[k + 1])) return lines[k]
    }
    return ''
  }
  let num01 = 0
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (inFence[i]) continue
    if (!isModuleSpec || !TIER_FREQ || !TIER_FREQ.test(line)) continue
    if (/f_[a-z]/i.test(line)) continue
    if (/@\s*\d|MHz\s*(档|下|时|计|工况)|主频|基线|档位|R\d{3}/.test(line)) continue
    if (cfg.trackedIdRe && cfg.trackedIdRe.test(line)) continue
    if (/频率|主频|档|时钟|MHz|clock|freq/i.test(tableHeaderOf(i))) continue
    num01 += 1
    const seen = (line.match(TIER_ALL) || []).slice(0, 4).join('、')
    add('warn', 'NUM-01', i + 1, t(
      `出现本设计的档位频率（${seen}）但没说它是谁的函数：写成「f_xxx = …」或标出档位${cfg.clockTiers.labelHint ? `（如「${cfg.clockTiers.labelHint}」）` : ''}，否则下一个改主频的人不会知道这行要不要跟着动`,
      `a tier frequency of this design (${seen}) without saying whose function it is: write "f_xxx = ..." or name the clock tier, otherwise whoever changes the main clock cannot tell whether this line moves`,
    ))
  }
  if (!TIER_FREQ) {
    pass('NUM-01', '未配置 audit.clockTiers.values：本项目没有「主频档」概念，本规则不启用')
  } else if (!num01 && isModuleSpec) {
    pass('NUM-01', '频率常量都写了出处（`f_*` 符号或档位）')
  }

  // ---- NUM-02：时间换算结果必须有上游符号（同样只查模块规格）
  const TIME_RESULT = /[=≈]\s*\d+(?:\.\d+)?\s*(?:ns|µs|us|ms|s)\b/
  let num02 = 0
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (inFence[i]) continue
    if (!isModuleSpec || !TIME_RESULT.test(line)) continue
    if (/MHz|kHz|GHz/.test(line)) continue
    if (/`\d+`\s*=/.test(line)) continue
    if (/f_[a-z]|×|÷|\/\s*\d|拍|周期|0x/i.test(line)) continue
    num02 += 1
    add('warn', 'NUM-02', i + 1, t(
      '写出「= 数字 + 时间单位」却没有上游符号或算式：补「f_xxx × 拍数」这类换算，否则这个数无法复核，也没法随主频一起更新',
      'a time result without its upstream symbol or arithmetic: add the conversion ("f_xxx x counts"), otherwise the number cannot be re-checked nor updated with the clock',
    ))
  }
  if (!num02 && isModuleSpec) pass('NUM-02', '时间换算都带了上游符号或算式')

  // ---- IDREF-01：正文引用的编号必须在那张「编号正本表」里
  // 规则本身不认识任何具体编号：中断号、引脚号、通道号、错误码、需求号都是同一个机制，
  // 差别全在 audit.idSets 里（哪张表是正本、引用长什么样）。没配置就等于本项目没有这个概念。
  const histDocIdref =
    cfg.docRe(cfg.docs.changelog).test(basename(targetPath)) ||
    cfg.docRe(cfg.docs.ledger, { versioned: true }).test(basename(targetPath))
  if (!cfg.idSets.length) {
    pass('IDREF-01', '未配置 audit.idSets：本项目没有「编号正本表」这个概念，本规则不启用')
  } else if (histDocIdref && cfg.idSets.every((s) => s.historyDocs)) {
    pass('IDREF-01', '历史记录文档（变更史／台账等）：旧编号是当时的史实，跳过而非通过')
  } else {
    let idref = 0
    const setIdsOf = (set) => {
      const ids = new Set()
      // 沿仓库根找放着正本表的文件：按相对路径通配命中，跳过历史快照与依赖目录
      const found = []
      const walkSrc = (dir, depth) => {
        if (depth > 6) return
        let entries = []
        try {
          entries = readdirSync(dir, { withFileTypes: true })
        } catch {
          return
        }
        for (const e of entries) {
          const p = join(dir, e.name)
          if (e.isDirectory()) {
            const skipDir = new Set(['node_modules', '.git', '.svn', '_bak', 'dist', 'build', '.cache'])
            if (!skipDir.has(e.name) && !e.name.startsWith('.')) walkSrc(p, depth + 1)
            continue
          }
          if (!e.isFile() || !/\.md$/i.test(e.name)) continue
          const rel = relative(repoRoot, p).replace(/\\/g, '/')
          if (set.globRe.test(rel)) found.push(p)
        }
      }
      walkSrc(repoRoot, 0)
      for (const p of found) {
        let start = 0
        let end = Infinity
        if (set.heading) {
          const hd = readCached(p).split('\n')
          const from = hd.findIndex((l) => /^#{1,6}\s/.test(l) && l.includes(set.heading))
          if (from < 0) continue
          start = from
          for (let k = from + 1; k < hd.length; k += 1) {
            if (/^#{1,6}\s/.test(hd[k])) {
              end = k
              break
            }
          }
        }
        const body = readCached(p).split('\n')
        for (let k = start; k < Math.min(end, body.length); k += 1) {
          if (/^\|\s*[\s:|-]+\|?\s*$/.test(body[k])) continue
          set.rowRe.lastIndex = 0
          const m = set.rowRe.exec(body[k])
          const raw = m?.groups?.id
          if (!raw) continue
          const rg = String(raw).match(/^(\d+)\s*[–\-~]\s*(\d+)$/)
          if (set.expandRanges && rg) {
            const lo = Number(rg[1])
            const hi = Number(rg[2])
            for (let n = lo; n <= hi && n - lo < 4096; n += 1) ids.add(String(n))
          } else {
            ids.add(String(raw))
          }
        }
      }
      return { ids, files: found.length }
    }
    const tables = cfg.idSets.map((set) => ({ set, ...setIdsOf(set) }))
    const reachable = tables.filter((tb) => tb.ids.size > 0)
    if (!reachable.length) {
      for (const tb of tables) {
        add('info', 'IDREF-01', 0, t(
          `声明了编号正本表「${tb.set.name}」（source.doc "${tb.set.glob}"），但没在任何文档里取到编号：要么 doc 通配写错、要么 rowPattern 抓不到行，本规则对它未生效`,
          `id-set "${tb.set.name}" is declared (source.doc "${tb.set.glob}") but no ids were extracted: the glob or the rowPattern is off, so the rule does nothing for it`,
        ))
      }
    } else {
      let refHits = 0
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i]
        if (inFence[i]) continue
        for (const tb of reachable) {
          if (histDocIdref && tb.set.historyDocs) continue
          if (tb.set.ignore.some((re) => re.test(line))) continue
          tb.set.refRe.lastIndex = 0
          for (const m of line.matchAll(tb.set.refRe)) {
            const id = m.groups?.id
            if (!id) continue
            refHits += 1
            if (tb.ids.has(String(id))) continue
            idref += 1
            add('warn', 'IDREF-01', i + 1, t(
              `引用了编号 ${id}，但它不在编号正本表「${tb.set.name}」里（${tb.ids.size} 个编号，正本在 ${tb.set.glob}）：要么号被改了没跟着改这行，要么这是另一类编号`,
              `references id ${id}, which is not in id-set "${tb.set.name}" (${tb.ids.size} ids, source ${tb.set.glob}): either the id moved and this line did not, or this is a different kind of number`,
            ))
          }
        }
      }
      if (!idref && refHits > 0) pass('IDREF-01', `正文引用的编号都在各自的正本表里（${reachable.map((tb) => `${tb.set.name} ${tb.ids.size}`).join(' / ')}；命中引用 ${refHits} 处）`)
      if (!refHits && isModuleSpec) {
        add('info', 'IDREF-01', 0, t(
          '一个引用都没扫到：refPattern 可能没写对（比如文档里写「号 116」，而 refPattern 只认「116 号」）——这不是通过，是本规则这份文档没起作用',
          'no reference was matched at all: the refPattern probably does not fit the wording used here (e.g. the doc writes "id 116" while the pattern only takes "116 id") - this is not a pass, the rule did nothing for this document',
        ))
      }
    }
  }

  // ---- REF-01：跨文件指针必须指向真实存在的节或表
  // 变更史与决策台账是只追加的历史记录：旧节号是当时的史实，改它等于改历史，跳过并明说。
  const SEC_REF = /`([A-Za-z0-9_\u4e00-\u9fa5.\-]+\.md)`\s*§\s*([\d．.]+[0-9A-Za-z]*)/g
  const TITLE_REF = /`([A-Za-z0-9_\u4e00-\u9fa5.\-]+\.md)`\s*的\s*[「『]([^」』]{2,40})[」』]/g
  const cnNum = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三', '十四', '十五']
  const cnNumOf = Object.fromEntries(cnNum.map((c, k) => [c, k]))
  // 把一份文件里所有标题的节号抽成集合（`## 0. 标题` 与 `## 0.3 标题` 都认，中文序号映射成数字）
  const headNumsCache = new Map()
  const headNumsOf = (p) => {
    if (headNumsCache.has(p)) return headNumsCache.get(p)
    const set = new Set()
    for (const l of readCached(p).split('\n')) {
      const h = l.match(/^#{1,6}\s*(?:([一二三四五六七八九十]+)\s*[、.]\s*|\s*)(\d+(?:\.\d+)*)/)
      if (!h) continue
      if (h[1] !== undefined && cnNumOf[h[1]] !== undefined) set.add(String(cnNumOf[h[1]]))
      set.add(h[2])
    }
    headNumsCache.set(p, set)
    return set
  }
  // 只追加的历史记录：旧节号是当时的史实，改它等于改历史。文件名来自 docs.changelog／docs.ledger。
  const historicalLog =
    cfg.docRe(cfg.docs.changelog).test(basename(targetPath)) ||
    cfg.docRe(cfg.docs.ledger, { versioned: true }).test(basename(targetPath))
  let refMiss = 0
  let refChecked = 0
  if (historicalLog) {
    pass('REF-01', '变更史／决策台账是只追加的历史记录：旧节号按当时史实保留，本规则跳过')
  }
  for (let i = 0; historicalLog ? false : i < lines.length; i += 1) {
    if (inFence[i]) continue
    const line = lines[i]
    for (const m of line.matchAll(SEC_REF)) {
      const p = resolveRef(m[1])
      if (!p) continue
      refChecked += 1
      const body = readCached(p)
      const num = m[2].replace(/．/g, '.').replace(/\.$/, '')
      const heads = headNumsOf(p)
      // 节号命中：本号存在，或存在它的下级标题（`§0` 指 `## 0.` 或 `## 0.3` 都算对）
      const hitHead = heads.has(num) || [...heads].some((h) => h.startsWith(num + '.'))
      const cnRe = /^\d+$/.test(num) && cnNum[Number(num)]
        ? new RegExp('(^|\\n)#{1,3}\\s*' + cnNum[Number(num)] + '、')
        : null
      if (hitHead || (cnRe && cnRe.test(body))) continue
      refMiss += 1
      add('warn', 'REF-01', i + 1, t(
        `指针指向 \`${m[1]}\` §${m[2]}，但那份文件里没有这个节号（改节号不清理指针是常见断链）：改成真实节号，或改写成「\`${m[1]}\` 的『某节标题』」`,
        `points at \`${m[1]}\` §${m[2]} but that file has no such section (renumbering without fixing pointers is the usual break): use the real number or the section title`,
      ))
    }
    for (const m of line.matchAll(TITLE_REF)) {
      const p = resolveRef(m[1])
      if (!p) continue
      refChecked += 1
      if (readCached(p).includes(m[2])) continue
      refMiss += 1
      add('warn', 'REF-01', i + 1, t(
        `指针指向 \`${m[1]}\` 的「${m[2]}」，但那份文件里找不到这段文字：对象不存在时，读者只能凭记忆补内容`,
        `points at "${m[2]}" inside \`${m[1]}\` but that text does not exist there: the reader is left reconstructing it from memory`,
      ))
    }
  }
  if (!refMiss && refChecked) pass('REF-01', `跨文件指针 ${refChecked} 处都指向真实存在的节／表`)

  // ---- PAIR-01：模块规格的定值要有判据
  if (isModuleSpec) {
    const critHead = headings.find((h) => /判据/.test(h.text))
    const paramHead = headings.find((h) => /参数与时序|参数与实现/.test(h.text))
    if (paramHead && critHead) {
      const end = (headings.find((h) => h.line > critHead.line && h.level <= critHead.level) || { line: lines.length + 1 }).line
      const body = lines.slice(critHead.line, end - 1).join('\n')
      const n = (body.match(/^\s*\d+\.\s+\*\*/gm) || []).length + (body.match(/^\s*\d+\.\s+[^\s]/gm) || []).length
      const vals = (lines.slice(paramHead.line, (headings.find((h) => h.line > paramHead.line && h.level <= paramHead.level) || { line: lines.length + 1 }).line - 1).join('\n').match(/^\|\s*[^|]+\|/gm) || []).length
      if (n === 0) {
        add('error', 'PAIR-01', critHead.line + 1, t(
          '§参数与时序有定值，但判据一节没有任何条目：定下来的数没人验，等于没定',
          'the parameter section fixes values but the criteria section has no items: an unverified value is not a decision',
        ))
      } else if (n < 5) {
        add('warn', 'PAIR-01', critHead.line + 1, t(
          `判据只有 ${n} 条，而参数表有 ${vals} 行：核一遍每个定值在哪条判据里被验证，或写明「由 IP 验收」`,
          `only ${n} criteria for ${vals} parameter rows: map each fixed value to a criterion, or state that the IP vendor verifies it`,
        ))
      } else {
        pass('PAIR-01', `参数表 ${vals} 行 / 判据 ${n} 条，逐条对应关系已在正文写明`)
      }
    }
  }
}

// ---------------------------------------------------------------- 输出

// 按类型跳过的规则：把它们的 finding 一并滤掉。SC-0x 与 PN-01 在规则入口就 return 了，
// 但 CF/OP/RS 这类在深处产生 finding 的规则没法逐个加守卫，统一在这里按规则号丢弃。
// 这不是「通过」——输出段会明写跳过清单。
for (let i = findings.length - 1; i >= 0; i -= 1) {
  if (skippedRules.has(findings[i].rule)) findings.splice(i, 1)
}

// ---------------------------------------------------------------- 已知豁免（配置 allow[]）
// 有些告警是对的但不该修：追加式变更史里提到改名前的文件名、减法口径算出来的面积残余。
// 每份报告都挂着它，人就开始整体忽略告警。
// 指纹用行内容子串而不是行号——行号会因前面插一行而整体错位，豁免会挂到别的告警上。
// 与 product-spec-define 的 scanner 用同一套语义；差别是这里只认本文件自己的条目，
// 别人的条目不该在这份报告里报「没匹配到」。未命中的豁免报 AL-01：豁免失效必须自己说出来。
const allowEntries = (spec.config.allow ?? [])
  .map((a) => ({ ...a, hits: 0 }))
  .filter((a) => a.file === basename(targetPath))
const allowedFindings = []
if (allowEntries.length > 0) {
  for (let i = findings.length - 1; i >= 0; i -= 1) {
    const f = findings[i]
    // 有行号就比那一行的原文；没有行号（整份文件的汇总告警）才比告警文本
    const text = f.line > 0 ? (lines[f.line - 1] ?? '') : f.message
    const hit = allowEntries.find((a) => a.rule === f.rule && a.contains !== '' && text.includes(a.contains))
    if (!hit) continue
    hit.hits += 1
    allowedFindings.push({ ...f, reason: hit.reason })
    findings.splice(i, 1)
  }
  for (const a of allowEntries) {
    if (a.hits > 0) continue
    // 只判「本脚本能报的号」：allow[] 是各扫描器共用的，别的脚本的条目在这里永远匹配不上，
    // 由那个脚本自己判 AL-01。否则审计某份文件时会替扫描器报一堆假失效。
    if (!KNOWN_RULES.has(a.rule)) continue
    add(
      'warn',
      'AL-01',
      0,
      t(
        `allow 里这条豁免没匹配到任何告警（规则 ${a.rule}／指纹「${a.contains}」）：告警已消失，或指纹已改，删掉这条`,
        `this allow entry matched nothing (rule ${a.rule}, fingerprint "${a.contains}"): the finding is gone, or the fingerprint changed — delete the entry`,
      ),
    )
  }
}

findings.sort((a, b) => {
  const order = { error: 0, warn: 1, info: 2 }
  return order[a.level] - order[b.level] || a.line - b.line
})

const counts = {
  error: findings.filter((f) => f.level === 'error').length,
  warn: findings.filter((f) => f.level === 'warn').length,
  info: findings.filter((f) => f.level === 'info').length,
}

if (asJson) {
  process.stdout.write(
    `${JSON.stringify(
      {
        file: targetPath,
        config: spec.sourcePath ?? t('(defaults)', 'defaults'),
        stats: { lines: lines.length, tables: blocks.length, findings: findings.length },
        profile: hitProfile?.name ?? null,
        type: docType,
        typeSkipped,
        skipped: [...skippedRules],
        summary: { ...counts, pass: passes.length },
        passes,
        findings,
        allow: allowedFindings,
      },
      null,
      2,
    )}\n`,
  )
} else {
  const icon = { error: '❌', warn: '⚠️ ', info: 'ℹ️  ' }
  const out = []
  out.push(t(`规格文档检查：${targetPath}`, `spec document check: ${targetPath}`))
  out.push(describeConfig(spec, t))
  out.push(
    t(
      `行数 ${lines.length} ｜ 表格 ${blocks.length} ｜ 结果：❌ ${counts.error}  ⚠️ ${counts.warn}  ℹ️ ${counts.info}  ✅ ${passes.length}`,
      `lines ${lines.length} | tables ${blocks.length} | results: ❌ ${counts.error}  ⚠️ ${counts.warn}  ℹ️ ${counts.info}  ✅ ${passes.length}`,
    ),
  )
  if (skippedRules.size > 0 && (hitProfile || docType)) {
    const label = [
      hitProfile ? `profile「${hitProfile.name}」` : null,
      docType ? `type「${docType}」` : null,
    ]
      .filter(Boolean)
      .join(' + ')
    out.push(
      t(
        `按类型跳过（${label}）：${[...skippedRules].join('、')} —— 这些规则按规格表结构写，`,
        `skipped by document type (${label}): ${[...skippedRules].join(', ')} — these rules are written for a spec-table structure, `,
      ) +
        t(
          '对本文档类型不适用；这是「没查」，不是「查过通过」。',
          'and do not apply to this document type; this means "not checked", not "checked and passed".',
        ),
    )
  }
  if (findings.length > 0) out.push('')
  for (const f of findings) {
    const where = f.line > 0 ? ` L${f.line}` : ''
    out.push(`${icon[f.level]}[${f.rule}]${where} ${f.message}`)
  }
  if (allowedFindings.length > 0) {
    out.push('')
    out.push(
      t(
        `ℹ️  已知豁免 ${allowedFindings.length} 条（配置 allow[]，逐条带理由）：${allowedFindings
          .map((f) => `[${f.rule}]${f.line > 0 ? ` L${f.line}` : ''} ${f.reason}`)
          .join(' ｜ ')} —— 这是「已判定不修」，不是「查过通过」`,
        `ℹ️  ${allowedFindings.length} allowlisted finding(s) (config allow[], each with a reason): ${allowedFindings
          .map((f) => `[${f.rule}]${f.line > 0 ? ` L${f.line}` : ''} ${f.reason}`)
          .join(' | ')} — these are "judged and left alone", not "checked and passed"`,
      ),
    )
  }
  if (passes.length > 0) {
    out.push('')
    out.push(
      t(
        `✅ 通过：${passes.map((p) => `${p.rule} ${p.message}`).join(' ｜ ')}`,
        `✅ passed: ${passes.map((p) => `${p.rule} ${p.message}`).join(' | ')}`,
      ),
    )
  }
  out.push('')
  if ((failOnArg ?? cfg.failOn) !== 'error') {
    out.push(
      t(
        `口径：--fail-on ${failOnArg ?? cfg.failOn}（只有达到这一级才返回 1）`,
        `threshold: --fail-on ${failOnArg ?? cfg.failOn} (exits 1 only at this level or above)`,
      ),
    )
  }
  out.push(
    (counts.error > 0
      ? t('结论：有 error 级问题，先清零再评审。', 'verdict: there are error-level findings; clear them before review.')
      : counts.warn > 0
        ? t(
            '结论：无 error，warn 需逐条判断（修，或在文档中写明为什么不修）。',
            'verdict: no errors; judge each warn individually (fix it, or state in the document why you will not).',
          )
        : t(
            '结论：自动检查全部通过；仍需人工过一遍语义清单。',
            'verdict: all automated checks pass; the semantic checklist still needs a human pass.',
          )) +
      // 跳过的东西必须进结论行：一条 info 写在几十行上面，人只看最后一行。
      // 「绿了」与「查过」是两件事，摘要行不说，读者就会当成后者。
      (chapterMode && scRulesActive
        ? t(
            `（本次未查：SC-01…08 必备章节——按「章节草稿」处理，二级标题 ${h2Count} 个 ≤ audit.draftMaxSections = ${cfg.auditDraftMaxSections}；要按完整规格查，加够章节或设 audit.sectionProfile = "full"）`,
            ` (not checked this round: SC-01…08 required sections — treated as a chapter draft, ${h2Count} level-2 headings ≤ audit.draftMaxSections = ${cfg.auditDraftMaxSections}; to check it as a full spec, add the sections or set audit.sectionProfile = "full")`,
          )
        : ''),
  )
  process.stdout.write(`${out.join('\n')}\n`)
}

process.exit(exitCodeFor(counts, failOnArg ?? cfg.failOn))