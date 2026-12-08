---
name: product-spec-audit
description: Consistency audit for spec documents. Runs scripts for the mechanical checks (section completeness, attribution column, area totals adding up, duplicate rows inside a table, confidence legend, pin budget, open questions, revision log, whether a declared safety level has a mechanism behind it, whether an argument dangles after its mechanism was retired, whether sources carry an external anchor, whether assumptions are tagged as inference rather than requirement, duplicate copies of the same numeric value, presence of a review rehearsal, closure of warnings that were not adopted, reconciliation against the decision ledger), then walks the manual checklist for the semantic calls (boundary isomorphism, overlap of fully-loaded points, numbers contradicting each other, requirements written in the same breath as inference). Use before a spec table goes to review, after every revision round, or when you take over a spec table somebody else wrote.
whenToUse: The user says "check this spec table for me", "can this version go to review", "did we miss anything or contradict ourselves"; a spec table was just written or just changed; two versions need a diff; the checks should run in CI.
---

# Product spec audit

Two layers: scripts handle what can be decided mechanically, humans handle meaning. Passing the scripts does not mean the document is ready for review, only that the cheap mistakes are gone.

## 1. Run the scripts

```
node <skill-dir>/scripts/audit.mjs <spec-document.md>
node <skill-dir>/scripts/audit.mjs <spec-document.md> --json
node <skill-dir>/scripts/fact-guard.mjs <spec-directory>     # cross-document fact reconciliation, see "Fact reconciliation" below
```

The skill directory is the directory this file sits in. Exit codes: `0` no errors, `1` at least one error, `2` usage or file error, so it wires straight into CI.

> Document names, attribution values, core/mechanism pairs and the anchor vocabulary all come from `_spec-config.json` in the spec directory; without one the generic defaults apply. See `spec-config.example.json` at the bundle root.
>
> **The config file is itself a second hand-written copy of the facts**: every key may be omitted (omitted means inherit the default), **arrays replace the whole list rather than append to it**, and `null` clears that item explicitly (the same as switching the corresponding rule off). So it needs its own invariants, run alongside `audit.mjs`:
>
> | Rule | Checks | Why it earns its own row |
> | --- | --- | --- |
> | CFG-01 | Every file named in `docs` must really exist | A renamed document with a stale config means the rules that depend on it (CH-01, VR-01, CNT-01 and friends) **silently stop running** and nobody knows. Fix: `product-spec-define/scripts/spec-init.mjs <spec-directory> --mode sync` (rewrites only the keys that point at files which do not exist) |
> | CFG-02 | `safety.carriers` and `retirement.terms` must not intersect | A "rejected mechanism" that is also treated as a "legitimate safety carrier" makes FS-01 either wave the document through or fire falsely; a project that never sets `safety.carriers` inherits the generic table (lockstep, 1oo2D and the like, whose default names are Chinese), which is where this bites most often |
> | CFG-03 | An override of `anchors.keywords` must be a **superset** of the default list | Arrays replace, so dropping one word silently drops one class of external anchor (`21434`, `third party`, `certification`, say) from recognition, and nothing is reported |
> | CFG-04 | The `match` prefixes in `audit.profiles` must hit real documents, and `skip` must list **known rule numbers**; same for the prefixes in `audit.specDocs` | A wrong prefix (`100_` for `10_`) means that profile never applies, and a wrong rule number (`SC-09`) means "believed skipped, actually still running"; neither reports anything. A wrong `specDocs` prefix quietly drops that document back to "infer the type from the content" |
> | CFG-05 | Files named in `numbering.families[].owners` must exist (checked together with `fact-guard.mjs`) | After a rename, definition-line judgement for that family **silently lets everything through** (nobody is an owner, so nobody reports a definition line) — the same class of accident CFG-01 guards against |

### Document type profiles (`audit.profiles`)

The structural rules (`SC-0x` required sections, `PN-0x` pin budget) are written for a spec table. Evidence packs, process manuals, drill records, trace matrices, ledgers and analysis files have a different structure, and reporting against them only trains people to ignore warnings. Register them once in the config:

```json
"audit": {
  "profiles": [
    { "name": "source-note", "match": ["50_"], "skip": ["SC-01", "OP-01", "CF-01"] },
    { "name": "non-spec", "match": ["00_", "05_", "90_"], "skip": ["SC-01", "SC-07", "PN-01", "OP-01"] }
  ]
}
```

