# Early-Stage Product Spec Exploration and Shaping Methodology v1.2

Chinese original: [METHODOLOGY.md](./METHODOLOGY.md).

> This methodology was not derived from a textbook.

> **Scope**: it is written in the shape of "single-chip / module-level hardware" (die, area, pins, tape-out), because that is the object it was ground against. But every criterion looks at only three things: **is there a boundary, is there a cost, is there an owner**. When you change product family you replace exactly three things: the **cost unit** (area / pins -> BOM / process step / machine position / labour hours), the **activation mechanism** (part number / mask / OTP bit -> model / config item / software switch), and the **presentation layer** (package and pin budget -> interface / installation space / power budget). The criteria themselves do not change, so every concrete number in this document is an example and is to be read as one.

## 1. Five first principles

Criteria, not slogans. Each one also works in reverse: a spec table that fails it has not been thought through.

**1. Boundary isomorphism**
Integration boundary = reflex-arc boundary = failure-domain boundary = latency-budget boundary. All four must land on the same line, otherwise one of the sides will give way.

- Test: pull the boundary in by one notch — whose safety responsibility just grew? Push it out by one notch — whose latency budget just blew up? Only when both answers point at the same line is the boundary settled.
- Counter-example: put the safety shut-off on an off-chip relay — the reflex arc crosses the package boundary and the latency budget drops straight from the 10 µs class to the ms class.

**2. Union-activation**
The die spec = the union of the multi-scenario requirements; scenario differences are expressed through "activation method + package presentation", not through a different parts list.

- Test: write down the most expensive requirement of each scenario. If one scenario needs both of the two most expensive requirements at the same time, this is not a union — it is two products crammed into one die.
- Test: in any scenario's BOM, the non-activated blocks must be able to actually shut down (clock gating / power domain), otherwise the union turns into that scenario's cost and power liability.

**3. Cost visibility**
Every requirement must carry three things at once: source, confidence, cost (area / pins / BOM / yield / power). Missing any one, it does not enter the table.

- Corollary: a requirement that cannot be costed is not a requirement, it is a wish. An item that cannot be written into an area or pin budget goes into "open questions", not into the spec table.
- Corollary: the row limit of a spec table is decided by the cost budget, not by the number of features.

**4. Convergence**
Every open item must be bound to "which number it decides". Anything that decides no number is a complaint, not a question.

- Bad: "ΣΔ channel count TBD."
- Good: "ΣΔ channel count 2 or 4 decides the analog front-end area by ±0.6 mm² and decides whether the force-control scenario is covered; if 4, the memory budget has to give back 0.3 mm²."

**5. Time window**
An MCU is a long-tail product: 12–24 months design-in, 8–10 years in the customer's product, 10–15 years for the chip. The spec has to cover a ten-year window, not the demand of the design year.

- But "cover" does not mean "build it in now": spend the forward-looking effort on **non-recoverable** resources (pins / balls, OTP bits, address space, clock and power domains, package ball map), and leave the functions to activatable tiers (part number / mask option / OTP bit).
- Mnemonic: **overspec pins on a ten-year scale, overspec memory on a three-year scale, never overspec compute.**
- Test: something that can be switched off by part number or mask is forward-looking; something that cannot is over-design.

## 2. Seven-stage flow and gates

The stages are serial and the gates are decidable (they answer yes / no; they cannot answer "roughly").

