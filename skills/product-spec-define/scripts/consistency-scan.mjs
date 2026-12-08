#!/usr/bin/env node
/**
 * consistency-scan.mjs —— 跨节/跨文档一致性扫描（零依赖，纯 Node ESM）
 *
 * 它与 audit.mjs 的分工：
 *   audit.mjs          核「每一处自身是否自洽」（章节齐全、归属值合法、分项之和等于合计）
 *   consistency-scan   核「同一件事在多处是否还一致」（索引范围、表结构、汇总合计、编号上限）
 * 后者要抓的典型错误是：数字改了 4 轮，引用它的段落各自停在不同轮次。
 *
 * 用法:
 *   node consistency-scan.mjs <文件|目录...> [--json] [--config <_spec-config.json>] [--lang zh|en]
 *   （--lang 也可用 SPEC_LANG=en 或 _spec-config.json 的 locale.lang 代替）
 *
 * 传目录时递归展开成 .md（跳过 _bak / _snapshot / node_modules / 点开头目录）。
 * **跨文件规则要整目录跑**：CN-01 的「共 N 条」要拿编号实数对账，编号散在别的文档里时
 * 单文件模式会把实数数小甚至数成 0；GL-01 只查扫描集内的正文。输出会写明这两条各自
 * 实际核了多少、从哪些文档取的数。
 *
 * 退出码: 0 无 error（--fail-on warn 时连 warn 也没有）/ 1 到线 / 2 参数错误
 * --fail-on error|warn|never：只有达到这一级才返回 1；默认取 _spec-config.json 的 audit.failOn（error）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { compile, describeConfig, docTypeOf, exitCodeFor, isSkippedDir, loadSpecConfig, setConfigLang, takeOption } from '../../../lib/spec-config.mjs';
import { makeT, resolveLang, takeLang } from '../../../lib/i18n.mjs';
import { splitCells } from '../../../lib/table.mjs';

let argv;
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
/** 面向人的文案：t('中文', 'English')；未给英文时回落中文 */
let t = makeT(resolveLang({ explicit: langArg }));
setConfigLang(t.lang);
/**
 * 参数里的文件与目录 → 文件列表。
 * 目录递归展开成 .md（跳过备份/隐藏目录，按名字排序，保证同一目录两次跑输出一致）。
 * 之前只收文件列表，传目录会直接 EISDIR——而「跨文件规则要整目录跑」这条要求，
 * 恰恰让「传目录」成了最常用的用法。
 */
function expandInputs(inputs) {
  const out = [];
  const seen = new Set();
  const push = (p) => {
    const abs = path.resolve(p);
    if (seen.has(abs)) return;
    seen.add(abs);
    out.push(p);
  };
  const walk = (d, depth) => {
    if (depth > 6) return;
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (!isSkippedDir(e.name)) walk(p, depth + 1);
        continue;
      }
      if (/\.md$/i.test(e.name)) push(p);
    }
  };
  for (const input of inputs) {
    let st;
    try {
      st = fs.statSync(path.resolve(input));
    } catch {
      console.error(t(`路径不存在：${input}`, `path does not exist: ${input}`));
      process.exit(2);
    }
    if (st.isDirectory()) walk(path.resolve(input), 0);
    else push(input);
  }
  return out;
}

const rawInputs = argv.filter((a) => !a.startsWith('--'));

const files = expandInputs(rawInputs);
const JSONOUT = argv.includes('--json');
if (files.length === 0) {
  console.error(
    t(
      '用法: node consistency-scan.mjs <文件|目录...> [--json] [--config <_spec-config.json>] [--lang zh|en]',
      'usage: node consistency-scan.mjs <files|dirs...> [--json] [--config <_spec-config.json>] [--lang zh|en]',
    ),
  );
  if (rawInputs.length > 0)
    console.error(
      t(
        '（传进来的目录里没有 .md 文件，或全在 _bak / node_modules 这类被跳过的目录里）',
        '(the directory passed in holds no .md files, or they all sit in skipped directories such as _bak / node_modules)',
      ),
    );
  process.exit(2);
}

// 本脚本能报的规则号。AL-01 只用它来判「这条豁免归不归我管」：allow[] 是各扫描器共用的，
// 别的脚本的条目在这里永远匹配不上，替它报失效就是假警报。
const SCAN_RULES = new Set([
  'TB-01', 'TB-02', 'SUM-01', 'SUM-02',
  'IDX-01', 'IDX-02', 'IDX-03',
  'SEQ-01', 'IMG-01', 'VR-01', 'ST-01',
  'CNT-01', 'CN-01', 'CN-02', 'GL-01',
  'SC-09', 'LIST-01', 'REV-01', 'AL-01',
]);

