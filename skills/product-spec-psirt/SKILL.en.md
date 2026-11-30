---
name: product-spec-psirt
description: Traceability review of vulnerability-response events — deadlines, the outbound gate, placeholders, cross-document consistency, append-only — turning "when, who, on what basis, to whom" into mechanically decidable checks.
whenToUse: Use it when sending a CRA Art. 14 notification to a regulator or a customer, running a PSIRT tabletop exercise, reviewing a full set of event records someone else handed over, or writing the post-incident review after an event is closed; also when standing up the first event-record library for a new project.
---

# Event-trace discipline (PSIRT / CRA Art. 14)

## 1. What this skill solves

Vulnerability-response records blow up at the end in almost the same place every time: **time** and **outbound**.

- **Time**: intake, the 24 h early warning, the 72 h formal notification, the 14-day final report — four clock segments written down in the manual, re-computed by hand for every event. Nobody double-checks the arithmetic and nobody can see an overrun, because not one line in the record says "1 minute since receipt".
- **Outbound**: a draft still carrying `⟦待填⟧` is sent out as a formal document; or it really was sent, but nobody remembers the recipient scope or who approved it. And what the regulator wants is exactly those four things — **when, who, on what basis, to whom**. Miss one and all the technical work in front of it proves nothing.

Both of these are mechanically decidable. The criterion is not "is it written correctly" (that needs a human) but **"does the record say it at all"** (that a machine can decide). This skill = one way to lay out the record library + one set of human disciplines + one script that only decides "present or absent".

Division of labour in one sentence: **the script guarantees no link is missing from the evidence chain; the human guarantees each link actually holds.**

## 2. How to lay out the record library

One fixed directory tree, so that anyone at any time can find the previous case:

```
<spec dir>/
  86_PSIRT桌面演练_正式留痕.md      ← index layer (register): every case one line, with number, date, status
  86_PSIRT演练记录/                  ← record library (psirt.dir)
    README.md                        ← the library rules themselves (numbering, hard rules, how to search)
    PSIRT-2026-001/                  ← one directory per case; the directory name is the case number
      01_注入事件原文.md
      02_受理回执.md
      03_定级备忘.md
      04_修复与验证记录.md
      05_Art14早期预警_草稿.md
      06_对外通告_草稿.md
      07_复盘单.md
      08_CVSS评分工作纸.md
      09_Art14_72h正式通知_草稿.md
      10_Art14_14天最终报告_草稿.md
      baseline_v1.md                 ← archive baseline (command output / hashes, not a copy of the record)
      NN_更正说明.md                 ← the append-only artifact; its number follows the ten-piece set
```

The file names in that tree are project file names and stay in the project's language; the arrows are the annotations.

Three layout requirements, each with a concrete reason behind it:

1. **The number = the directory name = the file-name prefix.** `PSIRT-YYYY-NNN`, where NNN is a **within-year** sequential number; skipped numbers are never backfilled. Backfilling makes two records compete for one number and makes it impossible afterwards to tell which one was written at the time. A new year resets NNN only; it does not reset the directory structure.
2. **One case, one directory, one period**, with the fixed ten-piece prefix set (`01_`…`10_`). The prefixes are not decoration: they make "which link is missing" mechanically discoverable and let a human read the case in order. Appended pieces (correction notes, supplementary evidence) take numbers after those ten; they are never inserted backwards.
3. **The index layer (register) lives outside the record library.** The record library answers "how did this case go", the register answers "how many cases this year". They are separate because the register has to be readable by non-security people (legal, management), while `01` and `04` inside the record library are **internal only**.

## 3. Human discipline (item by item; ◆ marks what the script can check)

**A. Files and numbering**

1. **◆ Append only, never rewrite.** A record already written is not edited. A mistake is not fixed by editing it but by opening a new `NN_更正说明.md` stating "which piece, which line, original text, changed to, basis, time, person". History is thereby always self-consistent: the reader sees "what was written at the time + what was corrected later", not a current state that has been erased and rewritten many times.
2. **◆ Every piece carries four things**: a timestamp (**with time zone**, e.g. `2026-11-24T15:47:00+08:00`), the author or the person acting for them, the versions it rests on (which version of the process manual, which version of the spec), and the state of this piece (draft / sent / counter-signed). A timestamp without a time zone is no timestamp at all in a cross-time-zone notification.
3. **◆ Numbers increase within the year; skipped numbers are not backfilled.** A number, once taken, is taken forever; a withdrawn case keeps its directory and is marked `作废` (withdrawn) so that the numbering stays visibly continuous. `作废` is kept as the Chinese status word because the checkers match it in the status vocabulary (`FM-03` in `product-spec-audit`, `PR-07` here); the accepted status values are configurable on the audit side.
4. **Retention 10 years** (in a CRA context, the longer of product support period + observation period; this project lands on 10 years). This is discipline, not a technical choice: the record library has to be readable by someone three years from now, which is why "slim it down when archiving" is forbidden.

