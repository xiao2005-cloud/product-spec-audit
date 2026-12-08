# product-spec-audit

Takes one vague product idea all the way to a spec definition that can be reviewed, cut down and quoted — and hands the mechanical pre-review checks to scripts.

中文: [README.md](./README.md).

A [DeepSeek Harness](https://github.com/deepseek-ai) bundle: six product-spec skills (`brief` / `explore` / `define` / `audit` / `figure` / `psirt`), their templates, and the scripts that check the result. Markdown files in your repo are the only storage — no host tools, no install scripts, no network, no third-party dependencies.

## At a glance

| Signal | This package |
| --- | --- |
| Runtime | DSH `>= 0.2.0-rc.5` (`engines.dsh`; a mismatch is blocked at install time with the reason given) |
| Extension point | One skill provider (`ctx.skills.registerProvider`) pointing at the bundled `skills/`; no host tools, no system-prompt injection, no host config edits |
| What runs locally | Six `SKILL.md` (each with a `SKILL.en.md`) + nine plain node scripts; sources readable, no build, no bundling |
| File writes | Three places only, all explicitly triggered: `spec-init --mode write/sync` fills `_spec-config.json`, creates an empty `_facts.json` skeleton, adds missing extract-index entries. Fill-only, never overwrite |
| Network / credentials / telemetry / lifecycle scripts | None of them. `scripts` holds only `check:docs` (local doc-count self-check) |
| Dependencies and license | `node:fs` / `node:path` / `node:url` only (Node ≥ 18); MIT |

A directory listing is not a security review. Three files do the self-certification: `cordis.patch.yml` (one `insert` line), `index.js` (under 200 lines, registry and watch only), and a `package.json` with no lifecycle scripts. The nine scripts run without DSH at all.

**What it judges, and what it cannot**: existence, parseability, set consistency — structure, arithmetic, wording consistency, terminology, sourcing, argumentation, figures, process, traceability and audit trail each have a mechanically decidable part. Whether coverage is sufficient, which side of a disagreement is right, whether boundaries are isomorphic, whether unions overlap, whether a grading is sound: not decidable, and left to the seven manual gates at the end of `docs/DEFECT-CATALOG.md`. **"All passed" means only "nothing in the mechanically decidable part fired this run" — it is not a compliance certificate.** Most rules are off out of the box (reverse glossary check, ID reconciliation, quotation verification, traceability, PSIRT audit trail all need project facts in `_spec-config.json` first); a rule that was not configured says "skipped" in the output.

## The six skills

| Skill | Stage | When to use | Output |
| --- | --- | --- | --- |
| `product-spec-brief` | On a question | You get a question that needs a judgement; decode it before answering | Five-block preliminary brief: question type / must-answer list / settled conclusions / still-open items / how this went wrong before |
| `product-spec-explore` | S0–S2 | No spec table yet, or an existing spec is challenged and needs to go back to the scenario layer | Exploration memo: scenario matrix, boundary propositions, requirement-union draft, to-verify list |
| `product-spec-define` | S3–S5 | Exploration memo passed its gate and must become a spec table | Spec definition: tables with attribution / source / confidence / area cost, plus package and SKU, P&L, review rehearsal, open questions — and it maintains the decision ledger |
| `product-spec-figure` | S4 | You need an architecture, datapath, boundary or timing diagram | The script for one figure (Pillow skeleton + semantic palette + footer data source + three hard conclusions), registered in the document's figure list |
| `product-spec-audit` | Gate | Spec table written, before review; after every revision round | Automated check report + manual review checklist + remediation items |
| `product-spec-psirt` | After delivery | Issuing a CRA Art. 14 notice, running a PSIRT exercise, auditing an event record set | Audit-trail report (missing items / deadlines / outward gates / placeholders / cross-document consistency) + the human discipline that must be read |

## Install

Needs DSH `>= 0.2.0-rc.5`; package name `product-spec-audit`.

1. **Plugin index** (recommended): Plugins → experimental plugins → custom plugin index → add an index source → find the plugin on the Discover page → install.
2. **npm / tarball**: `npm i product-spec-audit`, or `npm pack` then `dsh plugin add ./product-spec-audit-1.5.0.tgz`.
3. **Local directory** (when changing code): link the directory into the profile's `node_modules`, or point `plugin_manager`'s `install_bundle` at it. A symlinked install ignores the `files` allowlist and ships the whole directory.

Before packing, check what actually goes in with `npm pack --dry-run --json`: `skills` / `lib` / `docs` / `scripts` are collected whole, so backups left in those directories (`_bak`, `_snapshot`) end up in the tarball. After editing documentation run `npm run check:docs` (= `node scripts/check-docs.mjs`): the only source of truth for defect counts is the entry rows in `docs/DEFECT-CATALOG.md`, and the numbers written in README, METHODOLOGY, `define/SKILL.md` and `locale` are checked against it.

After installation the skill list should show six `product-spec-*` skills. **Moving it**: copy the whole directory, uninstall the old record, install again from the new path — leaving the old record produces two sets of same-named skills. The package holds no state; the only state is the installed-record path in the profile.

## Use

No commands to memorise — just say something. Skills are chosen by trigger phrase:

| What you say | Who picks it up |
| --- | --- |
| "Walk this idea through the product-planning method: <one sentence>" | `explore` |
| "Turn the exploration memo into a spec table" | `define` |
| "Is this design worth doing? <question>" | `brief` |
| "The spec is done — check it before review" | `audit` |
| "Redraw this figure under the new convention" | `figure` |
| "Review this set of vulnerability-response records" | `psirt` |

Generated documents land in `product-spec/` under the current working directory by default. Once the spec table is written, run the check:

```bash
node <package dir>/skills/product-spec-audit/scripts/audit.mjs product-spec/20_规格定义.md
```

Exit code `0` = nothing reached the fail level, `1` = it did, `2` = bad arguments or config; `--json` emits structured output. The threshold is adjustable: `--fail-on error|warn|never` (or `audit.failOn`), command line over config, honoured by five scripts (`audit` / `fact-guard` / `consistency-scan` / `trace-check` / `psirt-check`).

All nine scripts run standalone (Node ≥ 18 suffices). Before changing one shared fact, use `impact.mjs` to see where it was copied; before opening a new spec directory, use `spec-init.mjs` to straighten out the key files.

| Script | Usage | What it checks |
| --- | --- | --- |
| `define/scripts/spec-init.mjs` | `<spec dir> [--mode detect\|write\|sync\|check] [--json] [--out <list>]` | Document names in `_spec-config.json`, key by key: kept / added / drifted / different / to-confirm; extract index completeness; fact candidates where "the same number appears in several documents" (**values never written**) |
| `define/scripts/consistency-scan.mjs` | `<dir\|files...> [--json] [--config]` | Whether the same thing still agrees across places: table structure, section numbers, totals, ID ranges and caps, count sentences vs real IDs, retired-term references, referenced files existing. Pass a directory to recurse (skips `_bak`/`node_modules`/dot-directories) |
| `define/scripts/impact.mjs` | `<keywords…> [--dir] [--all] [--json] [--config]` | Which files and sections mention this phrasing or value (a search tool, not a verdict): hit lines + same-value copies + related entities |
| `define/scripts/truth-table-check.mjs` | `[<dir\|files...>] [--config] [--json] [--verbose]` | Recomputes the table of record (`pow2` / `sum` / `ceil` / `eq`) and reports `TT-02` "same entity+attribute listed again in another table" |
| `audit/scripts/audit.mjs` | `<spec doc.md> [--json] [--config]` | Self-consistency of one document: sections, attribution, totals, confidence, pins, open questions, safety argument, anchors, duplicates. One document at a time; passing a directory errors and points to `consistency-scan` |
| `audit/scripts/fact-guard.mjs` | `<dir\|files...> [--facts <table>] [--suggest] [--json] [--config]` | Same fact written with different values across documents (`FX-01`–`FX-04`); addresses re-typed in implementation-contract docs (`FX-05`); ledger quotations verbatim (`FX-06`); definition rows outside their owning document (`FX-07`); body text contradicting the table of record (`FX-10`); external-capability claims without a source (`FX-11`) |
| `audit/scripts/trace-check.mjs` | `[<spec dir>] [--dir] [--verbose] [--json] [--config]` | Five-way ID closure across requirement source / evidence pack / test library / case script / traceability matrix (C1–C12) |
| `psirt/scripts/psirt-check.mjs` | `[<spec dir>] [--dir] [--case <id>] [--json] [--config]` | Whether an event record proves itself: required items, three deadline stages, outward gates, placeholders, 72 h sections, banned wording, cross-document scores, index registration |
| `brief/scripts/brief.mjs` | `[--spec <doc>] [--config] "question text"` | Lists must-answer items, settled conclusions and still-open items before answering |

Paths in the table omit the `skills/product-spec-` prefix.

**First run in a new directory — do three things** (otherwise most of what you see is "not written yet", not "written wrong"):

1. `node .../spec-init.mjs <spec dir> --mode write`: fills in document names and the extract index, and creates a key-only `_facts.json` skeleton (values are yours to confirm and type in).
2. A draft with only two or three headings is treated as a "section draft" (`audit.sectionProfile = "auto"`): one `SC-00` line, not a wall of missing-section warnings. To check it as a full spec, add sections or set `"full"`.
3. `FM-01` (missing YAML frontmatter) is a warning by default; set `audit.frontmatter = "error"` to have CI block on it.

**Cross-file rules need the whole directory.** `CN-01` (a hand-written "N items" against the real ID set), `GL-01` (banned glossary terms used bare) and `SUM`/`IDX` (totals and ID ranges that read companion files) all depend on the source file being inside the scanned set. With a single file the source is outside the set and the rule is **skipped, not failed** — the output is still green, but nothing was checked. A single-file run prints "note: only 1 file scanned this run…" and lists which out-of-set files it would have needed in the "skipped" line.

## Language

Chinese by default; switching to English changes no criteria — same rules, same line and rule numbers, only the wording changes. Three entry points, highest priority first:

| Entry | Scope | How |
| --- | --- | --- |
| `--lang en` | One invocation | `node … audit.mjs 20_规格定义.md --lang en` |
| `SPEC_LANG=en` | One session, over the config | Look at English output inside someone else's configured directory without touching their files |
| `locale.lang` in `_spec-config.json` | Long-term choice for the directory | `{ "locale": { "lang": "en" } }` |

Skill bodies are picked by the same setting in `index.js`: it reads `SKILL.en.md`, and if one is missing it falls back to `SKILL.md` with a single stderr note. The skill descriptions on the plugin card are set separately by `config.lang` in `cordis.patch.yml`.

**What is deliberately not translated: the literals the criteria compare against** — `归属` (attribution) / `轮次` (round) / `不要写` (do-not-write) / `开放问题` (open questions) / `置信度` (confidence) / `编号` / `日期` / `状态`, the status vocabulary, the `（推演，非需求）` marker, and the headers and values inside the documents being checked. Translate those and the rules stop recognising anything. English authors should point `audit.headers.*`, `confidence.headingWords` and `docs.*` at their own headers. Quoted line content, filenames and paths are always copied verbatim.

English files: `README.en.md`, `docs/DEFECT-CATALOG.en.md`, `docs/METHODOLOGY.en.md`, every skill's `SKILL.en.md`, and the templates `spec-template.en.md` / `ledger-template.en.md`.

## Project config `_spec-config.json`

The scripts know no project's document names or vocabulary; they read them from `_spec-config.json` in the **spec directory**. Lookup order: `--config <file>` → `<target document's dir>/_spec-config.json` → `<target document's dir>/product-spec/_spec-config.json` → built-in defaults. Example: [spec-config.example.json](spec-config.example.json).

| Key | Purpose | Default |
| --- | --- | --- |
| `docs.spec` / `docs.explore` / `docs.review` | Spec, exploration and review document names | `20_规格定义.md` / `10_探索纪要.md` / `30_评审与前瞻.md` |
| `docs.ledger` / `docs.changelog` / `docs.glossary` | Decision ledger, change history, glossary | `00_决策台账.md` / `90_变更史.md` / `05_术语与缩语表.md` |
| `docs.facts` | Fact table (cross-document reconciliation) | `_facts.json` |
| `attribution.values` | Allowed values of the spec table's attribution column | empty (only checks the column is filled) |
| `retirement.pairs` / `retirement.terms` / `retirement.verbs` | Retired "entity × mechanism" pairs; names of designs that were cut; verbs that mark retirement | empty (skipped); empty (skipped); 不再 / 改作 / 删除 / 废弃 / 取消 / 撤销 / 停用 |
| `safety.levels` / `safety.carriers` | Safety-level declarations and implementation-mechanism vocabulary | SIL/ASIL/PL; lockstep, 1oo1D, 1oo2D, … |
| `anchors.keywords` / `anchors.patterns` / `anchors.internal` | External-anchor words, anchor shapes, internal-round markers | general-purpose word list |
| `citations.markers` / `citations.aliases` | Phrases that say "this quotes elsewhere" | 源文档 / 原文档 / 讨论稿 … |
| `counts.units` / `counts.suppress` / `counts.ids` | Count-sentence classifiers, qualifiers that already explain a difference, ID prefixes (`CN-01`/`CN-02`) | 条/项/个/处…; 实际/不含/其中…; empty (auto-detected) |
| `glossary.forbidColumns` / `glossary.allowHints` / `glossary.minLength` | The "do not write" column names, markers meaning "this row discusses the ban itself", minimum term length (`GL-01`) | 不要写/禁用/不写/别写; 不要写/避免/统一叫…; 3 |
| `facts.implDocs` / `facts.addressSource` | Filename prefixes of implementation-contract docs (addresses may only be referenced there, never typed, `FX-05`); the address-build script name (error text only) | empty (FX-05 off); empty |
| `extracts.dir` / `extracts.index` / `extracts.minFragment` / `extracts.tolerance` | Source-extract directory, index filename, minimum fragment length, OCR tolerance (`FX-06`) | empty (FX-06 off); `_extract_index.json`; 20; 0 (verbatim only) |
| `openQuestions.minItems` / `openQuestions.authoritative` | Minimum number of open questions (only inside the named source-of-truth document) and that document's name (`OP-02d`) | 0 (no minimum); empty (no source of truth) |
| `confidence.headingWords` / `confidence.requiredMarks` / `confidence.legendWindow` | Legend heading words (case-insensitive), marks that must appear, how many lines below the heading to look (`CF-01`) | 置信度/confidence/图例/legend; ✅ and 📐; 8 |
| `confidence.marks` | Mark registry (mark → meaning); add a row for a fifth level, and both legend validation and mark counting follow it | ✅ settled / 🔵 awaiting input / 📐 inferred / 🚫 unobtainable |
| `audit.profiles` / `audit.specDocs` | Which filename prefixes are "not held to spec-table requirements" (rules in `skip` are skipped and reported as such); which documents explicitly count as spec-definition style (`RP-01` only demands a review rehearsal of those) | empty (all rules run / inferred from content) |
| `audit.sectionProfile` / `audit.draftMaxSections` | Whether required sections are demanded: `auto` = treat as draft when level-2 headings ≤ N (report only `SC-00`), `full` = always a full spec, `chapter` = always a draft | `auto`; 4 |
| `audit.frontmatter` | Severity of a missing YAML frontmatter (`FM-01`): `warn` / `error` / `off` | `warn` |
| `audit.headers.attribution` / `.round` / `.openSection` / `.ledger` | Header words: attribution column, revision-table round column, open-questions section, required ledger columns. Built-in lists include common English (`Attribution`, `Round`/`Revision`, `Open questions`…; the ledger also accepts `Decision`/`Basis`/`Status` — any group fully present matches). **`Owner` is deliberately excluded** — in English docs it usually means a to-do assignee, and accepting it turns ordinary tables into spec tables; if you use `Owner`, add it to `.attribution`. The four are overridden key by key: setting only `attribution` does not wipe the other three | 归属; 轮次; 开放问题/待决/未决/待验证/验证清单; [[决策,依据,状态], [Decision,Basis,Status], [Decision,Rationale,Status]] |
| `audit.sectionWords` | Extra section words for `SC-01…SC-08`: `{ "SC-04": ["actuator drive"] }`, merged into that section's heading regex by substring, case-insensitively | empty (built-ins only) |
| `audit.types` / `audit.registerTypes` | Document self-declared type (frontmatter `type:`) → rule IDs skipped for that type; and which types the register rules (`RG-01…RG-05`) apply to. Only module specs have the offset-table-plus-bit-field structure, so running the register rules elsewhere just produces false alarms | `{}`; `["工程说明"]` |
| `audit.docScopes` / `audit.clockTiers` / `audit.trackedIds` / `audit.moduleRowId` / `audit.revision` | Which documents count as module specs (`types` and `paths` are unioned; `types: null` reuses `registerTypes`; `paths` are relative globs); the tier frequencies of this design (empty = this project has no such notion, `NUM-01` stays off); regexes for IDs already tracked elsewhere (`NUM-01` skips them); the row-id pattern of a module list (`FX-08`); the scope and direction of revision tables (`asc` = new row at the bottom, `desc` = new row under the header) | empty (follow `registerTypes`); empty; empty; `^[A-Z]{1,3}-\\d+$`; `moduleSpec` / `asc` |
| `audit.idSets` | Id tables (`IDREF-01`): each entry `{ name, source: { doc, heading, rowPattern, expandRanges }, refPattern, ignoreRows, historyDocs }`. Both `rowPattern` and `refPattern` must carry a `(?<id>…)` group - that group is the only thing the rule reads, so IRQ numbers, pin numbers, channel numbers and error codes all go through one mechanism and the rule holds no knowledge of any particular id kind. `expandRanges` defaults to true and expands ranges like "85-88" entry by entry; `ignoreRows` exempts lines one at a time; an empty array means the project has no such concept and the rule is off | `[]` |
| `audit.failOn` | Exit-code threshold: `error` / `warn` / `never` (observation periods) | `error` |
| `allow` | Known exemptions: `[{ file, rule, contains, reason }]`. `contains` is a **line-content substring fingerprint** (not a line number — line numbers shift when a line is inserted); an entry that matches nothing is reported as `AL-01` (each of `audit` and `consistency-scan` judges only the rules it can emit) | `[]` |
| `trace.requirements` / `trace.evidence` / `trace.tests` / `trace.hazards` / `trace.matrix` | The four sources of truth and the traceability matrix filenames (runs only when `matrix` and `requirements` are both set) | empty (whole block skipped) |
| `trace.cases` / `trace.toolAllow` / `trace.expectedRequirements` | The script that emits the case list, tool allowlist, expected requirement count | empty; empty; 0 (no count check) |
| `trace.landingValues` / `trace.closureValues` / `trace.gapIds` | Landing-form values, the six closure classes, the full set of gap IDs | empty (skipped with a note) |
| `trace.section*` / `trace.statsPrefix` / `trace.closure*Header` / `trace.settledMark` | Layout anchors (section-heading prefixes, statistics-sentence prefix, subsection headings, the "already filled" wording) | `## 二、`/`## 三、`; `**统计`; `### 4.2`/`### 4.3`; `已补` |
| `psirt.dir` / `psirt.index` | Event-record library directory; index-layer filename that points to it | empty (whole block skipped) |
| `psirt.requiredPrefixes` / `psirt.baselinePattern` / `psirt.caseName` | Required-item prefixes per case, baseline filename shape, case directory name regex | empty; `^baseline_v\d+\.md$`; `^PSIRT-\d{4}-\d{3}$` |
| `psirt.acknowledgeHours` / `psirt.notifyHours` / `psirt.reportHours` | Acknowledgement / first outward notice / final report deadlines, in hours | 24; 72; 336 |
| `psirt.outboundMarkers` / `psirt.placeholders` / `psirt.bannedWords` / `psirt.notifySections` | Outward markers, placeholders, internal wording banned from outward files, required 72 h notice sections | 已发送; `⟦`/TODO/TBD; empty; empty |

Unconfigured rules say they were skipped; nothing pretends to have been checked. Unknown fields are an immediate error (so a typo cannot silently disable a rule), `null` explicitly clears a default, keys starting with `_` and `$schema` are ignored as comments, and a UTF-8 BOM is fine.

**Open questions are the one section a pointer may satisfy**: with entries, each is checked for naming the number it decides (`OP-03`); a single pointer line that resolves is ✅; one that does not is `OP-02b` error (file missing) or `OP-02c` warning (no such section); neither entries nor a pointer is `OP-02` error; both is `OP-04` info. Pointer wording is "详见 / 参见 / 另见 / 见 + filename (+ `§三`, `第 3 章`)", accepting Arabic and Chinese numerals, and only pointers that resolve to a real heading count.

## The fact table `_facts.json`

Register only values that several documents cite (one value, one place). Shape: [facts.example.json](facts.example.json) (all values fictitious; copy it to `<spec dir>/_facts.json` and edit).

**`entities` / `addressMap` / `capacities`: single-source facts.** The key distinction: `sizes` is a whitelist that makes **no positive assertion** (prose has too many legitimate spellings; a positive assertion would misfire constantly). The work is done by four reverse assertions.

| Field | What goes in it | Rule |
| --- | --- | --- |
| `aliases` | Other names for the same entity | Used to recognise it; without them the entity name alone matches |
| `sizes` / `bases` / `scales` | Legal sizes / base addresses / module magnitudes — **error text only** | `FX-01` / `FX-02` / `FX-04` |
| `forbidValues` / `forbidBases` / `forbidScales` / `forbidActions` | Values, bases, magnitudes or actions it can never have — hit means error | `FX-01` / `FX-02` / `FX-04` / `FX-03` |
| `source` | Where the claim comes from (`20_规格定义.md §二 …`), printed with the error | not judged, only aids locating |

At the top level you may also write `capacities` (`{"8KB": ["entity A"]}`) and `addressMap` (`{"0x40000000": ["entity A"]}`): value-first ownership, catching "A's capacity written onto B". It complements the entity-first `forbidValues`; either side alone is enough.

**`numbering`: which document owns an ID family (`FX-07`).**

```json
"numbering": {
  "pointerWords": ["pointer", "see", "see also", "→"],
  "families": [
    { "id": "X", "re": "X-\\d{2}", "owners": ["20_规格定义.md", "70_需求追溯矩阵.md"] },
    { "id": "R", "re": "R\\d{1,4}", "owners": ["90_变更史.md"], "exclude": ["R0"] }
  ]
}
```

`owners` is "home" and may list several documents (a source of truth and its summary matrix both count), and may include directories (`sub/70_matrix.md`). A definition row in a non-home document is an error, unless it carries both a pointer word and a home name — a bare "see" is not enough. `exclude` handles same-shape-different-meaning values (where the short ID is a part number or a version elsewhere). Malformed entries (not an array, missing `id`, empty `owners`, invalid `re`) exit 2 and name the family and key.

**`objects`: the table of record for object.attribute (`FX-10`).** `entities` answers "who owns this value"; `objects` answers "what is this object's attribute". The accident it comes from: a memory region's **configured capacity** said 512 KB (a power of two, fixed by hardware) while its **linked usage** said 384 KB (chosen by software); each was fine alone, so nobody noticed they contradicted, and the check at the time had the rule written from **the status quo** as "linked ≤ configured" — 192 < 256 passed forever, and the mistake became the standard.

| Field | What goes in it |
| --- | --- |
| `aliases` | How the object is named in body text (the forbidden-value check matches on it) |
| `doc` / `section` | Document holding the table of record (required; outside the scanned set is only a warning) and its heading (when given, only that heading down to the next same-level heading is searched) |
| `attrs` | `{ attribute: { label, value, rule } }` — the row label in the table, the correct value, the recomputation rule |
| `attrs.*.rule` | `pow2` = a power of two within 4 KB–16 MB; `eq:<other attribute>` = the two must be equal; omitted = only "the table writes this value" |
| `forbid` | Old values that must **not** appear in body text (`384KB`) |

Three criteria, written from what *should* be true rather than from the status quo: (1) every attribute occupies a row in the table of record with its registered value; (2) equality is written as `eq:` — if you want headroom, say in the table how much and why, instead of loosening the rule to `≤`; (3) body text references, never re-copies — a `forbid` value outside the table of record is reported, but the same line carrying a negation (不合法／不得／作废 …) counts as explaining why it is wrong and passes.

Values are compared after dimensional normalisation (`512KB` equals `524288B`); plain numbers compare as integers, everything else by substring. No cross-document forbidden values: the same number may legitimately belong to another object in an earlier spec generation.

**Four maintenance steps**: (1) `fact-guard.mjs <dir> --suggest` lists candidates; copy and correct them (it never guesses which is right); (2) type them into `_facts.json` by hand; (3) let `forbidValues` grow with the warnings — every time `FX-01` says "entity written with size X", decide on the spot whether the document is wrong (fix the document) or X never belonged to it (add X to `forbidValues` and to the real owner's `sizes`/`capacities`); (4) when a value changes, change the fact table itself rather than annotating around it, and record which side changed if the fact table and the spec table disagree.

## `spec-init.mjs`: generated key files

A wrong key file reports nothing — the script cannot find it, treats the rule as unconfigured, and silently skips the whole class of checks while the output still says "all passed". So generation and drift detection are both scripted:

| Mode | What it does | Effect on existing values |
| --- | --- | --- |
| `detect` (default) | Reports only: kept / added / drifted / different / to-confirm, key by key | no writes |
| `write` | Fills gaps: new keys in `_spec-config.json`, extracts missing from `_extract_index.json` | fill-only, never overwrite |
| `sync` | Repairs drift: a config value pointing at a file that no longer exists is changed to the one detected | only keys pointing at non-existent files |
| `check` | For commit hooks: drift, missing required keys or a broken index exit 1 | no writes |

Three rules, each forced by a real accident: (1) **fill-only, never overwrite** — a non-empty config value is "a human decided this", or hand-tuned `attribution.values` and `retirement.terms` get wiped the next time the generator runs; (2) **when both files exist, report "different" and change nothing** — the script has no standing to decide which is the requirement source of truth, so it lays out the disagreement and the same-name family list; (3) **when it cannot tell, report "to-confirm"** — missing `docs.spec` or `docs.ledger` are additionally marked "required, fill in by hand", never invented.

Generated files carry a provenance marker:

```json
"_generated": { "by": "product-spec-audit/lib/spec-init.mjs", "schema": 1, "lastRun": "…" }
```

The fact table gets candidates only: values "the same address / the same unit-bearing number appearing twice or more across documents" are listed (`--out` saves them as Markdown), and **nothing is written into `_facts.json`** — which entry is a single-source fact, and which value wins, is a human judgement.

As a commit hook: `node skills/product-spec-define/scripts/spec-init.mjs product-spec --mode check`.

## Layout

```
product-spec-audit/
├── package.json             # bundle manifest; dsh.bundle.patch → cordis.patch.yml
├── cordis.patch.yml         # inserts this package's own provider line, no paths
├── index.js                 # skill provider: locates ./skills via import.meta.url, relocatable
├── lib/spec-config.mjs      # project config loading and validation (zero dependencies)
├── lib/i18n.mjs             # Chinese/English selection
├── spec-config.example.json # example of every per-directory setting
├── facts.example.json       # fact table example: single-source facts, ID family homes, table of record
├── locale/{en,zh}.json      # plugin panel title and description
├── icon.svg
├── docs/
│   ├── METHODOLOGY.md       # four laws, seven stage gates, fourteen elements, anti-pattern library
│   └── DEFECT-CATALOG.md    # 77 real defects in ten classes + the rules that catch them (or "manual only")
└── skills/
    ├── product-spec-explore/    SKILL.md + references/question-bank.md
    ├── product-spec-brief/      SKILL.md + scripts/brief.mjs
    ├── product-spec-define/     SKILL.md + assets/{spec,ledger}-template.md
    │                            + scripts/{consistency-scan,impact,spec-init,truth-table-check}.mjs
    ├── product-spec-figure/     SKILL.md + assets/skeleton.py + references/palette.md
    ├── product-spec-psirt/      SKILL.md + scripts/psirt-check.mjs
    └── product-spec-audit/      SKILL.md + scripts/{audit,fact-guard,trace-check}.mjs
```

Every path is derived at runtime from the package's own location: `index.js` uses `fileURLToPath(new URL('./skills/', import.meta.url))` and treats its module directory as each skill's `resourceBase`, while `cordis.patch.yml` inserts one line and sets no `config`. Copy the directory anywhere, rename it, move it to another drive, install once more — no file inside needs editing.

## Limits

- **Only mechanically decidable rules run automatically.** Boundary isomorphism, union overlap and self-contradicting numbers have no reliable automatic judgement and stay manual.
- **Vocabulary-driven rules are off by default.** Attribution values, retired terms and safety mechanisms are project knowledge; unconfigured means skipped, never substituted with someone else's vocabulary.
- **The fact table is yours to write.** Accuracy depends entirely on `_facts.json`; the scripts will not go and read datasheets for you.
- **Not a compliance certificate.** Passing means no known mechanical defect fired.
- Markdown tables and heading structure only; a spec living in Excel or an online document must be exported to Markdown first.

## Verified and not verified

Verified: the manifest is recognised and applied by DSH's plugin manager; all six skill frontmatters are valid; `index.js` lists the same six skills both in place and after "copy to a temp directory + rename", with every `resourceBase` script, reference and template present; all nine scripts have run on real spec documents and their copies, including default config, broken config, BOM, and `--config` pointing at a missing file; `spec-init` reports every key "kept" on a real directory, and on a fixture walks "missing → write fills → idempotent → detect reports drift after rename / check exits 1 / sync repairs" plus "both files real → changes nothing"; `trace-check` and the Python script it was ported from report the same inconsistencies in the same order across two rounds of deliberate mutation; `psirt-check` is silent on a real exercise record and catches missing items / placeholders / missing sections on three broken counterexamples; the figure skeleton renders on Pillow with line-start prohibitions and both overflow assertions exercised; a full-package scan finds no absolute paths.

Not verified: how reliably the skills trigger in a new session — it depends on whether the descriptions match how you phrase things. Try one natural-language sentence first; if nothing triggers, extend that skill's `whenToUse`.

## Feedback

False positives first — one misfiring rule hurts more than ten missed ones, because it teaches people to turn the whole class of checks off. For an issue, include a minimal reproducing fragment and answer three things: the rule ID (e.g. `GL-01`), what that part of the document looks like, and what the rule should have let through. Without a repository account, email **e_way@163.com** (subject starting with `product-spec-audit`). The package has no telemetry, so we cannot see who installed it or who uses it.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). Methodology: [docs/METHODOLOGY.md](docs/METHODOLOGY.md). Defect archive: [docs/DEFECT-CATALOG.md](docs/DEFECT-CATALOG.md).

## Releasing (maintainers)

Releases go through **npm Trusted Publishing (OIDC)**: push a tag, GitHub Actions publishes with a provenance
attestation, and no long-lived token is stored anywhere. Full steps, the manual fallback (interactive 2FA) and
post-publish checks: [`docs/RELEASING.md`](docs/RELEASING.md) (Chinese).
