#!/usr/bin/env node
/**
 * truth-table-check.mjs —— 正本表复算（零依赖，纯 Node ESM）
 *
 * 它管的是「同一个属性只该有一个值，而且这个值要能被算出来」：
 *   audit.mjs            查每一处自身是否自洽（章节、归属、分项之和）
 *   consistency-scan     查同一件事在多处是否还一致（索引、表结构、编号上限）
 *   本脚本               查「正本表里登记的值，按声明的规则复算还成立吗」
 *
 * 为什么需要它：一个数在不同语义下可以合法地不同——存储器的「配置容量」是硬件能力
 * （受 2 的幂约束）、「物理划分」是实现粒度、「链接用量」是软件选择。把规则按**现状**
 * 写成「链接 ≤ 配置」，就会有那种事：链接写 384 KB、配置写 512 KB，检查报「错误 0 处」，
 * 错误被固化成标准。所以本脚本只认「应该是什么」的四条规则，**有意不提供 ≤**。
 *
 * 用法:
 *   node truth-table-check.mjs [<目录|文件...>] [--config <_spec-config.json>] [--json] [--lang zh|en] [--verbose]
 * 表从 `_spec-config.json` 的 `truthTables` 读（空＝本项目不查）：
 *   [{ "doc": "平台规格.md", "section": "容量正本表",
 *      "entityCol": "对象", "attrCol": "字段", "valueCol": "值",
 *      "attrs": { "配置容量": { "rule": "pow2" },
 *                 "物理划分": { "rule": "sum", "total": "配置容量" },
 *                 "资源":     { "rule": "ceil", "from": "物理划分", "unitBytes": 4608 },
 *                 "链接用量": { "rule": "eq", "to": "配置容量", "allowMargin": true } } }]
 *
 * 规则:
 *   pow2  —— 值是 2 的幂且在 [min, max]（默认 4 KB–16 MB）：配置容量这类受硬件约束的数
 *   sum   —— 值里的分项之和必须等于它写的合计（`a + b + c = T` 或 `N × V = T`）；
 *             声明了 total 时还要与同一实体那条属性的值相等
 *   ceil  —— 值写成「a + b = N 块」时，逐项必须等于 ⌈对应分项 ÷ unitBytes⌉，合计等于 Σ
 *   eq    —— 与同一实体另一条属性相等；allowMargin 时允许小一点，但该行必须写明余量
 *   sumOf —— 跨行的加和：本行值必须等于 rule.of 里那些实体**同一属性**之和
 *             （面积预算的「合计 = 七项之和」就是它；区间值按低端之和比低端、高端之和比高端）
 *   mul   —— 代价跟随：本行值 = rule.of 那个实体「rule.attr」（默认本属性）× rule.factor 区间
 *             （Die 成本 = 面积 × 单价区间）
 *   任一规则都可加 entity 限定，只对指定实体生效（面积表里模块行没有规则、只有合计行有）
 *
 * 规则号: TT-01 复算不成立 ｜ TT-02 正本表之外重抄了同一属性 ｜ TT-03 表结构/缺行/重复/无法复算
 *        TT-04 配置错误（doc/attrs/rule 写错）
 * 退出码: 0 无 error（--fail-on warn 时连 warn 也没有）/ 1 到线 / 2 参数或配置错误
 */
import fs from 'node:fs';
import path from 'node:path';
import { describeConfig, exitCodeFor, loadSpecConfig, setConfigLang, takeOption } from '../../../lib/spec-config.mjs';
import { makeT, resolveLang, takeLang } from '../../../lib/i18n.mjs';
import { splitCells, splitCellsRaw } from '../../../lib/table.mjs';