`match` is a file-name prefix: the two entries above mean "source extracts / evidence pack" and "decision ledger, glossary, change history" (that is the non-spec family such as `00_决策台账.md`, `05_术语与缩语表.md`, `90_变更史.md`). Substitute the documents your project actually has.

### Document type: `audit.specDocs` (what counts as a spec-definition document)

`RP-01` (review rehearsal) is required only of spec-definition documents. The old implementation inferred the type from "does it have a summary / area-budget section" — add a summary chapter to a document and it suddenly becomes a spec definition and suddenly owes a review rehearsal: the type got decided by content as a side effect, which is hidden coupling. Once registered, the type is declared, and only an empty list falls back to inference:

```json
{ "audit": { "specDocs": ["20_", "21_", "40_", "60_"] } }
```

(The prefixes in the example point at the spec definition, subsystem spec, safety spec and interface spec; use the prefixes of whichever documents are spec-definition style in your project.) A wrong prefix is caught by `CFG-04` (wrong means that document quietly drops back to inference). When creating a new config, `spec-init.mjs` writes all four sections `confidence.marks` / `confidence.requiredMarks` / `audit.profiles` / `audit.specDocs` in one go — the library has defaults, but a default should not be the project's only documentation: nobody edits a threshold that lives in a section which does not exist.

Three cautions: `match` is a **file-name prefix** (`startsWith`), and the **first** matching profile in array order wins — put the specific one ahead of the broad one (`10_`…); `skip` takes rule numbers only, and a wrong number is caught by `CFG-04`; a profile should switch off only structural and noise rules — hard defects such as `FM-01` / `CF-01` / `CH-02` must never be switched off. The result line says so explicitly: "skipped by type (profile "…"): … — this means *not checked*, not *checked and passed*", and `--json` carries the `profile` / `skipped` fields.

Rule list:

