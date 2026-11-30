# Defect catalog (DEFECT-CATALOG)

Chinese original: [DEFECT-CATALOG.md](./DEFECT-CATALOG.md).

**This file answers one question**: why problems in a spec document are always found *after the fact*, which of them scripts have already taken over, and which ones will always be human-only.

Source: round-by-round revision logs from a batch of real spec projects, decision ledgers, and the true hits of the checking scripts in each round. **Every entry actually happened; none is hypothetical.** Entries are organized as "what it looks like → why it happens → how it is prevented now". Wherever a concrete number, field name or part name appears, it is one instance from one class of project; **swap in your own project's names and values and the conclusion still holds.**

> **How to read these examples**: this tool targets spec documents that have boundaries, costs and owners — it is industry-agnostic. Most examples are drawn from hardware and system projects (area, pins, capacity, production cost), but the defect shapes themselves have nothing to do with industry: readers working on documents or software only need to replace "area/pins" with "effort/resource usage" and "part number/mask" with "model/config item", and the criteria map one-to-one.
>
> Treat every concrete number as an example, **not an industry benchmark**, and not as "what the number should have been".

## How to use this file

1. **Before writing a spec**: read class 8 (process) — it is entirely lessons about *the way you change the document*, and it directly decides how you should edit files this round.
2. **Before delivery**: walk the "seven manual gates" at the end — that is what covers the part the scripts cannot reach.
3. **Before adding a rule**: find the matching entry here first and decide whether it is "mechanically decidable" or "must be judged by a human". **Terminology and argumentation are basically not mechanizable**; do not burn a round writing a rule that is guaranteed to misfire (see the TM-01 counter-example in class 4).

## 1. Arithmetic

The number itself is wrong, or the same cost is booked twice. **This is the class with the highest script hit rate.**

| # | Symptom | Root cause | Rule that catches it |
| --- | --- | --- | --- |
| A-1 | Line items do not add up to the total row: the total states a narrower range, and the gap is exactly the line item that was dropped | Summed by hand without re-checking the upper bound; when a line item changed, only the line item was edited | `AR-01/02` error |
| A-2 | The same set of components is recorded once in each of two chapters; the line items overlap and the total counts each of them a second time | Chapters were restructured under "each chapter complete on its own", with no global de-duplication | **Human only** (the script checks "total = sum of line items", not overlap between line items) |
| A-3 | A subtotal is off by one small item from the sum of the line items beneath it (the gap can be named) | The subtotal was not updated when the line item changed | `AR-01` error |
| A-4 | Cost basis error: the cost of "re-doing a version" is hung on "making another copy of the same thing" — **an item paid for per design is counted per unit** | Wrong basis; the numbers themselves do not contradict each other, so every arithmetic check lets it through | **Human only** |
| A-5 | Misattribution: a block of resource carved out of an existing total is booked as "newly added" cost | Attribution by impression instead of by "where did this block come from" | **Human only** |
| A-6 | The same percentage appears in three places as three ranges (e.g. 24–31% / 25–31% / 27–32%) | Each edit only touched the place that was named | `RS-03` info (same-value number copies) |
| A-7 | Two benefits counted twice: "saves A" plus "saves B", when B is still needed after A is merged in | The benefit list was summed as "what each one can save", not recomputed as "what holds at the same time" | **Human only** |
| A-8 | In a list, "rewrote one entry" was treated as "deleted one entry": the row count is unchanged, but the declared total is off by 1 from the real entry count | `SUM-01` cannot see it — the total agrees with the sum of the per-section declarations; what is wrong is "declaration" vs "actual rows" | `CNT-01` error / warn (reconciles per-section declarations against actual entries) |
| A-9 | A summary sentence "X-01…X-20, 20 entries in total" was not updated after entry 21 was appended | Adding a row to a table was treated as "data only"; whoever wrote the summary assumed the summary cannot change | `CN-01` warn (reconciles against the actual ID count; stays silent when no IDs can be counted) |
| A-10 | Within one row the sum of the parts does not match the "N total" beside it ("9 + 15 + 0" and a parenthetical "24" written as two systems) | One place was edited, the other written from memory | `CN-02` warn (sums only within one row; cross-row totals are left to `SUM-01`/`CNT-01`) |