**B. Time**

5. **◆ Each of the four clock segments leaves its own trace**: intake (received → intake receipt), `acknowledgeHours` (received → early warning), `notifyHours` (received → 72 h formal notification), `reportHours` (received → final report). **Every segment must let two points in time be read out of the record**, otherwise the absence of an overrun cannot be proven afterwards. An exercise may compress the deadlines (say 72 h into 9 minutes), but the compression must be labelled 「压缩式演练」 (compressed exercise) so that nobody misreads it as a real 72 h.
6. **◆ The 72 h notification is written in fixed segments**, matching the element list of Art. 14(2) (`notifySections`). The segmentation is not a formatting preference: the reviewer checks the elements segment by segment, and a missing segment means an element is not covered — and that kind of gap is exactly what gets "helpfully completed" after the fact into an untrustworthy record.

**C. Outbound**

7. **◆ An outbound document must have a send record before it goes out**: send time, recipient scope, approver — all three. Without one of them it does not count as "sent", only as "written". This is the discipline most often skipped and the most expensive one: CRA penalises "failure to prove the notification obligation was met", not "failure to notify".
8. **◆ An outbound document must contain no internal wording**: internal terminology, internal system names, internal handling language, and `TODO` / `TBD` / `⟦…⟧` placeholders must all be zeroed out. A placeholder that ships with the document hands the other side a notification they cannot fill in.
9. **◆ The three outbound documents (early warning / 72 h notification / final report) must agree on key values**: the CVSS base score and the severity statement above all. The customer reads the two documents side by side, and two different scores destroy the credibility of the whole notification on the spot; if the score really does move as the investigation progresses, the later document must say "corrected from X to Y on the basis of Z".
10. **◆ A severity rating may not be the conclusion alone**: writing "L2 重要" (L2 Important) requires the CVSS vector and the source of the score in the same place. **With CVSS 4.0, without a macro-vector table or an official calculator, the score must be labelled 「推演，非官方值」 (inferred, not an official value)**; only CVSS 3.1 can be recomputed exactly. Writing an inferred value as official puts you in the position of being re-checked after the fact. Both phrases stay in Chinese because records are written in Chinese and these are the labels reviewers look for; nothing parses them, so a project writing English records may translate them consistently.
11. **◆ The two sign-offs may not be the same person**: the author and the reviewer (legal / compliance) must be two different people. One person signing both columns means there was no second pair of eyes, and the second pair of eyes is the only value this discipline has.

**D. The record itself**

12. **◆ Exercise artifacts must label themselves 「虚构 / 压缩」 (fictional / compressed)**, in the title and in the first paragraph. An exercise draft mistaken for a formal document in a real event contaminates both the internal judgement and the external line at once.
13. **◆ The baseline file (`baseline_vN.md`) contains command output only**: hashes, byte counts, symbol addresses, evidence-set fingerprints, and how to compare next time. **No narrative belongs in it** — once a baseline has prose mixed into it, it can no longer be used to decide whether the record was rewritten.
14. **◆ Breakpoint IDs must reach the post-incident review**: process breakpoints found during an exercise or a real event (`B-1`, `B-2`…) must each map in the review sheet to "improvement item + owner + re-run trigger". A breakpoint that appears only in the body and has no exit in the review sheet is an admitted problem that nobody fixes.
15. **◆ When the register does not hold the source text, it may not cite clause numbers**: if the register / index layer holds only summaries and no event source text, do not write "violates Art. 14(2)(b)" or similar specific clauses there — when the summary and the source drift apart, the clause number becomes a false accusation. Either hold the source text, or write the conclusion only.

## 4. What the script checks

```bash
node <bundle>/skills/product-spec-psirt/scripts/psirt-check.mjs <spec dir>
node <bundle>/skills/product-spec-psirt/scripts/psirt-check.mjs <spec dir> --case PSIRT-2026-001
node <bundle>/skills/product-spec-psirt/scripts/psirt-check.mjs <spec dir> --json
node <bundle>/skills/product-spec-psirt/scripts/psirt-check.mjs <spec dir> --config _spec-config.json
```