const USAGE = [
  'truth-table-check.mjs —— ' + '正本表复算',
  '',
  '用法:',
  '  node truth-table-check.mjs [<目录|文件...>] [--config <_spec-config.json>]',
  '                            [--lang zh|en] [--fail-on error|warn] [--json] [--verbose]',
  '',
  '不给路径时在当前目录找 _spec-config.json。表从它的 truthTables 读（空＝本项目不查）。',
  '规则: pow2 / sum / ceil / eq / sumOf / mul（有意不提供 ≤，见脚本头注释）。',
  '规则号: TT-01 复算不成立 | TT-02 正本表之外重抄 | TT-03 表结构/缺行/无法复算 | TT-04 配置错误',
  '退出码: 0 无 error | 1 到 --fail-on 的线 | 2 参数或配置错误',
  '',
  'Usage:',
  '  node truth-table-check.mjs [<dir|file...>] [--config <_spec-config.json>]',
  '                            [--lang zh|en] [--fail-on error|warn] [--json] [--verbose]',
  '',
  'Without paths it looks for _spec-config.json in the current directory. Tables come from its',
  'truthTables (empty = nothing to check for this project).',
  'Exit codes: 0 nothing failed | 1 reached the --fail-on level | 2 bad arguments or config',
].join('\n') + '\n';

let argv;
if (process.argv.slice(2).some((a) => a === '--help' || a === '-h')) {
  process.stdout.write(USAGE);
  process.exit(0);
}
let configArg;
let failOnArg;
let langArg;
try {
  let taken = takeOption(process.argv.slice(2), '--config');
  argv = taken.rest;
  configArg = taken.value;
  taken = takeOption(argv, '--fail-on');
  failOnArg = taken.value;
  argv = taken.rest;
  const lang = takeLang(argv);
  langArg = lang.lang;
  argv = lang.rest;
} catch (err) {
  console.error(err.message);
  process.exit(2);
}
const verbose = argv.includes('--verbose');
const JSONOUT = argv.includes('--json');
const INPUTS = argv.filter((a) => !a.startsWith('--'));
let t = makeT(resolveLang({ explicit: langArg }));
setConfigLang(t.lang);

let loaded;
try {
  loaded = loadSpecConfig({ explicitPath: configArg, roots: INPUTS.length ? INPUTS : [process.cwd()] });
} catch (err) {
  console.error(err.message);
  process.exit(2);
}
const TABLES = Array.isArray(loaded.config.truthTables?.tables) ? loaded.config.truthTables.tables : [];
const baseDir = loaded.baseDir ?? process.cwd();

const issues = [];
const add = (level, rule, file, line, msg) => issues.push({ level, rule, file, line, msg });

const RULES = new Set(['pow2', 'sum', 'ceil', 'eq', 'sumOf', 'mul']);
const SIZES = { B: 1, KB: 1024, kB: 1024, MB: 1024 ** 2, GB: 1024 ** 3 };
const SIZE_RE = /(\d+(?:\.\d+)?)\s*(GB|MB|KB|kB|B)(?![A-Za-z])/g;
const KB = 1024;
const MB = 1024 * 1024;

const sizesIn = (text) => [...String(text).matchAll(SIZE_RE)].map((m) => Math.round(parseFloat(m[1]) * SIZES[m[2]]));
const unitOf = (text) => (sizesIn(text).length ? 'size' : 'num');
/** 只认「独立数字」：`BRAM36`、`0x1FFF`、`TC-01` 里的数字不算数。 */
const NUMS_RE = /(?<![A-Za-z0-9_])\d+(?:\.\d+)?(?![A-Za-z0-9_])/g;
const numsIn = (text) => [...String(text).matchAll(NUMS_RE)].map((m) => Number(m[0]));

/**
 * 解析「分项」：支持 `N × V 单位`（N 重复 V）、`a + b + c = T`（只看等号左边）。
 * 返回 { parts:[…], total:number|null, unit } 或 null。
 */
function parseParts(text) {
  const raw = String(text).replace(/[＝]/g, '=');
  const unit = unitOf(raw);
  const mul = raw.match(/(\d+)\s*[×xX*]\s*(\d+(?:\.\d+)?)\s*(GB|MB|KB|kB|B)?/);
  if (mul) {
    const n = Number(mul[1]);
    const each = unit === 'size' ? Math.round(parseFloat(mul[2]) * SIZES[mul[3] ?? 'KB']) : Number(mul[2]);
    if (n > 0 && n <= 64) return { parts: Array.from({ length: n }, () => each), total: null, unit };
  }
  const seg = raw.split('=');
  const left = seg[0];
  const right = seg.length > 1 ? seg.slice(1).join('=') : '';
  let parts = unit === 'size' ? sizesIn(left) : numsIn(left);
  // 「3 组：代码 112 KB + …」里的「3 组」是计数不是分项
  if (unit === 'num' && parts.length > 1 && /组|段|块|个/.test(left)) {
    const head = left.match(/(\d+)\s*(?:组|段|块|个)/);
    if (head && parts[0] === Number(head[1])) parts = parts.slice(1);
  }
  if (!parts.length) return null;
  const totalNums = unit === 'size' ? sizesIn(right) : numsIn(right);
  const total = totalNums.length ? totalNums[totalNums.length - 1] : null;
  return { parts, total, unit };
}