## 2. Structural

Chapters, numbering and table skeletons are broken. **This class is the most mechanizable; it is the mainstay of `consistency-scan.mjs`.**

| # | Symptom | Root cause | Rule that catches it |
| --- | --- | --- | --- |
| S-1 | Two rows in a summary table are fully duplicated (adjacent rows differing by one character also count as "near-duplicate") | Appended a row without looking at what was already there | `DU-01` error |
| S-2 | Section numbering shows a missing number plus a repeated one (6.5.5 → 6.5.6 → 6.5.6) | Numbering typed by hand while inserting a section | `SEQ-01` error |
| S-3 | The body cites "§6.2.3" but that subsection does not exist | Only the headings were changed when chapters were split; references were never swept | `IDX-03` warn |
| S-4 | A table row has one column more or one fewer than the header; or every column name is present but in the wrong order | Copied the previous row and edited the content without counting cells | `TB-01` error (**cannot catch order**, only the count) |
| S-5 | One row's tail is fused with content from the row above it | A batch script cut by line number and got the boundary wrong | `TB-01` (usually triggered along the way) |
| S-6 | Content rows appear after the "Total" row | The total was written first, then dimensions were added | `SUM-02` warn |
| S-7 | A table's column count does not match its header (remembered as 5 columns, the header actually has 4) | The same table is a different shape elsewhere; written from memory | `TB-01` error |
| S-8 | The body references a figure that has not been produced yet (or the file name does not match the figure) | The table was written before the figure was drawn | `IMG-01` warn |
| S-9 | Only after writing "see <doc> §3" do you find that document has no §3, or that the file name is the old one | A pointer is a hand-written second copy of a fact; a revision only moved one end | `OP-02b` error (file missing), `OP-02c` warn (section not found) |

## 3. Basis (the same thing described in two places)

**This is the class with the highest management cost**: the numbers are right and the structure is right, but **the same thing does not mean the same thing in two places**.

| # | Symptom | Root cause | Rule that catches it |
| --- | --- | --- | --- |
| C-1 | One quantity is written as three values across body text, detail table and summary row (body 195, detail sum 279, summary row 255) | Each edit only touched the named place; the three places each stopped at a different round | `RS-03` info + **human only** |
| C-2 | One quantity appears as five values, max and min more than 30% apart, each of them "reasonable" | A basis dispute: internal or not, in-package or not, per die or per board — two bases written together | **Human only** (not arithmetic, a definition) |
| C-3 | One cost is written as three ranges, none of which matches the current architecture | The architecture went through several rounds; the appendix did not follow | `RS-03` info |
| C-4 | Two values for the same capacity coexist (the large one is "once added to", the small one is "what it fell back to after the revision") | It was added and then rolled back; old paragraphs were never swept | `RS-03` info |
| C-5 | "X per unit" is off by an order of magnitude from "measured Y" | The estimate treated "total ÷ unit count" as the per-unit footprint and ignored the shared part | **Human only** (usually surfaced only after an open verification item has hung for two rounds) |
| C-6 | "No cache" and "add a cache" contradict each other | Two words for the same buffer, treated as two different things | **Human only** (a terminology ruling; see class 4) |
| C-7 | An open verification item still asks "can a single scheme meet the target" when the architecture switched to a dual scheme long ago | The architecture changed; the tracking table did not | `VR-01` warn |
| C-8 | The same number ("3–4% CPU", "2.65–3.55 units", "32KB") has one copy in each of 6–9 documents; the master table was updated and every copy stayed at the old value | The copies exist because "copying once is less work"; they are unregistered and there is no way to search back to them | **`impact.mjs` search**: produces the copy list, the verdict is still human |
| C-9 | The same short ID (`V-01`, `D-03`) has a definition row in two documents and readers cannot tell which one is authoritative; when families were split, "family A starts at 1 and family B also starts at 1", and the collision was born | Each document sees only its own number range, and whoever writes numbers "starts from 1 in this file"; the mapping from family to home existed only as one prose sentence in the decision ledger, with no mechanical check at all | `FX-07` error: families and homes are registered under `numbering.families` in `_facts.json`; a definition row appearing in a non-owner file is reported, unless it is written as a pointer row of "pointer word + home name" |

