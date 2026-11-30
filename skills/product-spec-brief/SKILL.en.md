---
name: product-spec-brief
description: Pre-answer decoding when a product-planning question arrives (architecture trade-offs, part selection, number verification, review anticipation, business calls) — first classify the question, list the must-answer items, reconcile the conclusions the documents already settled against the open items still open, and flag how this class of question has been gotten wrong before, then answer. Use it whenever every question should be answered more completely and more accurately; it belongs before the analysis starts, not after a document is finished.
whenToUse: You are handed a product / chip / spec question that needs a judgment call, and the answer will shape the spec document, an architecture choice, or an external commitment; or the same question has already been argued over several times and you are worried about answering it a second time, or answering it backwards.
---

# Question pre-decoding

## Purpose

This skill does one thing only: **before answering, put "what must be answered" and "what has already been settled" on the table.**

It produces no answers; it prevents the three most common ways of answering wrong:

1. **Missing items** — a fine-looking answer that never addresses the first question review will ask.
2. **Answering backwards** — this question was settled three weeks ago, and the new recommendation says the opposite.
3. **Repeating a mistake** — the same class of error (say, applying a BGA pin-share ratio to an LQFP) comes back with a different number.

## How to use

```bash
node scripts/brief.mjs "the user's exact words"
node scripts/brief.mjs --spec 20_规格定义.md "the user's exact words"
```

`20_规格定义.md` is a file name and stays as it is in the project.

The script prints five blocks: question type, must-answer checklist, decisions already made (with line numbers), open items still open, and how this class of question has gone wrong before. It is **read-only**: it modifies no file, and a missing spec document is not an error — reconciliation is simply skipped.

The `--spec` argument takes the spec definition file (default `20_规格定义.md`, see `docs.spec` in `_spec-config.json`).

## Once you have the output (do not skip this)

1. **Answer the must-answer checklist item by item.** Where you cannot answer, write "cannot answer, missing X" — do not route around it: the item you route around is the one review will ask about.
2. **Reconcile**: if a past decision conflicts with this conclusion, there are only two possibilities — either the past decision has been overturned (then change it in the document and record why), or this answer is wrong. **Two versions are never allowed to coexist.**
3. **Fixed answer order**: one-sentence conclusion → evidence grading (✅ 实测 / 🔵 二手 / 📐 推演 / 🚫 未取得, i.e. measured / second-hand / inferred / not obtained) → cost and failure domain → what I do not know → what happens if I am wrong.
4. **The closing "if I am wrong" paragraph is mandatory**: write where this is most likely wrong, what evidence would overturn it, and which number you are least sure of right now. That paragraph is the user's entry point for rebuttal, not a disclaimer.

> Note on the four grading words: `实测` / `二手` / `推演` / `未取得` and the mark characters ✅ 🔵 📐 🚫 stay in Chinese on purpose — the audit rules (`CF-*` in `product-spec-audit`) match those literal tokens in the spec documents, and translating them in one place only makes the documents and the checker disagree. They are configurable: the legend heading words and required marks live in the `confidence` section of `_spec-config.json`, so a project that standardises on English legend words can change them there — but then change them in the spec documents and the config together.

## Boundaries

- The script retrieves by keyword only, and Chinese word segmentation is coarse, **so the "past decisions" it returns may or may not be relevant** — judge for yourself, do not copy them.
- The must-answer checklist is a generic template, not the complete answer to this question; it guarantees a floor, not a ceiling.
- This skill governs "before answering", not "whether the answer is right" — correctness still depends on evidence and on doing the arithmetic yourself.