| Stage | Question it answers | Main input | Output | Exit gate | Typical failure mode |
| --- | --- | --- | --- | --- | --- |
| **S0 Scenarios and failure consequences** | Who uses it, during which action? What happens when it breaks? | Customer interviews, teardown, competitors, field incidents | Scenario matrix (scenario × degrees of freedom / load × failure consequence × safety level × annual volume × price band × launch window) | ≥3 concrete scenarios; at least one "we lose the order if this is not met" scenario named; every scenario has a volume figure and a price band; failure consequence written down to the level of injury / property / downtime | Only industry labels ("industrial", "robotics"), no concrete action and no consequence |
| **S1 Boundary proposition** | What must be on one piece of silicon? | S0 + latency budget breakdown + failure-domain analysis | A one-sentence boundary proposition + isomorphism argument + one latency budget table | The boundary can be stated in one sentence; the responsible party outside the boundary is named (bought-in MCU / host / safety relay); the latency budget adds up segment by segment with real numbers | Drawing the block diagram first and looking for reasons afterwards; the boundary follows the supplier's IP |
| **S2 Requirement union and attribution** | What does each scenario need? Who owns this requirement? | S1 + scenario matrix | Requirement union draft, three attribution columns (shared / scenario A / scenario B) + strength grading (must / should / optional) + source | Full-configuration points do not overlap; no requirement has "a feeling" as its source; every "must" item is protected by the cut red line | Adding up every scenario's "wants" and ending with a spec nobody pays for |
| **S3 Spec-cost table** | How much, how fast, at what cost? | S2 + IP quotes + process area model | Spec table in per-subsystem sections, each row carrying source / attribution / confidence / area or pin cost + total | Every row carries a confidence mark; area total = sum of the line items (±0.1 mm²); the same parameter appears with exactly one value across the whole document | Treating training memory as evidence; the roll-up row not matching the line items; the same number contradicting itself between sections |
| **S4 Presentation** | How does it get mounted, how does it get sold? | S3 + package house pin capability | Package options × pin budget table × SKU cut table × cut red lines | Pins add up item by item, and every package can hold the feature set it promises; the red line states what is cut, what is not cut, and why | Pins never counted; a small package that cannot hold the big feature set |
| **S5 Economics and P&L** | What does it sell for, does it make money? | S3 + S4 + foundry / OSAT quotes | Die cost, NRE, BOM impact, price band, gross margin, years to payback | Every package has a cost landing point; compared against competitor price bands on the same axis; the number of years of annual volume × unit price needed to cover NRE can be computed | Counting BOM but not NRE; counting unit price but not yield |
| **S6 Risk convergence** | Where else can this be wrong? | The whole flow | Open-question list (each item: which number it decides, owner, deadline round) + revision history | No "TBD" items (each must be written as either/or or as a range); every item has an owner and a time | Open questions written as meeting minutes, with no ownership of the decision |

How to use the gates: if S3 does not pass, do not enter S4 — the pin budget will send S3's area assumptions back for a redo, and two round trips cost more than doing it once.

## 3. Fourteen-element checklist

When the spec table is written, tick the items one by one. This table is the source of both the automated checks and the manual checklist in `product-spec-audit`.

| # | Element | Pass criterion | Stage | Auto-checkable |
| --- | --- | --- | --- | --- |
| 1 | Scenarios and failure consequences | Concrete action + consequence level + volume + price band | S0 | No |
| 2 | Boundary isomorphism argument | One-sentence proposition + counter-example test (what happens when you push the boundary in / out by one notch) | S1 | No |
| 3 | Latency budget table | Sensing -> compute -> drive added up segment by segment, with numbers | S1 | No |
| 4 | Requirement union and strength grading | Three levels must / should / optional, and every "must" is protected by a red line | S2 | No |
| 5 | Three attribution columns | Every row states shared / scenario A / scenario B | S2 | **Yes** |
| 6 | Traceability table | Every requirement traces to a source (IC-internal origin or external benchmark) | S3 | Partial |
| 7 | Confidence grading | ✅ final with evidence / 🔵 second-hand benchmark / 📐 extrapolation pending verification / 🚫 not obtained — all four tiers used, with a legend | S3 | **Yes** |
| 8 | Area or cost budget | Line items + self-consistent total | S3 | **Yes** |
| 9 | Process and IP availability | Key IP has a supplier, an authorisation status, and an area quote | S3 | No |
| 10 | Pin budget | Adds up item by item, and every package can hold it | S4 | Partial |
| 11 | SKU and cut red lines | What is cut / what is not / why, within three lines | S4 | No |
| 12 | Competitor positioning | Same-axis parameter comparison, not a feature list | S5 | No |
| 13 | Economics | Die cost / NRE / BOM / gross margin / years to payback | S5 | No |
| 14 | Open questions and revision history | Every item decides one number, has an owner, has a round; the revision history is readable | S6 | **Yes** |