| Rule | Checks | Level |
| --- | --- | --- |
| FM-01/02/03 | Whether frontmatter carries created / tags / status, and whether the status value is legal. **`FM-01` is warn by default** (frontmatter is a team convention, not a spec defect; to block on it in CI set `audit.frontmatter = "error"`, to ignore it `"off"`) | warn (configurable error / off) |
| SC-00 / SC-01…08 | Whether the eight chapters — scenarios, compute, storage, analog front end, communication, safety, summary, open questions — exist as separate chapters. **A freshly started draft should not be scolded chapter by chapter**: when there are no more than `audit.draftMaxSections` (default 4) level-2 headings, the document is treated as a chapter draft and a single `SC-00` line says so; `audit.sectionProfile` takes `full` (always treat as a complete spec) or `chapter` (always treat as a draft). The built-in vocabulary already includes the common English forms (scenarios/needs/scope, memory/storage, summary/totals…); your own section names (`Actuator drive`, `power budget`) go into the matching group of `audit.sectionWords` (`{"SC-04": ["actuator drive"]}`), and `spec-init` proposes which group to add when it sees such a heading | info / warn / info |
| AT-00/01 | Whether the spec table has an attribution column (the column name comes from `audit.headers.attribution`, default `归属` (attribution); an English document sets it to `Owner`), and whether any row leaves that column empty. Once `attribution.values` is listed in `_spec-config.json`, values are also checked against that set (empty by default = only empty cells are reported). The whole header vocabulary defaults to Chinese — attribution `归属`, round `轮次`, open questions `开放问题`, ledger `决策` / `依据` / `状态` — and is changed under `audit.headers.*`, which is overridden per key: writing only `attribution` does not wipe the other three. Three sub-ids: `AT-01a` lists the offending rows (at most 8), `AT-01b` summarises the rest in one line, and `AT-02` says "only empty cells are checked this round" when `attribution.values` is not configured | info / error |
| AR-00…03 | Whether the area total equals the sum of the line items (tolerance 0.1mm²), and whether any range is inverted | error / info |
| AR-04 | Whether rows such as "undecomposed / margin / other" name a physical object (IO ring × pin count, say); a row with no physical basis holding >10% of the table total is a warn | warn |
| PL-01 | Whether angle-bracket template placeholders (`<placeholder>` and similar `<…>`) are cleared before review — a template that never became real values makes the reviewer guess for you. Angle brackets inside inline code do not count | warn |
| DU-01 | Whether any **whole row is duplicated** inside one table (left over from copy-paste). Rows are compared whole, not by first cell — in grouped tables (subsystem / module / scenario) several rows legitimately share the first cell, and first-cell comparison would report all of them as duplicates | error |
| CF-00…05 | Whether the confidence legend exists (`CF-01` requires only the grades listed in `confidence.requiredMarks`, ✅ and 📐 by default; the legend heading is found through `confidence.headingWords`, default `置信度` (confidence) / `confidence` / `图例` (legend), case-insensitive; only a table row, a list item or a "mark = meaning" form counts — a prose sentence "we use ✅ and 📐 for strength" does not), whether the marks are all used, and whether the legend contains **unregistered marks**. **The legend must be anchored by a heading** (the heading must contain a word from `confidence.headingWords`) — a blockquote line `> Confidence legend: ✅ = …` does not count, because it makes "is there a legend" depend on the author's prose style instead of document structure | warn / info |
| — | The grades are not a hard-coded four. `confidence.marks` is the registry of "mark → meaning" (✅ / 🔵 / 📐 / 🚫 by default). When you need a fifth grade (e.g. `🟡` = implemented but evidence not closed, common in implementation ledgers and boot matrices) add one line to the config and `CF-01/02/04/05` all follow that table. `❌` / `⚠️` belong to the compliance-status axis, not to the confidence axis; `CF-05` does not count them | — |
| PN-00/01/02 | Whether a pin budget exists (`PN-00`: the text mentions pins but the table is missing, which usually means PHY / supply / ground pins were left out), and whether it has a fully-loaded total | warn |
| OP-01/02/02b/02c/02d/03/03a/04 | Open-questions chapter: entries / pointers to a real source (which must resolve) / neither. An entry must also bind "which number does this decide"; repeating the content and pointing at a source as well is reported as "maintained in two places". Pointer failures are reported separately: `OP-02b` the file does not exist, `OP-02c` the file exists but the section does not, `OP-02d` the source document has fewer entries than `openQuestions.minItems`; `OP-03a` is the passing line for "every to-be-verified item states how it will be verified and what it affects" | error / warn / info |
| RV-01 | Whether a revision log exists | info |
| FS-01 | A declared SIL/ASIL level: is there a statement of which mechanism reaches it | warn |
| FS-02 | Where the document says "we no longer use mechanism X", does another place still cite it as a source (a dangling argument) | warn |
| RS-01 | The source column points only at internal rounds (Round N / `同上` (same as above) / `用户决策` (user decision)), with no part, standard, measurement or customer anchor | info |
| RS-02 | Whether assumptions and inference are explicitly tagged `（推演，非需求）` (inference, not a requirement) | warn |
| RS-03 | The same dimensional value (e.g. `25.6–34.7 mm²`) appearing in 2 or more chapters, 3 or more times — the high-risk zone for fixing one copy and forgetting the other | info |
| RP-01 | Whether a "review rehearsal / weak spots" chapter exists: at least 3 challenges, with "suggestion / response" columns and both actually filled in | warn |
| RP-02 | Whether there is any trace of the three counterfactual questions (reverse it / a competitor / three years out) | info |
| WC-01 | In the "warnings not adopted" table, whether each row says why it was not fixed and who approved that | warn |
| CH-01 | Whether a decision ledger exists in the same directory (default `00_决策台账.md`, see `docs.ledger`), whether it has decisions registered, and whether the required columns are all present (names from `audit.headers.ledger`, default `决策` (decision) / `依据` (basis) / `状态` (status)) | info / warn |
| CFG-01/02/03 | Vocabulary config self-check (runs only when this directory really has a `_spec-config.json`): whether the `docs` files exist, whether `safety.carriers` collides with `retirement.terms`, and whether an override of `anchors.keywords` dropped default words; `CFG-00` is the passing line for "this directory has no config file, everything uses the defaults", and `CFG-04` checks whether the rule ids written in `audit.profiles` (`match` / `skip`) and `audit.types` are known | warn / error |
| RG-00 | The document has an offset table plus a bit-field table, but its `type` is not in `audit.registerTypes` (default: only `工程说明`), so the register rules did not run. This reports "not checked", not "checked and passed" | info |
| RG-01 | Whether a bit range fits inside one 32-bit word (`[hi:lo]` with `hi ≤ 31`). **Anything ≥33 bits must be split into two offsets**, stating which write starts the operation and what happens on a half write — real incident: a 48-bit stream descriptor packed into one `0x014` | error |
| RG-02 | Whether two fields in the same register overlap (one bit owned by two fields; the read-back depends on who wrote last) | error |
| RG-03 | Whether offsets repeat (one offset holds one register) and are 4-byte aligned; range notation such as `0x040–0x07F` counts as one span and is not checked for duplicates | error / warn |
| RG-04 | Whether every register named in the bit-field table is defined in the offset table | warn |
| RG-05 | Whether every field name cited in prose (criteria, error tables, state machines) has a bit number in the bit-field table. Only the "prefixed by a defined register" shape counts (`IBI_OVR` under `IBI`), and any reference-comparison section is skipped wholesale — those names belong to someone else | warn |
| RG-06 | Whole-word registers (a bit-field column exists but no bit range is listed) are reported in one line: either the fields are missing, or it really is a whole-word data port | info |
| RG-07 | Whether the bit-field table leaves holes below a register's top bit (bits between two fields that are never listed) while the document never says "unlisted bits are reserved: read 0, write ignored"; or the statement exists but does not name which registers and bits | error/warn |
| RG-08 | Whether the offset table's reset value agrees with the per-bit descriptions: a field says "default 1" but is not all ones in the reset value (error); says "default 0" but resets to 1 (warn); a bit set in the reset value has no bit-field definition (error) | error/warn |
| RV-02 | A round number (`Rnnn`) in prose only marks which round changed it and never says what it explains (info). Test: delete the number — does the sentence stop making sense? If yes keep it (it carries the reason); if no delete it (it was a timestamp). Round numbers cost nothing to add and nothing verifies them, so without a rule they proliferate: `source doc §x` is checked by `IDX-03`, an `(R123)` marker is checked by nobody | info |
| RV-02a | Where each of those is (at most 40), as the cleanup list for this round | info |
| NUM-01 | **Module specs only** (the documents `audit.docScopes.moduleSpec` selects): a tier frequency of this design (from `audit.clockTiers.values`; leave it empty and this rule is off) appears in prose without saying whose function it is — no `f_*` symbol, no tier annotation (e.g. `@f_bus=100 MHz tier`), and not inside a table whose header talks about the main clock or frequency. Ids already tracked elsewhere (`audit.trackedIds`) are skipped. External protocol constants (400 kHz, a 25 MHz crystal) are not reported; reporting them would only drown the real problems | warn |
| NUM-02 | **Module specs only**: a "= number + time unit" result with no upstream symbol or arithmetic (`f_xxx × counts`), where the line names no frequency and is not an enumeration such as `\`01\`=4 s` | warn |
| IDREF-01 | An id referenced in prose must exist in the "id table" that `audit.idSets` declares: each entry supplies `source.doc` / `source.rowPattern` / `refPattern` (both regexes must carry `(?<id>…)`). The rule knows no specific id kind — IRQ numbers, pin numbers, channel numbers, error codes are all the same mechanism. When no reference is matched at all it reports info "this rule did nothing for this document" instead of passing. Empty = the project has no such concept, the rule is off | warn |
| REF-01 | Whether a cross-file pointer really exists: the section number in `X.md` §N, and the text in `X.md` 的「Y」 (supports Chinese ordinals: §5 accepts `## 五、`; section numbers are judged against the set of numbers found in the headings, so both `## 0.` and `## 0.3` count as §0 existing — counting only a dotless `## 0` would misreport `## 0. Case study` as broken). **`docs.changelog` and `docs.ledger` (default `90_变更史.md` / `00_决策台账.md`) are skipped** — in append-only history an old section number is a fact, not a mistake | warn |
| PAIR-01 | **Module specs only**: the parameters/timing section carries fixed values while the criteria section has none at all (error); fewer than 5 criteria (warn) | error/warn |