const issues = [];
// 已知豁免（配置 allow[]）：告警都对，但有些行永远不该改——追加式变更史里的历史行提到
// 改名前的文件名，按「只追加不回改」的规矩留着是对的。每次都报，人就开始整体忽略告警。
// 指纹用行内容子串而不是行号：行号会因前面插一行而整体错位，豁免会挂到别的告警上。
const ALLOW = []; // 配置装进来后填充（见下方 loadSpecConfig 之后）
const allowed = [];
const lineCache = new Map();
const lineText = (file, line) => {
  if (!lineCache.has(file)) {
    try {
      lineCache.set(file, fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n'));
    } catch {
      lineCache.set(file, []);
    }
  }
  return lineCache.get(file)[line - 1] ?? '';
};
const add = (level, rule, file, line, msg) => {
  if (ALLOW.length > 0 && file) {
    const base = path.basename(file);
    const text = line > 0 ? lineText(file, line) : '';
    const hit = ALLOW.find(
      (a) => a.hits >= 0 && a.rule === rule && a.file === base && (text === '' || text.includes(a.contains)),
    );
    if (hit) {
      hit.hits += 1;
      allowed.push({ level, rule, file, line, msg, reason: hit.reason });
      return;
    }
  }
  issues.push({ level, rule, file, line, msg });
};
const readLines = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').split('\n');
const cellsOf = (l) => splitCells(l);
const numOf = (s) => {
  const norm = s.replace(/\*\*/g, '').replace(/[%％]/g, '').replace(/[，,\s]/g, '');
  return /^-?\d+(?:\.\d+)?$/.test(norm) ? parseFloat(norm) : null;
};
const isSep = (l) => /^\s*\|[\s:|-]+\|?\s*$/.test(l) && l.includes('-');

/** 把连续以 | 开头的行切成表格块 */
function tableBlocks(L) {
  const out = [];
  let cur = [];
  const flush = () => { if (cur.length) out.push(cur); cur = []; };
  L.forEach((text, i) => {
    if (text.trimStart().startsWith('|')) cur.push({ n: i + 1, text });
    else flush();
  });
  flush();
  return out;
}

// ---------- TB-01 表格列数一致性 / TB-02 缺分隔行 ----------
for (const f of files) {
  const L = readLines(f);
  for (const block of tableBlocks(L)) {
    const head = cellsOf(block[0].text).length;
    const hasSep = block.length > 1 && isSep(block[1].text);
    if (!hasSep)
      add(
        'warn', 'TB-02', f, block[0].n,
        t(
          '表格缺少分隔行（| --- |），渲染与规则识别都会受影响',
          'table is missing its separator row (| --- |); both rendering and rule detection are affected',
        ),
      );
    const start = hasSep ? 2 : 1;
    for (let i = start; i < block.length; i++) {
      const c = cellsOf(block[i].text).length;
      if (c !== head) {
        add('error', 'TB-01', f, block[i].n,
          t(
            `表格列数不一致：表头 ${head} 列，本行 ${c} 列（行首「${cellsOf(block[i].text)[0]}」）。` +
              '常见原因：新行少写/多写一个竖线，或整段行被追加到了另一张表的末尾',
            `table column count mismatch: header has ${head} column(s), this row has ${c} (row starts with "${cellsOf(block[i].text)[0]}"). ` +
              'common causes: a missing or extra pipe in the new row, or rows appended to the end of a different table',
          ));
      }
    }
  }
}

// ---------- LIST-01 编号列表必须连号升序 ----------
for (const f of files) {
  const L = readLines(f);
  let block = [];
  const flush = () => {
    if (block.length >= 2) {
      for (let i = 1; i < block.length; i++) {
        if (block[i].num !== block[i - 1].num + 1) {
          add(
            'warn', 'LIST-01', f, block[i].n,
            t(
              `编号列表断号：上一项是 ${block[i - 1].num}，本项是 ${block[i].num}（应为 ${block[i - 1].num + 1}）。` +
                '常见原因：插入新条目时贴错了位置，或插入后没改后续编号',
              `numbered list out of order: previous item is ${block[i - 1].num}, this one is ${block[i].num} (expected ${block[i - 1].num + 1}). ` +
                'common causes: the new item was pasted in the wrong place, or later numbers were not renumbered after insertion',
            ),
          );
          break;
        }
      }
    }
    block = [];
  };
  L.forEach((l, i) => {
    const m = l.match(/^(\d+)\.\s/);
    if (m) block.push({ n: i + 1, num: parseInt(m[1], 10) });
    else if (l.trim() !== '') flush();
  });
  flush();
}

// ---------- REV-01 模块修订表必须按轮次升序、版本号严格递增无重号（R355） ----------
// 版本号接受「主.次」任意写法（0.10、1.0、1.12 都算），轮次单元格允许带后缀（`R326（补）`）
const REV_HDR = /^\|\s*版本\s*\|/;
const REV_SEP = /^\|[\s:|-]+\|$/;
const REV_VER = /^\|\s*(\d+\.\d+)\s*\|/;
const REV_ROUND = /\bR(\d{3,4})\b/;
// 只查配置圈定的「模块规格」（audit.docScopes），方向由 audit.revision.order 决定：
//   asc  = 新行在表尾、轮次与版本号递增（多数模块规格）
//   desc = 新行在表头下方、轮次与版本号递减（有的项目把最新写在最上面）
// 这两件事都不能写死：本包要能服务两种约定。
function checkRevisionTables(cfg) {
  // 逐族方向（audit.revision.tables，相对路径通配）；为空时退回 audit.revision.scope/order 旧写法。
  const legacy = { re: null, order: cfg.revisionOrder };
  const tables = cfg.revisionTables && cfg.revisionTables.length ? cfg.revisionTables : [legacy];
  const dirOf = (f) => {
    const p = String(f).replace(/\\/g, '/');
    const hits = tables.filter((tb) => (tb.re ? tb.re.test(p) : cfg.inScope(cfg.revisionScope, f, docTypeOf(f))));
    return hits.length ? hits[0].order : null;
  };
  for (const f of files) {
  const dir = dirOf(f);
  const asc = dir !== 'desc';
  const orderZh = asc ? '升序' : '降序';
  const orderEn = asc ? 'ascending' : 'descending';
  const lines = readLines(f);
  // 一个文件里可能有多张修订表（例如顶部「文档版本」表 + 正文的逐轮修订表）；
  // 每张表各有各的序列，必须分开判，否则把它们混成一串就是误报。
  const groups = [];
  let inTable = false;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (REV_HDR.test(l) && i + 1 < lines.length && REV_SEP.test(lines[i + 1])) {
      groups.push({ hdr: i + 1, bodyRows: 0, rows: [] });
      inTable = true;
      i += 1; // 跳过表头下一行的分隔行，否则它会被当成「表结束」
      continue;
    }
    if (!inTable) continue;
    if (!/^\|/.test(l)) {
      inTable = false; // 空行或正文段落：本表结束
      continue;
    }
    const g = groups[groups.length - 1];
    g.bodyRows++;
    const m = l.match(REV_VER);
    if (!m) continue;
    const [maj, min] = m[1].split('.').map((x) => parseInt(x, 10));
    const rd = l.match(REV_ROUND);
    g.rows.push({ n: i + 1, v: m[1], vk: maj * 100000 + min, r: rd ? parseInt(rd[1], 10) : null, rl: rd ? `R${rd[1]}` : '—' });
  }
  const hdrLine = groups.length ? groups[0].hdr : 0;
  const bodyRows = groups.reduce((a, g) => a + g.bodyRows, 0);
  const rows = groups.length ? groups[0].rows : [];
  // 有修订表、却没有任何 tables 条目覆盖：方向未知，本包不猜——报一行，不静默跳过
  if (hdrLine && !dir) {
    add(
      'info', 'REV-01', f, hdrLine,
      t(
        '这张修订表没有被任何 audit.revision.tables 条目覆盖，方向未知，本规则对它未生效。' +
          '要查它就给它的族加一条 glob（如 SECURITY 目录下的 *.md），不查就把它移出被扫范围',
        'no audit.revision.tables entry covers this revision table, so its direction is unknown and it was left unchecked. ' +
          'add a glob for its family (e.g. *.md under SECURITY) to check it',
      ),
    );
    continue;
  }
  // 表里确实有数据行、却一行都没解析出来：列结构变了，规则会静默失效——报出来
  // （只有表头 + 分隔行、没有任何数据行的空表不报）
  if (hdrLine && bodyRows > 0 && rows.length === 0) {
    add(
      'info', 'REV-01', f, hdrLine,
      t(
        '修订表表头存在，但没有任何行能被识别出「版本」列，本规则对这份文件未生效。' +
          '若确实改过表结构，请同步 REV_VER 正则，否则这一份等于没查',
        'a revision-table header exists but no row exposes a version cell, so this rule did not check this file. ' +
          'if the table shape was changed on purpose, update REV_VER — otherwise this file went unchecked',
      ),
    );
  }
  for (const g of groups) {
    if (g.rows.length < 2) continue;
    revPairs(f, g.rows, asc, orderZh, orderEn);
  }
}

// 一张表内的逐对校验：版本严格单调、轮次不倒序。
function revPairs(f, rows, asc, orderZh, orderEn) {
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1], b = rows[i];
    const verBad = asc ? b.vk <= a.vk : b.vk >= a.vk;
    const roundBad = a.r !== null && b.r !== null && (asc ? b.r < a.r : b.r > a.r);
    if (verBad)
      add(
        'error', 'REV-01', f, b.n,
        t(
          `${b.v}（${b.rl}）的版本号不${asc ? '大于' : '小于'}上一行 ${a.v}（${a.rl}，L${a.n}）——修订表必须按版本严格${orderZh}、无重号。` +
            '常见原因：新行贴在了表尾之外的位置，或插行后没有给后续行重新编号',
          `${b.v} (${b.rl}) is not ${asc ? 'greater' : 'less'} than the previous row ${a.v} (${a.rl}, L${a.n}) — version numbers must strictly ${asc ? 'increase' : 'decrease'} with no duplicates. ` +
            'common causes: the new row was pasted outside the table tail, or later rows were not renumbered after insertion',
        ),
      );
    if (roundBad)
      add(
        'error', 'REV-01', f, b.n,
        t(
          `轮次${asc ? '倒序' : '顺序反了'}：上一行是 ${a.rl}，本行是 ${b.rl}——修订表必须按轮次${orderZh}排列`,
          `round out of order: previous row is ${a.rl}, this one is ${b.rl} — revision rows must be sorted by round ${orderEn}`,
        ),
      );
  }
  }
}