## 4. Terminology

The naming itself lies. **This class is nearly impossible to mechanize**; the reason is in the counter-example below.

| # | Symptom | Root cause | Rule that catches it |
| --- | --- | --- | --- |
| T-1 | A withdrawn tier name or a renamed component is still used in the new revision | The revision dropped that tier or changed the name; body text and the tracking table were never swept | `VR-01` (effective only in the verification table) + human |
| T-2 | An adjective-like bare word is used as a noun (the `安全域` "security domain" / `安全核` "security core" kind of word), and the reader cannot tell which class of unit is meant | One word, four meanings (domain / zone / island / partition) | **Human only** (see the TM-01 counter-example below) |
| T-3 | Relative quantities such as "fast path" or "high-performance mode" are written into requirements | "Fast" relative to what? No deadline and no reference can be stated | Human (fix: write the time limit and the reference object) |
| T-4 | "cache" and "buffer" used interchangeably, a port buffer described as an in-core cache | One structure named by two words, and nobody fixed the basis | Human (fix the basis over two consecutive rounds + add a glossary row) |
| T-5 | "Mechanism X exists only between A and B" — yet the mechanism is also mentioned in the C row | **The noun got detached from its subject**: once the subject is dropped, the sentence reads as globally true | Human (restore the subject) |
| T-6 | "Select by tier" read as "three selectable technology options" | It actually means "each of three tiers uses a different mechanism" — a tier difference taken for an option difference | Human (fix: state plainly "this is a tier difference, not an optional route") |
| T-7 | Words in the `不要写` (do-not-write) column of the glossary are still used bare in the body (the body says `信息安全域专用` where the glossary requires `security subsystem`) | The glossary fixed the basis; the body was never swept | `GL-01` warn (inside quotes, in reference tables and in historical documents it only hints) |

**TM-01 counter-example (why not simply write a bare-word rule)**: the most intuitive approach is "bare word `安全域` / deprecated word `安全核` → warn". Measured: **100% false positives** — the official name of one unit itself contains the characters `安全核` (a legitimate name containing the banned substring), and `安全域` appeared only in the glossary's do-not-write column and in the sentence that declares the "no bare words" rule. The only possible conclusion: **terminology checking cannot rely on bare substring matching**.

`GL-01` did get there, at the price of four suppression conditions, none of them optional: (1) **audit only that one glossary column** — words under the column headed `不要写` / `禁用` / `不写` / `别写`, never a word list the author drafted; (2) **word length ≥ 3 characters** — two-character generic words such as `通道` / `接口` / `链路` are never audited (they were the entire source of one batch of false positives); (3) **skip any table that contains a do-not-write column entirely** — the body often carries a copy of the same reference table, and the words listed in it are the banned ones themselves; (4) **a word in backticks or in 「」 does not count as usage** — inside quotes you are *mentioning* the word. Two further downgrades: in historical documents (change logs, exploration notes, ledgers, reviews) an old wording yields info only, and one word is reported at most three times.

Measured over dozens of Markdown files: 0 false positives, 3 genuine violations hit (two warns in the traceability matrix, two infos in the decision ledger). **Calibration statement: `GL-01` judges "was a glossary-settled word violated", it cannot judge "which sense of a polysemous word to pick"** — that remains manual gate 5.

