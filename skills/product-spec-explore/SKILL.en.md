---
name: product-spec-explore
description: Early-stage product spec exploration. Push a vague product idea to "scenario matrix + integration boundary proposition + requirement-union draft + to-verify list" and produce reviewable exploration notes. Use before kickoff, when there is no spec table yet, or when an existing spec is challenged and the reasoning has to restart from the scenario layer.
whenToUse: The user proposes a new product, new chip or new hardware platform; the user says "think it through before writing the spec", "help me sort out the product plan", "is this spec reasonable?"; it must be decided which functions have to be integrated onto one Die; it must be judged whether several scenarios can share one platform.
---

# Product spec exploration (S0–S2)

Goal: before writing a single spec line, answer cleanly who uses this in what situation, what happens when it breaks, what must live on one piece of silicon, and who owns each requirement. The deliverable is exploration notes, not a spec table — the spec table is produced by `product-spec-define`.

## When not to use

- The user already has a spec table and only wants numbers changed → go straight to `product-spec-audit`, then edit.
- The user wants a competitor parameter comparison table → that is information gathering; this process is not needed.
- A pure software/SaaS product → the premise of the boundary isomorphism law (silicon area, package, failure domain) does not hold, and the methodology degrades into an ordinary PRD.

## Three criteria (apply throughout; come back here when opinions differ)

1. **Boundary isomorphism law**: integration boundary = reflex-arc boundary = failure-domain boundary = latency-budget boundary. Any argument about "should we integrate X" is answered by converting it to "once X crosses the boundary, how much does latency go from and to, and whose failure responsibility grows".
2. **Union-activation law**: sharing across scenarios = take the union of requirements, and express the differences through activation mode and packaging. The test is "the most expensive spec of each scenario does not overlap".
3. **Cost visibility law**: every requirement carries a source and a strength; a requirement whose cost you cannot state does not enter the draft.

## Progression order

Advance one layer at a time; never ask everything at once. Ask 3–5 questions per layer, get the answers, then move down.

### S0 Scenarios and failure consequences

Produce the scenario matrix, columns: scenario | concrete action | degrees of freedom/load | failure consequence (life/property/downtime) | safety level | annual volume | price band | market window.

Three questions you must ask first:
- What is this thing installed on, and which concrete action does it perform? (Reject industry labels such as "industrial" or "robotics".)
- When it fails, what is the worst outcome? Who bears it?
- How many units a year, and what price will the customer accept?

It is recommended to read the S0 part of `references/question-bank.md` for the complete question list.

Gate: ≥3 concrete scenarios, and at least one scenario where "we lose the order if this is not met" is named.

### S1 Boundary proposition

Answer in one sentence: what must live on one piece of silicon.

Then run two inferences (this is the step most often skipped and the most valuable one in this process):
- Move the boundary **one notch inward**: which part goes external? Whose latency budget blows up? Whose safety responsibility grows?
- Move the boundary **one notch outward**: integrate more — how do cost/area/yield/certification cost change? Which scenario does not actually need it?

Deliverable: a one-sentence proposition + a latency budget table (sensing → sampling → compute → output → drive, each stage with its µs figure).

Gate: the party responsible on the outside of the boundary must be named (external MCU / host / safety relay / external PHY); the latency budget must produce a number when summed stage by stage.

### S2 Requirement union and attribution

Turn the scenario matrix into a requirement list, four fields per row:
- **Requirement**: a testable statement (with value, bounds, conditions); do not write "high performance" or "rich peripherals".
- **归属 (attribution)**: shared / scenario A / scenario B (who benefits most from this requirement).
- **Strength**: must / should / optional. "Must" will later be protected by a pruning red line.
- **Source**: the customer's words, a competitor teardown, internal IP capability, an industry standard. If you cannot name a concrete source, mark it 📐 and put it in the to-verify list (`待验证清单`).

Gate: circle the most expensive spec of each scenario; if two land on the same scenario → this is not one platform but two products; go back to S1.

## How to ask

- Ask 3–5 at a time, with recommended defaults and reasons, so the user can answer "whatever you said".
- When the user gives a number, follow up with "does this number come from a measurement, a datasheet or an estimate" — confidence must be recorded while collecting, never patched in afterwards.
- When the user cannot explain, offer a two-way choice ("is it A or B"), never an open-ended question.
- Do not invent scenario details for the user; anything missing goes into the to-verify list.

## Output

Write the exploration notes (default `10_探索纪要.md`, see `docs.explore` in `_spec-config.json`), structure:

```
---
created: <YYYY-MM-DD>
tags: [产品规划, 探索纪要]
状态: 草案 | 待评审 | 已定稿
---

## 一、场景矩阵
## 二、失效后果与安全等级
## 三、边界命题与同构性论证
## 四、延迟预算表
## 五、需求并集草案（需求 / 归属 / 强度 / 来源 / 置信度）
## 六、满配点重叠检查
## 七、待验证清单（每条：要验证什么、怎么验证、验证结果影响哪个数）
```

> The block above is copied into the produced document verbatim: its headings and frontmatter keys are the Chinese literals the audit scripts match (`audit.headers.openSection`, the 归属 column, the 状态 key). Keep them Chinese and gloss them for the reader — 一 scenario matrix, 二 failure consequences and safety level, 三 boundary proposition and isomorphism argument, 四 latency budget table, 五 requirement-union draft (requirement / 归属 attribution / strength / source / confidence), 六 full-config overlap check, 七 to-verify list (per entry: what to verify, how to verify it, which number the result changes). If the project prefers English headings, remap the words in `_spec-config.json` under `audit.headers.*` (see `spec-config.example.json`) instead of translating them ad hoc.

Default write path: `product-spec/` under the current working directory; if the user names a location, use theirs.

## Hand-off

Once every gate on the notes has passed, tell the user they can move on to `product-spec-define` to produce the spec table; carry the to-verify list (`待验证清单`) across with it, because it is the seed of the open questions.

## Resources

- `references/question-bank.md` — the complete question bank for S0/S1/S2 plus how to handle the usual non-answers. Read it with a file-reading tool by path when needed.
