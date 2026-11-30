#!/usr/bin/env node
/**
 * impact.mjs —— 影响面检索（零依赖，纯 Node ESM）
 *
 * 它解决的问题不是「文档写得对不对」，而是「改这一处，还有哪些地方会跟着错」：
 *   用户提出一个改动 → 需要知道这个说法/数值在几十份文档里被复制到了哪里。
 * 三个输出面：
 *   ① 关键词命中：按文件 → 章节路径列出每一行命中，带编号（R/D/FS-xx）与数值单位标注
 *   ② 同值数字副本：命中行里的数值，在其它文件里出现的每一处（这类副本最容易漏改）
 *   ③ 关联实体：数值若登记在事实表（docs.facts）的实体名下，标出是哪颗实体
 *
 * 用法:
 *   node impact.mjs <关键词…> [--dir <规格目录>] [--all] [--json] [--config <_spec-config.json>]
 *     --dir   检索根目录，默认当前目录
 *     --all   要求同一行同时出现全部关键词（默认任一命中即算）
 *     --json  机器可读输出
 *
 * 退出码: 0 正常（检索不是检查，永远退 0）/ 2 参数或配置错误
 */
import fs from 'node:fs';
import path from 'node:path';
import { compile, describeConfig, isSkippedDir, loadSpecConfig, setConfigLang, takeOption } from '../../../lib/spec-config.mjs';
import { makeT, resolveLang, takeLang } from '../../../lib/i18n.mjs';

let argv;
let configArg;
let langArg;
try {
  const noConfig = takeOption(process.argv.slice(2), '--config');
  const noLang = takeLang(noConfig.rest);
  argv = noLang.rest;
  configArg = noConfig.value;
  langArg = noLang.lang;
} catch (err) {
  console.error(err.message);
  process.exit(2);
}

// 配置还没读，先按 --lang / SPEC_LANG 定语言；读到配置后再按 locale.lang 覆盖一次。
let t = makeT(resolveLang({ explicit: langArg }));
setConfigLang(t.lang);

const JSONOUT = argv.includes('--json');
const AND = argv.includes('--all');
const dirArg = argv.find((a, i) => argv[i - 1] === '--dir');
const terms = argv.filter((a) => !a.startsWith('--') && a !== dirArg);
if (terms.length === 0) {
  console.error(t(
    '用法: node impact.mjs <关键词…> [--dir <规格目录>] [--all] [--json] [--config <_spec-config.json>] [--lang zh|en]',
    'usage: node impact.mjs <term…> [--dir <spec dir>] [--all] [--json] [--config <_spec-config.json>] [--lang zh|en]',
  ));
  process.exit(2);
}

const root = path.resolve(dirArg || '.');
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(t(`检索根目录不存在或不是目录：${root}`, `search root is missing or not a directory: ${root}`));
  process.exit(2);
}

let spec;
let cfg;
try {
  spec = loadSpecConfig({ explicitPath: configArg, roots: [root] });
  cfg = compile(spec.config);
} catch (err) {
  console.error(err.message);
  process.exit(2);
}

t = makeT(resolveLang({ explicit: langArg, config: spec.config }));
setConfigLang(t.lang);

const UNIT = 'mm²|mm2|mm|µm|nm|MHz|GHz|kHz|KB|MB|GB|mA|µA|\\bA\\b|mV|\\bV\\b|mW|\\bW\\b|%|pin|℃|°C|ms|µs|us|ns|rpm|bit|bits|byte|bytes|条|项|个|处|路|页|次';
const NUM_RE = new RegExp(`(?<![\\w.-])(\\d+(?:\\.\\d+)?)\\s*(${UNIT})`, 'g');
const ID_RE = /\b[A-Z][A-Z0-9]{1,6}-\d{1,4}(?:-\d{1,4})?\b|\bR\d{1,4}\b|\bD\d{1,4}\b/g;

const readLines = (f) => fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
const rel = (f) => path.relative(root, f).split(path.sep).join('/');

function walk(dir, out) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.isDirectory()) {
      if (!isSkippedDir(ent.name)) walk(path.join(dir, ent.name), out);
    } else if (ent.name.toLowerCase().endsWith('.md')) {
      out.push(path.join(dir, ent.name));
    }
  }
  return out;
}

