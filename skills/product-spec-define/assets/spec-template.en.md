---
created: <YYYY-MM-DD>
tags: [product-planning, spec-definition, <product-code>]
状态: 草案 | 待评审 | 已定稿            # 状态 = status; keep the key in Chinese (audit FM-02/FM-03 match it literally). Allowed values: 草案 / 讨论稿 / 待评审 / 已定稿 / 作废
规格依据: <exploration-notes-filename>   # 规格依据 = spec basis: which exploration note this spec derives from
---

# <product-code> spec definition (<one-line positioning>)

> **One-sentence boundary proposition**: <what must be on one platform, and why>

> **Column headers in this template.** `来源` (source), `归属` (attribution), `置信度` (confidence), `轮次` (round) and `不要写` (do-not-write) are the default word list the scripts recognise. Keep the Chinese word and drop the English gloss when you fill the table in: `audit.mjs` matches `来源` literally (RS-01) and matches `归属` / `轮次` through `audit.headers.attribution` / `audit.headers.round`, so a renamed column silently stops being checked. The whole list is editable in `spec-config.example.json` (copy it to `_spec-config.json` in the project): `audit.headers.attribution`, `audit.headers.round`, `audit.headers.openSection`, `audit.headers.ledger`, `confidence.headingWords`. English tags in the frontmatter are free-form; `状态` is not, because FM-02/FM-03 read it by name.

## Confidence legend

| Mark | Meaning |
| --- | --- |
| ✅ | Final / datasheet evidence |
| 🔵 | Second-hand teardown / industry benchmark |
| 📐 | Logical extrapolation, pending verification |
| 🚫 | Not obtained |

---

## 0. Scenarios and boundary proposition

| Scenario | Concrete action | Degrees of freedom / load | Failure consequence | Safety level | Annual volume | Price band |
| --- | --- | --- | --- | --- | --- | --- |
| <scenario-A> | <concrete action> | <degrees of freedom / load> | <injury / property / downtime> | <SIL/PL> | <10k units/year> | <price range> |

**Boundary proposition**: <what must be on one platform> | Responsible party outside the boundary: <bought-in MCU / host / safety relay> | Latency budget: <sensing to output, total X µs>

## 1. CPU and compute

| Item | Specification | 来源 (Source) | 归属 (Attribution) | 置信度 (Confidence) |
| --- | --- | --- | --- | --- |
| <core instance 1 (application core)> | <architecture @ frequency; optional units (vector/accelerator) present or absent; I$/D$ size; what runs on it> | <source> | shared | ✅ |
| <core instance 2 (application core)> | <as above, one row per core> | <source> | shared | ✅ |
| <core instance 3 (real-time core)> | <architecture @ frequency; optional units present or absent; local RAM; which loop runs at what frequency> | <source> | shared | ✅ |
| <core instance 4 (real-time core)> | <as above, one row per core> | <source> | shared | ✅ |
| <core instance 5 (safety subsystem)> | <architecture @ frequency; independent clock/power/bus> | <source> | shared | 📐 |
| Lockstep / redundancy | <which cores, 1oo1D or 1oo2, fixed in OTP or not, how many effective cores remain after synthesis> | <source> | <attribution> | 📐 |
| Compute budget basis | <per-core load to utilisation; which accelerator is the precondition for "how many cores"> | <source> | shared | 📐 |

> **One core instance per row; never collapse a set into an "×N" group row**: optional units (vector/matrix acceleration, NPU, lockstep, dual issue, dedicated accelerators) are **per-core synthesis options**, not inherent properties of the architecture. Writing them on a group row turns "does this core actually have it" into a decision that was never made, while the downstream area, compute and safety arguments all rest on it. Likewise, every accelerator named in `compute budget basis` must have an attribution on one of the rows above.

Area cost: <x–y mm² (a–b% share)> | Cut switch: <item that can be switched off>

## 2. Memory

| Item | Specification | 来源 (Source) | 归属 (Attribution) | 置信度 (Confidence) |
| --- | --- | --- | --- | --- |
| Non-volatile | <capacity / type (MRAM/RRAM/Flash)> | <source> | shared | <mark> |
| SRAM | <capacity> | <source> | shared | <mark> |
| External expansion | <interface / bandwidth> | <source> | <attribution> | <mark> |

Area cost: <x–y mm²> | Area attribution note: <which block is the bulk; do not book the total share against the small block>

## 3. Execution chain (actuator / power interface)

| Item | Specification | 来源 (Source) | 归属 (Attribution) | 置信度 (Confidence) |
| --- | --- | --- | --- | --- |
| PWM channels | <count / resolution / max frequency> | <source> | <attribution> | <mark> |
| High-resolution PWM | <step in ps> | <source> | <attribution> | <mark> |
| Comparator / trip | <number of groups / response time> | <source> | <attribution> | <mark> |
| Encoder interface | <type / number of channels> | <source> | <attribution> | <mark> |
| Motion-control acceleration | <channel count / operation type> | <source> | <attribution> | <mark> |

Area cost: <x–y mm²> | Cut switch: <item that can be switched off>

## 4. Analog front end and sensing

