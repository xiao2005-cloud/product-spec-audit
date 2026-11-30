# product-spec-audit

Takes one vague product idea all the way to a spec definition that can be reviewed, cut down and quoted — without skipping a step in between.

中文版：[README.md](./README.md)。

A [DeepSeek Harness](https://github.com/deepseek-ai) bundle that adds six product-spec skills (`brief` / `explore` / `define` / `audit` / `figure` / `psirt`), the templates they fill, and the scripts that check the result before it goes to review. It ships no host tools: everything happens on Markdown files in your repo, so the output is reviewable, diffable, and committable. No install scripts, no network calls, no third-party dependencies.

## At a glance: what it does and does not do on your machine

| Signal | This bundle |
| --- | --- |
| **Runtime** | DSH `>= 0.2.0-rc.5` (`engines.dsh`; a version mismatch is blocked at install time with the reason shown). Measured on 0.2.2-rc.5. |
| **Extension point touched** | Registers one skill provider only (`ctx.skills.registerProvider`), pointing at the bundled `skills/` directory. No host tools, no system prompt injection, no host configuration changes. |
| **What runs locally** | Six `SKILL.md` files (plain Markdown, read by the model) plus eight node scripts. All source is readable — no minification, no bundling, no build step. Each skill also ships a `SKILL.en.md`. |
| **Language** | Chinese by default; English via `--lang en`, `SPEC_LANG=en`, or `locale.lang` in `_spec-config.json`. Criteria do not change (see Language below). |
| **Filesystem** | Reads: the spec folder you point it at. Writes: three places only, and each is triggered explicitly by you — `spec-init --mode write/sync` fills in `_spec-config.json`, creates an empty `_facts.json` skeleton, and completes the extract index. All three fill blanks only; none overwrites an existing value. |
| **Network** | None. The package contains no `http` / `https` / `net` / `tls` / `fetch` / `child_process`. |
| **Credentials** | None required, and nowhere to put them. |
| **Lifecycle scripts** | No `preinstall` / `install` / `postinstall` / `prepare`. `scripts` contains only `check:docs` (a local self-check of the documentation). |
| **Dependencies** | Zero runtime dependencies; only `node:fs` / `node:path` / `node:url` (Node ≥ 18). |
| **Telemetry** | None. Which means **we also cannot see who installed it or who uses it** — feedback can only arrive by email. |
| **License** | MIT. |

Maintainer: `Sean.X`. Feedback: **e_way@163.com**. Both kinds of mail are welcome: false positives (highest priority — include the rule ID, the passage that triggered it, and what it should have let through) and "this criterion does not hold in our industry" (tell us how your product shape differs). If a later DSH release changes the skill API so the bundle no longer installs or its skills stop appearing, write as well — I will fix it, but I do not promise a same-day reply.

**One reminder**: a directory listing is not a security review. The parts of this package that best prove themselves are `cordis.patch.yml` (a single `insert` line), `index.js` (under 200 lines, doing nothing but directory registration and watching), and the absence of lifecycle scripts in `package.json` — a minute of reading covers all three. The eight check scripts run standalone without DSH, so you can try them in a scratch folder first.

## Boundaries up front (30-second version)

- **What it is**: a mechanical checker for spec documents plus four writing skills. Of the six skills, four write (front-matter decoding, exploration, definition, figures) and two check (consistency audit, incident record-keeping). It judges existence, parsability and set consistency; it cannot judge whether a design is any good.
- **It is not a compliance certificate**: a SIL/ASIL/CRA conclusion does not become true because this tool passed. It only guarantees that what you wrote is internally consistent.
- **What a machine can check is "the part with a shape"**: structure (duplicate rows, column counts, IDs, missing sections), arithmetic (total = sum of parts, stated count = actual number of entries), wording style (the same quantity stated in several places, copies of an identical value), terminology (the glossary's "不要写" ("do not write") column violated by body text), provenance (sources that cite only an internal round, quotations that are not verbatim), argument (a declared safety level with no mechanism row), figures (a referenced diagram that does not exist), process (config drift, an incomplete scan set), traceability (the five-way ID loop across requirements / evidence / cases / matrix), and record-keeping (the three deadlines, placeholders, cross-document wording) — every one of the ten classes has some part a script can take over.
- **But no class can be finished by a script**: whether the completeness is enough, which of two conflicting statements to keep, whether the boundaries are isomorphic, whether the union overlaps, whether the numbers contradict each other, whether the level is sufficient, whether the rating is reasonable — all of that rests on the seven manual gates at the end of `docs/DEFECT-CATALOG.md`. **Do not read "all checks passed" as "no problems"** — it only means "nothing the rules could decide mechanically fired this round".
- **Most rules are off out of the box**: the reverse glossary check, ID reconciliation, quotation verification, traceability C1–C12, and PSIRT record-keeping all need this project's facts (document names, vocabulary, ID families) filled into `_spec-config.json` first. An unconfigured rule says "skipped" in the output, and the conclusion line reports how many were skipped.
- **Feedback**: see "Contributing and feedback" at the end. False positives first — one false positive hurts more than ten misses, because it makes people switch the whole class of checks off.

## What problem it solves

The most common failure in hardware, chip and platform product planning is not "we did not think hard enough" but four structural gaps:

1. **Specs written before boundaries are fixed** — the spec table degenerates into a feature wish list, and integration level, failure domain and latency budget fight each other.
2. **Specs without cost** — every metric is "wanted", but nobody says what it costs in mm², BOM or yield.
3. **Source and confidence conflated** — industry folklore from training memory, second-hand teardowns, numbers you derived yourself, and datasheet measurements are all written as the same kind of statement, so at review nobody can tell which ones may be signed off.
4. **The presentation layer skipped** — pins never counted, the package does not fit, SKU cuts chosen by feel: an excellent spec that cannot be sold.

Every criterion in the methodology maps to one of those failure classes.

## The six skills

| Skill | Stage | When to use it | Output |
| --- | --- | --- | --- |
| `product-spec-brief` | When a question arrives | A question that needs a judgement: decode it before answering — what kind is it, what must be answered, what has already been settled | A five-block pre-answer brief (type / must-answer list / settled conclusions / still-open items / past mistakes) |
| `product-spec-explore` | S0–S2 | No spec table yet; the idea is one sentence; or an existing spec is being questioned and you must go back to the scenario layer | Exploration notes (default `10_探索纪要.md`): scenario matrix, boundary thesis, requirement-union draft, list of things still to verify |
| `product-spec-define` | S3–S5 | The exploration notes passed the gate and must become a spec table | Spec definition (default `20_规格定义.md`): spec table with attribution / source / confidence / area cost, plus package and SKU, P&L, review rehearsal and open questions, with the decision ledger (default `00_决策台账.md`) maintained alongside |
| `product-spec-figure` | S4 (presentation) | An architecture, data-path, boundary or sequence diagram is needed, or an existing diagram must be redrawn to a new baseline | A per-figure script (Pillow skeleton + semantic palette + footer data sources + three hard conclusions), registered in the figure index of the document |
| `product-spec-audit` | Gate | The spec table is written and going to review; or after every revision round | Automated check report + manual review checklist + remediation items |
| `product-spec-psirt` | After delivery | You must issue a CRA Art. 14 notice, run a PSIRT exercise, review a whole incident record set, or stand up a record library for a new project | Record-keeping report (missing files / deadlines / outbound gates / placeholders / cross-document wording) + a mandatory passage on human record discipline |

The six skills share one set of criteria. The automated checks in `product-spec-audit` cover the **mechanically decidable** part: section completeness, a missing 归属 (attribution) column, a stated area total that does not match its line items, duplicate rows inside a table, a missing confidence legend, a missing pin budget, open questions with neither entries nor a pointer to the authoritative document (or a pointer that leads nowhere), a safety level with no corresponding mechanism, an argument left dangling after a mechanism was retired, a source with no external anchor, an assumption not marked `（推演，非需求）` ("inferred, not a requirement"), copies of an identical value across sections, a missing review rehearsal, an unclosed "not adopted" warning, no reconciliation against the decision ledger, an address copied into a contract document, a ledger citation that is not verbatim, and the four-way ID loop across requirements / evidence / tests / hazards (`trace-check` C1–C12). `product-spec-psirt` covers how far an incident record proves itself (missing files, deadlines, outbound gates, placeholders, cross-document wording). Semantic criteria (boundary isomorphism, union overlap, self-contradicting numbers, whether a rating is reasonable, whether a fix actually works) have no dependable automated test and still need the manual checklist.

## Installation

Requires DSH `>= 0.2.0-rc.5`. Package name `product-spec-audit`.

1. **From the plugin index** (recommended): Plugins → Experimental plugins → open "Custom plugin index" → add an index source → find this bundle on the "Discover" page → install.
2. **From npm or a tarball**: `npm i product-spec-audit`, or `npm pack` a tarball and run `dsh plugin add ./product-spec-audit-1.4.0.tgz`.
3. **From a local directory** (for working on the code): link this directory into the profile's `node_modules`, or point `install_bundle` in `plugin_manager` at the directory. A directory install is a symlink, so the `files` whitelist does not apply — every file in the directory comes along.

Packaging caveat: the `files` whitelist takes `skills` / `lib` / `docs` / `scripts` as whole directories, so **no backups inside those directories**. Any `_bak`, `_snapshot`, `_old` directory left behind from editing rules gets packed into the tarball (`package.json` catches `_bak` with `!**/_bak/**`, but not names you did not think of). Check the real manifest with `npm pack --dry-run --json` before publishing.

**After editing documentation, run `npm run check:docs` once** (= `node scripts/check-docs.mjs`). The only source of truth for the defect count is the entry rows in `docs/DEFECT-CATALOG.md`; the numbers written in README / METHODOLOGY / `define/SKILL.md` / `locale` are reconciled against it. It reports duplicate IDs, a gap in a class's numbering, an entry with a missing column, and a rule named by an entry that has no row in the coverage table. Why a script instead of care: a hand-written count always drifts unless it is derived from the real number every time — and once a second copy of the truth exists, nobody can say which entries drifted.

After installation the skill list should show six `product-spec-*` skills. **Migration**: copy the whole directory to the new location first, then uninstall the old record and install from the new path; leaving the old record in place gives you two sets of identically named skills. Do not keep two copies in one profile. The package holds no state: the only state is the path that the profile's install record points at.

## Usage

**No commands to memorise — just say a sentence.** Skills are selected by trigger phrases; you do not have to name them:

| What you say | Who takes it | What it does |
| --- | --- | --- |
| "Work this idea through the product-planning method: <one sentence>" | `explore` | Walks S0–S2 one layer per turn: scenario matrix → boundary thesis → requirement-union draft → list to verify |
| "Turn the exploration notes into a spec table" | `define` | Produces a spec table with attribution / source / confidence / cost, plus package and SKU, P&L, review rehearsal and open questions, and maintains the decision ledger |
| "Is this worth building? <question>" | `brief` | Gives the five-block pre-answer brief first: type / must-answer list / settled conclusions / still-open items / past mistakes |
| "Spec is done, check it before review" | `audit` | Runs the automated checks plus the manual checklist and returns remediation items |
| "Redraw this figure to the new baseline" | `figure` | Generates a per-figure script (skeleton + palette + footer data sources + three hard conclusions) and registers it in the figure index |
| "Review this vulnerability-response record set" | `psirt` | Missing files / deadlines / outbound gates / placeholders / cross-document wording |

Command-line usage:

1. To explore, just say "work this idea through the product-planning method"; the skill advances through S0–S2, asking one layer of questions per turn.
2. Generated documents go into the directory you name (by default `product-spec/` under the current working directory).
3. When the spec table is written, run the check:

   ```bash
   node <package-dir>/skills/product-spec-audit/scripts/audit.mjs product-spec/20_规格定义.md
   ```

   Add `--json` for structured output that is easy to wire into CI. Exit code `0` = below the threshold, `1` = threshold reached, `2` = argument or configuration error.

   **The exit-code policy is configurable**: by default only an error returns 1; `--fail-on warn` lets warnings block too, and `--fail-on never` always returns 0 during a trial period (results still print). You can also set the baseline in `_spec-config.json` with `audit.failOn`; the command line overrides the configuration. All five checking scripts honour this switch (`audit` / `fact-guard` / `consistency-scan` / `trace-check` / `psirt-check`).

All eight scripts run standalone, with no DSH runtime (Node ≥ 18 is enough). Before changing one claim, use `impact.mjs` to find where it has been copied; before starting a new spec folder, use `spec-init.mjs` to get the key files straight:

| Script | Usage | What it checks |
| --- | --- | --- |
| `skills/product-spec-define/scripts/spec-init.mjs` | `<spec-folder> [--mode detect\|write\|sync\|check] [--json] [--out <candidate-list>]` | Whether the key files and directories still line up: reports each document name in `_spec-config.json` as **kept / new / drifted / different / to-confirm**, and whether the extract index is missing registrations; also lists fact-table candidates for "the same number in several documents" (**values are never written**) |
| `skills/product-spec-audit/scripts/audit.mjs` | `<spec-doc.md> [--json] [--config <config>]` | Whether a single document is internally consistent (sections, attribution, totals, confidence, pins, open questions, safety argument, anchors, copies). One document per run; passing a directory is an explicit error that points you at `consistency-scan` |
| `skills/product-spec-audit/scripts/fact-guard.mjs` | `<dir\|files...> [--facts <fact-table>] [--suggest] [--json] [--config <config>]` | Whether the same fact (capacity, base address, action) is written as different values in different documents; whether an address was copied into a contract document (`FX-05`); whether ledger citations are verbatim (`FX-06`); whether the same ID is defined in two documents at once (`FX-07`) |
| `skills/product-spec-define/scripts/consistency-scan.mjs` | `<dir\|files...> [--json] [--config <config>]` | Whether the same thing is still consistent across places (table structure, section numbers, totals, ID ranges and caps, a count sentence against the real ID set, references to retired terms). **Passing a directory** expands it recursively (skipping `_bak`/`node_modules`/dot-directories); cross-file rules need the whole directory — pass a single file and it says "only 1 file scanned this run" |
| `skills/product-spec-define/scripts/impact.mjs` | `<keywords...> [--dir <dir>] [--all] [--json] [--config <config>]` | Which files and which section contain this term or value (**a search tool, not a verdict**): matching lines + copies of the same value + related entities |
| `skills/product-spec-brief/scripts/brief.mjs` | `[--spec <spec-doc>] [--config <config>] "question text"` | Lists, before you answer, what must be answered, what is already settled, and what is still open |
| `skills/product-spec-audit/scripts/trace-check.mjs` | `[<spec-folder>] [--dir <dir>] [--verbose] [--json] [--config <config>]` | Whether the ID loop closes across the five places — requirement source, evidence pack, test library, test-case scripts, trace matrix (C1–C12: requirement set, status, statistics, test column, evidence column, reverse matrix, gap count, gap IDs, three-way closure, break disposition, self-check numbers, landing form) |
| `skills/product-spec-psirt/scripts/psirt-check.mjs` | `[<spec-folder>] [--dir <dir>] [--case <case-id>] [--json] [--config <config>]` | Whether the incident records prove themselves: required files present, the three deadlines, outbound gates (time / recipient scope / approver), placeholders, the 72 h breakdown, out-of-scope wording, consistent scores across documents, and whether the index layer registers the record |

**First run in a new directory — do three things first** (otherwise most of what you see means "not written yet", not "written wrong"):

1. Run `node .../spec-init.mjs <spec-folder> --mode write`: it fills in the document names and the extract index under `docs`, and creates an empty `_facts.json` skeleton (key names only, no values — a human confirms and fills those).
2. A draft with only two or three heading levels is automatically treated as a "section draft" (`audit.sectionProfile = "auto"`): it reports a single `SC-00` line instead of one "missing section X" per section. Add the sections, or set `"full"`, to check against the complete spec.
3. `FM-01` (missing YAML frontmatter) is a warning, not an error, by default: frontmatter is a team convention, not a spec defect. To make it block in CI, set `audit.frontmatter = "error"`.

**Cross-file rules need the whole directory.** `CN-01` (a hand-written "N items" against the real ID set), `GL-01` (banned glossary terms used bare) and `SUM`/`IDX` (totals and ID ranges that read companion files) all depend on "the source file happens to be in the scan set": pass one file and the source file is not in the set, so the rule is **skipped** rather than failing — the output still looks green, but nothing was checked. Therefore:

- To check everything: `node .../consistency-scan.mjs product-spec` (pass the directory, it recurses by itself).
- With a single file, the script prints "note: only 1 file scanned this run…" and lists which out-of-set files it actually used on the "skipped" lines (for example, "CN-01 takes the real ID set from the whole spec folder: `95_…md` is not in this scan set").
- For section-level consistency inside one document (attribution column, totals, confidence, pins, open questions) use `audit.mjs`: one document per run, and passing a directory is an error that points you elsewhere.

## Language

Chinese is the default. Switching to English changes no criterion — same rules, same line numbers, same rule IDs, only the wording. Three entry points, highest priority first:

| Entry point | Scope | How |
| --- | --- | --- |
| `--lang en` | one invocation | `node …/skills/product-spec-audit/scripts/audit.mjs 20_规格定义.md --lang en` |
| `SPEC_LANG=en` | one shell session (overrides config) | read English output inside someone else's configured directory without touching their files |
| `locale.lang` in `_spec-config.json` | that directory, long term | `{ "locale": { "lang": "en" } }` |

`index.js` picks skill bodies by the same language: it reads `SKILL.en.md` when English is on, and falls back to `SKILL.md` with one line on stderr if the English file is missing (one untranslated skill should not make the bundle unusable). The card text in the plugin market is chosen separately by `config.lang` in `cordis.patch.yml`.

**What stays Chinese on purpose**: criterion literals such as `归属` / `轮次` / `不要写` / `开放问题` / `置信度` — those are the things the rules compare against, and translating them makes the rule stop matching. English readers who want their own headers should change `audit.headers.*`, `confidence.headingWords` and `docs.*` (see `spec-config.example.json`). Quoted document text (line content, file names, paths) is always copied verbatim.

English documents: `README.en.md`, `docs/DEFECT-CATALOG.en.md`, `docs/METHODOLOGY.en.md`, every skill's `SKILL.en.md`, and the templates `spec-template.en.md` / `ledger-template.en.md`.

## Directory layout

```
product-spec-audit/
├── package.json             # bundle manifest; dsh.bundle.patch points at cordis.patch.yml
├── cordis.patch.yml         # inserts this package's own provider line only, no paths
├── index.js                 # skill provider: locates ./skills via import.meta.url, freely relocatable
├── lib/spec-config.mjs      # load and validate project config (zero dependencies)
├── lib/i18n.mjs             # Chinese or English: --lang / SPEC_LANG / locale.lang
├── README.en.md             # this file
├── spec-config.example.json # sample of the spec folder's configurable items (doc names, attribution values, vocabulary)
├── facts.example.json       # fact-table sample: single-source facts (size / base / forbidden action) and numbering-family ownership (FX-07)
├── locale/{en,zh}.json      # plugin panel title and description
├── icon.svg                 # original icon
├── docs/
│   ├── METHODOLOGY.md       # full methodology: four laws, seven stage gates, fourteen elements, anti-pattern library
│   ├── METHODOLOGY.en.md    # English edition
│   └── DEFECT-CATALOG.md    # defect catalog: 77 real defects in ten classes, and the rules that catch them (or that only a human can)
│                              #   English edition: DEFECT-CATALOG.en.md; each skill folder also has SKILL.en.md
└── skills/
    ├── product-spec-explore/
    │   ├── SKILL.md
    │   └── references/question-bank.md
    ├── product-spec-brief/
    │   ├── SKILL.md
    │   └── scripts/brief.mjs
    ├── product-spec-define/
    │   ├── SKILL.md
    │   ├── assets/{spec-template.md, ledger-template.md}
    │   └── scripts/{consistency-scan.mjs, impact.mjs, spec-init.mjs}   # spec-init: key-file generation and drift detection
    ├── product-spec-figure/
    │   ├── SKILL.md
    │   ├── assets/skeleton.py            # Pillow drawing skeleton: fonts, line breaking, rounded blocks, arrows, footer
    │   └── references/palette.md         # semantic palette and type scale
    ├── product-spec-psirt/
    │   ├── SKILL.md                      # record-library layout + 15 human record-keeping rules + the three things it cannot check
    │   └── scripts/psirt-check.mjs       # missing files / deadlines / outbound gates / placeholders / cross-document consistency
    └── product-spec-audit/
        ├── SKILL.md
        └── scripts/{audit.mjs, fact-guard.mjs, trace-check.mjs}
```

## Why it can be moved freely

Every path is derived at runtime from the location of the package itself; neither the manifest nor the patch contains an absolute path:

- `index.js` locates the skill directory with `fileURLToPath(new URL('./skills/', import.meta.url))`, and uses this module's own directory as each skill's `resourceBase`, so the relative references inside `references/`, `assets/` and `scripts/` move with it.
- `cordis.patch.yml` inserts one line, `product-spec-audit`, with no `config`, so there is no "the config pins the old path" migration failure.
- The skill directory is watched: adding or removing a skill, or editing frontmatter, refreshes the registry; body edits take effect on the next load. No config change, no reinstall.

Copy the whole directory anywhere, rename it, change drive or machine, and install once more — not one file inside the directory needs editing.

## Project config `_spec-config.json`

The scripts know no "project-specific" document names or terms; they read them from `_spec-config.json` in the **spec folder**. Without that file they use generic defaults. Lookup order: `--config <file>` → `_spec-config.json` in the target document's directory → `_spec-config.json` in `product-spec/` under that directory → built-in defaults. Example at the package root: [spec-config.example.json](spec-config.example.json).

| Key | Effect | Default |
| --- | --- | --- |
| `docs.spec` / `docs.explore` / `docs.review` | Names of the spec, exploration and review documents | `20_规格定义.md` / `10_探索纪要.md` / `30_评审与前瞻.md` |
| `docs.ledger` / `docs.changelog` / `docs.glossary` | Decision ledger, change history, glossary | `00_决策台账.md` / `90_变更史.md` / `05_术语与缩语表.md` |
| `docs.facts` | Fact table (used for cross-document reconciliation) | `_facts.json` |
| `attribution.values` | Allowed values for the spec table's 归属 (attribution) column | empty (only checks whether the column is empty) |
| `retirement.pairs` | Retired "entity × mechanism" combinations | empty (dangling-argument check skipped) |
| `retirement.terms` | Names of designs that were cut | empty (dead-reference check skipped) |
| `retirement.verbs` | Verbs that mark something as retired | `不再` (no longer) / `改作` (changed to) / `删除` (deleted) / `废弃` (deprecated) / `取消` (cancelled) / `撤销` (revoked) / `停用` (disabled) |
| `safety.levels` / `safety.carriers` | Safety-level declarations and the vocabulary of implementing mechanisms | SIL/ASIL/PL; `锁步` (lockstep), `1oo1D`, `1oo2D`, etc. |
| `anchors.keywords` / `anchors.patterns` / `anchors.internal` | External-anchor words, anchor shapes, internal-round markers | generic experience vocabulary |
| `citations.markers` / `citations.aliases` | Tell-tale words for "this passage cites something elsewhere" | `源文档` (source doc) / `原文档` (original doc) / `讨论稿` (discussion draft)… |
| `counts.units` / `counts.suppress` / `counts.ids` | Measure words in count sentences, qualifiers meaning "the difference is already explained", prefix list for ID families (used by `CN-01`/`CN-02`) | `条`/`项`/`个`/`处` (item / entry / piece / place)…; `实际`/`不含`/`其中` (actual / excluding / of which)…; empty (auto-detected) |
| `glossary.forbidColumns` / `glossary.allowHints` / `glossary.minLength` | Column names of the glossary's "不要写" ("do not write") column, markers for "discussing the ban itself", minimum term length checked (used by `GL-01`) | `不要写`/`禁用`/`不写`/`别写` (do not write / banned / don't write / never write); `不要写`/`避免`/`统一叫` (do not write / avoid / always call it)…; 3 |
| `facts.implDocs` / `facts.addressSource` | Filename prefixes of "implementation contract" documents (in these, an address may be referenced but never written literally; used by `FX-05`) and the name of the address-building script (error text only) | empty (FX-05 not checked); empty |
| `extracts.dir` / `extracts.index` / `extracts.minFragment` / `extracts.tolerance` | Directory of source extracts, the extract index filename, the minimum fragment length verified, the tolerance cap for OCR extracts (used by `FX-06`) | empty (FX-06 not checked); `_extract_index.json`; 20; 0 (verbatim only) |
| `openQuestions.minItems` / `openQuestions.authoritative` | Lower bound on the number of open questions (applies only in the named authoritative document) and the authoritative document's name (used by `OP-02d`) | 0 (no lower bound); empty (no authoritative document) |
| `confidence.headingWords` / `confidence.requiredMarks` / `confidence.legendWindow` | Words that may appear in a legend heading (case-insensitive), the tiers the legend must contain, how many lines below the heading to look (used by `CF-01`) | `置信度`/`confidence`/`图例`/`legend`; ✅ and 📐; 8 |
| `confidence.marks` | Tier registry (mark → meaning). Add a row for a fifth tier your project uses; legend validation and mark counting both follow it (used by `CF-02`/`CF-03`; an unregistered mark in the legend is reported) | ✅ `已定` (settled) / 🔵 `待输入` (input needed) / 📐 `推演` (inferred) / 🚫 `未取得` (not obtained) |
| `audit.profiles` / `audit.specDocs` | Document types: which filename prefixes are "not held to spec-table requirements" (skip the rules listed in `skip`; the report says "skipped by type"), and which documents explicitly count as "spec-definition style" (`RP-01` demands a review rehearsal only from those) | empty (all rules run / inferred from content) |
| `audit.sectionProfile` / `audit.draftMaxSections` | Whether the `SC-0x` required sections are demanded: `auto` = treat as a draft when heading level 2 has at most N entries (report a single `SC-00`), `full` = always hold to the complete spec, `chapter` = always treat as a draft | `auto`; 4 |
| `audit.frontmatter` | Severity of a missing YAML frontmatter (`FM-01`): `warn` / `error` / `off` | `warn` |
| `audit.headers.attribution` / `.round` / `.openSection` / `.ledger` | Header words: the `归属` (attribution) column, the `轮次` (round) column of the revision table, the `开放问题` (open questions) section, and the decision ledger's required columns. The defaults already include the common English forms (`Attribution`, `Round`/`Revision`, `Open questions`/`Open issues`/`Pending questions`, plus a `Decision`/`Basis`/`Status` group for the ledger — a set matches when all its words are present in the table). **`Owner` is deliberately not included**: in English documents it usually means the person who owes the action, and including it turns ordinary tables into spec tables; if you use `Owner`, add it to `.attribution` (`spec-init` will propose that for you when it sees the header). The four entries are overridden **per key**: writing only `attribution` does not wipe the other three | `归属` / Attribution; `轮次` / Round / Revision; `开放问题`/`待决`/`未决`/`待验证`/`验证清单` / Open questions/Open issues/Pending questions; [[Decision,Basis,Status], [Decision,Rationale,Status]] |
| `audit.sectionWords` | Extra section words for `SC-01…SC-08`: `{ "SC-04": ["actuator drive"] }`. The built-in vocabulary already covers the common Chinese and English forms (needs/scenarios/scope, memory/storage, summary/totals…); words listed here are merged into that section's heading pattern as case-insensitive substrings. Put your own section names here; when `spec-init` finds a heading that looks like one of the eight but matches no built-in word, it proposes which group to add it to | empty (built-in vocabulary only) |
| `audit.failOn` | Exit-code policy: `error` = return 1 only on an error, `warn` = return 1 on a warning too, `never` = always return 0 (for a trial period) | `error` |
| `trace.requirements` / `trace.evidence` / `trace.tests` / `trace.hazards` / `trace.matrix` | Filenames of the four authoritative documents and the trace matrix (used by `trace-check`; runs only when both `matrix` and `requirements` are non-empty) | empty (whole section skipped) |
| `trace.cases` / `trace.toolAllow` / `trace.expectedRequirements` | The script that produces the case list, the tool whitelist, the expected number of requirements | empty; empty; 0 (count not verified) |
| `trace.landingValues` / `trace.closureValues` / `trace.gapIds` | Landing-form values, the six closure categories, the full set of gap IDs | empty (the corresponding check is skipped and says so) |
| `trace.section*` / `trace.statsPrefix` / `trace.closure*Header` / `trace.settledMark` | Layout anchors (section-heading prefix, statistics-sentence opening, the two §4 subsection headings, how "backfilled" is written) | `## 二、` (Section II) / `## 三、` (Section III) /…; `**统计**` (Statistics); `### 4.2` / `### 4.3`; `已补` (backfilled) |
| `psirt.dir` / `psirt.index` | Directory of the incident record library, filename of the index layer that points at the record library | empty (whole section skipped) |
| `psirt.requiredPrefixes` / `psirt.baselinePattern` / `psirt.caseName` | Required file prefix per case, baseline filename pattern, case-directory regex | empty; `^baseline_v\d+\.md$`; `^PSIRT-\d{4}-\d{3}$` |
| `psirt.acknowledgeHours` / `psirt.notifyHours` / `psirt.reportHours` | The three deadlines in hours: acknowledgement / first outbound notice / final report | 24; 72; 336 |
| `psirt.outboundMarkers` / `psirt.placeholders` / `psirt.bannedWords` / `psirt.notifySections` | Outbound marker words, placeholders, internal wording banned from outbound documents, required sections of the 72 h notice | `已发送` (sent); `⟦`/TODO/TBD; empty; empty |

The rule is: **anything unconfigured is reported as skipped, never as checked**. An unknown field is an immediate error (so a typo cannot fail silently), `null` explicitly clears a default, and keys starting with `_` plus `$schema` are ignored as comments. The config file may carry a UTF-8 BOM.

The directory named by `extracts.dir` holds the source extracts (`.txt` / `.md`, extracted once and never changed again); `_extract_index.json` then declares "how the document refers to this source → extract filename":

```json
{
  "documents": [
    { "match": "61508-2", "file": "iec61508_2.txt" },
    { "match": "61800-5-2", "file": "", "note": "the original volume is a scan with no text layer, so no text can be extracted" }
  ]
}
```

Leaving `file` empty is **a deliberate statement**: I know this source, but no usable extract exists. Such rows are reported as "N lines unverifiable", not as "undeclared source" — the two must stay apart: the first asks you to add an extract (or run OCR), the second only asks you to register one line in the index. A source is identified by "the heading of the enclosing subsection + the source/origin column of the same table", so a table citing two standards at once is still resolved correctly; rows that cannot be identified are only counted, never guessed.

Quotation comparison has three levels, counted separately in the report (`verbatim N | whitespace-and-punctuation-insensitive N | approximate N | miss N`):

1. **Verbatim** — the exact string appears in the extract.
2. **Whitespace and punctuation ignored** — text pulled out of a PDF breaks words at line ends and leaves hyphens at the end of a line; this level strips whitespace and punctuation before comparing.
3. **Approximate** — enabled only when `extracts.tolerance` is set (> 0); a similarity of at least `1 - tolerance` counts as a hit, and the similarity is reported at info level. **Turn this on only for OCR extracts**: a scan has no text layer, so OCR is the only option, and OCR turns `IEC` into `1EC` and eats spaces between words. Without a tolerance those artifacts are reported as "quotation rewritten" — the worst kind of false positive; report it a few times and nobody trusts the rule again. An approximate hit is still info: the difference may be OCR noise or a real rewrite, and only the original can tell.

For extracts marked `ocr: true` there is one more tier: when a fragment does not match as a whole, it computes "what percentage matched" over 24-character windows. At half or better it reports info "the quotation matches only X% in the OCR extract"; below half it reports "not found in the OCR extract". The tier exists because OCR **dropping a whole line** is common (column breaks, text under a figure): when the second half of a line is eaten, the preceding sentence actually does match — that case must be reported apart from "this sentence is not written that way in the original", otherwise the reader cannot tell whether to fix the quotation or re-run OCR.

(Field note: OCR the same scan at 300 / 400 / 500 dpi, take the character-richest version per page, then add the lines that appear in the other versions but not in the main one — that beats any single dpi, because a single dpi drops whole runs of lines on pages with complex layout.)

### Open questions: entries live in the authoritative document, pointers elsewhere

"Open questions" is the only section that may be **satisfied by a pointer**. The criterion has three states:

| State | Report |
| --- | --- |
| Has entries (list items or table rows) | Checks as usual that each entry binds "which number it decides" (`OP-03`) |
| Only a pointer line, and it resolves | ✅ "this section is a pointer → `30_评审与前瞻.md` §3 (the authoritative document is there, not restated here)" |
| The pointer does not resolve | `OP-02b` error (file does not exist), `OP-02c` warning (that document has no such section) |
| Neither entries nor a pointer | `OP-02` error |

Pointer syntax is "详见 / 参见 / 另见 / 见 + filename (+ optional `§三`, `第 3 章`)" — the four pointer words are the default vocabulary (`指针`, `详见`, `参见`, `见` all mean "see / refer to" and are configurable), the section may be given as an Arabic numeral or a Chinese one. **Only a pointer that resolves to a heading counts** — "see above" is not accepted, because it makes people believe "the answer is here, just not on this page".

Writing **both entries and a pointer** in one section reports `OP-04` info: the same thing maintained in two places drifts one edit at a time, until the two no longer say the same thing.

The lower bound on the number of entries is optional and applies only inside the named authoritative document (`openQuestions.minItems` + `openQuestions.authoritative`, default 0 = none). **Deliberately no "at least three"**: such a threshold names no source of false positives, and in practice it forces people to split one pointer into three lines of filler — once a rule produces that, the rule is wrong. An authoritative document that is not empty is enough; how many questions there are is up to the problem.

### What the fact table looks like: `facts.example.json`

`_facts.json` has two blocks, both shaped as in [facts.example.json](facts.example.json) at the package root (all values are fictional; copy it to `<spec-folder>/_facts.json` and edit):

- **`entities` / `addressMap` / `capacities`** — single-source facts. Entity name → allowed sizes and base addresses, values and actions that are explicitly impossible, plus a `source` line (printed with the error). Unregistered facts are not checked; wrongly registered ones keep reporting wrongly.
- **`numbering`** — ownership of ID families (used by `FX-07`). Once IDs are split into families, the same short ID gets defined in two documents, and `families` writes down "who is allowed to define this ID". `pointerWords` in the same block lists the words that make a line a pointer instead of a definition; the defaults are Chinese (`指针` / `详见` / `参见` / `见` = "pointer / see / refer to / see") plus `→`, and you extend the list for your own language:

```json
"numbering": {
  "pointerWords": ["指针", "详见", "参见", "见", "→"],
  "families": [
    { "id": "X", "re": "X-\\d{2}", "owners": ["20_规格定义.md", "70_需求追溯矩阵.md"] },
    { "id": "R", "re": "R\\d{1,4}", "owners": ["90_变更史.md"], "exclude": ["R0"] }
  ]
}
```

`owners` are the homes (more than one allowed: the authoritative document and the summary matrix both count). A definition row in a non-home file is an error; a line counts as a legitimate pointer only if it carries **both a pointer word and the name of a home** (e.g. `` `HG-03` 定义见 95_危害分析与日志.md §八 `` — "HG-03 is defined in section 8 of that document"). A sentence with a lone "见" does not count, otherwise a note like "不再见 3 月" ("no longer seen in March") would slip past. `exclude` handles same-shape-different-meaning: when a short ID elsewhere means something else (a part number or a version tag rather than an ID of this family), register the value and rows whose first cell is it stop counting as definition rows. A malformed `numbering.families` (not an array, missing `id`, `owners` not a non-empty array, `re` not a valid regex) exits with code 2 and names the family and the key.

#### What each `entities` field means

| Field | What to write | Which rule reports it |
| --- | --- | --- |
| `aliases` | Other names for the same entity (recognised when the document uses them) | Used to recognise the entity; without it only the entity name is recognised |
| `sizes` | Sizes that are **legal** for this entity (`8KB`, `512B`…). **Used in error text only**; it is not a positive assertion | `FX-01` prints "its capacity is …" when it errors |
| `forbidValues` | Sizes this entity **can never** be. A hit is an error | `FX-01` |
| `bases` | Legal base addresses (also only for text) | `FX-02` prints them when it errors |
| `forbidBases` | Base addresses that can never belong to it | `FX-02` |
| `scales` | The entity's **order of magnitude** (`64KB`/`128KB`/`1MB`-style scale tiers, kept apart from "capacity") | `FX-04` prints them when it errors |
| `forbidScales` | Scale tiers it can never have | `FX-04` |
| `forbidActions` | Actions this entity **cannot perform** (e.g. `导出密钥` — export the key) | `FX-03` |
| `source` | Where the fact comes from (e.g. `20_规格定义.md`, its section 2, the example entity row), printed with the error | Not checked; only helps a human locate it |

The key distinction: `sizes` is **a whitelist without a positive assertion** (prose has too many legal ways to write it, so a positive assertion is guaranteed to misfire); the work is done by the four **negative assertions** `forbidValues` / `forbidBases` / `forbidScales` / `forbidActions`. At the top level you can also write `capacities` as "value → owning entity" (`{"8KB": ["Example entity A"]}`) and `addressMap` (`{"0x40000000": ["Example entity A"]}`): those are ownership tables **starting from the value**, used to catch "A's capacity written onto B"; `forbidValues` is a blacklist **starting from the entity**, used to catch "B written as a value it cannot be". They complement each other; either side works.

#### How to fill it in and keep it current

1. **Let the script propose candidates first.** `node skills/product-spec-audit/scripts/fact-guard.mjs <spec-folder> --suggest` lists sizes adjacent to upper-case tokens and adjacent base addresses as candidate entities; copy them in and edit. It only proposes, never decides which is right.
2. **Write them into `_facts.json` by hand.** Register only values that several documents will cite (one number, one place) — a registered fact is a value the script will no longer tolerate being written another way, so registering unimportant facts only creates work for you.
3. **`forbidValues` grows with each alert.** Every time `FX-01` says "entity X is written as size Y", decide on the spot: is the document wrong (fix the document), or was Y never X's (add Y to that entity's `forbidValues` and add it to the real owner's `sizes`/`capacities`)? The same mistake then becomes mechanically catchable next time.
4. **When a value changes, change the fact table — do not annotate beside it.** When the fact table and the spec table conflict, whichever side you change needs a change record; `FX-06`'s ledger-citation check covers something else (verbatim quotations of source text), so do not mix the two.

## Key files generated by script: `spec-init.mjs`

A spec folder has a set of **key files and directories**: the six document names in `_spec-config.json`, the source-extract directory and its index, the PSIRT record library, and the five authoritative places behind the trace matrix. Written wrong, they raise no error — the script does not find them, treats the feature as unconfigured, silently skips the whole class of checks, and the output still says "all checks passed". So they must be able to generate themselves and to detect their own drift:

| Mode | What it does | Effect on existing values |
| --- | --- | --- |
| `detect` (default) | Report only: per key, kept / new / drifted / different / to-confirm | Does not touch files |
| `write` | Fill blanks: write new keys into `_spec-config.json`, add unregistered extracts to `_extract_index.json` | **Fills blanks only, never overwrites** |
| `sync` | Fix drift: when the file a config value points at no longer exists, switch to the one that was detected | Touches only keys pointing at a missing file |
| `check` | For commit hooks: exit 1 on drift, a missing required key, or a broken index | Does not touch files |

Three rules, each forced by a real incident:

1. **Fill blanks, never overwrite.** A non-empty config value is treated as "a human decided this" and the generator leaves it alone. The other way round, a user's hand-tuned `attribution.values` or `retirement.terms` would be wiped by the next generator run.
2. **Report "different" and change nothing when both files are real.** Detection finds `40_功能安全核心规格.md`, the config says `41_信息安全核心规格.md`, and both exist — the script has no standing to decide which is the requirement source; it lays out the disagreement (with the list of same-family names) for a human to settle.
3. **Report "to-confirm" when it cannot guess.** A missing `docs.spec` or `docs.ledger` is additionally marked "required, must be filled in by hand"; it never invents a filename to fill the hole.

Generated output carries a provenance marker:

```json
"_generated": {
  "by": "product-spec-audit/lib/spec-init.mjs",
  "schema": 1,
  "note": "值一旦被手改，脚本不再覆盖它（只有 sync 会修指向不存在文件的键）",
  "lastRun": "2026-11-25T06:35:12.004Z"
}
```

The `note` string is written by the script verbatim in Chinese — "a value once edited by hand is no longer overwritten; only `sync` repairs keys that point at a file which does not exist" — so keep it untranslated when you compare against your own `_spec-config.json`.

The fact table gets candidates only: the script prints the list of "the same address / the same unit-bearing number appearing ≥2 times across documents" (or saves it as markdown with `--out`), and **never writes a value into `_facts.json`** — which entries are single-source facts, and which one wins, is a human judgement.

Wire it into a commit hook:

```bash
node skills/product-spec-define/scripts/spec-init.mjs product-spec --mode check
```

## Plugin-level configuration

The bundle ships its own provider (provider name `product-spec-audit`, rank 300) and does not insert `@deepseek-ai/dsh-skill-filesystem`, so there is nothing to configure at the plugin level. Skill names, descriptions and `whenToUse` live in each `SKILL.md`'s frontmatter; `disable-model-invocation` and `user-invocable` are parsed per DSH convention, and getting them wrong makes the whole skill be skipped with a warning in the host log.

## Limits and boundaries

- **Only mechanically decidable rules run automatically.** Boundary isomorphism, union overlap, self-contradicting numbers and the like have no dependable automated test and stay manual; each entry in the defect catalog is marked with "the rule that catches it" or "human only".
- **Vocabulary-driven rules are off by default.** Attribution values, retired terms and safety mechanisms are project knowledge the script cannot guess; unconfigured means skipped, and it will not substitute someone else's vocabulary for your judgement.
- **The fact table is yours to write.** The precision of `fact-guard.mjs` depends entirely on the single-source facts in `_facts.json`; the script will not go to the datasheet for you.
- **Not a compliance certificate.** A passing check means this document did not hit the known mechanical errors; it does not mean the spec is correct, complete or safe.
- **Chinese documents, Chinese criteria.** The rules and templates target Chinese review practice; writing specs in English works, but the anchor and retired-term vocabularies need configuring.
- Only Markdown tables and heading structure are handled; if the spec lives in Excel or an online document, export it to Markdown first.

## Verified and not verified

Verified: the package manifest is recognised and applied by DSH's plugin manager; all six skills have legal frontmatter (kebab-case name + description); `index.js` lists the same six skills both in place and when copied to a temporary directory and renamed, and every `resourceBase`-relative script, reference and template exists; the eight scripts have run against real spec documents and copies of them, including the paths for missing config, broken config, BOM, and `--config` pointing at a nonexistent file; `spec-init.mjs` reports all 13 keys as "kept" on a real spec folder, and on a fixture walks through "missing item → write fills it → idempotent → after a rename, detect reports drift / check exits 1 / sync fixes it" plus "both files real → report different, and neither write nor sync touches it"; `trace-check.mjs` and the Python script it was ported from report the same set of inconsistencies in the same order on two rounds of deliberate mutation (10 and 11 findings); `psirt-check.mjs` reports zero false positives on a real exercise record set and hits missing files / placeholders / a missing section on three deliberately broken counter-examples respectively; the figure skeleton produces an image with Pillow on the same machine, with line-start prohibition and both overflow assertions exercised; a full-package scan finds no leftover absolute paths.

The first real run fixed three heuristics in `audit.mjs` that misfired: grouping columns (subsystem / module) and the revision table (round / version) no longer trigger the same-row duplicate check; comparisons such as `<50ns 变成 >1µs` (the Chinese word is "becomes") are no longer read as a `<placeholder>`; the exploration notes' "list to verify" is judged on "how to verify + blast radius" rather than the spec table's stricter "which number it decides". All three have regression samples.

Not verified: the auto-trigger accuracy of the skills in a new session — that depends on how well the descriptions match your wording. After installing, try one natural-language sentence; if nothing triggers, extend that skill's `whenToUse`.

## Contributing and feedback

For problems, false positives or rules you want, open an issue with a minimal reproduction document (a Markdown fragment that triggers the rule is enough). False positives are worth handling before misses: one misfiring rule makes people switch off the whole set of checks.

Without a repository account, or if you merely want to say "this check is unusable in our project", mail **e_way@163.com** (please start the subject with `product-spec-audit`). For a false positive, include three things: the rule ID (e.g. `GL-01`), what that passage looks like, and what the rule should have let through — those three are enough to locate it, no need to attach the whole project.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE). The methodology is in [docs/METHODOLOGY.md](docs/METHODOLOGY.md); the defect archive is in [docs/DEFECT-CATALOG.md](docs/DEFECT-CATALOG.md).