function headings(L) {
  const stack = [];
  const at = new Array(L.length);
  L.forEach((text, i) => {
    const m = /^(#{1,6})\s+(.+?)\s*$/.exec(text);
    if (m) {
      stack[m[1].length - 1] = m[2];
      stack.length = m[1].length;
    }
    at[i] = stack.filter(Boolean).join(' › ');
  });
  return at;
}

/** 事实表里的数值 → 实体名，用于给同值数字标注归属 */
function loadEntityValues() {
  if (!cfg.docs.facts) return new Map();
  const factsPath = path.join(root, cfg.docs.facts);
  if (!fs.existsSync(factsPath)) return new Map();
  let data;
  try {
    data = JSON.parse(fs.readFileSync(factsPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return new Map();
  }
  const map = new Map();
  const put = (value, name) => {
    const key = String(value);
    if (!/^\d/.test(key)) return;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(name);
  };
  for (const [name, ent] of Object.entries(data.entities || {})) {
    for (const field of ['sizes', 'bases', 'scales', 'capacities']) {
      const v = ent[field];
      if (v && typeof v === 'object') for (const val of Object.values(v)) put(val, name);
    }
  }
  for (const item of Array.isArray(data.addressMap) ? data.addressMap : []) {
    if (item && item.value !== undefined) put(item.value, item.entity || item.name || t('地址映射', 'address map'));
  }
  return map;
}

const files = walk(root, []).sort();
const needle = terms.map((t) => t.toLowerCase());
const hits = [];
const entityOf = loadEntityValues();
const skippedHistory = [];

for (const f of files) {
  const L = readLines(f);
  const at = headings(L);
  const isHistory = cfg.historyDocRe.some((re) => re.test(path.basename(f)));
  L.forEach((text, i) => {
    const low = text.toLowerCase();
    const ok = AND ? needle.every((t) => low.includes(t)) : needle.some((t) => low.includes(t));
    if (!ok) return;
    const ids = [...new Set(text.match(ID_RE) || [])];
    const nums = [...new Set([...text.matchAll(NUM_RE)].map((m) => `${m[1]}${m[2]}`))];
    hits.push({
      file: rel(f),
      abs: f,
      line: i + 1,
      section: at[i],
      text: text.trim(),
      table: text.trimStart().startsWith('|'),
      ids,
      nums,
      history: isHistory,
    });
  });
  if (isHistory) skippedHistory.push(rel(f));
}

// ---------- 同值数字副本：命中行里的数值，在别处还有没有 ----------
const dupes = [];
if (hits.length) {
  const wanted = new Set();
  for (const h of hits) for (const n of h.nums) wanted.add(n);
  const hitKeys = new Set(hits.map((h) => `${h.file}:${h.line}`));
  for (const f of files) {
    const L = readLines(f);
    L.forEach((text, i) => {
      if (hitKeys.has(`${rel(f)}:${i + 1}`)) return;
      for (const m of text.matchAll(NUM_RE)) {
        const value = `${m[1]}${m[2]}`;
        if (!wanted.has(value)) continue;
        dupes.push({ value, file: rel(f), line: i + 1, text: text.trim() });
      }
    });
  }
}

const byFile = new Map();
for (const h of hits) {
  if (!byFile.has(h.file)) byFile.set(h.file, []);
  byFile.get(h.file).push(h);
}

const trim = (s, n = 110) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

if (JSONOUT) {
  process.stdout.write(`${JSON.stringify({
    terms,
    mode: AND ? 'all' : 'any',
    root,
    config: spec.sourcePath ?? '(defaults)',
    scanned: files.length,
    hits: hits.length,
    files: [...byFile.entries()].map(([file, list]) => ({ file, hits: list.map(({ abs, ...rest }) => rest) })),
    duplicates: dupes,
    historyDocs: skippedHistory,
  }, null, 2)}\n`);
} else {
  const out = [];
  out.push(t(`影响面检索：${terms.join(AND ? ' + ' : ' / ')}`, `impact search: ${terms.join(AND ? ' + ' : ' / ')}`));
  out.push(describeConfig(spec, t));
  out.push(t(
    `扫描 ${files.length} 个 md ｜ 命中 ${hits.length} 处 / ${byFile.size} 个文件${AND ? ' ｜ 模式：必须同时出现' : ''}`,
    `scanned ${files.length} md ｜ ${hits.length} hits in ${byFile.size} files${AND ? ' ｜ mode: all terms on one line' : ''}`,
  ));
  for (const [file, list] of byFile) {
    out.push('');
    const history = list[0].history ? t('，历史文档', ', history document') : '';
    out.push(t(`${file}（${list.length} 处${history}）`, `${file} (${list.length} hits${history})`));
    let lastSection = null;
    for (const h of list) {
      if (h.section && h.section !== lastSection) {
        out.push(`  ${h.section}`);
        lastSection = h.section;
      }
      const tags = [...h.ids, ...h.nums].filter(Boolean);
      out.push(`    L${h.line} ${trim(h.text)}${tags.length ? `    ← ${tags.join(', ')}` : ''}`);
    }
  }
  if (dupes.length) {
    out.push('');
    out.push(t('── 同值数字的其它副本（改一处就要一起看）──', '── other copies of the same value (change one, check them all) ──'));
    const groups = new Map();
    for (const d of dupes) {
      if (!groups.has(d.value)) groups.set(d.value, []);
      groups.get(d.value).push(d);
    }
    const ranked = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
    for (const [value, list] of ranked.slice(0, 12)) {
      const owner = entityOf.get(value.replace(/[^\d.]/g, ''));
      out.push(t(
        `  ${value}（${list.length} 处${owner ? ` · ${[...owner].join('/')}` : ''}）`,
        `  ${value} (${list.length} hits${owner ? ` · ${[...owner].join('/')}` : ''})`,
      ));
      for (const d of list.slice(0, 6)) out.push(`    ${d.file}:${d.line}  ${trim(d.text, 80)}`);
      if (list.length > 6) out.push(t(`    …共 ${list.length} 处`, `    …${list.length} hits in total`));
    }
    if (ranked.length > 12) {
      out.push(t(
        `  …其余 ${ranked.length - 12} 个数值略（用 --json 取全量）`,
        `  …${ranked.length - 12} more values omitted (use --json for the full list)`,
      ));
    }
  }
  if (!hits.length) {
    out.push(t('（没有命中：换一个更短的词，或去掉 --all）', '(no hits: try a shorter term, or drop --all)'));
  }
  if (skippedHistory.length && cfg.historyDocRe.length) {
    out.push('');
    out.push(t(
      `已按历史文档口径标注：${[...new Set(skippedHistory)].join('、')}`,
      `marked as history documents: ${[...new Set(skippedHistory)].join(', ')}`,
    ));
  }
  process.stdout.write(`${out.join('\n')}\n`);
}