Exit codes: `0` below the line, `1` at the line, `2` usage or config error. The baseline is "return 1 only when there are errors"; change it per run with `--fail-on warn` (warn also blocks) or `--fail-on never` (observation period, always 0, results still printed), or set the baseline in `_spec-config.json` with `audit.failOn`. `--fail-on` is understood by all five check scripts (`audit` / `fact-guard` / `consistency-scan` / `trace-check` / `psirt-check`).

The next nine rules are executed by `product-spec-define/scripts/consistency-scan.mjs` (cross-file, cross-chapter, run separately from `audit.mjs`). **Cross-file rules want the whole directory**: pass the spec directory to `consistency-scan.mjs` (it expands recursively), not just the file in your hand — `CN-01`'s real ID count, `GL-01`'s glossary and the companion files used by `SUM`/`IDX` only hold up when the source files are inside the scanned set, so passing a single file makes those rules skip; the script prints "scanned 1 file this run" and lists the out-of-set files it needed under "skipped". `audit.mjs` is the opposite: it checks one document at a time, and passing a directory is an explicit error that points you at the right usage:

| Rule | Checks | Level |
| --- | --- | --- |
| SEQ-01 | Whether level-3/level-4 heading numbers run consecutively (duplicate or skipped) — `SC-09` only checks level-2 chapter numbers and cannot see something like `6.5.5 → 6.5.6 → 6.5.6` | error |
| IDX-03 | Whether a `§N.M` cited in the body exists in this file (a citation of a source document must be written `源文档 §N.M`, otherwise it counts as dangling) | warn |
| IMG-01 | Whether the files listed in the companion-file table really exist | warn |
| VR-01 | Whether pending-verification items still track a configuration this project has retired: `retirement.terms` (names) and `retirement.pairs` ("entity × mechanism" pairs such as "core X + lockstep") both come from `_spec-config.json`, and **empty by default = not checked**; only once configured does it look for those dead options in the body | warn |
| ST-01 | Whether the ledger status column is legal, and whether the `DN` cited by the status and overturner columns exists and does not point at itself | error / warn |
| CNT-01 | Whether the count each glossary section declares equals the number of entries actually in that section (table data rows + numbered list items), and whether the total equals the sum of the sections — glossary documents only (default `05_术语与缩语表.md`, see `docs.glossary`) | error / warn |
| CN-01 | Whether a hand-written summary sentence such as "… 20 in total" equals the real ID count: "HZ-01…HZ-20, 20 in total" does not update itself after a 21st row is added. Only count sentences carrying an ID range in the same sentence are checked, and **it skips silently when it cannot find the IDs** (reporting against IDs that never appear in the scanned documents is noise). Count assertions are recognised by the quantifiers in `counts.units`, which default to Chinese — an English document adds its own quantifiers there | warn |
| CN-02 | Whether the subtotal within one line equals the stated total: the items and the total must form one contiguous run (gap between items ≤12 characters, last item to total ≤4 characters, same quantifier); a total on another line is out of scope | warn |
| GL-01 | Whether the body still uses, bare, a term the glossary lists in its `不要写` (do not write) column (glossary default `05_术语与缩语表.md`, see `docs.glossary`). Four suppression conditions: only terms from that column are taken, term length ≥3, any table containing that column is skipped whole, and text inside backticks or `「」` (CJK corner brackets) does not count as use; historical documents (change history / exploration notes / ledger / review) only get an info | warn / info |
| AL-01 | An `allow` exemption that matched nothing by the end of the run: either the warning was fixed (drop the entry) or the fingerprint is wrong (so the exemption never took effect and the warning is still firing). An exemption is not a mute switch — it says "for this row, written this way, I accept it". Each scanner only reports `AL-01` for rules it can itself emit, so an entry owned by another script is not a false alarm here | warn |

