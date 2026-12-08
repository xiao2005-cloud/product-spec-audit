#!/usr/bin/env node
// spec-init.mjs —— 在规格目录里生成并同步「关键文件」：_spec-config.json 与抽件索引。
//
// 为什么要有这个脚本：`_spec-config.json` 里全是文件名与词表，文档一改名
// （规格定义改了个名）配置就静默指向空气——脚本读不到就
// 静默跳过整类检查，看起来还是「全部通过」。这类漂移靠人盯不住，得靠对比目录现状。
//
// 四条硬规矩（写进本文件的实现，也写进 README）：
// 1. 只填空，不覆盖：已经写了非空值的键，除 sync 判定为漂移外一律不动。
//    「脚本把用户手调的值改回去」是这类工具最坏的失败方式。
// 2. 检测与落盘分离：默认只打印建议（detect），加 --mode write / sync 才写。
// 3. 幂等：重复跑同一份目录，第二次输出「无变化」，文件一个字节都不改。
// 4. 猜不出的留空并进「待确认」清单，不填占位值——与 FX-06「未声明的来源不猜」一致。
//
// 用法（输出语言：--lang zh|en，或 SPEC_LANG=en，或 _spec-config.json 的 locale.lang）：
//   node spec-init.mjs <规格目录> [--mode detect|write|sync|check] [--json] [--out <候选清单文件>] [--lang zh|en]
//     detect  只报告（默认）
//     write   把「配置里缺、目录里有」的键补上（不碰已有值）
//     sync    write + 把指向不存在文件的键改成检测到的值
//     check   有漂移或缺必填项时 exit 1（给 CI / 提交前钩子用）
//   exit 0 = 一致或无漂移；1 = 有漂移/缺项（仅 check）；2 = 目录不存在等用法错误。

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { CONFIG_FILENAME, DEFAULTS, isSkippedDir, SECTION_GROUPS, sectionGroupRe, setConfigLang } from '../../../lib/spec-config.mjs';
import { makeT, resolveLang, takeLang } from '../../../lib/i18n.mjs';
import { splitCells } from '../../../lib/table.mjs';

const MODES = ['detect', 'write', 'sync', 'check'];

// 「保持 / 新增 / 漂移 / 不同 / 待确认」是内部状态码（比较用的键），只在印给人看时翻成英文：
// 改状态码的值会连带改掉 --json 的机器可读语义。
const STATUS_EN = { 保持: 'kept', 新增: 'new', 漂移: 'drift', 不同: 'differs', 待确认: 'pending' };
const statusText = (status) => t(status, STATUS_EN[status] ?? status);

// 状态行的列宽：中文两字占四个半角宽度，英文要更宽才不挤在一起。
const STATUS_COL = () => (t.en ? 8 : 6);
// 理由行缩进对齐到「配置值」那一列；中文 37、英文 38（状态列多两格、少一格）。
const REASON_INDENT = () => (t.en ? 38 : 37);

function usageText() {
  return t(
    `规格目录初始化 / 关键文件漂移检查

用法：node spec-init.mjs <规格目录> [--mode detect|write|sync|check] [--json] [--out <文件>] [--lang zh|en]

  detect  只报告（默认）：逐键给出 保持 / 新增 / 漂移 / 待确认
  write   补上「配置里缺、目录里有」的键（已有非空值一律不动）
  sync    write + 把指向不存在文件的键改成检测到的值
  check   有漂移或缺必填项时 exit 1

它只管两件事：_spec-config.json 的文档名与抽件索引。事实表（_facts.json）的值
不自动写入——值只能从手册或规格里读出来，脚本只产出「候选 + 待确认」清单。`,
    `Spec directory init / key-file drift check

usage: node spec-init.mjs <spec dir> [--mode detect|write|sync|check] [--json] [--out <file>] [--lang zh|en]

  detect  report only (default): per key, one of kept / new / drift / pending
  write   fill in keys "missing in config, present in directory" (existing non-empty values are never touched)
  sync    write + rewrite keys that point at missing files to the detected value
  check   exit 1 on drift or a missing required key

It only handles two things: the document names and the extract index in _spec-config.json.
Fact-table (_facts.json) values are never written automatically — a value can only be read
out of a manual or the spec, so the script only produces a "candidates + pending" list.`,
  );
}

function die(msg, code = 2) {
  console.error(msg);
  process.exit(code);
}

// 配置还没读，先按 --lang / SPEC_LANG 定语言；读到 _spec-config.json 后再按 locale.lang 覆盖一次。
let langArg;
let ARGV;
try {
  const noLang = takeLang(process.argv.slice(2));
  langArg = noLang.lang;
  ARGV = noLang.rest;
} catch (err) {
  die(err.message);
}

let t = makeT(resolveLang({ explicit: langArg }));
setConfigLang(t.lang);

function parseArgs(argv) {
  const out = { dir: '', mode: 'detect', json: false, out: '' };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') die(usageText(), 0);
    else if (a === '--json') out.json = true;
    else if (a === '--mode') out.mode = argv[++i] ?? '';
    else if (a.startsWith('--mode=')) out.mode = a.slice(7);
    else if (a === '--out') out.out = argv[++i] ?? '';
    else if (a.startsWith('-')) die(t(`不认识的参数：${a}\n\n${usageText()}`, `unrecognized argument: ${a}\n\n${usageText()}`));
    else rest.push(a);
  }
  out.dir = rest[0] ?? process.cwd();
  if (!MODES.includes(out.mode)) {
    die(t(`--mode 只能是 ${MODES.join(' / ')}，收到「${out.mode}」`, `--mode must be one of ${MODES.join(' / ')} (got "${out.mode}")`));
  }
  if (out.dir === '') die(t('缺少规格目录', 'the spec directory argument is missing'));
  return out;
}

// ── 目录扫描 ────────────────────────────────────────────────────────────────

function listFiles(root, { ext = null, maxDepth = 2 } = {}) {
  const found = [];
  const walk = (dir, depth) => {
    let items;
    try {
      items = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      const p = join(dir, item.name);
      if (item.isDirectory()) {
        if (depth >= maxDepth || isSkippedDir(item.name)) continue;
        walk(p, depth + 1);
      } else if (!ext || item.name.toLowerCase().endsWith(ext)) {
        found.push(p);
      }
    }
  };
  walk(root, 0);
  return found.sort();
}

function readText(file, capBytes = 4 * 1024 * 1024) {
  try {
    const st = statSync(file);
    if (st.size > capBytes) return '';
    return readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  } catch {
    return '';
  }
}

function countOf(text, re) {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  return (text.match(g) || []).length;
}

// 每个候选文档的「长相」：用内容里的结构性标记判断它是什么，而不是只信文件名。
// 文件名可以改，表头与编号前缀改起来成本高，判据更稳。
/**
 * 文档是不是「已退休」：只在 frontmatter 与文首警示条里找，不在正文里扫——正文提到
 * 「V2 已退休」是常见写法，按全文判会把现行规格也标成退休。
 * 退休文档不参与角色推断：已退休的旧版规格常仍留在库中供历史引用解析，
 * 名字与内容都像规格，按体积排序它会压过现行正本。
 */
function isRetired(text) {
  const head = text.split('\n').slice(0, 40).join('\n')
  const statusLine = (head.match(/^\s*(?:状态|status)\s*[:：].*$/gim) || []).join('\n')
  if (/(作废|已退休|已废止|retired|deprecated|superseded|withdrawn)/i.test(statusLine)) return true
  return /本文件已(?:退休|作废|废止)|this (?:file|document) (?:is|has been) (?:retired|withdrawn|superseded)/i.test(head)
}