## 5. Provenance

A requirement or a number has no source, or the source changed and the body did not follow.

| # | Symptom | Root cause | Rule that catches it |
| --- | --- | --- | --- |
| R-1 | A requirement is written as a hard target while the source column says "round 5" | **Self-citation** — that is a hypothesis the previous round itself threw out, not any external basis | `RS-01` info (internal source) + `RS-02` warn (assumption not tagged) |
| R-2 | "Added a scenario" is really "added explanation to an existing scenario" | "Explaining an existing one" read as "adding a new one" (the source document has exactly one scenario entry) | Human (requires going back to the source item by item) |
| R-3 | The source says "not required"; the body says "final main engine" | The conclusion is stronger than the basis; the inference in between left no trace | Human (requires going back to the source item by item) |
| R-4 | A part swap, a downgraded configuration, a dropped capability tier — none of them explained | When the plan changed, only the result changed, never "why" | Human |
| R-5 | Claims "not a single item on this side was cut", when three were already cut | Cut decisions are scattered across rounds of records and nobody consolidated them | Human |
| R-6 | A whole block of source entries (a dozen capabilities, parameters, package tiers) vanishes from the body, with no "not adopted" note | During reclassification, "moved the conclusions but not the entries" | Human (requires a "source-entry disposition table") |
| R-7 | The ledger says `原文关键句（逐字截取）` (key sentence from the source, verbatim extract) but it is a rewritten paraphrase (`concurrently` → `together with`, a wrong standard number, completed from memory) | Editing by hand while copying a clause, and the wording got smoothed; or the extract came from a new version and was never re-checked | `FX-06` (requires `extracts.*` configured to point at the extracts; skipped when unconfigured) |

**The limit of rule-making**: `RS-01` can judge "does the source column name only an internal round", it cannot judge "should this requirement exist"; `RS-02` can judge "does the assumption carry the `（推演，非需求）` marker (inference, not a requirement)", it cannot judge "is the assumption sound".

## 6. Argumentation

The logical chain is broken, yet every piece looks right on its own. **This class has the lowest script hit rate and is the most lethal in review.**

| # | Symptom | Root cause | Rule that catches it |
| --- | --- | --- | --- |
| G-1 | After a unit's role is changed from "carries mechanism X" to "does Y only", the carrier the old safety argument depended on no longer exists | The architecture changed without re-checking "which arguments depend on it" | `FS-02` warn (keyword criterion: unit name × mechanism name) |
| G-2 | A safety level (SIL/ASIL/PL) is claimed, yet not one row says which mechanism achieves it | Conclusion first | `FS-01` warn |
| G-3 | A group of entries moved to another section while their budget/reservation stayed in the original section | "Moved the conclusion but not the entries" — budget without entries, or entries without budget | **Human only** (usually found during review) |
| G-4 | Treating a "redundant channel" as the complete answer to a high level | It covers only the "computed wrong" layer, not "what it saw was false", "it got disturbed", "the process is not qualified" — a level is layers stacked | Human (review) |
| G-5 | Using an early version's attribution to derive a conclusion about the same version | Circular reasoning: premise and conclusion share one unfinalized draft | Human |
| G-6 | Treating "spatial and temporal isolation" as a third technology option | Isolation solves "no mutual interference" (FFI), not "diagnostic coverage" (DC); the two are not substitutes | Human |
| G-7 | Believing an extra external actuator can raise the level | Hardware fault tolerance counts **independent channels** — an extra actuator is not a channel, an extra independent detector is | Human (often corrected only much later) |
| G-8 | Believing "mixing two generations of the same unit family = two software stacks" | Same architecture family plus the same extension surface needs only a recompile | Human (corrected in review) |
| G-9 | The conclusion "a new generation saves no cost" | The main part was saved but companion parts multiplied; the two accounts were never merged | Human |