> **Note on the Chinese column headers.** The scripts recognise a few columns by their Chinese default words, and the English templates keep those words with an English gloss next to them: `归属` (attribution), `来源` (source), `置信度` (confidence), `轮次` (round), `不要写` (do-not-write). Deleting the Chinese word does not merely look different — the check stops seeing the column. `来源` is matched by the literal string in `audit.mjs` (RS-01), so it has to stay; `归属` / `轮次` / the open-question and ledger headings are configurable in `audit.headers.*`, and `置信度` is configurable in `confidence.headingWords`; both live in `spec-config.example.json` (copied into `_spec-config.json` per project). See the templates for the exact list.

## 4. Mapping onto established frameworks

This flow is not a separate framework; it is the existing frameworks compressed down to the granularity of "one piece of silicon".

| Established framework | Its elements | Where it sits in this method |
| --- | --- | --- |
| IPD / CHARTER five elements | Product value | S0 scenarios and failure consequences |
| | Product concept (cost / form / function / performance / evolution) | S3 spec-cost table + S4 presentation |
| | Product rhythm (milestones / life cycle) | The time axis of S5 economics and S6 convergence |
| | Key implementation path (platform / chip / key technology) | S1 boundary proposition + element 9 process and IP |
| | Profit strategy (business model / price / launch) | S5 economics and P&L |
| NPDP initialisation design and specification stage | Product overview, functional requirements, performance targets, physical size and structure, interface standards, environmental adaptability, safety and reliability | Mapped directly onto S3's per-subsystem sections + S4's package / pin section + elements 1 / 12 |
| Stage-Gate (EVT / DVT / PVT) | Staged gates + deliverable reviews | The exit gates of S0–S6; this method's gate is the "spec gate", which sits before EVT |
| QFD house of quality | Requirement importance × technical-characteristic correlation matrix | The three attribution columns replace the right half of the matrix (whose requirement it is); area share replaces the correlation score (how much silicon it is worth) |
| Spec-driven / EARS | Every requirement written as a verifiable statement (when ... if ... then ...) | The wording of S2 requirement items; S3 spec rows must be measurable (unit, upper and lower limit, condition) |

The difference in one sentence: all of the frameworks above answer "what product do we build"; this method additionally forces an answer to "how much silicon is this requirement worth, whose responsibility is it, and what do we lose when it is wrong".

## 5. Anti-pattern library (from real correction history)

Every row below is a problem that was actually corrected; the numbers come from an example project's spec (**illustrative only, not an industry benchmark**); the symptoms and the fixes are general.

| Anti-pattern | Symptom | Root cause | Fix |
| --- | --- | --- | --- |
| Over-design | channel count cut from mandatory to optional; a local RAM cut from 2 MB to 512 KB | Requirement strength was never graded, "want" and "must" were written on the same row | Force three-level strength grading in S2; "should" items may not enter the baseline area |
| Pin blind spot | Pins never counted; the few dozen pins of an external PHY missed; a small package that cannot hold them all | The presentation layer was skipped, the spec was written from function only | Add up the S4 pin budget item by item, before package selection |
| Misattributed area | 20% of the memory area booked against the local RAM, when the bulk is actually Flash | Area was never attributed per block, only totalled | Every S3 row carries an area cost; the roll-up table can be re-added and checked |
| Internal contradiction | In one document the PWM channel count is 24 in one place and 36 in another | No consistency check, it relied on the human eye | Automated check: one parameter, one value |
| Confidence conflation | Training memory, second-hand teardown, self-derived numbers and datasheet evidence all written as the same kind of statement | No grading system | Four tiers + a legend; an unmarked cell counts as 🚫 |
| Union without cost | The spec table covers every scenario, but nobody can say what it is worth | S5 missing | Deliver the S5 P&L table in the same batch as the spec table |
| Treating compute as the boundary | Swapping cores for "a stronger clock / a higher benchmark score", then finding area flat and compute still idle — and one extra die family opened | "How fast each core is" was mistaken for the product boundary, while the boundary is actually set by interfaces, memory and ecosystem (no MMU means no Linux; 2 MB SRAM cannot hold the big model) | Before swapping a core, ask "which chip on the customer's board does this replace, and how many dollars does it save"; if you cannot answer, it is a spec race, not a product decision |
| Just enough | The spec tracks this year's requirements line by line; three years later the customer grows a second interface and there is nowhere to put it. The reverse holds too: turning the whole ten-year forecast into mandatory configuration makes the default SKU pay area for unused features | "Non-recoverable resources" were not separated from "activatable functions"; forward-looking was understood as feature count | Overspec pins / balls, OTP bits, address space, clock and power domains on a ten-year scale; memory and peripheral instances on a three-year forecast, activated by part number; never pre-reserve NPU or cores |