// ---------- SC-09 二级标题章号重复 ----------
for (const f of files) {
  const seen = new Map();
  readLines(f).forEach((l, i) => {
    const m = l.match(/^##\s*([一二三四五六七八九十]+)\s*、/);
    if (!m) return;
    if (seen.has(m[1]))
      add(
        'error', 'SC-09', f, i + 1,
        t(`章号「${m[1]}」重复（另见 L${seen.get(m[1])}）`, `chapter number "${m[1]}" is duplicated (see also L${seen.get(m[1])})`),
      );
    else seen.set(m[1], i + 1);
  });
}

// ---------- SUM-01 汇总表「合计」行 = 分项之和 ----------
for (const f of files) {
  const L = readLines(f);
  for (const block of tableBlocks(L)) {
    if (block.length < 3 || !isSep(block[1].text)) continue;
    const rows = block.slice(2).map((r) => ({ n: r.n, cs: cellsOf(r.text) }));
    const totalIdx = rows.findIndex((r) => /^(合计|总计|小计)$/.test(r.cs[0].replace(/\*\*/g, '').trim()));
    if (totalIdx < 0) continue;
    if (totalIdx !== rows.length - 1) {
      add(
        'warn', 'SUM-02', f, rows[totalIdx].n,
        t(
          '「合计」行不在表尾，容易漏改（后续新增行会被算成合计之外）',
          'the "total" row is not the last row of the table, so it is easy to forget (rows added later fall outside the total)',
        ),
      );
    }
    const total = rows[totalIdx].cs;
    const body = rows.filter((_, i) => i !== totalIdx);
    for (let j = 1; j < total.length; j++) {
      const tv = numOf(total[j]);
      if (tv === null) continue;
      const vals = body.map((r) => numOf(r.cs[j] ?? '')).filter((v) => v !== null);
      if (vals.length < 2 || vals.length !== body.length) continue; // 该列不是纯数值列，跳过
      const sum = vals.reduce((a, b) => a + b, 0);
      if (Math.abs(sum - tv) > 0.05) {
        add('error', 'SUM-01', f, rows[totalIdx].n,
          t(
            `「${total[0].replace(/\*\*/g, '')}」第 ${j} 列写 ${tv}，分项之和为 ${Math.round(sum * 100) / 100}（${body.length} 行）`,
            `"${total[0].replace(/\*\*/g, '')}" column ${j} says ${tv}, but its parts add up to ${Math.round(sum * 100) / 100} (${body.length} row(s))`,
          ));
      }
    }
  }
}

// ---------- IDX-01 / IDX-02 编号范围与上限 ----------
const dir = path.dirname(path.resolve(files[0]));

let spec;
try {
  spec = loadSpecConfig({ explicitPath: configArg, roots: [dir, process.cwd()] });
} catch (err) {
  console.error(err.message);
  process.exit(2);
}
// 配置读到后重新定语言：优先级 --lang > SPEC_LANG > _spec-config.json 的 locale.lang > zh
t = makeT(resolveLang({ explicit: langArg, config: spec.config }));
setConfigLang(t.lang);
const cfg = compile(spec.config);
checkRevisionTables(cfg);
// 只在配置读成功后才知道豁免清单；扫描在下面才跑，所以在这里填充是安全的。
for (const [i, a] of (spec.config.allow ?? []).entries()) ALLOW.push({ ...a, idx: i, hits: 0 });
const skipped = [];

const pick = (name) => {
  const p = path.join(dir, name);
  return fs.existsSync(p) ? p : null;
};
const maxId = (p, re) => {
  if (!p) return null;
  let m = 0;
  for (const l of readLines(p)) {
    const g = l.match(re);
    if (g) m = Math.max(m, parseInt(g[1], 10));
  }
  return m || null;
};
const histFile = pick(cfg.docs.changelog);
const ledgerFile = pick(cfg.docs.ledger);
const memoFile = pick(cfg.docs.explore);
const reviewFile = pick(cfg.docs.review);
const maxR = maxId(histFile, /(?:^|\|)\s*\*{0,2}[^|\n]*?（R(\d+)）|^\|\s*R(\d+)\s*\|/);
const maxR2 = (() => {
  if (!histFile) return null;
  let m = 0;
  for (const l of readLines(histFile)) {
    if (!/^\|/.test(l)) continue;
    for (const g of l.matchAll(/R(\d+)/g)) m = Math.max(m, parseInt(g[1], 10));
  }
  return m || null;
})();
const refR = maxR && maxR > 0 ? maxR : maxR2;
const maxD = maxId(ledgerFile, /^\|\s*D(\d+)\s*\|/);
const maxV = maxId(memoFile, /^\|\s*V-(\d+)\s*\|/);
const maxQ = maxId(reviewFile, /^\|\s*Q(\d+)\s*\|/);

const ranges = [
  ['R', refR, /R1\s*[–\-—]\s*R(\d+)/g, ['变更史', 'change history']],
  ['D', maxD, /D1\s*[–\-—]\s*D(\d+)/g, ['决策台账', 'decision ledger']],
  ['V', maxV, /V-0?1\s*[…\.]+\s*V-(\d+)/g, ['待验证清单', 'to-verify list']],
];
for (const f of files) {
  const L = readLines(f);
  L.forEach((l, i) => {
    for (const [tag, max, re, src] of ranges) {
      if (!max) continue;
      for (const g of l.matchAll(re)) {
        const n = parseInt(g[1], 10);
        // 历史对照写法（「R1–R46 → R1–R47」「较 R43 版」）不算过期
        const after = l.slice(g.index + g[0].length).replace(/^[\s*]+/, '');
        if (after.startsWith('→') || after.startsWith('->') || after.startsWith('改')) continue;
        if (n !== max) {
          add('error', 'IDX-01', f, i + 1,
            t(
              `${tag} 范围写 ${tag}1–${tag}${n}，但${src[0]}现有最大号是 ${tag}${max}`,
              `${tag} range says ${tag}1–${tag}${n}, but the highest number in the ${src[1]} is ${tag}${max}`,
            ));
        }
      }
    }
    // 单点引用越界（作废编号留空是允许的，故只 warn）
    const single = [[/Q(\d+)/g, 'Q', maxQ, ['附录 B', 'Appendix B']], [/V-(\d+)/g, 'V', maxV, ['待验证清单', 'to-verify list']]];
    for (const [re, tag, max, src] of single) {
      if (!max) continue;
      for (const g of l.matchAll(re)) {
        const n = parseInt(g[1], 10);
        if (n > max && !/作废|不回收|留空|历史|已删|编号/.test(l)) {
          add('warn', 'IDX-02', f, i + 1,
            t(
              `引用 ${tag === 'V' ? 'V-' : 'Q'}${n} 超过${src[0]}现有最大号 ${tag}${max}`,
              `reference ${tag === 'V' ? 'V-' : 'Q'}${n} exceeds the highest number ${tag}${max} in the ${src[1]}`,
            ));
        }
      }
    }
  });
}

// ---------- SEQ-01 三级/四级标题序号连续性（SC-09 只查二级章号） ----------
for (const f of files) {
  const groups = new Map();
  readLines(f).forEach((l, i) => {
    const m = l.match(/^#{3,4}\s+(\d+(?:\.\d+)+)\s/);
    if (!m) return;
    const parts = m[1].split('.');
    if (parts.length < 2) return;
    const parent = parts.slice(0, -1).join('.');
    const num = parseInt(parts[parts.length - 1], 10);
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent).push({ num, line: i + 1, full: m[1] });
  });
  for (const [parent, arr] of groups) {
    const seen = new Set();
    for (const x of arr) {
      if (seen.has(x.num)) {
        add('error', 'SEQ-01', f, x.line,
          t(
            `父节 ${parent} 下序号 ${x.num} 重复（${x.full}），前面已出现过`,
            `number ${x.num} repeats under parent section ${parent} (${x.full}); it already appeared earlier`,
          ));
      }
      seen.add(x.num);
    }
    const nums = [...new Set(arr.map((x) => x.num))].sort((a, b) => a - b);
    if (nums.length < 2) continue;
    for (let k = 1; k < nums.length; k++) {
      if (nums[k] === nums[k - 1] + 1) continue;
      const at = arr.find((x) => x.num === nums[k]);
      add('error', 'SEQ-01', f, at.line,
        t(
          `父节 ${parent} 的序号从 ${nums[k - 1]} 跳到 ${nums[k]}，缺 ${nums[k - 1] + 1}..${nums[k] - 1}` +
            '（多级编号断号通常来自「删了一节没重编号」或「新增一节没排位置」）',
          `numbering under parent section ${parent} jumps from ${nums[k - 1]} to ${nums[k]}, skipping ${nums[k - 1] + 1}..${nums[k] - 1}` +
            ' (a gap in multi-level numbering usually means a section was deleted without renumbering, or a new section was added without a slot)',
        ));
    }
  }
}

// ---------- IDX-03 章节交叉引用指向不存在的节 ----------
const SRC_MARK = cfg.citationRe;
for (const f of files) {
  const L = readLines(f);
  const heads = [];
  for (const l of L) {
    const m = l.match(/^#{2,4}\s+(\d+(?:\.\d+)*)\s/);
    if (m) heads.push(m[1]);
  }
  if (heads.length === 0) continue;
  L.forEach((l, i) => {
    for (const g of l.matchAll(/§(\d+(?:\.\d+)+)/g)) {
      const r = g[1];
      if (heads.includes(r) || heads.some((h) => h.startsWith(r + '.'))) continue;
      const pre = l.slice(Math.max(0, g.index - 24), g.index);
      if (SRC_MARK.test(pre)) continue; // 指源文档的引用不在本文件校验范围
      add('warn', 'IDX-03', f, i + 1,
        t(
          `引用 §${r} 在本文件找不到对应小节（若指源文档，写成「源文档 §${r}」以免被误读为本文）`,
          `reference to §${r} has no matching section in this file (if it points at the source document, write "source document §${r}" so it is not read as this file)`,
        ));
    }
  });
}

// ---------- IMG-01 配套文件表里引用的文件必须存在 ----------
// 路径可能相对本文件所在目录，也可能相对规格根目录（子目录里的记录常引用根目录的产物），
// 两处都找一遍才算「找不到」——整目录模式下只认本文件同级会成片误报。
for (const f of files) {
  const base = path.dirname(path.resolve(f));
  readLines(f).forEach((l, i) => {
    for (const g of l.matchAll(/(?<![A-Za-z0-9_])(\d{2}_[^\s|`（）()、，。：；]+?\.(?:spdx\.json|png|py|json|txt))/g)) {
      const name = g[1];
      // 文件名前可能带目录（`figures/41_x.png`、`../safety/88_x.md`、`hsm/40_x.png`），
      // 目录已按「是什么」分层后，只拿文件名去同级找会整片误报，故把紧邻的前缀一起解析。
      const pfx = (l.slice(0, g.index).match(/(?:[^\s|`（）()、，。：；]+)$/) || [''])[0];
      const tries = pfx ? [pfx + name, name] : [name];
      const candidates = [];
      for (const t0 of tries) {
        candidates.push(path.join(base, t0));
        if (path.resolve(base) !== path.resolve(dir)) candidates.push(path.join(dir, t0));
      }
      const shown = tries[0];
      if (!candidates.some((p) => fs.existsSync(p))) {
        const where = candidates.length > 1
          ? ['（相对本文档目录与规格根目录都找不到）', ' (not found relative to this document\'s directory or the spec root)']
          : ['（相对本文档目录找不到）', ' (not found relative to this document\'s directory)'];
        add('warn', 'IMG-01', f, i + 1,
          t(
            `引用文件「${shown}」不存在${where[0]}——改名、未生成或写错扩展名？`,
            `referenced file "${shown}" does not exist${where[1]} — renamed, never generated, or a wrong extension?`,
          ));
      }
    }
  });
}

// ---------- VR-01 待验证项与现行配置对账（跟踪对象已被裁掉） ----------
const RETIRED = cfg.retireTermRe;
const RETIRED_OK = /(历史|已裁|已删|取消|不再|原方案|曾|作废)/;
if (!RETIRED) {
  skipped.push(
    t(
      'VR-01（未配置 retirement.terms：不知道本项目哪些名词已经被裁掉）',
      'VR-01 (retirement.terms not configured: no way to tell which terms this project has already retired)',
    ),
  );
} else {
  for (const f of files) {
    if (!/探索纪要/.test(path.basename(f))) continue;
    readLines(f).forEach((l, i) => {
      const row = l.trim();
      if (!/^\|\s*V-\d+\s*\|/.test(row)) return;
      const hit = row.match(RETIRED);
      if (!hit || RETIRED_OK.test(row)) return;
      add('warn', 'VR-01', f, i + 1,
        t(
          `待验证项 ${row.match(/V-\d+/)[0]} 提到「${hit[0]}」，但该配置已不在现行方案内——` +
            '跟踪对象不存在了，请删除或改写成现行口径',
          `to-verify item ${row.match(/V-\d+/)[0]} mentions "${hit[0]}", but that configuration is no longer part of the current plan — ` +
            'the tracked object no longer exists; delete the item or restate it in current terms',
        ));
    });
  }
}

// ---------- ST-01 决策台账：状态值合法性 + D 引用完整性 ----------
if (ledgerFile) {
  const L = readLines(ledgerFile);
  const ids = new Set();
  for (const l of L) {
    const m = l.match(/^\|\s*(D\d+)\s*\|/);
    if (m) ids.add(m[1]);
  }
  L.forEach((l, i) => {
    const m = l.match(/^\|\s*(D\d+)\s*\|/);
    if (!m) return;
    const cs = cellsOf(l);
    const st = (cs[4] ?? '').replace(/\*\*/g, '').trim();
    if (!st) {
      add('warn', 'ST-01', ledgerFile, i + 1,
        t(`${m[1]} 的「状态」列是空的`, `the "status" column of ${m[1]} is empty`));
      return;
    }
    if (!/(生效|已被|待定|暂停|拟|进行中|待办)/.test(st)) {
      add('warn', 'ST-01', ledgerFile, i + 1,
        t(
          `${m[1]} 的状态「${st.slice(0, 18)}」不是标准值（生效 / 已被…推翻 / 待定 / 暂停 / 拟）`,
          `the status of ${m[1]}, "${st.slice(0, 18)}", is not one of the standard values (生效 / 已被…推翻 / 待定 / 暂停 / 拟)`,
        ));
    }
    for (const cell of [cs[4], cs[6]]) {
      for (const g of (cell ?? '').matchAll(/D(\d+)/g)) {
        const id = 'D' + g[1];
        if (id === m[1])
          add('warn', 'ST-01', ledgerFile, i + 1,
            t(`${m[1]} 的状态/推翻者列引用了自己`, `${m[1]} references itself in its status/overturned-by column`));
        else if (!ids.has(id))
          add('error', 'ST-01', ledgerFile, i + 1,
            t(`${m[1]} 的引用指向不存在的 ${id}`, `${m[1]} references ${id}, which does not exist`));
      }
    }
  });
}

// ---------- CNT-01 术语表分节计数与末尾计数表对账 ----------
// 只对术语表生效：它自己声明了「每个分节多少条」，所以这个数必须和表格实际行数一致。
// 触发场景（真实发生过）：把 A 节的一条「改写」成另一条，行数没变，却把总数减了 1。
for (const f of files) {
  if (!/术语与缩语表/.test(path.basename(f))) continue;
  const L = readLines(f);

  // 1) 按二级标题切出 A–L 各节的条目数（表格数据行 + 编号列表项）
  const actual = new Map();
  const secLine = new Map();
  let section = null;
  const blocksIn = new Map(); // letter -> [ [ {n,text}, ... ], ... ]
  let buf = [];
  const flushBuf = () => {
    if (section && buf.length) {
      if (!blocksIn.has(section)) blocksIn.set(section, []);
      blocksIn.get(section).push(buf);
    }
    buf = [];
  };
  for (let i = 0; i < L.length; i++) {
    const text = L[i];
    const h = text.match(/^##\s+([A-L])[\.、]/);
    if (h) { flushBuf(); section = h[1]; actual.set(section, 0); secLine.set(section, i + 1); continue }
    if (/^##\s+/.test(text)) { flushBuf(); section = null; continue }
    if (section && /^\|/.test(text)) buf.push({ n: i + 1, text });
    else flushBuf();
    if (section && /^\d+\.\s/.test(text)) actual.set(section, actual.get(section) + 1);
  }
  flushBuf();
  for (const [letter, blocks] of blocksIn) {
    for (const b of blocks) {
      const hasSep = b.length > 1 && isSep(b[1].text);
      actual.set(letter, actual.get(letter) + b.length - (hasSep ? 2 : 1));
    }
  }

  // 2) 读末尾计数表的声明值（只在「汇总 / 覆盖范围 / 计数」小节里找，避免误匹配正文表格）
  const declared = new Map();
  let totalLine = 0, totalDecl = null;
  let inCount = false;
  for (let i = 0; i < L.length; i++) {
    if (/^##\s+/.test(L[i])) { inCount = /汇总|覆盖范围|计数/.test(L[i]); continue }
    if (!inCount) continue;
    const m = L[i].match(/^\|\s*([A-L])\s*\|[^|]*\|\s*(\d+)\s*\|/);
    if (m) { declared.set(m[1], parseInt(m[2], 10)); continue }
    const tm = L[i].match(/^\|\s*\*\*合计\*\*\s*\|[^|]*\|\s*\*\*(\d+)\*\*\s*\|/);
    if (tm) { totalLine = i + 1; totalDecl = parseInt(tm[1], 10); }
  }

  // 3) 逐节对账
  for (const [letter, n] of declared) {
    const act = actual.get(letter);
    if (act === undefined) { add('warn', 'CNT-01', f, secLine.get(letter) ?? 1, t(`计数表声明 ${letter} 节 ${n} 条，但找不到「## ${letter}.」分节标题`, `the count table declares ${n} entries for section ${letter}, but no "## ${letter}." section heading exists`)); continue }
    if (act !== n) {
      add('warn', 'CNT-01', f, secLine.get(letter),
        t(
          `${letter} 节声明 ${n} 条，实际 ${act} 条（差 ${act - n > 0 ? '+' : ''}${act - n}）。` +
            '计数表在文件末尾「汇总：覆盖范围」——增删条目后要同步改它',
          `section ${letter} declares ${n} entries, actual count is ${act} (off by ${act - n > 0 ? '+' : ''}${act - n}). ` +
            'the count table sits at the end of the file under "summary: coverage" — update it whenever entries are added or removed',
        ));
    }
  }

  // 4) 合计行 = 各节声明之和
  if (totalDecl !== null) {
    const sum = [...declared.values()].reduce((a, b) => a + b, 0);
    if (sum !== totalDecl) {
      add('error', 'CNT-01', f, totalLine,
        t(
          `合计声明 ${totalDecl} 条，但各节声明之和为 ${sum}（差 ${sum - totalDecl}）`,
          `the total row declares ${totalDecl} entries, but the per-section declarations add up to ${sum} (off by ${sum - totalDecl})`,
        ));
    }
  }
}

// ---------- CN-01 编号族的「声明数 vs 实数」 ----------
// 真实痛点：正文里「HZ-01…HZ-20 共 20 条」这种话是手写的，表格增删行之后没人回头改。
// 只在能把「共 N 条」落到一组真实编号上时才报：数不到编号就不报，并在结尾汇总「有几处没核成」
// ——但不能静默。单文件模式下编号源常常不在扫描集里，数出来的实数偏小（甚至数成 0），
// 那种「全绿」是假的：所以实数从**整个规格目录**取，并把额外从哪些文档取到明说出来。
const allLines = new Map(files.map((f) => [f, readLines(f)]));
const shapeOf = (id) =>
  new RegExp(`\\b${id.replace(/-(\d+)/g, (m, d) => `-\\d${d.length > 1 ? `{${d.length}}` : ''}`)}\\b`, 'g');
const RANGE_RE = /([A-Z][A-Z0-9]*(?:-\d{1,4})+)\s*(?:…+|\.{2,}|[–—~～]|至|到)\s*([A-Z][A-Z0-9]*(?:-\d{1,4})+)/g;
const countIds = (shape) => {
  const ids = new Set();
  for (const L of allLines.values()) for (const l of L) for (const g of l.matchAll(shape)) ids.add(g[0]);
  return ids;
};

// 扫描集之外的同目录文档（只读一遍，缓存）。编号是项目级事实，不该由「这次扫了哪几个文件」决定。
const outsideLines = new Map();
const readOutsideOnce = () => {
  if (outsideLines.size > 0) return outsideLines;
  const scanSet = new Set(files.map((f) => path.resolve(f)));
  const walk = (d, depth) => {
    if (depth > 2) return;
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (!isSkippedDir(e.name)) walk(p, depth + 1);
        continue;
      }
      if (!/\.md$/i.test(e.name) || scanSet.has(path.resolve(p))) continue;
      try {
        outsideLines.set(p, readLines(p));
      } catch {
        /* 读不了的当没有 */
      }
    }
  };
  walk(dir, 0);
  return outsideLines;
};
const countIdsOutside = (shape) => {
  const ids = new Set();
  const where = [];
  for (const [f, L] of readOutsideOnce()) {
    let hit = 0;
    for (const l of L) for (const g of l.matchAll(shape)) {
      ids.add(g[0]);
      hit++;
    }
    if (hit) where.push(path.basename(f));
  }
  return { ids, where };
};

let cn01Checked = 0;
let cn01Unverifiable = 0;
const cn01OutsideUsed = new Map();
for (const f of files) {
  allLines.get(f).forEach((line, i) => {
    const counts = [...line.matchAll(new RegExp(cfg.countRe.source, 'g'))];
    if (counts.length === 0) return;
    if (cfg.countSuppressRe && cfg.countSuppressRe.test(line)) return;
    const ranges = [...line.matchAll(new RegExp(RANGE_RE.source, 'g'))];
    if (ranges.length === 0) return;
    for (const c of counts) {
      // 这句「共 N 条」管的是它前面最近的那个编号范围
      const owner = [...ranges].reverse().find((r) => r.index < c.index);
      if (!owner) continue;
      const inSet = countIds(shapeOf(owner[1]));
      const outside = countIdsOutside(shapeOf(owner[1]));
      const ids = new Set([...inSet, ...outside.ids]);
      if (ids.size === 0) {
        cn01Unverifiable += 1; // 整个规格目录里都没有这类编号，无从对账
        continue;
      }
      cn01Checked += 1;
      if (outside.where.length) {
        for (const name of outside.where) {
          cn01OutsideUsed.set(name, (cn01OutsideUsed.get(name) ?? 0) + 1);
        }
      }
      const declared = parseInt(c[1], 10);
      if (declared === ids.size) continue;
      const from = outside.where.length
        ? ['（其中 ' + `${outside.ids.size} 个记在扫描集之外的 ${outside.where.slice(0, 3).join('、')}${outside.where.length > 3 ? ' 等' : ''}）`,
           ` (${outside.ids.size} of them recorded in ${outside.where.slice(0, 3).join(', ')}${outside.where.length > 3 ? ' and others' : ''}, outside the scanned set)`]
        : ['', ''];
      add('warn', 'CN-01', f, i + 1,
        t(
          `「共 ${declared} ${c[2]}」（${owner[1]}…${owner[2]}）与实数不符：规格目录里这类编号有 ${ids.size} 个${from[0]}。` +
            '编号范围或总数改了以后，这句手写的汇总要一起改',
          `"${declared} ${c[2]} in total" (${owner[1]}…${owner[2]}) does not match the actual count: the spec directory holds ${ids.size} such number(s)${from[1]}. ` +
            'whenever the number range or the total changes, this hand-written summary has to change with it',
        ));
    }
  });
}
if (cn01Checked === 0 && cn01Unverifiable > 0) {
  skipped.push(
    t(
      `CN-01（${cn01Unverifiable} 处「共 N 条」附近没有可对账的编号：整个规格目录里都数不到这类编号）`,
      `CN-01 (${cn01Unverifiable} "N in total" claim(s) sit next to no countable numbering: no such numbers anywhere in the spec directory)`,
    ),
  );
} else if (cn01OutsideUsed.size > 0) {
  skipped.push(
    t(
      `CN-01 的编号实数取自整个规格目录：${[...cn01OutsideUsed.keys()].slice(0, 4).join('、')}` +
        `${cn01OutsideUsed.size > 4 ? ' 等' : ''} 不在本次扫描集里，${cn01Checked} 处对账已把它们算进去`,
      `CN-01 counted numbers across the whole spec directory: ${[...cn01OutsideUsed.keys()].slice(0, 4).join(', ')}` +
        `${cn01OutsideUsed.size > 4 ? ' and others' : ''} are outside this scan set, and the ${cn01Checked} reconciliation(s) already include them`,
    ),
  );
}


// ---------- CN-02 同一行「分项之和」vs「共 N」 ----------
// 只在同一行里数，且要求分项与合计是「贴在一起的一串」（分项之间 ≤12 字、末项到合计 ≤4 字），
// 否则 5 个 master…共 77 个 这种句子里两组无关的数字会被硬凑成一次求和。
// 前面带千位分隔符的数字（1,143 条）不参与，避免把 143 当成独立一项。
const NUM_UNIT = new RegExp(`(?<![0-9,])(共|合计|总计)?\\s*(\\d+)\\s*(${cfg.countUnitAlt})`, 'g');
const GAP_PART = 12;
const GAP_TOTAL = 4;
for (const f of files) {
  allLines.get(f).forEach((line, i) => {
    if (cfg.countSuppressRe && cfg.countSuppressRe.test(line)) return;
    const ms = [...line.matchAll(new RegExp(NUM_UNIT.source, 'g'))];
    if (ms.length < 3) return;
    const totals = ms.filter((m) => m[1]);
    if (totals.length !== 1) return;
    const total = totals[0];
    const parts = ms.filter((m) => !m[1] && m.index + m[0].length <= total.index);
    if (parts.length < 2) return;
    const chain = [...parts, total];
    for (let k = 1; k < chain.length; k++) {
      const gap = chain[k].index - (chain[k - 1].index + chain[k - 1][0].length);
      if (gap > (k === chain.length - 1 ? GAP_TOTAL : GAP_PART)) return;
    }
    if (parts.some((p) => p[3] !== total[3])) return; // 量词不同，不是同一组账
    const sum = parts.reduce((a, b) => a + parseInt(b[2], 10), 0);
    const declared = parseInt(total[2], 10);
    if (sum === declared) return;
    add('warn', 'CN-02', f, i + 1,
      t(
        `同一行里分项之和是 ${sum}（${parts.map((p) => p[2]).join(' + ')}），但写「共 ${declared} ${total[3]}」。` +
          '若其中某项本来就不计入合计，请在句子里点明（加「其中 / 不含 / 另计」这类限定词）',
        `the parts on this line add up to ${sum} (${parts.map((p) => p[2]).join(' + ')}), but the line says "${declared} ${total[3]} in total". ` +
          'if one of the parts is deliberately excluded from the total, say so in the sentence (add a qualifier such as "of which" / "excluding" / "counted separately")',
      ));
  });
}

// ---------- GL-01 术语表「不要写」列：正文里还在用被禁的说法 ----------
const glossaryFile = pick(cfg.docs.glossary);
if (!glossaryFile) {
  skipped.push(
    t(`GL-01（找不到术语表 ${cfg.docs.glossary}）`, `GL-01 (glossary ${cfg.docs.glossary} not found)`),
  );
} else {
  const forbid = [];
  for (const block of tableBlocks(readLines(glossaryFile))) {
    const header = cellsOf(block[0].text);
    const col = header.findIndex((c) => cfg.glossaryForbidColumns.some((k) => c.includes(k)));
    if (col < 0) continue;
    const start = block.length > 1 && isSep(block[1].text) ? 2 : 1;
    for (let k = start; k < block.length; k++) {
      const cs = cellsOf(block[k].text);
      const canon = (cs[0] ?? '').replace(/\*\*|「|」/g, '').trim();
      if (!canon) continue;
      for (const raw of (cs[col] ?? '').replace(/\*\*/g, '').split(/[、,，/／]|以及/)) {
        const term = raw
          .replace(/「|」|『|』|（.*?）|\(.*?\)/g, '')
          .replace(/的说法$|等$/, '')
          .trim();
        if (term.length < cfg.glossaryMinLength) continue; // 两个字以内的通用词误报太多
        if (!forbid.some((x) => x.term === term)) forbid.push({ term, canon, line: block[k].n });
      }
    }
  }
  if (forbid.length === 0) {
    skipped.push(
      t(
        `GL-01（${path.basename(glossaryFile)} 里没有识别出「不要写」列）`,
        `GL-01 (no "do not write" column recognised in ${path.basename(glossaryFile)})`,
      ),
    );
  } else if (files.every((f) => path.resolve(f) === path.resolve(glossaryFile))) {
    // 只把术语表本身当扫描集：没有正文可比，等于没查。以前这里安静地 0 命中。
    skipped.push(
      t(
        'GL-01（扫描集里只有术语表本身：没有可比对的正文——把规格目录传进来，或把要查的文档一起写上）',
        'GL-01 (the scan set holds only the glossary itself: no body text to compare against — pass the spec directory, or list the documents to check as well)',
      ),
    );
  } else {
    // 别处也可能有一张同样的对照表（规格正文里常常复制一份），它列的就是禁用词本身，
    // 整张表跳过，否则「不要写」列里的词条会被当成用例文。
    const glossaryTables = new Map();
    for (const f of files) {
      const set = new Set();
      for (const block of tableBlocks(readLines(f))) {
        const header = cellsOf(block[0].text);
        if (header.some((c) => cfg.glossaryForbidColumns.some((k) => c.includes(k)))) {
          for (const r of block) set.add(r.n);
        }
      }
      glossaryTables.set(f, set);
    }
    const hits = new Map();
    for (const f of files) {
      if (path.resolve(f) === path.resolve(glossaryFile)) continue;
      const inTable = glossaryTables.get(f) ?? new Set();
      // 变更史/探索纪要/决策台账/评审里出现旧说法是正常的，只提示
      const isHistory = cfg.historyDocRe.some((re) => re.test(path.basename(f)));
      allLines.get(f).forEach((line, i) => {
        if (inTable.has(i + 1)) return;
        // 反引号与「」里的词是在「提到这个词」，不是在用它——引号里出现禁用词是正常写法
        const bare = line.replace(/`[^`]*`/g, '').replace(/「[^」]*」/g, '').replace(/『[^』]*』/g, '');
        if (cfg.glossaryAllowRe && cfg.glossaryAllowRe.test(bare)) return;
        for (const item of forbid) {
          if (!bare.includes(item.term)) continue;
          const n = (hits.get(item.term) ?? 0) + 1;
          hits.set(item.term, n);
          if (n > 3) continue; // 同一个词最多报三处，其余在结尾汇总
          add(isHistory ? 'info' : 'warn', 'GL-01', f, i + 1,
            t(
              `用了「${item.term}」，术语表要求写「${item.canon}」` +
                `（${path.basename(glossaryFile)}:${item.line} 的「不要写」列）`,
              `"${item.term}" is used, but the glossary asks for "${item.canon}"` +
                ` (the "do not write" column at ${path.basename(glossaryFile)}:${item.line})`,
            ));
        }
      });
    }
    for (const [term, n] of hits) {
      if (n > 3)
        add('info', 'GL-01', t('(多处)', '(multiple places)'), 0,
          t(
            `「${term}」共命中 ${n} 处，上面只列出前 3 处，其余省略`,
            `"${term}" hits ${n} place(s); only the first 3 are listed above, the rest are omitted`,
          ));
    }
  }
}

// ---------- 输出 ----------
// 配了却一条也没匹配到的豁免要报出来：它要么是告警已经修好（那就删掉这一条），
// 要么指纹写错（那就等于豁免挂着没生效、告警其实还在响）。两种情况都得有人看一眼。
for (const a of ALLOW) {
  if (a.hits > 0) continue;
  // 只判本脚本能报的号：别的脚本的条目由那个脚本自己判。否则每加一条审计侧豁免，
  // 整仓扫描就多一条「没匹配到」的假警报，人又会开始整体忽略告警。
  if (!SCAN_RULES.has(a.rule)) continue;
  issues.push({
    level: 'warn',
    rule: 'AL-01',
    file: a.file,
    line: 0,
    msg: t(
      `allow 里这条豁免没匹配到任何告警（文件 ${a.file}／规则 ${a.rule}／指纹「${a.contains}」）：告警已消失，或指纹已改，删掉这条`,
      `this allow entry matched no finding (file ${a.file} / rule ${a.rule} / fingerprint "${a.contains}"): the finding is gone, or the fingerprint changed — delete the entry`,
    ),
  });
}
const errors = issues.filter((x) => x.level === 'error');
const warns = issues.filter((x) => x.level === 'warn');
const infos = issues.filter((x) => x.level === 'info');
if (JSONOUT) {
  console.log(JSON.stringify({ files, config: spec.sourcePath ?? '(defaults)', skipped, coverage: { files: files.length, cn01Checked, cn01Unverifiable, cn01IdSourcesOutsideScan: [...cn01OutsideUsed.keys()] }, errors: errors.length, warns: warns.length, infos: infos.length, issues, allowed: allowed.map((a) => ({ rule: a.rule, file: path.basename(a.file), line: a.line, reason: a.reason, msg: a.msg })) }, null, 2));
} else {
  const rel = (p) => path.basename(p);
  for (const x of issues) {
    const tag = x.level === 'error' ? '❌' : x.level === 'info' ? 'ℹ️  ' : '⚠️ ';
    console.log(`${tag}[${x.rule}] ${rel(x.file)}${x.line > 0 ? `:${x.line}` : ''}  ${x.msg}`);
  }
  console.log('');
  console.log(
    t(
      `扫描 ${files.length} 个文件 ｜ ❌ ${errors.length}  ⚠️ ${warns.length}${infos.length ? `  ℹ️ ${infos.length}` : ''}`,
      `scanned ${files.length} file(s) | ❌ ${errors.length}  ⚠️ ${warns.length}${infos.length ? `  ℹ️ ${infos.length}` : ''}`,
    ),
  );
  console.log(describeConfig(spec, t));
  // 豁免必须出现在汇总里，和「跳过」同一个道理：读者只看末行，
  // 「0 告警」与「5 条告警被豁免」在末行必须看得出区别。
  if (allowed.length > 0) {
    const byReason = new Map();
    for (const a of allowed) byReason.set(a.reason, (byReason.get(a.reason) ?? 0) + 1);
    console.log(
      t(
        `已知豁免 ${allowed.length} 条：${[...byReason].map(([r, n]) => `${r}（${n}）`).join('；')}`,
        `known exemptions: ${allowed.length} finding(s): ${[...byReason].map(([r, n]) => `${r} (${n})`).join('; ')}`,
      ),
    );
  }
  for (const s of skipped) console.log(t(`跳过：${s}`, `skipped: ${s}`));
  // 跨文件规则要整目录跑：单文件时明确说一句，否则「全绿」会被当成「查过了」。
  if (files.length === 1) {
    console.log(
      t(
        '提示：本次只扫了 1 个文件。跨文件规则（CN-01 的编号实数、GL-01 的正文裸用、SUM/IDX 的配套文件）以扫描集为准；要查全就把规格目录直接传进来。',
        'note: only 1 file was scanned this time. Cross-file rules (CN-01 number counts, GL-01 bare term usage in body text, SUM/IDX companion files) only see the scan set; to check everything, pass the spec directory itself.',
      ),
    );
  }
  // 结论行必须自己带出「有几条规则没跑」：只读末行的人（CLI、CI、agent）
  // 看到「通过」就以为都查过了，而跳过的规则恰恰是最贵的那几条。
  if (errors.length === 0 && warns.length === 0) {
    const skippedRules = [...new Set(skipped.map((s) => s.split(/[（(]/)[0].trim()))];
    console.log(
      skippedRules.length
        ? t(
            `跨节一致性：通过（跳过 ${skippedRules.length} 条：${skippedRules.join('、')}——这 ${skippedRules.length} 条这次没查）`,
            `cross-section consistency: pass (${skippedRules.length} skipped: ${skippedRules.join(', ')} — these ${skippedRules.length} were not checked this run)`,
          )
        : t('跨节一致性：通过（所有规则都跑了）', 'cross-section consistency: pass (every rule ran)'),
    );
  }
}
process.exit(exitCodeFor({ error: errors.length, warn: warns.length }, failOnArg ?? cfg.failOn));