**Why `FS-02` is only a keyword criterion**: it can catch the combination "some unit + some mechanism", it cannot catch a break expressed in other words (say, "some unit no longer carries the safety decision"). **The real backstop is the S3.5 change-propagation check in `product-spec-define` (five manual steps)**.

## 7. Figures

Figures, body text and scripts each tell a different story. **A figure is the artifact most easily "half-edited".**

| # | Symptom | Root cause | Rule that catches it |
| --- | --- | --- | --- |
| P-1 | The companion table says "four paths"; the figure already has five (one was added to the figure) | The figure changed; nobody went back to the describing sentence | `IMG-01` (existence) + human (**content consistency is not checked**) |
| P-2 | A figure draws a signal as a line crossing the boundary when both ends are on the same side | The boundary was worked out only after drawing | Human |
| P-3 | The figure does not show "this layer is allocated separately" although the spec already requires it | The spec changed, the figure did not follow | Human |
| P-4 | The figure still draws a component deleted from the architecture long ago | The figure is one round staler than the architecture | Human |
| P-5 | Special symbols in a figure (`↔` `📐` `❌`) render as boxes | The font in use lacks that glyph | Human (convention: inside figures use `→`, write `推演` for an inference mark, write `两处红的` for a red-flag mark) |
| P-6 | A time axis is mislabeled by dimension (50 ns written as `0.00005` when it is really 50 µs — off by 1000×) | Wrong dimension when converting a log axis | Human (but **verifiable by pixel probing**, see below) |

**One hard lesson about figures**: judging by eye that "the bar does not line up with the tick" is unreliable. **What to do**: scan the pixel range of the stroke color with a script and compare it against the expected coordinate computed from the formula. One figure passed only after its four margin bars matched all four expected values — 1–2 pixels off is antialiasing, tens of pixels off is a drawing error.

## 8. Process (the tooling itself going wrong)

Not a mistake in the document, but in **the way the document was changed**. This class produces silent failures — the most dangerous kind, because nothing reports an error.

| # | Symptom | Root cause | How it is prevented |
| --- | --- | --- | --- |
| W-1 | After a batch insert the frontmatter is split open and lines land at the top of the file | When the index lookup failed it returned -1, and slicing `[0..-1]` processed the array **in reverse** | Batch line edits always via script + assertions + post-hoc re-verification of section order |
| W-2 | A multi-line replacement "succeeds" but the file is unchanged | Mixed line endings (CRLF+LF) made the regex match 0 times silently | Normalize line endings on read + assert the hit count after replacing |
| W-3 | Installing the plugin fails with a JSON parse error | The editor or the command line wrote UTF-8 with a BOM | Write without a BOM and verify the first bytes |
| W-4 | An inline script fails with `Unterminated string constant` | The shell ate the `\$1` and `\n` inside the inline regex | Always write a standalone script file; never inline |
| W-5 | A check "fails" when it was only exit 1 | Output was truncated by `head`/`Select-Object -First N` → the upstream process got EPIPE | Read the `❌/⚠️` counts on the last output line, not the exit code |
| W-6 | A script reports an error, but the file is already half-modified | Wrote to disk first, validated the later part afterwards | Split into stages; or validate everything, then write |
| W-7 | A command exits 1 and the later steps never run | Called a string slice/`.Substring()` on an empty result | Check for empty first, then slice |
| W-8 | The "change propagation" step is skipped wholesale | It is written into the process, but nothing enforces it | Manual gate 1 before delivery (see below) |
| W-9 | After the open questions were merged into a single pointer row, the rule reports "section is empty", so the rows had to be split back into three, each saying only "what does this one have to do with me" | The rule judges "are there entries locally" when it should judge "can the reader find it"; thresholds such as "at least three" cannot explain their own false positives, they only **force people to pad** | `OP-02` accepts "a resolvable pointer" as a legal state; the minimum item count became an optional setting (`openQuestions.minItems`, default 0) and applies only in the named source document; both restating and pointing reports `OP-04` (two places to maintain always drift) |
| W-10 | After the document was renamed the config still holds the old name, so the whole class of checks is **silently skipped** and the output still says "all passed" | The config keeps a copy of the "file name" as fact; the rename notified nobody, and skipping is a designed normal branch that looks like nothing is wrong | `spec-init.mjs`: by default `detect` reports per key keep / add / drift / differ; `sync` only fixes keys that point at a non-existent file; `check` is for the commit hook |
| W-11 | A generated config reverts values the user had hand-tuned | The generator treats "what it computed" as the only truth and, when writing back, does not distinguish an "empty slot" from "human already decided" | Fill empty slots only, never overwrite non-empty values; when "config and detection each point at a real file", report `不同` (differ) instead of overwriting (what a human wrote wins); generated artifacts record their origin under `_generated`, and a value stops being rewritten once it has been hand-edited |
| W-12 | A cross-file rule received only one file (or the script does not accept a directory), the rule is **silently skipped**, and the output still says "cross-section consistency: passed" — it looks checked, yet not one item was checked | "The source files are not in the scan set" was coded as a normal skip branch, and skips do not enter the summary line; add "a directory argument is a straight EISDIR", and the user can only list files one by one — miss one and a whole class goes unchecked | `consistency-scan.mjs`: accepts a directory and expands it recursively; `CN-01` takes the actual ID count from the **whole spec directory** (out-of-set hits are named in the message and in the "skipped" line); `GL-01` states the skip reason when "the scan set holds only the glossary itself"; scanning a single file prints a hint line; `audit.mjs` errors out with directions when given a directory |