## 6. Partner layer: make the tool work before the answer

The five sections above are about how the document should be written. But **most of the errors are not in the document, they are in the answer** — a judgement that never made it into the document will still derail the next ten rounds. So the tooling has to move three steps earlier:

| Moment | Action | What it runs on | What happens without it |
| --- | --- | --- | --- |
| The question arrives | Classify the question type, list the must-answer items, reconcile against conclusions already settled | `product-spec-brief`'s `brief.mjs` (keyword search + typed checklist) | A polished answer with items missing; a decision from three weeks ago answered in the opposite direction |
| While thinking | Conflict detection against earlier conclusions on the same subject | The decision ledger (default `00_决策台账.md`, filename configurable via `docs.ledger` in `_spec-config.json`) + the audit's `CH-01` | Two versions coexist in the same system, neither wrong on its own, wrong together |
| Before answering | The three counterfactual questions + "what if I am wrong" | A fixed structure in the skill body (the five-part answer skeleton) | Only "can it be done" answered, never "how it fails" |
| On delivery | Review rehearsal + closing the loop on unadopted warnings | Fixed template sections + `RP-01` / `WC-01` | The review says your weak points for you, and nothing records who decided not to change them |

One criterion: **a tool can only check "is the trace there", it cannot check "is the response valid"**. So every partner-layer action has to land as an inspectable trace (a table, a ledger line, a fixed structure), otherwise it is only advice, and advice gets skipped — a real case: the `S3.5` change-propagation check was written in the skill, I skipped it in that very round, and a deleted, wrong conclusion survived in another section.

## 6b. Defect taxonomy: what can be mechanised and what never can

"Catching it afterwards every time" is not an attention problem, it is that **defects have types**. Only five of the ten classes are worth writing into a script; writing a rule set for every class is waste.

| Class | Characteristics | Script hit rate | Way out |
| --- | --- | --- | --- |
| Arithmetic | Line items do not match the total, ranges inverted, the "N in total" summary sentence decoupled from the real count | High | `AR-00…03` `CN-01/02` |
| Structural | Duplicate rows, wrong column count, sections renumbered, dangling references, missing files | High | `DU-01` `TB-01` `SEQ-01` `IDX-03` `IMG-01` |
| Consistency of statement | The same thing stated differently in two places (pin counts 239 / 195 / 199 coexisting); the same number scattered across several copies | **Medium-low** (the copy list can be enumerated, the verdict is still manual) | `RS-03` lists candidates + `impact.mjs` lists same-value copies; the judgement is manual |
| Terminology | One word with several meanings, a noun detached from its subject, old wording left behind after a rename | **Low** (only up to "a word the glossary settled on was violated") | `GL-01` can check that the 不要写 column is used bare; it cannot check "which word should have been chosen" |
| Provenance | A requirement that grew by itself, a source citing itself, an item in the source document silently disappearing, a ledger quotation rewritten | Medium (verbatim-ness of a quotation is checkable) | `RS-01/02` handle "is the mark there"; `FX-06` handles "is the quotation verbatim"; neither handles "should this requirement exist" |
| Argumentation | Old argument left dangling after an architecture change, conclusion first, circular reasoning | **Low** | `FS-02` only catches keyword combinations; the fallback is the five manual steps of S3.5 |
| Figure-text | The figure changed but the description did not; the figure is one round older than the architecture | Low | `IMG-01` only checks existence; content agreement needs a side-by-side look by a human |
| Process | The tool fails silently (CRLF, BOM, reversed-order slicing, EPIPE) | Not applicable | Written as a hard rule (class eight of `docs/DEFECT-CATALOG.md`) |
| Traceability | Requirements / evidence / tests / hazards / matrix each record it once, the IDs do not line up (each file is self-consistent when read alone) | **High** (a single source of truth makes a full reconciliation possible) | `trace-check` C1–C12: sets, status, statistics, test column, evidence column, reverse matrix, gap count, gap IDs, three-stage closure, break handling, self-check numbers, landing form |
| Record keeping | An incident record fails on "time" and "outbound" (nobody computes the deadlines, placeholders ship with the file, three documents state three different things) | **High** (judges "is it there", not "is the content valid") | `psirt-check` PR-01…PR-09; whether the severity rating is reasonable, the fix really works, the wording is compliant — all still manual |