**Why TM-01 (terminology consistency) is only half done**: catching "safety domain" or "safety core" by bare-substring matching would be 100% false positives — some cores are officially named with those very words, so a legitimate name naturally contains the forbidden substring. **So it is a conditionally valid test**: narrow the word source to the do-not-write column the glossary itself declares and add the four suppression conditions above, and `GL-01` scores 0 false positives across dozens of real documents while catching 3 real violations (T-7 and the TM-01 counter-example in `docs/DEFECT-CATALOG.md`). It judges "was a term the glossary fixed actually violated", not "which of several senses does this page mean" — the latter is still a human gate.

### Fact reconciliation (`fact-guard.mjs`): for "one conclusion written twice, each copy self-consistent"

Structural rules cannot find **the same fact kept as a copy in several documents**. The shape is always the same: a model, a name or a number changed and a few sentences were left behind, and the next person copies a fresh error out of the fossil sentence. It recurs in the same project over and over (one capacity written with two different values, two modules' capacities swapped), so it needs its own mechanical check.

How: put a fact table in the spec directory (default `_facts.json`, see `docs.facts`), listing "entity → forbidden value / forbidden action" one by one:

```json
{ "entities": {          // example: entity names, capacities and base addresses are invented; use your own
    "BOOT_ROM": { "aliases": ["BOOT_ROM"], "sizes": ["8KB"], "bases": ["0x0000_8000"],
              "forbidValues": ["24KB", "32KB"], "forbidBases": ["0x1FFF_0000"],
              "forbidActions": ["derive a new part number", "remap at runtime"],
              "source": "address map §BOOT_ROM row" } } }
```

| Rule | Checks |
| --- | --- |
| FX-01 | Whether a size adjacent to the entity name (≤12 characters in the same cell) falls into its forbidden values (`forbidValues`); `capacities` (size → who owns it) is judged only in the definition form, when adjacency is ≤3 characters and the cell holds exactly one entity. `sizes` is only a whitelist used for messages, never a positive assertion — natural prose has too many legal shapes and a positive assertion is bound to misfire |
| FX-02 | Same for base addresses (≤20 characters; the endpoints of a `0xA–0xB` range do not count as base addresses) |
| FX-03 | Whether a forbidden action has been attributed to this entity by proximity (for "the subject is wrong") |
| FX-04 | Module scale (`scales` / `forbidScales`): magnitude claims about non-memory modules (an 8–16KB port buffer, say), worded distinctly from "capacity" |
| FX-05 | Whether an **implementation contract** hard-codes an address literal — which files count as contracts is given by `facts.implDocs` (file-name prefixes), empty by default = not checked; an address may only be cited from the fact table and the project's own address build script, and every hard-coded one is one more copy |
| FX-06 | Whether the ledger's "key sentence, verbatim" can really be found verbatim in the source extract — the extract directory and index come from `extracts.dir` / `extracts.index`, empty by default = not checked. After normalisation (smart quotes, dashes, whitespace, bold) it does a substring match, splits on `...`, and checks each backtick-wrapped quotation segment by segment; segments with too few letters (usually paraphrase rather than quotation) are not checked. Matching is graded and counted separately in the report: verbatim → ignoring whitespace and punctuation (a PDF extract breaks words at the line end) → approximate (enabled only when `extracts.tolerance` is configured, and **it should be switched on for OCR extracts only**: a scan can only be OCR'd, OCR reads `IEC` as `1EC` and eats spaces between words, and without tolerance that extract noise gets reported as a rewritten quotation; an approximate hit reports a similarity as info and still needs a human to check the source). Extracts marked `ocr: true` get one more tier: when a whole passage does not match, coverage is computed over 24-character windows and ≥half reports info "only X% matched" (when OCR drops a whole line, the first half may well match), while under half reports "not found in the OCR extract". A source is identified by "the heading it sits under + the origin/source column of the same table", so a table citing two standards is still attributed correctly; an index entry with `file` left empty means "this source is known but no usable extract exists" (a scan, or the text was never obtained), and those rows report "N rows cannot be verified" as their own line, separate from "undeclared sources". For "a quotation was quietly reworded and the reader assumes it is verbatim" |
| FX-07 | Whether an **ID family's definition line appears only in its own home** — families and homes live in `numbering.families` in `_facts.json` (`id` + `re` + `owners` + optional `exclude`), empty by default = not checked. A definition line is one whose first cell is the ID itself; seeing one in a non-owner file is ❌ unless the row is a pointer row — which **must carry both a pointer word (`指针` / `详见` / `参见` / `见` / `→`) and the home's name (or a `§` chapter number)**; a sentence carrying only a "see" does not count (a note like "no longer seen in March" is let through). `exclude` is for same-shape-different-meaning: the same short code may mean something else entirely elsewhere (it may in fact be the designation of a part, a revision or a chapter, not an ID of this family), and such rows must not count as definition lines — list those lines in `exclude`. A malformed `numbering.families` (not an array, missing `id`, `owners` not a non-empty array, `re` not a valid regex) exits with code 2 and names the family and the key. For "one ID with two definition lines": a reader seeing `D3` cannot tell whether it is decision D3 or pin group D3 |
| FX-10 | **Per-object attribute sources of truth** — the `objects` section of `_facts.json` registers object → attribute → value (`doc` names the file holding the source-of-truth table, `section` its heading, each `attrs` entry gives `label` + `value` + optional `rule`, `forbid` lists retired values). Three checks: ① every attribute must occupy one row in that table and state the registered value; an attribute living only in prose is ❌; ② `rule` recomputation — `pow2` demands a power of two within 4 KB–16 MB, `eq:<other attr>` demands equality (a reserved margin must be stated with its size and reason in the table, not by loosening the rule to `≤`); ③ a `forbid` value appearing outside that table is ❌, except when the line carries a negation (illegal / must not / retired …), which is read as an explanation of why the value is wrong. For "one attribute, two defensible statements": `DTCM`'s configured capacity 512 KB (power of two, fixed by hardware) and link usage 384 KB (software choice) coexisted, and the rule had been written as the status quo ("≤") so 192 < 256 passed and **the error got frozen into the standard**. Values compare after dimensional normalisation (`512KB` = `524288B`); forbid checks do not cross documents (the same number may be a legal value of a different object in the previous generation) |
| FX-11 | **External-IP capability claims must cite a source** — the `claims` section of `_facts.json` registers `subjects` (external objects being described), `assertions` (regexes for capability / interface / adaptation words), `cite` (optional; the default accepts a section number, doc name, manual name or local path) and `skipDocs` (history docs skipped whole). A line carrying both a subject and an assertion but no source → ⚠️; a source written as a local path that does not exist → ❌. **It judges whether a source exists, not whether the claim is true.** Targets "concluded from memory, nobody rechecks": "NIC-400 needs an external XHB-500 bridge" stood as the topology for several rounds while its TRM §1.2 says AHB-Lite slave ports are native; format, number and source-of-truth checks cannot see such a sentence |