## 9. Traceability (the same thing recorded in four places, none checking the others)

Requirements live in the source of truth, evidence in the evidence pack, cases in the test library, coverage in the traceability matrix. All four are maintained by hand and all indexes are hand-written. The common shape of defects here: **each file is self-consistent when read alone, and the IDs do not line up** — so auditing a single file can never find them.

| # | Symptom | Root cause | Rule that catches it |
| --- | --- | --- | --- |
| X-1 | The test column names a case that does not exist in the case script; or the script has 54 cases and the matrix hangs only 28 | Case names typed by hand; no single source of truth | `trace-check` C4, C6 |
| X-2 | The reverse matrix and the classification notes each keep a copy; the same case is missing from one or double-hung in the other | Both have to be hand-written; one gets edited, the other forgotten | `trace-check` C6, C7 |
| X-3 | The requirement source of truth has 65 entries, the matrix 64 rows, and the missing one carries no mark at all | On add or delete only the source of truth changed; the matrix was filled "per last time" | `trace-check` C1 |
| X-4 | The landing form is written as "A+B" and the statistics sentence is no longer the sum of the categories | A composite notation makes the classification non-recomputable; "both are involved" is comfortable in review and a dead end in reconciliation | `trace-check` C12 |
| X-5 | The break-disposition table says "patched", but recomputing from the matrix it is still a break (or the reverse: it was patched and still says "TBD") | What was patched is the document, not the chain; the disposition table and the matrix are maintained separately | `trace-check` C10 |

**What the criteria in this class share**: they never ask "is it written correctly", only "do the four places line up". Not lining up is a defect; lining up does not mean the content holds (whether a case really tests the requirement is still a human judgement).

## 10. Record-keeping (an event record loses its footing on time and on disclosure)

Event records delivered externally fail last, and almost always in the same two places: **time** and **external disclosure**. However fine the technical work, one missing piece of evidence voids everything before it.