function profileDoc(file, text, dir) {
  return {
    file,
    // name 只用于文件名正则；对人展示与写进配置的值一律用 rel——
    // 配置里的值通常是相对路径（可带子目录），拿裸文件名去比会天天报「不同」。
    name: basename(file),
    rel: relative(dir, file).split(/[\\/]/).join('/'),
    retired: isRetired(text),
    lines: text.split('\n').length,
    idMatrix: /主矩阵/.test(text) && /反向矩阵/.test(text),
    idLedger: /\|\s*编号\s*\|\s*日期\s*\|/.test(text) && /决策/.test(text),
    idChangelog: /\|\s*轮次\s*\|/.test(text) && /变更|修订/.test(text),
    idGlossary: /\|\s*词\s*\|/.test(text) && /全称/.test(text),
    idReview: /评审|前瞻/.test(text) && /开放问题|未决|风险/.test(text),
    // 「场景」这个词在规格正文里也常出现（「场景与边界」这种小节名），所以带归属列的
    // 文档不算探索纪要——否则一份文档会被同时认成 explore 与 spec。
    idExplore: (/探索|集成边界/.test(text) || /场景/.test(text)) && !/\|\s*归属\s*\|/.test(text),
    // 英文规格表里没有「归属」这两个字，靠表形认：有一列叫 confidence，另有一列叫
    // source / cost / area。实测在真实项目上只在这份真源与台账/术语表上命中，而它们
    // 早就被名字认领走了，所以不改变任何角色的归属（改动前逐份核对过）。
    idSpec:
      /\|\s*归属\s*\|/.test(text) ||
      /规格定义/.test(text) ||
      (/^\|.*\bconfidence\b.*\|/im.test(text) && /^\|.*\b(source|cost|area)\b.*\|/im.test(text)),
    marks: ['✅', '🔵', '📐', '🚫', '🟡'].filter((m) => text.includes(m)),
    fs: countOf(text, /\bFS-\d{1,3}(?:-\d{1,3})?\b/g),
    ev: countOf(text, /\bEV-\d{1,3}\b/g),
    stl: countOf(text, /\bSTL-\d{1,3}(?:-\d{1,3})?\b/g),
    hz: countOf(text, /\bHZ-\d{1,3}\b/g),
    sr: countOf(text, /\bSR-\d{1,3}\b/g),
    pages: countOf(text, /^===== p\d+ =====$/gm),
    sourceHeader: (text.match(/^# 源文件[:：]\s*(.+)$/m) || [])[1] || '',
  };
}

function pickByScore(candidates, scoreFn) {
  let best = null;
  for (const c of candidates) {
    const s = scoreFn(c);
    if (!best || s > best.score) best = { doc: c, score: s };
  }
  return best && best.score > 0 ? best : null;
}

// ── 表头与章节名：把「文档实际怎么写」补进配置 ──────────────────────────────
//
// 判据要认表头词和章节名，认不出就报「没有归属列」「缺少某章节」——报得没错，但报的
// 是「你的写法不在我的词表里」。默认词表已含常见中英文，补齐剩下那部分最省事的办法
// 不是继续往里加词（加不完，且加进默认值等于把一种习惯当规范），而是**看这份文档
// 实际写了什么，把那个词登记到这个项目的配置里**。
//
// 三条自我约束（与 METHODOLOGY 的纪律一致）：
// 1. 只读 docs.spec 这一份。全目录扫表头会误伤：随便一张待办表的 Owner 列都会被认成
//    归属列（实测过，见 DEFECT-CATALOG 里 Owner 那条）。
// 2. 默认词认得出就不提议。已经能用默认词表跑通的项目，配置一个字节都不该变。
// 3. 只提观测到的原词，且只填空：已有非空的词表一律不覆盖，也不做「翻译」。

const HEADING_RE = /^(#{2,4})\s+(.+?)\s*$/;

// 标题与表格表头。只认这两种形状：`##/###/####` 开头的标题，和「上一行不是表格行、
// 下一行是 `|---|` 分隔行」的表格首行。其余一律不猜。
function parseStructure(text) {
  const lines = String(text).split(/\r?\n/);
  const headings = [];
  const tableHeaders = [];
  const isRow = (s) => /^\s*\|/.test(s);
  const cells = (s) => splitCells(s);
  for (let i = 0; i < lines.length; i++) {
    const h = HEADING_RE.exec(lines[i]);
    if (h) {
      const text0 = h[2].trim();
      // 去掉「一、」「2.5」「3)」这类排版编号：编号不是词
      const plain = text0
        .replace(/^[\d.．、)）]+\s*/, '')
        .replace(/^[一二三四五六七八九十]+\s*[、.]\s*/, '')
        .trim();
      headings.push({ level: h[1].length, text: text0, plain });
      continue;
    }
    if (
      isRow(lines[i]) &&
      i + 1 < lines.length &&
      /^\s*\|[\s:|-]*-[\s:|-]*\|?\s*$/.test(lines[i + 1]) &&
      (i === 0 || !isRow(lines[i - 1]))
    ) {
      tableHeaders.push(cells(lines[i]));
    }
  }
  return { headings, tableHeaders };
}

const wordsOf = (value) => (Array.isArray(value) ? value.flat(2).filter((w) => typeof w === 'string') : []);

// 正本表（truthTables）候选：只提「哪张表像正本表」+ 三列列名，**绝不复算规则**。
// 规则猜错比不写更糟：写成「链接用量 ≤ 配置容量」就会让 384 KB 与 512 KB 合法并存，
// 而这正是一条把错误固化成标准的路（见 SKILL §S6.6）。所以 attrs 一律留空，交给人。
const TT_ATTR_COL = /^(字段|属性|项目|参数|attribute|attributes|field|fieldname|property|item)$/i;
const TT_VALUE_COL = /^(值|数值|取值|value|values|amount|size|capacity)$/i;

/**
 * 返回 [{ path:'truthTables.tables', status, value, reason }]
 * 判定：一张表同时有「属性列」与「值列」，至少 2 行数据、至少 2 个不同实体，
 * 且值列里有过半单元格带数字——这是「同一实体的一组属性值」的形状。
 * 区域名取表格上方最近的标题或加粗独行（正本表常写成 **…正本表**）。
 */
function detectTruthTables(files, current) {
  const out = [];
  for (const f of files || []) out.push(...detectTruthTablesIn(f, current));
  return out;
}

function detectTruthTablesIn(specFile, current) {
  if (!specFile || !existsSync(specFile)) return [];
  const lines = readText(specFile).split(/\r?\n/);
  const cells = (l) => splitCells(l);
  const isRow = (l) => /^\s*\|/.test(l);
  const isSep = (l) => /^\s*\|[\s:|-]*-[\s:|-]*\|?\s*$/.test(l);
  const declared = Array.isArray(getPath(current, 'truthTables.tables')) ? getPath(current, 'truthTables.tables') : [];
  const seenKey = new Set(declared.map((d) => `${d && d.doc}|${d && d.section}`));
  const docName = basename(specFile);
  const out = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!isRow(lines[i]) || !isSep(lines[i + 1]) || (i > 0 && isRow(lines[i - 1]))) continue;
    const header = cells(lines[i]);
    const attrIdx = header.findIndex((c) => TT_ATTR_COL.test(c));
    const valueIdx = header.findIndex((c) => TT_VALUE_COL.test(c));
    if (attrIdx < 0 || valueIdx < 0 || attrIdx === valueIdx) continue;
    const entityIdx = attrIdx === 0 ? valueIdx + 1 : 0;
    if (!header[entityIdx]) continue;
    const rows = [];
    for (let j = i + 2; j < lines.length && isRow(lines[j]); j++) rows.push(cells(lines[j]));
    if (rows.length < 2) continue;
    const entities = new Set(rows.map((r) => (r[entityIdx] || '').replace(/[*`]/g, '').trim()).filter(Boolean));
    if (entities.size < 2) continue;
    const withNum = rows.filter((r) => /\d/.test(r[valueIdx] || '')).length;
    if (withNum * 2 < rows.length) continue;
    // 区域名：向上找最近的标题或「加粗独行」
    let section = '';
    for (let k = i - 1; k >= 0 && k >= i - 8; k--) {
      const l = lines[k].trim();
      const h = /^#{1,6}\s+(.*)$/.exec(l);
      if (h) {
        section = h[1].replace(/[*`]/g, '').trim();
        break;
      }
      const b = /^\*\*(.+?)\*\*[:：]?$/.exec(l);
      if (b) {
        section = b[1].replace(/[*`]/g, '').trim();
        break;
      }
    }
    if (!section) continue;
    if (seenKey.has(`${docName}|${section}`)) continue;
    out.push({
      path: 'truthTables.tables',
      status: '新增',
      value: {
        doc: docName,
        section,
        entityCol: header[entityIdx],
        attrCol: header[attrIdx],
        valueCol: header[valueIdx],
        attrs: {},
      },
      reason: t(
        `「${section}」看起来是正本表（${header[entityIdx]}｜${header[attrIdx]}｜${header[valueIdx]}，${rows.length} 行、${entities.size} 个实体）——已登记表与列名，**复算规则留空**：每条属性该用 pow2／sum／ceil／eq 哪一条只有你知道，猜错会把错误当标准`,
        `"${section}" looks like a source-of-truth table (${header[entityIdx]} | ${header[attrIdx]} | ${header[valueIdx]}, ${rows.length} rows, ${entities.size} entities) — table and columns registered, **recompute rules left empty**: only you can say whether an attribute is pow2 / sum / ceil / eq, and a wrong guess turns a bug into the standard`,
      ),
    });
  }
  return out;
}

// 候选词一律写成「表头/标题里实际出现的那个词」，不做翻译、不做归一化：
// 配置里存什么，人一眼就能在文档里搜到。
const ATTR_CANDIDATE = /^(owner|owners|owner\(s\)|attribution|attributed\s+to|responsible|owned\s+by|归属人?|责任人?|负责人)$/i;
// 「像规格表」的旁证：同一张表里还得有代价/证据类列，否则普通待办表也会中招。
const SPEC_SHAPE = /置信|confidence|来源|source|代价|cost|面积|area|价格|price|引脚|pin|汇总|total|需求|requirement/i;
const OPEN_CANDIDATE = /^(open\s+(questions?|issues?|items?)|pending\s+(questions?|issues?)|questions?\s+to\s+(resolve|decide)|unresolved|unknowns?|to\s+decide|tbd|待定(事项)?|遗留问题|问题清单)$/i;
const ROUND_NEIGHBOR = /变更|改动|差异|轮次|change|revision|diff/i;
const ROUND_CANDIDATE = /^(iteration|iter|cycle|wave|sprint|pass|round\s*#?)$/i;

// 内置词表没覆盖、但这张表能认的章节写法。窄是故意的：认不出的标题留给「保持」，
// 让配错的分组留在人眼前，而不是靠猜把它们藏起来。
const SECTION_ALIASES = {
  'SC-01': ['scope and', 'intended use', 'use case', 'user stor', 'functional need', 'what it must do', '功能需求'],
  'SC-02': ['compute', 'throughput', 'target platform', 'controller', 'mcu', 'soc', '算力预算'],
  'SC-03': ['memory map', 'ram', 'rom', 'nvm', 'ddr', 'nonvolatile', '存储预算'],
  'SC-04': ['front end', 'actuator', 'sensor', 'drive stage', 'analog front', '外设预算'],
  'SC-05': ['bus budget', 'can ', 'lin ', 'uart', 'spi', 'i2c', 'wireless', '通信预算'],
  'SC-06': ['functional safety', 'cybersecurity', 'security concept', 'safety concept', '安全概念'],
  'SC-07': ['bom cost', 'cost budget', 'roll-up', 'rollup', 'area budget', 'totals', '预算汇总'],
  'SC-08': ['assumption', 'risk', 'questions', 'to be decided', '未决事项', '风险与假设'],
};

/**
 * 对比「文档实际写法」与「当前生效词表」，产出要补进配置的词。
 * 返回 [{ path, status, value, reason }]：
 *   status = '新增'（配置里没有，写进去）/ '保持'（默认词已认得出，什么都不做）
 * path 是配置里的点号路径，value 是数组（与配置结构一致）。
 */
function detectVocabulary(docs, current, specName) {
  const proposals = [];
  const spec = specName ? docs.find((d) => d.name === specName) : null;
  if (!spec) return proposals;
  const { headings, tableHeaders } = parseStructure(readText(spec.file));
  const h2h4 = headings.filter((h) => h.level >= 2 && h.level <= 4);
  const eff = (key) => {
    const cur = wordsOf(getPath(current, `audit.headers.${key}`));
    return cur.length > 0 ? cur : wordsOf(DEFAULTS.audit.headers[key]);
  };
  const has = (list, text) => list.some((w) => String(w) && text.toLowerCase().includes(String(w).toLowerCase()));

  // ① 归属列
  const attr = eff('attribution');
  const attrSeen = tableHeaders.some((cells) => cells.some((c) => has(attr, c)));
  if (!attrSeen) {
    const found = new Set();
    for (const cells of tableHeaders) {
      const looksSpec = cells.some((c) => SPEC_SHAPE.test(c));
      if (!looksSpec) continue;
      for (const c of cells) if (ATTR_CANDIDATE.test(c)) found.add(c);
    }
    if (found.size === 1) {
      const word = [...found][0];
      proposals.push({
        path: 'audit.headers.attribution',
        status: '新增',
        value: [...attr, word],
        reason: t(
          `文档的规格表用「${word}」当归属列，默认词表（${attr.join(' / ')}）认不出——补进配置，否则 AT-01 会报「没有归属列」`,
          `the spec tables use "${word}" as the attribution column; the default vocabulary (${attr.join(' / ')}) does not recognise it — add it to the config, otherwise AT-01 reports "no attribution column"`
        ),
      });
    }
  }

  // ② 开放问题章节
  const openWords = eff('openSection');
  if (!h2h4.some((h) => has(openWords, h.text))) {
    const hit = h2h4.find((h) => OPEN_CANDIDATE.test(h.plain));
    if (hit) {
      proposals.push({
        path: 'audit.headers.openSection',
        status: '新增',
        value: [...openWords, hit.plain],
        reason: t(
          `文档的开放问题章节叫「${hit.plain}」，默认词表认不出——补进配置，否则 OP-01 会报「没有开放问题章节」`,
          `the open-questions section is called "${hit.plain}"; the default vocabulary does not recognise it — add it to the config, otherwise OP-01 reports "no open-questions section"`
        ),
      });
    }
  }

  // ③ 修订表的轮次列（进化成 Iteration / Wave 这类写法时才提）
  const roundWords = eff('round');
  const roundSeen = tableHeaders.some((cells) => cells.some((c) => has(roundWords, c)));
  if (!roundSeen) {
    const hit = tableHeaders
      .filter((cells) => cells.some((c) => ROUND_NEIGHBOR.test(c)))
      .map((cells) => cells.find((c) => ROUND_CANDIDATE.test(c)))
      .filter(Boolean);
    if (hit.length > 0 && new Set(hit).size === 1) {
      proposals.push({
        path: 'audit.headers.round',
        status: '新增',
        value: [...roundWords, hit[0]],
        reason: t(
          `变更表的轮次列叫「${hit[0]}」，默认词表（${roundWords.join(' / ')}）认不出——补进配置，否则 RS 类规则认不出轮次`,
          `the revision table calls its round column "${hit[0]}"; the default vocabulary (${roundWords.join(' / ')}) does not recognise it — add it to the config, otherwise the RS rules cannot see the round column`
        ),
      });
    }
  }

  // ④ 必备章节的别名（SC-01…08）。只在「默认词 + 本项目已配的词」都认不出时有话说，
  //    且一个标题同时命中两组时不猜——两组都像的时候，选哪一个都不比人准。
  for (const group of SECTION_GROUPS) {
    const extra = wordsOf(getPath(current, `audit.sectionWords.${group.id}`));
    const re = sectionGroupRe(group, extra);
    if (h2h4.some((h) => re.test(h.text))) continue;
    const aliases = SECTION_ALIASES[group.id] || [];
    const candidates = h2h4.filter((h) => aliases.some((w) => h.text.toLowerCase().includes(w.toLowerCase())));
    if (candidates.length === 0) continue;
    const ambiguous = SECTION_GROUPS.filter(
      (g) => g.id !== group.id && (SECTION_ALIASES[g.id] || []).some((w) => candidates[0].text.toLowerCase().includes(w.toLowerCase())),
    );
    if (ambiguous.length > 0) continue;
    proposals.push({
      path: `audit.sectionWords.${group.id}`,
      status: '新增',
      value: [...extra, candidates[0].plain],
      reason: t(
        `「${candidates[0].text}」看起来是「${group.zh}」那一章，但默认词表认不出——补进 audit.sectionWords.${group.id}，否则 SC-0${group.id.slice(-1)} 会报缺章`,
        `"${candidates[0].text}" looks like the "${group.en}" section, but the default vocabulary does not recognise it — add it to audit.sectionWords.${group.id}, otherwise SC-0${group.id.slice(-1)} reports a missing section`
      ),
    });
  }

  // 配置里已经有非空词表 = 人已经表过态。脚本不覆盖它，只把「还差哪个词」摆出来
  // ——「脚本把用户手调的词表改回自己的看法」是这类工具最坏的失败方式。
  return proposals.map((p) => {
    const cur = wordsOf(getPath(current, p.path));
    if (cur.length === 0) return p;
    const missing = p.value.filter((w) => !cur.includes(w));
    return {
      ...p,
      status: '待确认',
      reason: t(
        `${p.path} 里已经写了 ${cur.join(' / ')}，脚本不覆盖；要加就手动补 ${missing.join(' / ') || '（无）'}`,
        `${p.path} already lists ${cur.join(' / ')}; the script does not overwrite it — add ${missing.join(' / ') || '(nothing)'} by hand if you want it`
      ),
    };
  });
}

// ── 角色推断 ────────────────────────────────────────────────────────────────

function inferRoles(dir, docs) {
  const out = {};
  const claim = new Set();
  const conflicts = [];
  // 退休文档不进角色池：它们名字像、内容像，但已经不是任何角色的现行真源。
  const live = docs.filter((d) => !d.retired);

  const take = (key, hit, reason) => {
    if (!hit) return;
    // 一份文档只能占一个角色。认领要是不设限，目录里只有一份文档时它会被同时填成
    // docs.spec 和 docs.explore，而后者会让 impact 把规格正文当「历史文档」降级、
    // 也让 GL-01 之类按历史口径少报——错得很安静。
    if (claim.has(hit.doc.file)) {
      const takenBy = Object.entries(out).find(([, v]) => v.value === hit.doc.rel)?.[0] ?? '?';
      conflicts.push({ key, file: hit.doc.rel, takenBy });
      return;
    }
    out[key] = { value: hit.doc.rel, reason, confidence: hit.score >= 4 ? 'high' : 'medium' };
    claim.add(hit.doc.file);
  };

  // 文件名优先（命中就给满分），内容标记兜底。矩阵必须先认，否则它会被当成需求真源。
  // 同名族里怎么选：按内容指标（FS/EV/STL 编号密度），不要按文件体积——
  // 「信息安全核心规格」和「功能安全核心规格」名字只差两个字，体积大不等于它是需求真源。
  const nameHit = (re) => live.filter((d) => re.test(d.name));
  const byName = (re, scorer = null) => {
    const pool = nameHit(re);
    if (pool.length === 0) return null;
    if (pool.length === 1) return { doc: pool[0], score: 6 };
    const ranked = [...pool].sort((a, b) => (scorer ? scorer(b) - scorer(a) : b.lines - a.lines));
    return { doc: ranked[0], score: 5, ambiguous: pool.map((d) => d.rel) };
  };

  // 两条证据链分两轮走：**先按文件名扫一遍所有角色，再按内容扫一遍**。
  // 逐角色「名字或内容」地试会出一个反直觉的结果——内容命中（分 2）先占了文件，
  // 名字命中（分 6）就说「已被占用」。实测：一份叫「20_规格定义.md」、正文带「场景」
  // 小节的文档会先被认成 docs.explore，然后 docs.spec 报冲突并留空。文件名是作者
  // 直接写的意图，比小节名这种间接证据强，所以名字这一轮必须整体在前。
  const ROLES = [
    {
      key: 'trace.matrix',
      name: /追溯矩阵/,
      content: () => pickByScore(live.filter((d) => d.idMatrix), () => 3),
      reason: t('含「主矩阵 / 反向矩阵」两份表', 'holds both a "main matrix" and a "reverse matrix" table'),
    },
    {
      key: 'trace.requirements',
      name: /核心规格/,
      nameScore: (d) => (d.idMatrix ? -1 : d.fs),
      content: () => pickByScore(live.filter((d) => d.fs > 5 && !d.idMatrix), (d) => d.fs),
      reason: t('FS 编号最多的一份，且不是追溯矩阵', 'the document with the most FS IDs that is not the trace matrix'),
    },
    {
      key: 'trace.evidence',
      name: /证据包/,
      nameScore: (d) => (d.idMatrix ? -1 : d.ev),
      content: () => pickByScore(live.filter((d) => d.ev > 2 && !d.idMatrix), (d) => d.ev),
      reason: t('EV 编号最多的一份', 'the document with the most EV IDs'),
    },
    {
      key: 'trace.tests',
      name: /测试库|STL/,
      nameScore: (d) => d.stl,
      content: () => pickByScore(live.filter((d) => d.stl > 2), (d) => d.stl),
      reason: t('STL 用例编号最多的一份', 'the document with the most STL case IDs'),
    },
    {
      key: 'trace.hazards',
      name: /HARA|危害/,
      nameScore: (d) => d.hz + d.sr,
      content: () => pickByScore(live.filter((d) => d.hz > 2 && d.sr > 0), (d) => d.hz + d.sr),
      reason: t('HZ 与 SR 同时出现的一份（SR→HZ 的权威）', 'the one document carrying both HZ and SR (authoritative for SR→HZ)'),
    },
    {
      key: 'docs.ledger',
      name: /决策台账/,
      content: () => pickByScore(live.filter((d) => d.idLedger), () => 3),
      reason: t('表头是「编号 / 日期 / 决策 / 依据」', 'header is "ID / date / decision / basis"'),
    },
    {
      key: 'docs.changelog',
      name: /变更史/,
      content: () => pickByScore(live.filter((d) => d.idChangelog), () => 3),
      reason: t('表头是「轮次 / 改了什么 / 为什么」', 'header is "round / what changed / why"'),
    },
    {
      key: 'docs.glossary',
      name: /术语|缩语/,
      content: () => pickByScore(live.filter((d) => d.idGlossary), () => 3),
      reason: t('表头是「词 / 全称 / 定义」', 'header is "term / full name / definition"'),
    },
    {
      key: 'docs.review',
      name: /评审|前瞻/,
      content: () => pickByScore(live.filter((d) => d.idReview && !d.idLedger), () => 2),
      reason: t('含评审预判与开放问题', 'contains review predictions and open questions'),
    },
    {
      key: 'docs.explore',
      name: /探索/,
      content: () => pickByScore(live.filter((d) => d.idExplore), () => 2),
      reason: t('含场景矩阵与集成边界', 'contains a scenario matrix and integration boundaries'),
    },
    {
      key: 'docs.spec',
      name: /规格定义/,
      content: () => pickByScore(live.filter((d) => d.idSpec), () => 2),
      reason: t('含规格表（归属列，或「置信度 + 来源/代价」两列）', 'contains the spec table (an attribution column, or the confidence + source/cost pair)'),
    },
  ];

  for (const role of ROLES) take(role.key, byName(role.name, role.nameScore ?? null), role.reason);
  for (const role of ROLES) {
    if (role.key in out) continue;
    const hit = role.content();
    take(role.key, hit && !claim.has(hit.doc.file) ? hit : null, role.reason);
  }

  return { roles: out, conflicts };
}

// 抽件目录：目录里有带「===== pN =====」页标记的文本，就算原文抽件。
// 索引条目的 match 从抽件自己的「# 源文件:」行取，取不到就用文件名的词干。
function inferExtracts(dir) {
  const candidates = [];
  // 候选目录最多下探两层（product-spec/src/extracts 这种布局很常见），逐层跳过备份类目录。
  const subdirs = [];
  const collect = (d, depth) => {
    let items = [];
    try {
      items = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (!item.isDirectory() || isSkippedDir(item.name)) continue;
      const p = join(d, item.name);
      subdirs.push(p);
      if (depth < 2) collect(p, depth + 1);
    }
  };
  collect(dir, 1);
  for (const d of [dir, ...subdirs]) {
    // maxDepth 0：只认「直接躺在这一层」的抽件。放宽到下一层会让上一级也数到同一批文件，
    // 于是父目录和子目录同时成为候选、配置里写进去的是父目录，索引就落到错的地方。
    const files = listFiles(d, { ext: '.txt', maxDepth: 0 }).filter((f) => /^===== p\d+ =====$/m.test(readText(f, 2 * 1024 * 1024)));
    if (files.length === 0) continue;
    const documents = files.map((f) => {
      const head = (readText(f, 64 * 1024).match(/^# 源文件[:：]\s*(.+)$/m) || [])[1] || '';
      const stem = basename(f).replace(/\.(txt|md)$/i, '');
      return { match: (head || stem).trim(), file: basename(f) };
    });
    // 打分：抽件数量是主要信号；名字像「抽件目录」、且不是规格目录本身，各加一档。
    // 不加这两档的话，规格根目录只要散落几份 .txt 就会把真正的 extracts/ 压掉。
    // 用相对规格目录的路径，不能只用 basename：src/extracts 写成 extracts 就指错了地方。
    const rel = d === dir ? '.' : relative(dir, d).split('\\').join('/');
    const score = documents.length * 10 + (/extract|抽件|原文|source/i.test(basename(d)) ? 1 : 0) + (d === dir ? 0 : 1);
    candidates.push({ dir: rel, documents, score });
  }
  return candidates.sort((a, b) => b.score - a.score)[0] || null;
}

// PSIRT 记录库：目录名形如 PSIRT-2026-001，记录库就是它的上一级。
function inferPsirt(dir) {
  const found = [];
  const walk = (d, depth) => {
    let items = [];
    try {
      items = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (!item.isDirectory() || isSkippedDir(item.name)) continue;
      const p = join(d, item.name);
      if (/^PSIRT-\d{4}-\d{3}$/.test(item.name)) found.push(p);
      else if (depth < 3) walk(p, depth + 1);
    }
  };
  walk(dir, 0);
  if (found.length === 0) return null;
  const root = dirname(found[0]);
  const indexFile = readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.toLowerCase().endsWith('.md') && /PSIRT/i.test(d.name))
    .map((d) => d.name)[0];
  return { dir: relative(dir, root).split(/[\\/]/).join('/') || '.', index: indexFile || '', cases: found.length };
}

// ── 现状读取 ────────────────────────────────────────────────────────────────

function getPath(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
}

function setPath(obj, dotted, value) {
  const parts = dotted.split('.');
  let cur = obj;
  for (const k of parts.slice(0, -1)) {
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = value;
}

const REQUIRED = ['docs.spec', 'docs.ledger'];

// 「配置里写的东西」是否真的落在目录里：文档名相对规格目录，路径型的再加一层判定。
function resolveConfigured(dir, value) {
  if (!value) return null;
  const p = isAbsolute(value) ? value : join(dir, value);
  return existsSync(p) ? p : null;
}

// ── 主流程 ──────────────────────────────────────────────────────────────────

function main() {
  const args = parseArgs(ARGV);
  const dir = resolve(args.dir);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) die(t(`规格目录不存在：${dir}`, `spec directory does not exist: ${dir}`));

  const cfgPath = join(dir, CONFIG_FILENAME);
  let current = {};
  let currentNote = '';
  if (existsSync(cfgPath)) {
    try {
      current = JSON.parse(readText(cfgPath) || '{}');
    } catch (err) {
      die(
        t(
          `${CONFIG_FILENAME} 不是合法 JSON（${err.message}）——先修好它，否则下面全是在猜`,
          `${CONFIG_FILENAME} is not valid JSON (${err.message}) — fix it first, otherwise everything below is guesswork`
        )
      );
    }
  } else {
    currentNote = t(`目录里还没有 ${CONFIG_FILENAME}`, `no ${CONFIG_FILENAME} in this directory yet`);
  }

  // 配置文件里可能写了 locale.lang：读到了就再定一次语言（--lang / SPEC_LANG 仍压过它）。
  t = makeT(resolveLang({ explicit: langArg, config: current }));
setConfigLang(t.lang);

  const docs = listFiles(dir, { ext: '.md', maxDepth: 2 }).map((f) => profileDoc(f, readText(f), dir));
  const inferred = inferRoles(dir, docs);
  const detected = inferred.roles;
  const conflicts = inferred.conflicts;
  const extracts = inferExtracts(dir);
  const psirt = inferPsirt(dir);

  if (extracts) {
    detected['extracts.dir'] = {
      value: extracts.dir,
      reason: t(`目录里有 ${extracts.documents.length} 份带页标记的原文抽件`, `the directory holds ${extracts.documents.length} source extract(s) with page markers`),
      confidence: 'high',
    };
    if (extracts.dir !== '.') {
      detected['extracts.index'] = { value: '_extract_index.json', reason: t('抽件索引文件名（缺了就用默认名）', 'name of the extract index file (the default is used when missing)'), confidence: 'medium' };
    }
  }
  if (psirt) {
    detected['psirt.dir'] = {
      value: psirt.dir,
      reason: t(`目录里有 ${psirt.cases} 个 PSIRT-YYYY-NNN 案件目录`, `the directory holds ${psirt.cases} PSIRT-YYYY-NNN case folder(s)`),
      confidence: 'high',
    };
    if (psirt.index) {
      detected['psirt.index'] = {
        value: psirt.index,
        reason: t('记录库那一级有一份带 PSIRT 的 md，多半是索引层', 'the record root holds a PSIRT-named markdown file, most likely the index layer'),
        confidence: 'medium',
      };
    }
  }

  // 逐键对账
  const rows = [];
  const keys = new Set([...Object.keys(detected), ...REQUIRED]);
  for (const key of [...keys].sort()) {
    const cur = getPath(current, key);
    const det = detected[key];
    const curStr = typeof cur === 'string' ? cur : '';
    if (curStr && det && curStr === det.value) {
      rows.push({ key, status: '保持', current: curStr, detected: det.value, reason: det.reason });
    } else if (curStr && !resolveConfigured(dir, curStr)) {
      rows.push({
        key,
        status: '漂移',
        current: curStr,
        detected: det ? det.value : '',
        reason: det
          ? t(
              `配置指向的文件不在目录里，检测到 ${det.value}（${det.reason}）`,
              `the configured file is not in the directory; detected ${det.value} (${det.reason})`
            )
          : t('配置指向的文件不在目录里，也没检测到替代项', 'the configured file is not in the directory and no replacement was detected'),
      });
    } else if (!curStr && det) {
      rows.push({ key, status: '新增', current: '', detected: det.value, reason: det.reason });
    } else if (curStr && det) {
      // 两边都指向真实文件但不一致：这不该被悄悄算成「保持」。
      // 谁的判断更可信由人定，脚本只把分歧摆出来。
      rows.push({
        key,
        status: '不同',
        current: curStr,
        detected: det.value,
        reason: t(
          `配置写 ${curStr}，按内容看更像 ${det.value}（两者都在，按配置为准）`,
          `config says ${curStr}; by content it looks more like ${det.value} (both exist, the config wins)`
        ) +
          (det.ambiguous && det.ambiguous.length > 1
            ? t(
                `；同名族还有 ${det.ambiguous.filter((n) => n !== det.value).join('、')}`,
                `; the same-name family also has ${det.ambiguous.filter((n) => n !== det.value).join(', ')}`
              )
            : ''),
      });
    } else if (curStr) {
      rows.push({
        key,
        status: '保持',
        current: curStr,
        detected: curStr,
        reason: t('配置有值、文件在，检测没给出更好的候选', 'the config has a value and the file exists; detection found nothing better'),
      });
    } else {
      rows.push({
        key,
        status: '待确认',
        current: '',
        detected: '',
        reason: t(
          `没推断出来${REQUIRED.includes(key) ? '（这一项是必填，得人工填）' : ''}`,
          `could not infer it${REQUIRED.includes(key) ? ' (required key — fill it in by hand)' : ''}`
        ),
      });
    }
  }

  // 抽件索引里指向不存在文件的条目
  const indexIssues = [];
  const exDir = getPath(current, 'extracts.dir') || (extracts ? extracts.dir : '');
  const exIndex = getPath(current, 'extracts.index') || '_extract_index.json';
  if (exDir) {
    const idxPath = join(dir, exDir, exIndex);
    if (existsSync(idxPath)) {
      try {
        const raw = JSON.parse(readText(idxPath));
        const list = Array.isArray(raw) ? raw : raw.documents || [];
        for (const item of list) {
          if (!item || !item.file) continue; // file 留空 = 认得来源但没有抽件，属正常
          if (!existsSync(join(dir, exDir, String(item.file)))) {
            indexIssues.push({ kind: 'no-file', file: join(exDir, exIndex), entry: String(item.match || ''), missing: String(item.file) });
          }
        }
      } catch (err) {
        indexIssues.push({
          kind: 'bad-json',
          file: join(exDir, exIndex),
          entry: t('(整个索引)', '(whole index)'),
          missing: t(`不是合法 JSON：${err.message}`, `not valid JSON: ${err.message}`),
        });
      }
    } else if (extracts) {
      indexIssues.push({
        kind: 'no-index',
        file: join(exDir, exIndex),
        entry: t('(整个索引)', '(whole index)'),
        missing: t('索引文件不存在，但目录里有抽件', 'the index file is missing although the directory holds extracts'),
      });
    }
  }

  // 事实表：只产出候选，不写值
  const factsCandidates = collectFactCandidates(docs, dir);

  // 表头与章节名：只在默认词认不出时有话说（见 detectVocabulary 的三条约束）
  // 配置可能还没有 docs.spec（首跑）：那份值时来自本轮检测，用 detected 兜底。
  const vocabulary = detectVocabulary(docs, current, getPath(current, 'docs.spec') || detected['docs.spec']?.value || '');
  const vocabAdded = vocabulary.filter((v) => v.status === '新增');
  const truthTables = detectTruthTables(
    (() => {
      const name = getPath(current, 'docs.spec') || detected['docs.spec']?.value || '';
      const d = name ? docs.find((x) => x.name === name) : null;
      // docs.spec 还没定时（新项目第一次跑）退回「目录里所有 .md」：
      // 正本表的形状够窄（属性列 + 值列 + ≥2 实体 + 值里有数字），不太会误伤；
      // 而只认 docs.spec 会让全新项目第一次跑永远提不出候选，等于这条机制只对老项目有效。
      if (d) return [d.file];
      return docs
        .filter((x) => x.file && /\.md$/i.test(x.file) && !/^_/.test(x.name || ''))
        .map((x) => x.file);
    })(),
    current,
  );

  // 落盘
  const touched = [];
  let indexTouched = [];
  let indexPathWritten = '';
  let factsSkeletonWritten = '';
  const wantWrite = args.mode === 'write' || args.mode === 'sync';
  if (wantWrite) {
    const next = JSON.parse(JSON.stringify(current));
    // 档位登记表只在项目真的用了标记时才补：一份没用标记的文档不需要档位说明。
    // 空数组（audit.profiles / audit.specDocs）一律不写——它们本来就是默认值，
    // 写进配置只会让人以为那里缺东西要填。
    const MARKS = {
      '✅': t('已定，有外部证据可查', 'settled, with external evidence to check'),
      '🔵': t('方向已定，待外部输入', 'direction settled, awaiting external input'),
      '📐': t('推演（非需求），待实测或待核', 'inferred (not a requirement), awaiting measurement or verification'),
      '🚫': t('未取得（缺输入，当前不可承诺）', 'not obtained (missing input, cannot be promised yet)'),
      '🟡': t('已实现，证据未闭环', 'implemented, evidence not yet closed'),
    }
    const usedMarks = Object.keys(MARKS).filter((m) => docs.some((d) => d.marks.includes(m)))
    if (usedMarks.length > 0 && !getPath(next, 'confidence.marks')) {
      const table = {}
      for (const m of usedMarks) table[m] = MARKS[m]
      setPath(next, 'confidence.marks', table)
    }
    if (usedMarks.length > 0 && !getPath(next, 'confidence.requiredMarks')) {
      setPath(next, 'confidence.requiredMarks', usedMarks)
    }
    for (const row of rows) {
      if (row.status === '新增' || (row.status === '漂移' && args.mode === 'sync' && row.detected)) {
        setPath(next, row.key, row.detected);
        touched.push(row.key);
      }
    }
    // 词表只填空：已有非空词表说明人已经表过态，脚本不再往里加（加的另一个可能是把
    // 「这一列叫什么」改成脚本的看法——那不是它的职权）。要加就由人自己加。
    for (const v of vocabAdded) {
      const cur = getPath(next, v.path);
      if (Array.isArray(cur) ? cur.length > 0 : cur !== undefined && cur !== '') continue;
      setPath(next, v.path, v.value);
      touched.push(v.path);
    }
    // 正本表：只登记「表 + 列名」，attrs 留空（规则必须人定）。已声明的同 doc+section 不再重复写。
    for (const tt of truthTables) {
      const list = Array.isArray(getPath(next, 'truthTables.tables')) ? getPath(next, 'truthTables.tables') : [];
      if (list.some((d) => d && d.doc === tt.value.doc && d.section === tt.value.section)) continue;
      setPath(next, 'truthTables.tables', [...list, tt.value]);
      touched.push(`truthTables.tables（${tt.value.section}）`);
    }
    if (touched.length > 0) {
      next._generated = {
        by: 'product-spec-audit/skills/product-spec-define/scripts/spec-init.mjs',
        schema: 1,
        note: t(
          '本文件里由脚本补的键只在本对象标了来源；值一旦被手改，脚本不再覆盖它（只有 sync 会修指向不存在文件的键）。',
          'Keys filled in by the script are attributed only here; once you edit a value by hand the script stops overwriting it (only sync repairs keys that point at missing files).'
        ),
        lastRun: new Date().toISOString(),
      };
      writeFileSync(cfgPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    }
    // 事实表也属于关键文件：没有它，fact-guard 的实体检查无从下手。
    // 只建空骨架，不猜任何值（值一律由「事实表候选」给人看，人不点头就不写）。
    const factsFile = getPath(next, 'docs.facts') || '_facts.json';
    const factsPath = join(dir, factsFile);
    if (!existsSync(factsPath)) {
      const skeleton = {
        _comment: t(
          '事实表。entities 里只登记「会被多份文档引用」的实体；每个字段的含义见 facts.example.json 的注释。本文件是 spec-init 建的空骨架，值需要人确认后手工填。',
          'Fact table. entities registers only entities that more than one document references; see the comments in facts.example.json for the meaning of each field. This file is an empty skeleton created by spec-init — a human must confirm the values and fill them in by hand.'
        ),
        entities: {},
        addressMap: {},
        capacities: {},
        numbering: { pointerWords: ['指针', '详见', '参见', '见', '→'], families: [] },
        _generated: {
          by: 'product-spec-audit/skills/product-spec-define/scripts/spec-init.mjs',
          schema: 1,
          note: t('空骨架：只有键名，没有值。填了什么才算查什么。', 'Empty skeleton: key names only, no values. Only what you fill in gets checked.'),
          lastRun: new Date().toISOString(),
        },
      };
      writeFileSync(factsPath, `${JSON.stringify(skeleton, null, 2)}\n`, 'utf8');
      factsSkeletonWritten = factsPath;
    }
    // 抽件索引也属于「关键文件」：目录里有抽件、索引里没登记，等于没有索引。
    // 只增不删：已经写好的条目（含 file 留空的「认得来源但没有抽件」）一律保留。
    const dirNow = getPath(next, 'extracts.dir') || '';
    const idxNow = getPath(next, 'extracts.index') || '_extract_index.json';
    if (dirNow && extracts && extracts.documents.length > 0) {
      const idxPath = join(dir, dirNow, idxNow);
      let existing = { documents: [] };
      if (existsSync(idxPath)) {
        try {
          const raw = JSON.parse(readText(idxPath));
          existing = Array.isArray(raw) ? { documents: raw } : raw;
        } catch {
          existing = { documents: [] };
        }
      }
      if (!Array.isArray(existing.documents)) existing.documents = [];
      const known = new Set(existing.documents.map((d) => String(d && d.file ? d.file : '')));
      const addedEntries = [];
      for (const doc of extracts.documents) {
        if (known.has(doc.file)) continue;
        existing.documents.push({ match: doc.match, file: doc.file });
        addedEntries.push(doc.file);
      }
      indexTouched = addedEntries;
      if (addedEntries.length > 0 || !existsSync(idxPath)) {
        if (!existsSync(dirname(idxPath))) mkdirSync(dirname(idxPath), { recursive: true });
        writeFileSync(idxPath, `${JSON.stringify(existing, null, 2)}\n`, 'utf8');
        indexPathWritten = idxPath;
      }
    }
  }

  const drift = rows.filter((r) => r.status === '漂移');
  const added = rows.filter((r) => r.status === '新增');
  const pending = rows.filter((r) => r.status === '待确认');
  const differs = rows.filter((r) => r.status === '不同');
  const missingRequired = REQUIRED.filter((k) => !getPath(current, k) && !added.some((r) => r.key === k));
  // 刚落盘写好的索引，之前那条「索引不存在」的提示就没意义了
  // （按 kind 判定，不看文案：文案会随 --lang 变）。
  const indexIssuesNow = indexPathWritten
    ? indexIssues.filter((it) => it.kind !== 'no-index' && it.kind !== 'bad-json')
    : indexIssues;

  if (args.out) {
    const md = renderCandidatesMarkdown(factsCandidates);
    writeFileSync(resolve(args.out), md, 'utf8');
  }

  if (args.json) {
    console.log(
      JSON.stringify(
        { dir, config: cfgPath, mode: args.mode, note: currentNote, rows, vocabulary, indexIssues: indexIssuesNow, indexTouched, indexPathWritten, factsSkeletonWritten, factsCandidates, truthTables, touched, exitCode: 0 },
        null,
        2
      )
    );
  } else {
    const p = [];
    p.push(t(`关键文件检查：${dir}`, `key-file check: ${dir}`));
    if (currentNote) p.push(currentNote);
    p.push('');
    p.push(t('键                          状态      配置值 → 检测值', `  ${'key'.padEnd(26)} ${'status'.padEnd(8)} configured → detected`));
    for (const r of rows) {
      const from = r.current || t('（空）', '(empty)');
      const to = r.status === '保持' ? '' : ` → ${r.detected || t('（留空）', '(left blank)')}`;
      p.push(`  ${r.key.padEnd(26)} ${statusText(r.status).padEnd(STATUS_COL())} ${from}${to}`);
      if (r.status !== '保持') p.push(`${' '.repeat(REASON_INDENT())}${r.reason}`);
    }
    if (vocabulary.length > 0) {
      p.push('');
      p.push(
        t(
          '表头与章节名（只查 docs.spec；默认词认不出时才提）：',
          'header words and section names (docs.spec only; proposed only when the default vocabulary misses):',
        ),
      );
      for (const v of vocabulary) {
        p.push(`  ${v.path.padEnd(26)} ${statusText(v.status).padEnd(STATUS_COL())} ${v.value.join(' / ')}`);
        p.push(`${' '.repeat(REASON_INDENT())}${v.reason}`);
      }
    }
    if (truthTables.length > 0) {
      p.push('');
      p.push(
        t(
          '正本表候选（只登记表与列名，复算规则留空交给人）：',
          'source-of-truth table candidates (table and columns only; recompute rules left empty for a human):',
        ),
      );
      for (const tt of truthTables) {
        p.push(`  ${tt.value.section}  ${statusText(tt.status).padEnd(STATUS_COL())} ${tt.value.entityCol} | ${tt.value.attrCol} | ${tt.value.valueCol}`);
        p.push(`${' '.repeat(REASON_INDENT())}${tt.reason}`);
      }
    }
    if (indexIssuesNow.length > 0) {
      p.push('');
      p.push(t('抽件索引：', 'extract index:'));
      for (const it of indexIssuesNow) p.push(t(`  ${it.file} 里「${it.entry}」→ ${it.missing}`, `  ${it.file}: "${it.entry}" → ${it.missing}`));
    }
    if (factsCandidates.entities.length > 0 || factsCandidates.addresses.length > 0) {
      p.push('');
      p.push(
        t(
          `事实表候选（不写入，值必须人工确认）：地址字面量 ${factsCandidates.addresses.length} 组、实体样 token ${factsCandidates.entities.length} 个` +
            (args.out ? `，明细写到 ${resolve(args.out)}` : '；加 --out <文件> 可导出明细'),
          `fact-table candidates (not written; a human must confirm the values): ${factsCandidates.addresses.length} address literal group(s), ${factsCandidates.entities.length} entity-like token(s)` +
            (args.out ? `; details written to ${resolve(args.out)}` : '; add --out <file> to export the details'),
        )
      );
      for (const a of factsCandidates.addresses.slice(0, 5)) {
        p.push(t(`  ${a.value}  ${a.occurrences} 处  首个出处 ${a.first.file}:${a.first.line}`, `  ${a.value}  ${a.occurrences} hit(s)  first seen ${a.first.file}:${a.first.line}`));
      }
    }
    p.push('');
    if (touched.length > 0) p.push(t(`已写入 ${cfgPath}：${touched.join('、')}`, `wrote ${cfgPath}: ${touched.join(', ')}`));
    else if (wantWrite) p.push(t(`没有需要补的键（${cfgPath} 未改）`, `no key needed filling (${cfgPath} unchanged)`));
    else {
      p.push(
        t(
          '只报告，没改文件（加 --mode write 只补空缺，--mode sync 连漂移一起修）',
          'report only, no file changed (add --mode write to fill blanks, --mode sync to repair drift as well)'
        )
      );
    }
    if (indexPathWritten) {
      p.push(
        indexTouched.length > 0
          ? t(
              `已写入 ${indexPathWritten}：新增 ${indexTouched.length} 条（${indexTouched.join('、')}）`,
              `wrote ${indexPathWritten}: ${indexTouched.length} new entry/entries (${indexTouched.join(', ')})`
            )
          : t(`已写入 ${indexPathWritten}：空索引`, `wrote ${indexPathWritten}: empty index`)
      );
    }
    if (factsSkeletonWritten) {
      p.push(
        t(
          `已建空事实表 ${factsSkeletonWritten}：只有键名、没有值。值要人确认后手填（脚本不猜），填了什么才算查什么。`,
          `created an empty fact table ${factsSkeletonWritten}: key names only, no values. A human must confirm the values and fill them in by hand (the script does not guess); only what is filled in gets checked.`
        )
      );
    }
    if (drift.length > 0) {
      p.push(
        t(
          `漂移 ${drift.length} 项：文档改名后配置没跟着改，这类检查会静默跳过——用 --mode sync 修。`,
          `drift on ${drift.length} key(s): a document was renamed and the config did not follow, so those checks are skipped silently — fix with --mode sync.`
        )
      );
    }
    if (differs.length > 0) {
      p.push(
        t(
          `不同 ${differs.length} 项：配置与检测各指一份真实文件，脚本不改，你看一眼哪个是真源。`,
          `differs on ${differs.length} key(s): the config and the detection each point at a real file; the script changes nothing — decide which one is the source of truth.`
        )
      );
    }
    if (pending.length > 0) {
      p.push(
        t(
          `待确认 ${pending.length} 项：脚本猜不出的留空，别填占位值。`,
          `pending on ${pending.length} key(s): left blank where the script could not guess — do not fill in placeholders.`
        )
      );
    }
    if (conflicts.length > 0) {
      p.push(
        t(
          `跳过 ${conflicts.length} 个角色：${conflicts
            .map((c) => `${c.key}（${c.file} 已被 ${c.takenBy} 占用）`)
            .join('、')}——一份文档只占一个角色，另一个角色留空等你指认。`,
          `skipped ${conflicts.length} role(s): ${conflicts
            .map((c) => `${c.key} (${c.file} is already taken by ${c.takenBy})`)
            .join(', ')} — a document holds one role only; the other role is left blank for you to decide.`
        )
      );
    }
    p.push('');
    p.push(
      added.length + drift.length + differs.length === 0 && missingRequired.length === 0
        ? t('结论：关键文件与目录一致。', 'verdict: the key files match the directory.')
        : t(
            `结论：缺 ${added.length} 项、漂 ${drift.length} 项、不同 ${differs.length} 项、必填缺 ${missingRequired.length} 项。`,
            `verdict: ${added.length} missing, ${drift.length} drifted, ${differs.length} differing, ${missingRequired.length} required key(s) missing.`
          )
    );
    console.log(p.join('\n'));
  }

  if (args.mode === 'check') {
    const bad = drift.length > 0 || missingRequired.length > 0 || indexIssuesNow.length > 0;
    process.exit(bad ? 1 : 0);
  }
  process.exit(0);
}

// 事实候选：只找「值可能被复写」的地方，值本身不进配置。
// 地址与带单位的数字都按「同值多处」聚合——同一个数散落多份文档才是要人看的问题。
function collectFactCandidates(docs, dir) {
  const addrRe = /\b0x[0-9A-Fa-f]{6,8}\b/g;
  const unitRe = /(?<![\w.-])(\d+(?:\.\d+)?)\s*(mm²|mm2|MHz|GHz|KB|MB|GB|mA|\bA\b|\bV\b|mW|\bW\b|pin|%)\b/g;
  const addresses = new Map();
  const numbers = new Map();
  for (const d of docs) {
    const text = readText(d.file);
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      for (const m of line.matchAll(addrRe)) {
        const rec = addresses.get(m[0]) || { value: m[0], occurrences: 0, first: { file: basename(d.file), line: i + 1 } };
        rec.occurrences += 1;
        addresses.set(m[0], rec);
      }
      for (const m of line.matchAll(unitRe)) {
        const key = `${m[1]}${m[2]}`;
        const rec = numbers.get(key) || { value: key, occurrences: 0, first: { file: basename(d.file), line: i + 1 } };
        rec.occurrences += 1;
        numbers.set(key, rec);
      }
    });
  }
  const rank = (map) =>
    [...map.values()].filter((r) => r.occurrences >= 2).sort((a, b) => b.occurrences - a.occurrences).slice(0, 40);
  return { addresses: rank(addresses), entities: rank(numbers), dir };
}

function renderCandidatesMarkdown(c) {
  const head = t(
    '# 事实表候选（脚本生成，值未确认）',
    '# Fact-table candidates (script-generated, values unconfirmed)'
  );
  const out = [
    head,
    '',
    t(
      '> 本文件由 `spec-init.mjs` 生成，只列「同一值出现在多份文档」的情况。',
      '> Generated by `spec-init.mjs`; it lists only values that appear in more than one document.'
    ),
    t(
      '> 值要不要进 `_facts.json`、以哪一处的写法为准，必须人定；脚本不替人拍数字。',
      '> Whether a value goes into `_facts.json`, and which mention wins, is a human decision; the script does not pick numbers for you.'
    ),
    '',
  ];
  out.push(
    t('## 地址字面量', '## Address literals'),
    '',
    t('| 值 | 出现次数 | 首个出处 |', '| value | occurrences | first seen |'),
    '| --- | --- | --- |'
  );
  for (const a of c.addresses) out.push(`| \`${a.value}\` | ${a.occurrences} | ${a.first.file}:${a.first.line} |`);
  out.push('', t('## 数值 + 单位', '## Values with units'), '', t('| 值 | 出现次数 | 首个出处 |', '| value | occurrences | first seen |'), '| --- | --- | --- |');
  for (const n of c.entities) out.push(`| ${n.value} | ${n.occurrences} | ${n.first.file}:${n.first.line} |`);
  out.push('');
  return out.join('\n');
}

main();
