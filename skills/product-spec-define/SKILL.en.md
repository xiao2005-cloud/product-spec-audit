---
name: product-spec-define
description: Turn exploration notes into a reviewable spec definition: a spec table sectioned by subsystem, every row carrying source, attribution, confidence and area/pin (面积 / 引脚) cost, plus self-consistent roll-ups, package presentation, SKU pruning, economics and open questions. Use when the exploration gate has passed and the first spec table is due, or when an existing spec table has to be rewritten for a new round.
whenToUse: The user says "write the spec table out", "produce a first Die spec", "merge the specs of two products", "can this version be finalized?"; requirements from several scenarios must be merged into one table with the differences explained; area or pin budgets must be computed, or SKUs pruned.
---

# Product spec formation (S3–S5)

Input: exploration notes (default `10_探索纪要.md`, see `docs.explore` in `_spec-config.json`; scenario matrix, boundary proposition, requirement-union draft, to-verify list).
Output: spec definition (default `20_规格定义.md`, see `docs.spec`), structured after `assets/spec-template.md`.

Precondition check: if 满配点重叠 (full-config overlap) in the exploration notes has not passed → stop. That is two products, not one platform. Writing a spec table cannot repair a boundary error.

Step 0 (run once whenever you start work): `node <this bundle>/skills/product-spec-define/scripts/spec-init.mjs <spec dir>`. It reports key by key whether the five sources of truth in `_spec-config.json` **still line up**: the six document names, the extracts directory and its index, the PSIRT record store, the traceability matrix (保持 keep / 新增 new / 漂移 drift / 不同 different / 待确认 to be confirmed). On 漂移 (drift) fix it with `--mode sync` (it only rewrites keys that point at files which do not exist). On 不同 (different) do not let it change anything: when both files are real, only you know which one is the source of truth. On 待确认 (to be confirmed) fill it in by hand. It also reads **`docs.spec` only** and checks whether your headers and section names go beyond the default vocabulary: an English `Owner` column or a self-invented group heading (`Actuator drive`) comes back as a 新增 (new) proposal, and only `--mode write` puts it into `audit.headers.*` / `audit.sectionWords.SC-0x`. It also proposes **source-of-truth table candidates** (§S6.6): a table with both an attribute-like column and a value-like column, at least two entities and a majority of numeric value cells is reported by section and column names, and `--mode write` puts it into `truthTables` with **`attrs` left empty** - only you can say whether an attribute is `pow2` / `sum` / `ceil` / `eq`, and a wrong guess freezes a bug in place. In a brand-new project where `docs.spec` is not set yet it falls back to every `.md` in the directory, otherwise the mechanism would only ever work for an existing project. (Which is the point of this step: skip it and `audit` treats an English header as "no attribution column", then judges the whole document as missing one thing after another.) Skip this step and every later script may run against an empty config and then quietly report "all passed".

## Writing rules (more important than the content template)