| # | Symptom | Root cause | Rule that catches it |
| --- | --- | --- | --- |
| L-1 | An external document still holding placeholders (`⟦MAILBOX⟧` and the like) is marked "sent" | The placeholder was waiting for a decision nobody owned; "fill it in just before sending" never gets finished | `psirt-check` PR-03, PR-04 |
| L-2 | The record cannot yield the "received" and "first external disclosure" timestamps, so afterwards you cannot prove you were within the time limit | The time limit lives only in the manual and is computed by hand; the one time it was computed left no intermediate values | `psirt-check` PR-02 |
| L-3 | The early warning says "suspected high severity", the interim notice says "low", the final report says "medium" | Each document written on its own, nobody read them side by side; side by side they are three different bases | `psirt-check` PR-08 |

**A lesson of the same shape as TM-01**: the first version of `PR-04` was "a placeholder in an external document → ❌", and on real drill records all 4 findings were false positives — a placeholder in a draft is **normal record-keeping**, even evidence that "I know what is missing here". After splitting it into three tiers (declared sent ❌ / self-marked draft ℹ️ / status unknown ❌) the real sample went to zero, while the counter-example — a document that is "sent + carries placeholders" — still hits reliably. **A criterion is not better for being stricter; it is better when it can explain why each tier exists.**

## How rules and defects cover each other

| Rule | Covers | What it cannot catch |
| --- | --- | --- |
| `AR-00…03` | A-1, A-3, A-6 | Overlap between line items (A-2), misattribution (A-4/A-5) |
| `DU-01` | S-1 | Semantic duplication (the same row reworded) |
| `SEQ-01` | S-2 | Numbers correct but the order unsound |
| `IDX-03` | S-3 | The reference exists but points at the wrong section |
| `TB-01/02` | S-4, S-7 | The **semantic order** of the columns inverted |
| `SUM-01/02` | S-6 | The total value itself is wrong (that needs AR) |
| `IMG-01` | S-8 | The figure exists but its content does not match the body (P-1…P-4) |
| `VR-01` | C-7 | The tracked object still exists but its premise has changed |
| `RS-01/02/03` | R-1, A-6, C-3, C-4 | Whether an assumption is sound, whether a requirement should exist |
| `FS-01/02` | G-1, G-2 | Argument breaks expressed in other words (G-3…G-9) |
| `ST-01` | Illegal ledger status, dangling reference | Whether the decision itself is right |
| `CNT-01` | A-8 (declared list count vs actual entry count) | An entry deleted while the body still cites it |
| `CN-01` | A-9 ("N entries in total" decoupled from the actual ID count) | Human only when the IDs do not fall in the documents scanned this time (the script skips silently, it does not guess) |
| `CN-02` | A-10 (line-item sum within one row ≠ "N total") | Cross-row and cross-table totals (left to `SUM-01`/`CNT-01`), and a wrong basis for the line items themselves |
| `GL-01` | T-2, T-7 (a glossary do-not-write column violated by the body) | Which sense of a polysemous word to pick (the island / partition / zone kind of choice) |
| `TM-01` (**decided not to build**; see the failure record at the end of class 4) | A small part of T-2: only as far as "a glossary do-not-write column was violated" (executed by `GL-01`) | Which sense of a polysemous word to pick, whether an abbreviation should be expanded at first use — the criteria are semantic and a hard-coded rule is guaranteed to misfire. `TM-01` stays here so readers know "this one has no rule; that is a decision, not an omission" |
| `FX-05` | An address written as a literal in a contract tier (single source copied) | Sentinel values/masks (`0xDEAD00xx` and the like) are already excluded; size literals are not in scope |
| `FX-06` | R-7 (a "verbatim extract" quote in a ledger) | Whether the page number is right (the basis is declared by the project), and middle sections elided by an ellipsis |
| `FX-07` | C-9 (the same short ID has a definition row in two places) | Only definition rows where "the first cell is the ID itself" are recognized: IDs in body lists, figure captions and sentences are not checked; family-to-home ownership still has to be registered correctly by a human |
| `impact.mjs` | C-8 (same-value copies), locating C-1…C-4 | It is a search, not a verdict: the same value does not mean the same thing, and a coincidental match needs a human |
| `trace-check` C1–C12 | X-1…X-5 (IDs closed across source of truth / evidence pack / test library / case script / traceability matrix) | Whether a case really tests the requirement, whether a break should be patched (it only checks "hung or not, matching or not") |
| `psirt-check` PR-01–PR-09 | L-1…L-3 (missing pieces / overdue / placeholders / cross-document contradiction / missing index entries) | Whether the severity rating is reasonable, whether the fix really works, whether the external wording is compliant (three classes only a human can judge) |
| `OP-02/02b/02c/02d/04` | S-9 (a pointer that points nowhere), W-9 (a threshold that forces padded content) | A pointer that points right, but the source-of-truth document itself is wrong (that is manual gate 7) |
| `spec-init.mjs` `detect/sync/check` | W-10 (file names in the config drifting with a rename, checks silently skipped), W-11 (a generator overwriting hand-tuned values) | It does not decide "which one is the source of truth": when two real files are both defensible it only reports `不同` and a human decides; nor does it generate the values of the fact table |
| `consistency-scan.mjs` (when given a directory) / `audit.mjs` (errors out with directions when given a directory) | W-12 (an incomplete scan set making cross-file rules pass silently; a directory argument hitting EISDIR) | It counts IDs and banned words only within "the scan set + the spec directory": documents outside the project, characters printed inside figures and verbal agreements are all out of reach; `CN-01` also recognizes only one way of writing an ID |