**Do not register everything as an entity**: a size appearing next to a name does not mean the name has a scale. Three typical counter-examples get a `note` and no assertion — ① a packaged part (the PHY does not occupy this die; the 64KB in the text is actually a buffer in the SRAM beside it) ② an interconnect that only offers a slave port (the size belongs to the memory it moves) ③ the core itself (the 128KB/32KB beside it is its own local RAM). Registering them only manufactures false positives.

The design constraints below were all paid for in bugs:

- **Use negative assertions (forbidden values), not exhaustive allowed values.** One entity has several legal numbers in natural language (capacity / post-build size / headroom inside a window); enumerating allowed values both misses cases and misfires, while "BOOT_ROM cannot be 24KB" is noise-free.
- **Attribution counts per cell**: in a Markdown table the subject is often written only in the first cell, so a cell with no entity name inherits the single entity of the previous cell. Whole-row co-occurrence across cells is guaranteed to misfire.
- **Inline `fg-off` exempts a row**: when the revision log quotes a wrong example or keeps historical wording, put `<!-- fg-off -->` in that row (or cell) and the script skips it.
- **"Trailing wins" attribution**: in a parallel form the size belongs to the entity that **immediately follows** — in `Main core: ITCM 64 + DTCM 128KB` the 128KB is DTCM's and the 64KB is ITCM's; looking only at the preceding entity hands the later entity's size to the earlier one (3 false positives measured once). When the trailing distance is ≤4 characters, judge by the trailing entity; otherwise fall back to the nearest preceding one.