const cells = (line) => splitCells(line);
const isSep = (l) => /^\s*\|[\s:|-]+\|?\s*$/.test(l) && l.includes('-');
/** 去掉 markdown 修饰与状态标记，方便取值。 */
const plain = (s) => String(s).replace(/`/g, '').replace(/\*\*/g, '').replace(/^\s*[✅⚠️❌📐🔵🚫]/u, '').trim();

function colIndex(header, words, fallback) {
  for (let i = 0; i < header.length; i += 1) if (words.some((w) => header[i].includes(w))) return i;
  return fallback;
}

/** section 标题起的区域（到下一个同级或更高级标题为止）；没给 section 就整篇。 */
function regionOf(lines, section) {
  if (!section) return { from: 0, to: lines.length };
  const idx = lines.findIndex((l) => l.includes(section));
  if (idx < 0) return null;
  const lvl = (lines[idx].match(/^#+/) ?? ['#'])[0].length;
  let to = lines.length;
  for (let i = idx + 1; i < lines.length; i += 1) {
    const m = lines[i].match(/^(#+)\s/);
    if (m && m[1].length <= lvl) {
      to = i;
      break;
    }
  }
  return { from: idx, to };
}

/** 区域内的第一张表。 */
function firstTable(lines, region) {
  let i = region.from;
  while (i < region.to - 1 && !(lines[i].trim().startsWith('|') && isSep(lines[i + 1]))) i += 1;
  if (i >= region.to - 1) return null;
  const header = cells(lines[i]);
  const rows = [];
  let j = i + 2;
  while (j < region.to && lines[j].trim().startsWith('|')) {
    rows.push({ cells: cells(lines[j]), line: j + 1 });
    j += 1;
  }
  return { header, rows, start: i, end: j };
}

/** 值里的「主数」：一个尺寸取它；多个尺寸且互不相同取**和**（`112 KB + 16 KB` = 128 KB）；
 *  多个尺寸但都相等取它们本身（`512 KB（524288 B）` 是同一个数写了两遍，不是两段相加）。 */
function valueOf(text) {
  const list = sizesIn(text);
  if (list.length) {
    const uniq = [...new Set(list)];
    return uniq.length === 1 ? uniq[0] : list.reduce((a, b) => a + b, 0);
  }
  const n = numsIn(text);
  return n.length ? n[0] : null;
}

// 区间感知的取值：`8.0–10.9 mm²` → { lo: 8.0, hi: 10.9 }；单值 → lo === hi。
// 面积预算天然是区间，用 valueOf()（取第一个数字）会把「低端」当成整个值，
// 于是「合计 8.0–10.9」与「七项之和 7.96–10.88」永远对不上、也永远看不出对不上。
const NUM_SRC = String.raw`\d+(?:\.\d+)?`;
function boundsOf(text) {
  const s = plain(String(text ?? '')).replace(/,/g, '');
  const m = new RegExp(`(${NUM_SRC})\\s*(?:–|—|−|-|~|～|至|to)\\s*(${NUM_SRC})`).exec(s);
  if (m) return { lo: Number(m[1]), hi: Number(m[2]) };
  const n = new RegExp(NUM_SRC).exec(s);
  return n ? { lo: Number(n[0]), hi: Number(n[0]) } : null;
}
const r2 = (v) => Math.round(v * 1000) / 1000;

let checked = 0;
const skippedTables = [];
for (const spec of TABLES) {
  const docName = typeof spec?.doc === 'string' ? spec.doc : '';
  const attrs = spec?.attrs && typeof spec.attrs === 'object' ? spec.attrs : null;
  if (!docName || !attrs || !Object.keys(attrs).length) {
    add('❌', 'TT-04', docName || '(truthTables)', 0, t(
      '配置错误：truthTables 的每一项都要有 doc 与 attrs（规则只有 pow2 / sum / ceil / eq / sumOf / mul）',
      'config error: every truthTables entry needs doc and attrs (rules: pow2 / sum / ceil / eq / sumOf / mul)',
    ));
    continue;
  }
  const unknownRule = Object.entries(attrs).find(([, a]) => a?.rule && !RULES.has(String(a.rule)));
  if (unknownRule) {
    add('❌', 'TT-04', docName, 0, t(
      `配置错误：${unknownRule[0]} 的 rule「${unknownRule[1].rule}」不认识（只有 pow2 / sum / ceil / eq / sumOf / mul——有意不提供 ≤，见脚本头）`,
      `config error: rule "${unknownRule[1].rule}" for ${unknownRule[0]} is unknown (only pow2 / sum / ceil / eq / sumOf / mul — ≤ is deliberately absent, see the header)`,
    ));
    continue;
  }
  const docPath = path.isAbsolute(docName) ? docName : path.join(baseDir, docName);
  if (!fs.existsSync(docPath)) {
    add('⚠️', 'TT-04', docName, 0, t(
      `正本文档 ${docName} 不存在（在 ${baseDir}），本表跳过`,
      `source-of-truth doc ${docName} does not exist (under ${baseDir}); table skipped`,
    ));
    skippedTables.push(docName);
    continue;
  }
  const lines = fs.readFileSync(docPath, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const region = regionOf(lines, spec.section);
  if (!region) {
    add('❌', 'TT-03', docPath, 0, t(
      `找不到正本表「${spec.section}」——登记了表却查不到，等于没登记`,
      `source-of-truth table "${spec.section}" not found — registered but absent`,
    ));
    continue;
  }
  const table = firstTable(lines, region);
  if (!table) {
    add('❌', 'TT-03', docPath, region.from + 1, t(
      '正本表区域里没有表格（标题下面紧跟的不是表格）',
      'no table inside the source-of-truth region (the heading is not followed by a table)',
    ));
    continue;
  }
  const ci = {
    entity: colIndex(table.header, [spec.entityCol ?? '实体', 'entity'], 0),
    attr: colIndex(table.header, [spec.attrCol ?? '属性', 'attribute'], 1),
    value: colIndex(table.header, [spec.valueCol ?? '值', 'value'], 2),
  };
  checked += 1;
  const seen = new Map(); // entity → attr → { value, line }
  for (const row of table.rows) {
    const entity = plain(row.cells[ci.entity] ?? '');
    const attr = plain(row.cells[ci.attr] ?? '');
    const value = row.cells[ci.value] ?? '';
    if (!entity || !attr) continue;
    if (!seen.has(entity)) seen.set(entity, new Map());
    const bucket = seen.get(entity);
    if (bucket.has(attr)) {
      add('❌', 'TT-03', docPath, row.line, t(
        `${entity} 的「${attr}」在正本表里出现两次——同一属性只能有一行`,
        `${entity}: "${attr}" appears twice in the table — one row per attribute`,
      ));
      continue;
    }
    bucket.set(attr, { value, line: row.line });
  }
  const firstRowLine = table.rows[0]?.line ?? region.from + 1;
  for (const [entity, bucket] of seen) {
    for (const [attr, rule] of Object.entries(attrs)) {
      const r = String(rule?.rule ?? '');
      // entity 限定：面积表里「面积」有八行（七个模块 + 合计），只有合计行需要 sumOf；
      // 其余实体直接跳过这个属性，否则它们会因为没写「Die 成本」被报 TT-03
      if (rule.entity) {
        const only = (Array.isArray(rule.entity) ? rule.entity : [rule.entity]).map(plain);
        if (!only.includes(entity)) continue;
      }
      const hit = bucket.get(attr);
      if (!hit) {
        add('❌', 'TT-03', docPath, firstRowLine, t(
          `${entity} 缺属性「${attr}」——属性只活在正文里，迟早和别处打架`,
          `${entity}: attribute "${attr}" is missing — an attribute living only in prose will contradict something later`,
        ));
        continue;
      }
      const val = plain(hit.value);
      if (r === 'pow2') {
        const bytes = valueOf(val);
        const min = rule.min ? valueOf(String(rule.min)) : 4 * KB;
        const max = rule.max ? valueOf(String(rule.max)) : 16 * MB;
        const ok = bytes != null && bytes >= min && bytes <= max && (bytes & (bytes - 1)) === 0;
        if (!ok) {
          add('❌', 'TT-01', docPath, hit.line, t(
            `${entity} 的「${attr}」= ${val} 必须是 2 的幂且在 ${rule.min ?? '4 KB'}–${rule.max ?? '16 MB'}（这类值受硬件约束，不是软件可挑的）`,
            `${entity}: "${attr}" = ${val} must be a power of two within ${rule.min ?? '4 KB'}–${rule.max ?? '16 MB'} (hardware-constrained, not a software choice)`,
          ));
        }
      } else if (r === 'sumOf') {
        const of = (rule.of || []).map(plain);
        const target = boundsOf(val);
        let lo = 0;
        let hi = 0;
        const missing = [];
        for (const e of of) {
          const cell = seen.get(e)?.get(attr);
          const b = cell ? boundsOf(cell.value) : null;
          if (!b) {
            missing.push(e);
            continue;
          }
          lo += b.lo;
          hi += b.hi;
        }
        const tol = Number(rule.tol ?? 0.06);
        if (!of.length || !target) {
          add('❌', 'TT-01', docPath, hit.line, t(
            `${entity} 的「${attr}」= ${val} 无法按 sumOf 复算（缺 of 或本行不是数字）`,
            `${entity}: "${attr}" = ${val} cannot be recomputed by sumOf (no of, or the row is not numeric)`,
          ));
        } else if (missing.length) {
          add('❌', 'TT-01', docPath, hit.line, t(
            `${entity} 的「${attr}」按 sumOf 复算时找不到 ${missing.join('、')} 的「${attr}」`,
            `${entity}: sumOf cannot find "${attr}" for ${missing.join(', ')}`,
          ));
        } else if (Math.abs(lo - target.lo) > tol || Math.abs(hi - target.hi) > tol) {
          add('❌', 'TT-01', docPath, hit.line, t(
            `${entity} 的「${attr}」= ${val}，但 ${of.length} 项之和是 ${r2(lo)}–${r2(hi)}（容差 ${tol}）`,
            `${entity}: "${attr}" = ${val}, but the ${of.length} parts add up to ${r2(lo)}–${r2(hi)} (tolerance ${tol})`,
          ));
        }
      } else if (r === 'mul') {
        const src = seen.get(plain(String(rule.of ?? '')))?.get(String(rule.attr || attr));
        const sb = src ? boundsOf(src.value) : null;
        const f = Array.isArray(rule.factor) ? rule.factor.map(Number) : null;
        const target = boundsOf(val);
        const tol = Number(rule.tol ?? 0.03);
        if (!sb || !f || f.length !== 2 || !target) {
          add('❌', 'TT-01', docPath, hit.line, t(
            `${entity} 的「${attr}」= ${val} 无法按 mul 复算（缺 of/attr/factor，或来源行不是数字）`,
            `${entity}: "${attr}" = ${val} cannot be recomputed by mul (missing of/attr/factor, or source row is not numeric)`,
          ));
        } else {
          const lo = sb.lo * f[0];
          const hi = sb.hi * f[1];
          if (Math.abs(lo - target.lo) > tol || Math.abs(hi - target.hi) > tol) {
            add('❌', 'TT-01', docPath, hit.line, t(
              `${entity} 的「${attr}」= ${val}，但 ${rule.of} 的「${rule.attr || attr}」× ${f[0]}–${f[1]} = ${r2(lo)}–${r2(hi)}（容差 ${tol}）`,
              `${entity}: "${attr}" = ${val}, but ${rule.of}'s "${rule.attr || attr}" × ${f[0]}–${f[1]} = ${r2(lo)}–${r2(hi)} (tolerance ${tol})`,
            ));
          }
        }
      } else if (r === 'sum') {
        const eq = parseParts(val);
        if (!eq || eq.parts.length < 2) {
          add('❌', 'TT-01', docPath, hit.line, t(
            `${entity} 的「${attr}」= ${val} 写不成「a + b + … = 合计」，规则 sum 无法复算`,
            `${entity}: "${attr}" = ${val} is not of the form "a + b + … = total", so rule sum cannot recompute it`,
          ));
        } else {
          const sum = eq.parts.reduce((a, b) => a + b, 0);
          const total = eq.total ?? sum;
          if (sum !== total) {
            add('❌', 'TT-01', docPath, hit.line, t(
              `${entity} 的「${attr}」分项之和 ${sum} ≠ 合计 ${total}`,
              `${entity}: "${attr}" parts add up to ${sum}, not ${total}`,
            ));
          } else if (rule.total) {
            const other = bucket.get(String(rule.total));
            const a = other ? valueOf(plain(other.value)) : null;
            if (a != null && a !== total) {
              add('❌', 'TT-01', docPath, hit.line, t(
                `${entity} 的「${attr}」合计 ${total} 与「${rule.total}」${a} 不相等（划分之和必须等于配置）`,
                `${entity}: "${attr}" totals ${total} but "${rule.total}" is ${a} (a partition must add up to the configured size)`,
              ));
            }
          }
        }
      } else if (r === 'ceil') {
        const from = bucket.get(String(rule.from ?? ''));
        const unit = Number(rule.unitBytes ?? spec.unitBytes ?? 0);
        const eq = parseParts(val);
        if (!from || !unit || !eq) {
          add('⚠️', 'TT-03', docPath, hit.line, t(
            `${entity} 的「${attr}」按 ceil 复算需要 from / unitBytes / 「a + b = N」的写法，缺一即无法算`,
            `${entity}: rule ceil on "${attr}" needs from / unitBytes and an "a + b = N" value`,
          ));
          continue;
        }
        const src = parseParts(plain(from.value));
        const partsIn = src?.parts ?? [];
        if (!partsIn.length) {
          add('⚠️', 'TT-03', docPath, hit.line, t(
            `${entity} 的「${rule.from}」解析不出分项，ceil 无法复算`,
            `${entity}: "${rule.from}" yields no parts, so ceil cannot recompute`,
          ));
          continue;
        }
        if (eq.parts.length !== partsIn.length) {
          add('❌', 'TT-01', docPath, hit.line, t(
            `${entity} 的「${attr}」有 ${eq.parts.length} 个分项，而「${rule.from}」有 ${partsIn.length} 段——逐一对应不上`,
            `${entity}: "${attr}" lists ${eq.parts.length} parts but "${rule.from}" has ${partsIn.length} segments`,
          ));
          continue;
        }
        const want = partsIn.map((b) => Math.ceil(b / unit));
        const diff = want.findIndex((w, i) => w !== eq.parts[i]);
        if (diff >= 0) {
          add('❌', 'TT-01', docPath, hit.line, t(
            `${entity} 的「${attr}」第 ${diff + 1} 项应为 ⌈${partsIn[diff]} ÷ ${unit}⌉ = ${want[diff]}，写的是 ${eq.parts[diff]}`,
            `${entity}: "${attr}" part ${diff + 1} should be ⌈${partsIn[diff]} ÷ ${unit}⌉ = ${want[diff]}, but reads ${eq.parts[diff]}`,
          ));
        }
        const tot = want.reduce((a, b) => a + b, 0);
        const got = eq.total ?? eq.parts.reduce((a, b) => a + b, 0);
        if (tot !== got) {
          add('❌', 'TT-01', docPath, hit.line, t(
            `${entity} 的「${attr}」合计应为 ${tot}，写的是 ${got}`,
            `${entity}: "${attr}" total should be ${tot}, but reads ${got}`,
          ));
        }
      } else if (r === 'eq') {
        const other = bucket.get(String(rule.to ?? ''));
        if (!other) {
          add('⚠️', 'TT-03', docPath, hit.line, t(
            `${entity} 的「${attr}」按 eq 复算需要同级属性「${rule.to ?? '(未写 to)'}」`,
            `${entity}: rule eq on "${attr}" needs a sibling attribute "${rule.to ?? '(no to)'}"`,
          ));
          continue;
        }
        const a = valueOf(plain(other.value));
        const b = valueOf(val);
        if (a != null && b != null && a !== b) {
          // 允许小一点，但必须在同一行写出余量是多少（「不再单留栈余量」这类否定句不算）
          const marginOk = rule.allowMargin === true && b < a && /(?:留[下出]?|余量[:：]?)\s*\*{0,2}[\d.]+\s*\*{0,2}(?:KB|kB|MB|B)/.test(hit.value);
          if (!marginOk) {
            add('❌', 'TT-01', docPath, hit.line, t(
              `${entity} 的「${attr}」= ${val} 与「${rule.to}」= ${plain(other.value)} 必须相等；要留余量就把余量多少与理由写在同一行`,
              `${entity}: "${attr}" = ${val} must equal "${rule.to}" = ${plain(other.value)}; a reserved margin needs its size and reason on the same line`,
            ));
          }
        }
      }
    }
  }
  // TT-02：正本表之外**又列了一张表**，把「实体 + 属性」重抄了一遍。
  // 只认表格行：正文叙述里提到属性名与数值是在解释（例如复算规则的演算举例），
  // 那不是第二份正本；真正的副本是「另一张表里又列了同一行」。
  for (let i = 0; i < lines.length; i += 1) {
    if (i >= table.start && i < table.end) continue;
    const line = lines[i];
    if (!line.trim().startsWith('|')) continue;
    // 只认「实体在第一格」的数据行：变更史里那些 `| R218 | … 面积 6.29–8.51 → 6.64–8.96 |`
    // 每一行都会同时出现实体名与属性名，按整行包含判断会把历史记录全报成副本。
    const cells = splitCells(line).map((c) => plain(c));
    if (!cells.length || !cells[0]) continue;
    const head = cells[0];
    for (const entity of seen.keys()) {
      if (!head.startsWith(entity)) continue;
      for (const attr of Object.keys(attrs)) {
        if (!cells.slice(1).some((c) => c.includes(attr))) continue;
        add('⚠️', 'TT-02', docPath, i + 1, t(
          `${entity} 的「${attr}」在另一张表里又列了一遍——正本只一处，其余章节只引用`,
          `${entity}: "${attr}" is listed again in another table — one source of truth, prose cites it`,
        ));
      }
    }
  }
}