1. **One spec per row, four columns mandatory**: spec value | source | 归属 (attribution: shared / scenario A / scenario B) | confidence.
2. **Testable**: units, lower and upper bounds, conditions. "High precision" and "rich" are not allowed in the spec column.
3. **One parameter, one value**: a given parameter may carry exactly one number in the whole document. If you want a range, write the range — do not give a second single-point value elsewhere in the prose.
4. **Four confidence tiers**: ✅ final or proven by datasheet / 🔵 second-hand teardown or industry benchmark / 📐 logical inference pending verification / 🚫 not obtained. The legend must be at the top of the document, and every use in the body must carry its marker.
5. **Cost follows the table**: give the subsystem's area or pin (面积 / 引脚) cost right after its table; a row without a cost does not enter the roll-up.
6. **Attribution is not a disclaimer**: a row marked "scenario B" must state how it is switched off in scenario A (clock gating / power domain / pin muxing).
7. **The source column must point at something still alive**: a device, a standard clause, a measurement, or the basis of an inference — but only something that exists in the current design. Cite a mechanism that has since been replaced or deleted and the row is a dangling argument: nothing errors, it just lets the review believe this point was already argued.
8. **Write per core, never "×N groups"**: one row per core instance in the CPU table; optional units (vector/matrix extension, NPU, lockstep, dual issue, accelerators) are per-core synthesis options, not inherent properties of the architecture, so state which core they land on and in how many copies. Write them as one group row and "does this core actually have it" becomes a decision that was never made, while area, throughput and the safety argument all rest on it (real failure: one round wrote the vector/matrix extension as a single "×2 groups" row, while elsewhere it argued a scenario's workload could not run with "a pure-scalar implementation leaves only 3–4% of the throughput" — two adjacent rows contradicting each other, and nobody caught it).
9. **Read the basis and the configuration side by side once**: when you are done, take every accelerator or mechanism named in the `算力预算依据` (throughput-budget basis) / source column and go find where it lands on a configuration row. Missing, or landing on a different core, means it is wrong.
10. **Inference must label itself**: assumptions, extensions and inference one notch inward or outward are allowed, but every one of them must explicitly say「（推演，非需求）」(inference, not a requirement) — once in the subsection heading, and again in the spec or source cell of any hypothetical table row. The reason is practical: an unlabelled assumption looks exactly like a requirement in a review, while behind it there is usually no customer, no measurement and no owner. A source column reading "Round N", "same as above" or "user decision" with no external anchor is the typical shape of this (real failure: one round wrote a "10 kHz sampling loop" as a requirement with source "Round 5", when it was in fact a hypothetical follow-up question from the previous round's discussion of an acceleration option; the next round exposed it only by asking "where in the original document did this come from?").

## S3 Spec–cost table

Sectioned by subsystem, suggested order: CPU/throughput → memory → execution chain (PWM/comparator/driver) → analog front end (ADC/ΣΔ/PGA/amplifier) → communications → security → power and clock → foundation.

Each section is a three-piece set:
- the spec table (with the four columns)
- the area cost of that section (mm² or share)
- the pruning switches of that section (which rows a given SKU may turn off)

Build the **roll-up table** immediately afterwards: area range per block, total on the last row. The total must equal the sum of the parts (±0.1 mm²; note any difference caused by rounding).

## S3.5 Change propagation check (mandatory when editing an existing spec, skippable when writing a new one)

When you change an architecture, swap a core, change a package or change a process node, what gets missed is rarely the new thing — it is **old arguments still hanging on a deleted mechanism**. Five steps:

1. **Write down the change point**: one sentence on what changed and why (this sentence goes into the revision log not for the reviewers, but for yourself three months from now).
2. **Search dependencies backwards**: grep the whole document for the old mechanism name, the old number, the old package name, and list "which rows' source column, which argument paragraph, which roll-up number depends on it". Typical hiding places: the source column, the safety-level argument, the pruning red lines, the area total, the pin total. Do not do this file by file in the editor — run the impact search first:

   ```bash
   node <this bundle>/skills/product-spec-define/scripts/impact.mjs 缓冲 容量 --all --dir product-spec
   ```

   It returns every hit as "file › section + line number + original text", separately lists **where else the same value shows up** (one number scattered across several copies is the hardest propagation gap to find), and labels the matched numbers with the entity names from the fact table. It is a search tool, not a verdict: a hit does not mean you must change it, a miss does.
3. **Judge each hit three ways**: still valid (one line on why it is unaffected) / needs recomputation (go compute) / **dangling argument** (the source cites a mechanism that has been retired — the most dangerous kind, because it reads perfectly normal).
4. **Recompute the affected roll-ups**: area, pins, NRE. Then re-check whether the full-config point moved — adding 4 pins in one place can turn a package from "just fits" into "does not fit".
5. **Run the consistency scan (mechanical step, do not rely on memory)**:

   ```bash
   node <this bundle>/skills/product-spec-define/scripts/consistency-scan.mjs product-spec
   ```

   Pass the **whole spec directory in** (a file list also works; a directory is expanded recursively, skipping `_bak`/`node_modules`/dot-directories). Cross-file rules (the real count behind `CN-01`, the terminology table in `GL-01`, the companion files for `SUM`/`IDX`) only hold when "the source file is in the scanned set": scan one or two files and the rules are skipped while the output still looks green — the script then prints a "only 1 file scanned this run" notice line and writes the out-of-set files it actually used into the "skipped" line. Do not read green as "checked".

   It checks nine kinds of "is the same thing still consistent across places": `TB-01` table column counts (a new row missing a pipe, a whole block of rows appended to the end of another table), `TB-02` a table split in two by a blank line (the rows after the gap silently stop belonging to the header), `LIST-01` numbered-list gaps (a new item inserted in the wrong place, or the numbers after it never renumbered — `TB-01` only looks at tables and cannot see a `1. 2. 3.` list), `SC-09` duplicate section numbers, `SUM-01` whether the roll-up total equals the sum of the parts, `SUM-02` whether the total row is the last row of its table (otherwise rows added later silently fall outside the total), `IDX-01/02` whether a referenced number exceeds the actual maximum, `CN-01` whether a hand-written "共 N 条" (N items) equals the real count of numbered items (taken from the whole spec directory, not just the scanned set), `CN-02` whether the parts in one row add up to the stated total, `GL-01` whether the body uses a word bare that sits in the terminology table's `不要写` (do-not-write) column, `REV-01` whether every revision table follows the direction its family declares in `audit.revision.tables`, with strictly increasing, duplicate-free version numbers (families are pinned by globs; several tables in one file are judged separately; a table that no entry covers is reported as "uncovered, rule not applied" instead of being skipped silently). `--json` emits structured results (including `coverage`: how many files were scanned, how many `CN-01` pairs were checked, which out-of-set files the numbering came from); exit code 1 means an error. Historical comparisons written as "old range → new range" (for example `R1–R8 → R1–R12`) pass automatically; a table with no configured vocabulary prints "skipped".
6. **Record it**: conclusions go into the "why" column of the revision log (`修订记录`); anything unresolved goes into open questions with a clear statement of which number it decides.

Verdict: if after a change you only touched the new parts and nothing else moved by a single character, there is probably a dangling argument nobody found. Run both scripts before delivering: `audit.mjs` owns "is each place self-consistent" (including `FS-02`, which catches "declares a mechanism retired while elsewhere still cites it as a source"), and `consistency-scan.mjs` owns "is the same thing still consistent across places". **Neither checks whether the conclusion is right** — that is a human reading job.

## S4 Presentation

Three tables, none optional:

1. **Pin budget table**: function | pin count | note. Sum item by item to get the "full-config pin count". This is the step most often skipped, and skipping it leaves the packaging risk to be discovered just before tapeout.
2. **Package option × feature set matrix**: whether each package can hold the feature set it promises (compare pin counts, keep 5–10% headroom for power/ground/test).
3. **SKU pruning table**: SKU | target scenario | what stays | what is turned off | red lines (anything whose removal affects safety or certification goes here).

Write red-line clauses as negative statements: "the reflex-arc chain is not pruned", "SIL2 is not downgraded", "the dual encoder is not merged" — a hundred times more useful than "preserve as much as possible".

## S5 Economics

Four items, no more:
- Die cost range (area × cost per mm², with the process-node assumption stated)
- NRE and its allocation (masks, IP licensing, package/test tooling, certification)
- Customer BOM impact (how many parts and how much money it saves versus the incumbent design)
- Price band and gross margin, plus the number of years for "annual volume × unit price to cover NRE"

## S5.5 Review rehearsal (skip this section and the review will say it for you)

Add a **评审预演** (review rehearsal) section after open questions and before the revision log, with a fixed four-column header: `最可能被否的点 | 评审会怎么说 | 我手里的数字 | 回应 / 建议` (most likely objection | what the review will say | the number I have | response / proposal).

Three hard requirements:
1. **At least 3 entries**, covering the three classes of hard failure: does not fit (area/pins/thermals), cannot get it (IP availability/yield/supplier), cannot prove it (certification/timing/failure domain).
2. Every "response / proposal" must **give a fix or give a cost** — acknowledging the problem is not enough.
3. The "number I have" column must contain a number — an objection without a number means you have not started thinking yet.

Then add one counterfactual line each: **what if the opposite holds? what if a competitor does it this way? what if requirements change in three years?** One conclusion line per question; if you cannot write one, write "not thought through".

## S6 Open questions (`开放问题`, mandatory, never left empty)

Three elements per entry: **which number it decides** + **owner** + **deadline round** (`轮次`). "TBD" or "to be confirmed later" are not acceptable — they carry no decision power. If you cannot phrase it as a two-way choice, write a range.

## S6.5 Decision ledger (memory across documents)

Before starting a round on the spec document, read the decision ledger in the same directory (default `00_决策台账.md`; the filename is configurable via `docs.ledger` in `_spec-config.json`; the template is `assets/ledger-template.md`):

1. **Reconcile**: has a row in the ledger already settled what you are about to change? If so, do not change it; if you must, write clearly why the earlier decision is overturned.
2. **Register**: append one row for each decision made this round (one that changed a number or a structure, excluded another option, or that someone will ask "why did we decide this" about in three months).
3. **Register rejections too**: options you considered and rejected go into the "被推翻过的想法" (rejected ideas) table with the conditions and the criterion for reopening — otherwise someone proposes it again in three months.
4. **Close the loop on warnings**: a warn from the audit that you do not fix goes into the "未采纳的警告" (unadopted warnings) table with the reason and the approver. "Not fixing" with no reason means there was no audit.

The revision log itself is merged **by topic** (e.g. "architecture rework R2–R3"), not stacked round by round; details and the "why" go into the ledger.

## S6.6 Write one fact once: the source-of-truth table

A number that appears twice has two futures. For any (entity, attribute) pair that two or more places will cite — capacity, block count, pins, core clock, image size, safety metric — create a **source-of-truth table** and let everything else reference it:

1. **One row per attribute**: `entity / attribute / value / basis`, e.g. `ITCM / configured capacity / 128 KB / must be a power of two`, `ITCM / resources / 29 blocks / Σ⌈group ÷ 4608 B⌉`.
2. **Never repeat the number elsewhere** — write "see the source-of-truth table". Every repetition is one more place to drift, and nobody knows how many copies exist when the value changes.
3. **Give each attribute a recomputation rule**. The four common kinds:
   - **Discrete**: "must be a power of two" / "must be a multiple of 4 KB" — the hardware parameter table only accepts these steps; 384 KB is not a typo but a non-existent setting.
   - **Sum**: "parts add up to the total" — a changed split with an unchanged total shows up here.
   - **Rounding**: "resources = Σ⌈part ÷ unit capacity⌉" — **round per part, then sum**; rounding the total afterwards loses blocks.
   - **Bound**: "usage ≤ capacity". **This one is dangerous**: if the intent is "use it all", the rule must say "=". Written as "≤", the checker endorses the error (see the real incident below).
4. **Keep three meanings apart**: **capability / implementation / choice** (configured capacity = hardware capability, physical partition = implementation granularity, link usage = software choice). They may differ, but each must be registered and recomputed on its own; when someone says "unify", state which layer is unified and how the other two follow.
5. **Mechanical check**: `scripts/truth-table-check.mjs` reads the `truthTables` declaration in `_spec-config.json`, recomputes each rule, and reports `TT-02` when the same attribute value also appears outside the table.

**Who proposes the table**: step 0 (`scripts/spec-init.mjs`) already scans for it (attribute column + value column + >= 2 entities + mostly numeric values), proposes the section and the three column names into `truthTables`, and leaves **`attrs` empty** - the rules must be a human decision, because "which rule applies" is a judgement call and guessing a loose one turns that judgement into an endorsement by the checker.

Real incident: a platform wrote its on-chip RAM as 512 KB, the linker script as 384 KB, and the stack top based on 384; the checker's rule was "link usage ≤ capacity", so all three inconsistencies **passed** with "0 errors". Lesson: **a rule loosened to match the current text does not protect the document — it freezes the error.** When writing a rule, ask "would this catch the spelling I believe is right?"; if not, the rule was copied from the status quo.

## S6.7 Capability claims about external IP: check the reference, then conclude

Sentences of the form "external IP / device / standard X **does not support** …, **needs** an external bridge, **must** be adapted" are the easiest to write from memory and the least likely to be rechecked. Before writing one:

1. **Look up the object in the references you already have** (TRM, manual, datasheet, local reference directory). If you cannot find it, write "to be verified" and register an open question — do not write a conclusion.
2. **Put the section number or path on the same line** (basis column or an inline bracket). A local path must exist.
3. **When a claim involves two objects, check both.** "Master A needs a bridge into interconnect B" requires checking B's slave-port types, A's master-port type and the data widths; if any one matches directly, no bridge is needed.
4. **Reconcile against what earlier documents already say about the same object** (the earlier and later descriptions of one IP must explain each other).

Mechanical check: `fact-guard` **FX-11** reads `claims` from `_facts.json` (`subjects` + `assertions` + optional `cite` / `skipDocs`); a line with both a subject and an assertion but no source → ⚠️; a cited path that does not exist → ❌. **It judges whether a source exists, not whether it was read correctly**; step 1 is what actually prevents the error — the tool only makes a miss easier to spot.

Counter-example (really happened): "AHB master into NIC-400 needs an external XHB-500 bridge" stood as the topology for several rounds with format, number and source-of-truth checks all green; the NIC-400 TRM §1.2 says AHB-Lite slave ports are native, and that TRM sat in the local reference directory.

## S6.8 Module specs: one synthesizable block per file

The spec table answers "what does this chip contain"; the people writing RTL need "under what contract is
this block implemented". Folding the latter into the spec table ruins the table (an area item of 0.01 mm²
and 30 register bit fields in one table) and slows both sides down — so split it into one file per block and
leave only an index in the main spec.

Start from `assets/module-spec-template.en.md` (Chinese: `assets/module-spec-template.md`): eleven sections —
functional boundary / register set / states and behaviour / error reporting / parameters and timing / pins
and clocks / acceptance criteria / implementation and DFT / still waiting on system level / reference
comparison / revision history. Three places people get wrong:

1. **Set `type: 工程说明` in the frontmatter.** That line makes it audited as a module spec (required sections,
  pin budget and open-question rules are skipped) instead of as a spec table missing half its chapters. Register
  the type name in `audit.types` of `_spec-config.json`; if you call it something else, register that.
2. **Two register tables and seven hard rules** (section 2 of the template): one offset is one 32-bit word;
   anything ≥33 bits must be split across two offsets, stating which write starts the operation and what
   happens on a half write; offsets are 4-byte aligned and unique; every register in the bit-field table must
   exist in the offset table; every field name cited in prose must have a bit number; one bit-field table
   accounts for all 32 bits — unlisted bits are reserved (read 0, write ignored) and interior holes must be
   named. The first five and the seventh are machine-checked by **RG-01…RG-05 / RG-07** in `audit.mjs`
   (`audit.registerTypes` decides which types are checked); the sixth — read-back semantics — can only be
   written by a human.
3. **Never leave "still waiting on system level" empty.** A module spec is written precisely while the system
   level is open, so "no unknowns" is a lie; state what is blocked and what changes once it is decided.

Keep the criterion count in sync with the index table in the main spec (block | file | criteria | one-line
open item). When the two disagree the index has quietly become an outdated table of contents.

Counter-examples (all real): a CRC block packed a 48-bit stream descriptor into one offset (`ADDR[31:0]` and
`LEN[47:32]`) — fine on paper, unimplementable in silicon; another block cited `IBI_OVR` in three places while
the bit-field table had no such bit; six registers kept reserved bits between fields without ever saying they
were reserved (`CTL[3]`, `ADDR[15:10]`, …). None was a typo: a document where "the table is the contract"
simply had no machine check. `RG-01`, `RG-05` and `RG-07` now catch all three.

## Before delivery

Run both scripts (both zero-dependency, both must reach `❌ 0  ⚠️ 0`):

```
node <this bundle>/skills/product-spec-audit/scripts/audit.mjs           product-spec/20_规格定义.md
node <this bundle>/skills/product-spec-define/scripts/consistency-scan.mjs  product-spec
```

Clear every error before handing it to a human. Judge warnings one by one: either fix them, or state in the document why you are not fixing them.

> Document names, attribution values, core/mechanism pairs and anchor vocabularies are read from `_spec-config.json` in the spec directory; unset keys fall back to generic defaults. See `spec-config.example.json` at the package root for an example.

## Seven human gates before delivery (the part no script covers)

Go through them in order and answer only "pass / fail / to be verified" for each. **Skip any one and it will be raised for you in the review.**

1. **Change propagation**: what changed this time? Use the old mechanism name / old number / old package name to search dependencies backwards — the source column, the argument paragraphs, the area total and the pin total are the typical hiding places. Judge each hit "still valid / needs recomputation / dangling argument". Verdict: **if you only touched the new parts and nothing else moved by a single character, there is probably a dangling argument nobody found.**
2. **One thing, two statements**: read every occurrence of the same thing side by side (pins, area, memory partition, share, level). The numbers all check out, but the two places are no longer talking about the same thing — this is the most frequent defect in this document system.
3. **Text and figure agree**: the figure changed — did the sentence describing it in the companion table change too? Did the numbers quoted in the prose change? (The scripts only check that a file exists, never that its content is right.)
4. **Confirm numeric copies group by group**: for each group listed by `RS-03`, confirm one by one whether it is "the same number" or "coincidentally equal". Only a human knows whether two equal values should be changed together.
5. **Terminology is current**: did this round coin a term or rename one? Was it added to the terminology table? Has the old term been replaced everywhere (**skip historical record rows**)? Note: do not put a banned-word check into a script — legitimate names contain banned substrings and will always false-positive.
6. **Disposition table for source-document items**: every item of the source document is either in the body or in an appendix stating "not adopted + why". **Silent disappearance is the most common source of rework.**
7. **Three-piece set for every open item**: each to-be-confirmed item needs "default value / cost of each option / flip condition". **"Waiting on the customer" is not an answer** — if customer answers are not available this early, give the choices and their costs.

The origin of these seven gates and the real defect behind each one are in `docs/DEFECT-CATALOG.md` (ten classes, 77 entries, all of which actually happened in the same real project — dozens of documents, over a hundred rounds of revision; the model numbers and values in that table are illustrative only).

## Resources

- `scripts/truth-table-check.mjs` — source-of-truth table recomputation (zero-dependency): reads the `truthTables` declarations in `_spec-config.json` (`doc` / `section` / column names / `attrs`), locates the table region and recomputes every attribute: `pow2` (a power of two inside a given range), `sum` (parts add up to the total it states, and match another attribute), `ceil` (each part = ⌈bytes ÷ unitBytes⌉, total = Σ), `eq` (equal to another attribute; with `allowMargin` a smaller value is allowed but the margin amount and reason must be on the same line). It also reports `TT-02` "the same entity+attribute is listed again in another table" (worked examples in prose do not count). **`≤` is deliberately absent** — a rule written as loosely as the current state freezes the bug in place (counter-example in §S6.6). `TT-01` recomputation fails / `TT-02` restated / `TT-03` table structure or missing attribute / `TT-04` config error; `--json`, `--verbose`, `--lang`, `--fail-on error|warn`, `--help`. With no declarations it prints "skipped" and exits 0.
- `assets/spec-template.md` — the full skeleton: frontmatter, legend, ten-section structure (including the review rehearsal), four-column headers, roll-up and open-question styles. Read it with a file-reading tool by path, then copy and adapt.
- `assets/ledger-template.md` — decision ledger skeleton: three tables (decisions / unadopted warnings / rejected ideas).
- `assets/module-spec-template.md` — module-spec skeleton (the eleven sections from S6.8), including the seven hard rules for the two register tables and how they map to `RG-01…RG-05` / `RG-07`.
- `scripts/consistency-scan.mjs` — cross-section consistency scan (zero-dependency): **takes a directory (expanded recursively) or a file list**; cross-file rules need the whole directory. Table column counts, subsection numbering continuity, duplicate section numbers, roll-up totals, numbering ranges and caps, dangling cross-references, companion-file existence (looked up both in the same directory and in the spec root), whether to-be-verified items still track deleted configuration, ledger status and D-reference integrity, reconciliation of count sentences against the real numbered items (taken from the whole spec directory), bare use of a word from the terminology table's `不要写` (do-not-write) column. Run it after changing any number; it catches "you changed the number at A, the copy at B is still on the previous round".
- `scripts/impact.mjs` — impact search (zero-dependency, always exits 0): give it keywords (`--all` requires co-occurrence) and it lists every hit as "file › section + line number + original text + table/number/value", then separately summarizes "where else the same value appears". Use it to search dependencies backwards before a change. It is a search, not a check: it issues no verdict and must not be cited as evidence that "nothing is wrong".
- `scripts/spec-init.mjs` — generation and drift detection for key files (zero-dependency): `--mode detect` (default, report only) / `write` (fill blanks) / `sync` (fix keys that point at files which do not exist) / `check` (for commit hooks, exit 1 on drift or a missing required key). **It only fills blanks and never overwrites an existing non-empty value**; when the config and the detector each point at a real file it reports 不同 (different) and hands it to a human; anything it cannot infer is reported as 待确认 (to be confirmed). It also reads **`docs.spec` only** and checks the header and section vocabulary: when the attribution column, the open-questions section or the round column of the revision table is not written with the default word, or a section heading looks like one of `SC-0x` but matches no built-in word, it proposes adding the observed word to `audit.headers.*` / `audit.sectionWords.SC-0x` (observed words only, never translated; an existing non-empty vocabulary is reported as 待确认 (to be confirmed) instead of being changed). It also prints candidates for the fact table "the same address/value appears in several documents", but **does not write them into `_facts.json`**.