**Two conclusions bought with failures:**

1. **Do not write a rule for something that "looks checkable" unless you can list every source of false positives.** Matching banned terms by bare substring measured 100% false positives and the whole rule was rejected; to stand it up you must first enumerate the sources of false positives one by one (take words only from the 不要写 column of the glossary, word length ≥3, skip any table containing that column entirely, text inside quotes does not count as usage) — only then does `GL-01` hold. **A rule's credibility is not in how cleverly the regex is written, it is in how completely the suppression conditions are listed.**
2. **A rule can only raise the probability of discovery, not advance the moment of discovery.** What actually advances the moment is making every action leave an inspectable trace (ledger, to-verify table, companion-file table, review rehearsal), not adding one more regex.

The complete list (77 real defects, and for each one the rule that catches it, or "manual only") is in `docs/DEFECT-CATALOG.md`.

## 6c. Writing a check as a tool: ten disciplines

The previous sections were about how the document should be written; this section is about **how the check should be written**. These are not design principles — each one was settled only after being driven back by real false positives; the five defect classes a script can catch are all caught under this set of disciplines.

**1. A criterion judges only three things: existence, parseability, set agreement.** A threshold judging "is the count big enough" usually cannot say which false positives it excludes; all it does is push people to pad the content. One rule was meant to say "do not leave open questions empty"; the wording became "list at least the three biggest unknowns" while the actual criterion was "item count = 0" — so whoever merged three items into one row holding a pointer was judged to have "written nothing" and had to split it back into three rows to make the number. The fix: accept that "a pointer to the source of truth" is a legitimate state, and judge only that the pointer **points somewhere** (the file exists, the section resolves to a heading); report "the same thing is maintained twice" only when both paths were taken (the items are written out and a pointer is given too).

**2. A "skip" must reach the summary line, and say why it was skipped.** A silent skip costs more than a false positive: a false positive gets ignored, silence gets taken as a pass. When the glossary and the numbering source were not in the scan set, two cross-file rules quietly did nothing and the output still said "cross-section consistency: pass" — and the real problem (21 numbering items against 20 declared) hid inside that green. Single-file mode now states outright "only 1 file was scanned this round", and a skipped rule is named in the verdict.

**3. Hand-written numbers always drift; derive the real number from the set.** One package description said "64 defects" while the directory actually held 77: each round's incremental tally added up on its own, and the shortfall was new entries added by parallel edits that never entered the tally. The fix is not to recount; it is to let the script treat "the entry rows in the directory" as the single source of truth and reconcile every place that states a number. **One number should have exactly one source** — and that applies to the document itself.

**4. Suppression conditions matter more than regex cleverness.** To catch "a term the glossary forbids is used bare", the first version used bare substring matching and produced 100% false positives — the official name of some objects contains that substring. The second version listed every source of false positives first (take words only from the 不要写 column of the glossary, word length ≥3, skip any table containing that column entirely, text inside quotes counts as "mentioning it", downgrade historical documents, report at most three hits per word), and only then did the rule stand: dozens of documents, 0 false positives, 3 real violations hit. **A rule's credibility is not in how cleverly the regex is written, it is in how completely the suppression conditions are listed.**