Two generalisations tried and rejected (do not repeat them):

- **`addressMap` (address → who owns it) cannot be a negative assertion.** In prose, "BOOT_ROM writes 80 B at `0x0000_8123`" (writing a boot block into RAM — correct) and "the main core's RAM base is `0x0000_8000`" are textually indistinguishable, and adjacency thresholds do not separate them either — switch it on and it is all false positives (11 of 15 measured ❌ were this shape). Keep `addressMap` only as a source for documentation and for `forbidBases`; assertions still go through explicit `forbidBases`.
- **`capacities` (size → who owns it) only works in the definition form.** Parallel clauses collide: "BOOT_ROM **24KB**, XIP throughout, no copy to **SRAM**" and "always-on RAM **4KB** and **non-volatile storage** retained" — the size and the entity sit in the same cell but the subject differs. Requiring "≤3 characters + exactly one entity in the cell" takes it to zero; and do not register multi-subject sizes such as `4KB` (used for OTP capacity, BOOT_ROM update service size and window headroom alike) in `capacities`.

`--suggest` is the other half of discovery: by generic rules (uppercase identifier + adjacent size) it lists entities **not yet under management**, putting names that appear with several sizes first; confirm by hand, write them into `_facts.json`, and they join the noise-free assertions. This path lets coverage grow round by round instead of having to be complete on day one.

The script's hit-rate history (verified on real documents): an area total 1.0mm² off its line items, duplicate rows created by copy-paste, a missing status field in frontmatter, duplicate section numbers, pending items still tracking a deleted configuration — all of these were missed by human line-by-line reading and found after the fact.

### Trace matrix (`trace-check.mjs`): for "five places each keep a record, nobody checks anyone"

The requirement lives in the core spec, the evidence in the evidence pack, the case in the test library, the case name in the build script, the coverage relation in the trace matrix — five hand-written places, each self-consistent on its own, with IDs that do not line up. No single document reveals this class of defect; it takes cross-file reconciliation.