By default it scans every subdirectory under `psirt.dir` that matches `psirt.caseName`; when `psirt.dir` is not configured it prints `跳过：PSIRT-留痕（未配置 psirt.dir：不知道记录库在哪）` (skipped: PSIRT traceability — `psirt.dir` not configured, so the record library location is unknown) and exits with 0 (not configured means there is no record library yet, which is not an error). The script is **read-only** and modifies no file.

| Rule | One-line criterion | Config keys it depends on | Level |
| --- | --- | --- | --- |
| PR-01 | Are the required pieces (by prefix) all present per case; is there a baseline; is there an unfamiliar-numbered file | `requiredPrefixes`, `baselinePattern` | missing piece ❌ / no baseline ⚠️ / unfamiliar file ℹ️ |
| PR-02 | Are the three elapsed times — intake, first outbound, final report — within their deadlines | `acknowledgeHours`, `notifyHours`, `reportHours` | overrun ❌ / time point unreadable ℹ️ |
| PR-03 | When a "sent" style marker appears, are time / recipient scope / approver all present at the same time | `outboundMarkers` | any one missing ❌ |
| PR-04 | Are the placeholders in outbound documents zeroed out (three states: declared sent / self-labelled draft / status unknown) | `placeholders` | sent ❌ / draft ℹ️ / unknown ❌ |
| PR-05 | Does the 72 h notification cover every segment in the config | `notifySections` | missing segment ⚠️ |
| PR-06 | Do internal / out-of-bounds words appear in outbound documents | `bannedWords` | ⚠️ |
| PR-07 | Did lines present in the baseline (if it really is a copy of some record) disappear from later pieces with no correction note | `baselinePattern` | unexplained ⚠️ / no overlap ℹ️ |
| PR-08 | Do two different values of the CVSS base score or the severity statement appear for the same case | — | ⚠️ |
| PR-09 | Is the case in the record library registered in the index layer | `index` | ⚠️ |

Output convention: the first line is `== PSIRT 留痕检查：<dir> ==` (PSIRT traceability check), followed by `配置：…` (configuration), one summary line per case (piece count, deadline status, list of outbound documents), the findings one by one (`❌ [PR-02] <file>:<line> …`), and a closing `结论：…` (conclusion). Exit code `0` = no ❌, `1` = there is an ❌, `2` = the directory or the config cannot be read.

### Why the three criteria are defined this way (all of them were stepped in)

- **PR-04 has three tiers instead of one ❌ tier.** The first version, "an outbound document with any placeholder is ❌", produced 100% false positives on real exercise records: leaving `⟦MAILBOX⟧` in a draft is **normal traceability**, and even evidence that "I know what is missing here". Reworked into "❌ only when declared sent, ℹ️ when self-labelled draft, ❌ when status is unknown (better to make someone look)", the real sample went from 4 ❌ to 0, while the counter-example — a document that was "sent" and still carried placeholders — still reports ❌ every time.
- **PR-07 only diffs when it can prove the baseline is a copy of some record.** This project's `baseline_vN.md` records mirror byte counts and symbol addresses, which have no line-by-line correspondence with the record body; diffing it line by line reports the whole baseline table as "deleted lines". So the script first proves it really is a copy using "≥60% substantive line overlap and at least 5 lines"; if that does not hold it reports ℹ️ only (admitting it cannot decide).
- **PR-02 reports ℹ️ when a time point cannot be read; it does not guess.** A wrong deadline calculation is more dangerous than no calculation: a guessed "✅ no overrun" gets treated as evidence.
- **PR-08 checks the score and the severity statement only, not co-occurrence of rating words across the whole text.** Reasoning such as "if customers are affected it should be raised to L1" is normal in a record; checking whole-text co-occurrence would report every such hypothesis as a contradiction.

## 5. What the script cannot check (human only; the script decides none of it)

These three can only be judged by a human, and **a wrong judgement here is worse than no judgement**, so the script deliberately stays away:

1. **Whether the severity rating is reasonable.** A valid CVSS vector ≠ a correct score ≠ an appropriate level. Business impact, customer exposure and reproducibility weight: the script has neither the information nor the standing to judge. What the human must ask is: does this vector describe "a problem in our product" or "a problem in how the integrator uses it"? The two rate completely differently.
2. **Whether the fix really works.** `04_修复与验证记录.md` saying "fixed, verified within 239 ms" does not mean it is fixed — ask: was it the failure path itself that was verified, or its neighbour? Is there a negative test case? Is there regression coverage after the fix?
3. **Whether the outbound wording is compliant.** Whether it constitutes "actively exploited", whether it satisfies every element of Art. 14(2), whether the wording over-commits to the customer or assigns blame — these are legal and compliance judgements; the script can only guarantee "the fields that should be there are there".