**5. A reverse assertion beats an exhaustive allowlist.** A blacklist — "this value can never occur" — can judge an error directly; a whitelist — "only these forms are allowed" — will inevitably produce false positives in natural language (the legitimate ways to write prose are infinite). So fields in the fact table that make a positive assertion are used only for the error message; the real criteria are all "something that should not be there is there".

**6. Comparison needs tiers; "not found" is not "written wrong".** Character-by-character comparison on scanned documents reports "the quotation was rewritten" when the truth is "the extract is noisy" — the worst kind of false positive. Comparison now has four tiers: exact hit, hit ignoring whitespace and punctuation, near hit (with a similarity score), and window coverage (report "only part of it matches" when more than half matches). With the tiers in place, the quotations that really were rewritten (concurrently rewritten as together with, still labelled "verbatim extract") finally surface.

**7. A generator fills blanks, does not overwrite, and reports "differs" when both sides are real.** The worst thing an auto-generated config can do is put a hand-tuned value back. Rules: fill only missing keys; repair only when the file the config points at does not exist (drift); when the config and the detected state each point at a real file, **change neither side**, only report "differs", with the reason written as "the config wins"; when it cannot be inferred, leave "to be confirmed". The generated artifact records its own provenance (`_generated`: who wrote it, which version, when it last ran).

**8. The scan set is the boundary of the criterion.** Cross-file rules (numbering reality, banned words, companion files) must run over the whole directory; when only one file is collected, the rule must either report "cannot judge" or state the boundary in its output. One interface discipline on the side: if the script accepts a directory, expand it; if it cannot accept a directory, fail loudly and point the way — do not make the caller guess from `EISDIR`.

**9. A bad config gets an actionable message; do not throw a stack.** A broken regex, a misspelled key, a list written as a string — each should exit 2 and say **which block, which key, what the original text was**, ideally with a one-line example of a legal form. A wall of `SyntaxError` stack is of no use to the user.

**10. Every rule must honestly register "what it cannot catch".** The rule table is searchable in both directions: which rule catches a given defect, and which situations a given rule cannot catch. A rule whose author cannot write down "what it cannot catch" usually means the author has not met its false positives yet, not that it has none.

The companion verification discipline is **three stages**: first prove with a fixture that it **can catch** (if it cannot, change the criterion); then run it on a real project to prove it **does not over-report** (the false-positive rate is the primary metric); finally do **mutation injection**, breaking each check on purpose once, and confirm the old and new versions report the same check IDs in the same order — after a port or a refactor, this is the only way to prove "the behaviour did not change".

## 7. Day-one checklist

1. Write down three concrete scenarios, each with one sentence on "what happens when it breaks".
2. Write a one-sentence boundary proposition, then push it in and out by one notch and watch how safety responsibility and the latency budget move.
3. Circle the most expensive requirement of each scenario and check whether they overlap.
4. Mark confidence on the existing spec line by line, starting with only ✅ and 📐.
5. Run `audit.mjs` once and clear the error-level findings before asking anyone to review.
6. Set up the decision ledger and register the three things already decided — from the next round on, reconcile before every change.

## References

- IPD CHARTER five elements: http://ipdwiki.com/static/upload/file/20230816/1692154555941903.pdf
- NPDP initialisation design and specification stage: https://www.zpedu.com/it/gjrz/27124.html
- Product development process models (Stage-Gate, EVT/DVT/PVT): https://www.fictiv.com/pdf/product-development-process-models-guide
- Chip product manager working method: https://m.163.com/dy/article/JU8P0NCS05566SXC.html
- ProductSpec (spec-driven practice): https://github.com/gokulrajaram/ProductSpec
- EARS requirement wording examples: https://github.com/weseek/growi/blob/aff221b39d0a5ade0af5396577b928749ab0b2e4/.claude/skills/kiro-spec-requirements/SKILL.md