How to run:

```bash
node <bundle>/skills/product-spec-audit/scripts/trace-check.mjs product-spec/ --verbose
```

The twelve checks (C1–C12) are all **set comparisons**, never readings of meaning: the requirement ID set matches the source of truth and its size equals `trace.expectedRequirements`; the status grades agree; the matrix's summary sentence equals a line-by-line recomputation; every backtick token in the test column is either a case ID or in the tool whitelist; every `EV-n` in the evidence column exists in the evidence pack; every `CASES` entry is registered exactly once; the gap table's row count equals the recomputed value; the gap IDs are complete; the SR→HZ→requirement chain in §4 closes self-consistently in all three segments; the break-disposition table matches the recomputed break set; the closing self-check numbers add up; and the landing-form values are legal, with compound `/+与` forms forbidden.

Configuration lives in the `trace` section of `_spec-config.json`: the five document names, the case script path, each ID prefix, the case-name regex, the tool whitelist, the landing-form and closure value sets, and the gap IDs. **Unconfigured items are declared as skipped** (no `trace.hazards` means those three chain checks do not run), and the conclusion line says "everything executed agrees (skipped C9…)" instead of pretending all twelve ran.

Only three criteria are hard-coded; everything else is configurable: the status grades (✅/❌/📐/⚠️/not claimed), the special handling of `🚫`, and the form test for "the implementation location points at code" (a `.c/.h/.py` suffix or an `NN_` directory). **None of them is any project's private vocabulary — they hold unchanged in yours.**

## 2. Manual checklist (what the scripts cannot check)

Work through it in order; answer each item with "pass / fail / to verify":

1. **Boundary isomorphism**: can the one-sentence thesis be found in the document? Has the counter-example check (one step inward, one step outward) been written?
2. **Do the fully-loaded points overlap**: list the three most expensive specs of each scenario. Two of them landing in the same scenario means the platform assumption does not hold, and that is not fixable by changing numbers.
3. **Numbers contradicting themselves**: does one parameter have exactly one value across the document (PWM channels 24 in one place and 36 in another). Scripts only find duplicate rows inside a table, never contradictions across sections, so search the whole document by keyword — run `product-spec-define/scripts/impact.mjs <number-or-claim>` first: it lists every occurrence together with the chapter it belongs to, and separately lists "where else this same value appears" (a search tool; the verdict is still yours).
4. **Shutdown notes for attribution**: a row marked "scenario B" — how is it shut down in scenario A? If that is missing, the union becomes cost.
5. **Trim red lines**: are they written as negative propositions ("do not trim X") rather than "keep as much as possible".
6. **Sources traceable + inference tagged**: does every 🔵/📐 have a concrete origin or a verification plan; is every ✅ really backed by a datasheet or a frozen document? A source that points only at internal rounds (Round N, same as above, user decision) either needs an external anchor or the `（推演，非需求）` tag plus an entry under pending verification. **Assumptions and inference are allowed, but they must carry that tag** — untagged inference gets read as a requirement in review.
7. **Package and feature set**: does the pin count fit the feature set promised for each package (keep 5–10% headroom)?
8. **Convergence of open questions**: can each one be turned into a binary choice or a range; does each have an owner and a round?
9. **Economic closure**: does the die-cost range carry an assumption of area × cost per mm²; has the number of years needed to cover NRE been computed?
10. **Reconcile with the decision ledger**: does every conclusion this revision touches have a row in the ledger; if it overturns an old ledger decision, was the ledger updated, and does it say **why**. **When the ledger and the body conflict, the ledger's date wins** — but first confirm that this was not an unregistered change.

## 3. Report format

Give the user the conclusion in this order, never the reverse:

1. One-sentence verdict (can it go to review, which item blocks it)
2. error-level problems (fix these first)
3. warn-level problems (judge each: fix it, or write down why you are not fixing it)
4. Manual-checklist items that fail, each with document location and a suggested fix
5. Questions that need the user's decision (do not decide boundaries or red lines on their behalf)

## 4. Remediation principles

- **Fix errors before discussing semantics**: debating boundaries on a document whose numbers do not add up is wasted effort.
- **Do not edit the document just to make the scripts pass**: the scripts are probes, not the goal. If a rule does not apply to this document (percentages only, no mm² total), write the reason in the document or in your reply; do not delete the table.
- **Change after freezing**: one revision touches one class of problem, so the fix does not create a new contradiction.