The human checklist (walk it together with the script output): business plausibility of the vector → negative test case for the fix verification → outbound text identical sentence by sentence with the legal-approved version → does every review item have an owner and a re-run trigger.

## 6. Configuring `psirt.*`

It lives in `_spec-config.json` in the spec directory; missing keys fall back to defaults, and a rule whose config is absent prints `跳过：PR-0x（未配置 …：原因）` (skipped, with the reason) instead of passing silently. The `psirt` section in `spec-config.example.json` at the plugin root is a copy-ready example.

| Key | Default | Meaning |
| --- | --- | --- |
| `dir` | `""` | Record-library directory. Empty = this project has no PSIRT record library yet and the script skips everything |
| `index` | `""` | Index layer / register file name (relative to the spec directory, the record-library directory, or the config file directory) |
| `caseName` | `"^PSIRT-\\d{4}-\\d{3}$"` | Case directory name regex |
| `requiredPrefixes` | `[]` | Required piece prefixes per case, e.g. `["01_", …, "10_"]`; empty = skip PR-01 |
| `baselinePattern` | `"^baseline_v\\d+\\.md$"` | Archive baseline file name regex |
| `acknowledgeHours` | `24` | Deadline from receipt to early warning |
| `notifyHours` | `72` | Deadline from receipt to formal notification |
| `reportHours` | `336` | Deadline from receipt to final report (14 days) |
| `outboundMarkers` | `["已发送"]` | The marker words meaning "this one has gone out". Kept in Chinese because it is the literal the script matches inside Chinese records; projects writing English records should set it to their own marker, e.g. `["sent","已发送"]` |
| `placeholders` | `["⟦", "TODO", "TBD"]` | Placeholder markers |
| `notifySections` | `[]` | Required segment-heading fragments of the 72 h notification; empty = skip PR-05 |
| `bannedWords` | `[]` | Internal wording forbidden in outbound documents; empty = skip PR-06 |

The interval keys (`*Hours`) are hour counts, positive integers. When an exercise compresses the deadlines, **do not change the config** — the config describes the real SLA, the compression is explained inside the record; otherwise the next real event runs on the wrong SLA.

## 7. Anti-patterns

- **"Fill it in afterwards"**: noticing that `04_修复与验证记录.md` is missing and writing one from present-day memory. The result has continuous numbering, self-consistent content and timestamps that do not add up. The right move is to keep the gap and write `11_更正说明.md` saying "not recorded at the time; reconstructed afterwards from X".
- **Writing the baseline as prose**: filling `baseline_v1.md` with narrative leaves it usable neither as an evidence fingerprint nor as a record copy to diff.
- **Citing clause numbers in the register**: writing "violates Art. 14(2)(b)" in a register that does not hold the source text is a false accusation the moment the summary and the source drift apart.
- **Treating an exercise artifact as a formal document**: an exercise draft that never labelled itself 「虚构 / 压缩」 and then got copied into the outbound directory creates confusion that costs the credibility of one real event to clean up.
- **"Fill the placeholders just before sending"**: fields like `⟦MAILBOX⟧` and `⟦PGP_KEY⟧` never get filled, because they are waiting for a decision nobody owns. A placeholder should carry an owner, written in the state of the piece.
- **Computing deadlines by hand**: any "I did the arithmetic, no overrun" is unverifiable. Let the script compute; the human only explains the ❌ the script reports.
- **One score for everything**: the early warning says "suspected high", the 72 h notification says "CVSS 3.9 low", the final report says "moderate" — three documents side by side are three different lines. If the score changes, state the basis for the correction.
- **The same person doing both sign-offs**: writing one name in the author and reviewer columns means, at audit time, that only one person ever signed — worse than having no second column at all.

## 8. How it relates to the other skills

- `product-spec-explore` / `product-spec-define`: security requirements (such as "validation must decide completion on the completion flag") land in the spec table; this skill records **whether they were honoured in a real event**.
- `product-spec-audit`: the mechanical consistency review covers internal self-consistency of the spec; this skill covers the external provability of event records. Both find problems at the "source / version relied on" layer, but the criteria do not overlap — the audit asks "is this document self-consistent", this skill asks "can this record prove what happened at the time".