// ---------- 输出 ----------
const errors = issues.filter((x) => x.level === '❌');
const warns = issues.filter((x) => x.level === '⚠️');
if (JSONOUT) {
  console.log(JSON.stringify({ config: loaded.sourcePath ?? '(defaults)', tables: TABLES.length, checked, skippedTables, errors: errors.length, warns: warns.length, issues }, null, 2));
} else if (!TABLES.length) {
  console.log(t(
    '跳过：TT-01 / TT-02 / TT-03（_spec-config.json 里没有 truthTables：不知道哪张表是正本、哪几个属性要复算）',
    'skipped: TT-01 / TT-02 / TT-03 (no truthTables in _spec-config.json: no way to tell which table is authoritative or which attributes to recompute)',
  ));
  console.log(describeConfig(loaded, t));
} else {
  for (const x of issues) {
    const tag = x.level === '❌' ? '❌' : '⚠️ ';
    console.log(`${tag}[${x.rule}] ${path.basename(x.file)}${x.line > 0 ? `:${x.line}` : ''}  ${x.msg}`);
  }
  if (verbose) console.log(t(`复算的表：${checked} / 声明 ${TABLES.length}`, `tables recomputed: ${checked} of ${TABLES.length} declared`));
  console.log('');
  console.log(t(`正本表复算 ｜ ❌ ${errors.length}  ⚠️ ${warns.length}`, `source-of-truth tables | ❌ ${errors.length}  ⚠️ ${warns.length}`));
  console.log(describeConfig(loaded, t));
  for (const s of skippedTables) console.log(t(`跳过：${s}（文档不存在）`, `skipped: ${s} (doc missing)`));
  if (!errors.length && !warns.length) {
    console.log(t('正本表一致性：通过（规则复算与副本检查都跑了）', 'source-of-truth tables: pass (recomputation and copy checks both ran)'));
  }
}
process.exit(exitCodeFor({ error: errors.length, warn: warns.length }, failOnArg ?? 'error'));