## Seven manual gates (walk them one by one before delivery; the scripts do not cover them)

1. **Change propagation**: what changed this time? Look up dependencies by the old mechanism name / old number / old tier name (the source column, argument paragraphs, total rows and budget tables are the usual hiding places) and judge each one "still holds / needs recomputation / argument is dangling". **Criterion: if only the added part changed and everything else is untouched, there are probably dangling arguments nobody found.**
2. **The same thing in two places**: list every occurrence of the same thing and read them side by side (key quantities, percentages, levels, boundaries). **This is the only line of defense for class C.**
3. **Figure-body consistency**: the figure changed — did the describing sentence in the companion table change? Did the numbers cited in the body change?
4. **Confirm number copies group by group**: for each group `RS-03` lists (same value, same dimension, appearing ≥3 times), confirm one by one whether it is "the same number" or "a coincidental match".
5. **Current terminology**: did this round create new words or rename any? Were they added to the glossary? Have the old words been replaced repo-wide (**skipping historical record rows**)?
6. **Source-entry disposition table**: every entry in the source document is either in the body or in an appendix marked "not adopted + reason". Nothing may vanish silently.
7. **The three-piece set for open items**: every open item needs "default value / cost of each option / condition that flips it". **"Waiting for the customer" is not an answer.**

## Entry count and maintenance

This file lists **77** entries (arithmetic 10 / structural 9 / basis 9 / terminology 7 / provenance 7 / argumentation 9 / figures 6 / process 12 / traceability 5 / record-keeping 3), numbered per class, each class running consecutively from 1.

- **The only source of truth for the count is the entry rows here.** The numbers written in README / `docs/METHODOLOGY.md` / `define/SKILL.md` / `locale/{en,zh}.json` are reconciled by `npm run check:docs`; it reports a duplicate number, a gap within one class, an entry missing a column, or a rule named by an entry with no matching row in the coverage table. That is why this file keeps no per-revision running tally — a hand-written count always drifts, and once it drifts nobody can say which entries are missing.
- **The bar for adding an entry**: you must be able to state all four things — what it looks like / why it happens / how it is prevented now / what the prevention does not catch. If the fourth column names a rule ID, the coverage table must gain a row; entries that are purely manual carry no rule, and the coverage table must say plainly "no rule" plus the reason (a missing rule is a decision, not an omission).
- **Numbering only grows**: never reuse the number of a deleted entry — the IDs in this file appear in other documents, commit messages and review records.