| Item | Specification | 来源 (Source) | 归属 (Attribution) | 置信度 (Confidence) |
| --- | --- | --- | --- | --- |
| SAR ADC | <number of units / channels / sample rate / accuracy> | <source> | <attribution> | <mark> |
| ΣΔ ADC | <channel count / accuracy / optional or not> | <source> | <attribution> | <mark> |
| PGA / excitation | <channel count / gain range> | <source> | <attribution> | <mark> |
| Current-sense CSA | <channel count / bandwidth> | <source> | <attribution> | <mark> |
| Isolation / high voltage | <present or absent / isolation withstand voltage> | <source> | <attribution> | <mark> |

Area cost: <x–y mm² (analog is usually the bulk; read the share together with memory)> | Cut switch: <item that can be switched off>

## 5. Communication

| Item | Specification | 来源 (Source) | 归属 (Attribution) | 置信度 (Confidence) |
| --- | --- | --- | --- | --- |
| Industrial Ethernet | <protocol / port count / PHY integrated or not> | <source> | <attribution> | <mark> |
| CAN | <number of channels / bit rate> | <source> | <attribution> | <mark> |
| Other buses | <bus types and channel counts> | <source> | <attribution> | <mark> |

Area cost: <x–y mm²> | **Pin cost**: <an integrated PHY is about 20–30 pins per port and must be counted in the pin budget>

## 6. Safety and security

| Item | Specification | 来源 (Source) | 归属 (Attribution) | 置信度 (Confidence) |
| --- | --- | --- | --- | --- |
| Functional safety level | <SIL / PL, covering which signal chains> | <source> | shared | <mark> |
| Safety mechanisms | <lockstep / ECC / watchdog / BIST> | <source> | shared | <mark> |
| Security | <security subsystem / secure boot / key storage> | <source> | <attribution> | <mark> |

Area cost: <x–y mm²>

## 7. Roll-up

### 7.0 Capacity source-of-truth table (write one fact once)

> When a number is cited in two or more places, write it here only; everywhere else says "see the 7.0 source-of-truth table". Each attribute carries one recomputation rule (discrete / sum / rounding / bound) in the basis column; `scripts/truth-table-check.mjs` recomputes them from the `truthTables` declaration in `_spec-config.json`.

| Entity | Attribute | Value | Basis (recomputation rule) |
| --- | --- | --- | --- |
| <region A> | configured capacity | <128 KB> | power of two, 4 KB–16 MB |
| <region A> | physical partition | <3 groups: a + b + c = total> | parts add up to the total |
| <region A> | resources | <n₁ + n₂ + n₃ blocks> | Σ⌈group ÷ block size⌉ |
| <region B> | link usage | <equal to capacity> | = capacity (a reserved margin needs its size and reason) |

### 7.1 Area budget

| Block | Area (mm²) | Share | Note |
| --- | --- | --- | --- |
| CPU subsystem | <x–y> | <a–b%> | |
| Memory | <x–y> | <a–b%> | |
| Execution chain | <x–y> | <a–b%> | |
| Analog front end | <x–y> | <a–b%> | |
| Communication | <x–y> | <a–b%> | |
| Safety | <x–y> | <a–b%> | |
| Baseline (power / clock / IO ring / test) | <x–y> | <a–b%> | |
| **Total** | **<X–Y> mm²** | 100% | <process node assumption> |

### 7.2 Pin budget

| Function | Pins | Note |
| --- | --- | --- |
| <function> | <n> | <multiplexed / dedicated> |
| **Full-configuration total** | **<N>** | Keep <5–10%> headroom for power / ground / test |

### 7.3 Package and SKU

| Package / SKU | Target scenario | Pins | Kept | Switched off | Red line |
| --- | --- | --- | --- | --- | --- |
| <package-A> | <scenario> | <n> | <feature set> | <feature set> | <item that may not be cut> |

### 7.4 Economics

- Die cost: <range, stating the area and the cost per mm² assumption>
- NRE: <mask + IP + assembly and test + certification>
- Customer BOM impact: <how many parts saved / how much money saved>
- Price band and gross margin: <range / benchmarked against which competitor>
- Years to cover NRE: <annual volume × unit price to years>

## 8. Open questions

| # | Question | Which number it decides | Owner | Deadline 轮次 (Round) |
| --- | --- | --- | --- | --- |
| 1 | <either-or or range> | <area / pins / cost / certification> | <person> | <Round N> |

## 9. Review rehearsal

| # | Most likely objection | How the review will put it | The number I have | Response / proposal |
| --- | --- | --- | --- | --- |
| 1 | <does not fit / cannot be obtained / cannot be proven> | <one verbatim sentence> | <number> | <fix + cost, or concede> |
| 2 | | | | |
| 3 | | | | |

**Three counterfactual questions** (run every key decision through them): what if we did the opposite? What if a competitor did this? What if the requirement changes in three years?

## 10. Revision history

| 轮次 (Round) | Date | What changed | Why |
| --- | --- | --- | --- |
| Round 1 | <date> | <first version> | <basis> |

> Revision history is merged **by topic**, not stacked round by round: one entry may cover several rounds (e.g. "architecture rework R2–R3"), but it must state "what changed + why". Cross-document decisions live in `00_决策台账.md`.
