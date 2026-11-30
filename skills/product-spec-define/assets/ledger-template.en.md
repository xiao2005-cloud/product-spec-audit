---
created: <YYYY-MM-DD>
tags: [product-planning, decision-ledger, <product-code>]
状态: 草案 | 待评审 | 已定稿            # 状态 = status; keep the key in Chinese (audit FM-02/FM-03 match it literally)
---

# <product-code> 决策台账 (decision ledger)

> This table is the **cross-document, cross-round** memory: the spec document records "what it is now", the ledger records "when, on what basis, and by whom it was decided".
> At the start of every round on the spec, reconcile first: has what you are about to change already been decided here; does this round's conclusion overturn one of these rows.

> **Column headers in this template.** `编号` (id), `依据` (basis) and `状态` (status) are read by `audit` (CH-01) through `audit.headers.ledger`; `来源` (source) is matched literally. The document title keeps `决策台账` for the same reason: CH-01 looks for `决策` / `依据` / `状态` anywhere in the ledger file. Keep the Chinese word, drop the English gloss when you fill in the table. The whole list is editable in `spec-config.example.json` (copy it to `_spec-config.json` in the project): `audit.headers.ledger`, `audit.headers.attribution`, `audit.headers.round`, and the filename `docs.ledger` (default `00_决策台账.md`) — rename it in both places or the column quietly stops being checked.

## 1. Decisions

| 编号 (ID) | Date | Decision | 依据 (Basis) | 状态 (Status) | Impact | 推翻者 (Overturned by) |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | <YYYY-MM-DD> | <one sentence, actionable> | <standard clause / measurement / customer's words / extrapolation> | 生效 / 已修改 / 已废止 | <area / pins / certification / schedule> | <who, which round> |

> Three conditions for writing a row here: (1) it changed a number or the structure of the spec; (2) it ruled out other options; (3) in three months someone will ask "why was it decided this way". Missing any one, do not register it.

## 2. Unadopted warnings

> Items raised by the audit script or by a review that this round decided not to change. **A "not changing it" without a reason equals no audit at all.**

| Rule / 来源 (Source) | What the warning said | Why it is not being changed | Approved by | Re-review condition |
| --- | --- | --- | --- | --- |
| <RP-01 / review comment> | <verbatim> | <cost outweighs benefit / data missing / next version> | <person> | <under what condition to reconsider> |

## 3. Rejected ideas

> Records options that were considered and turned down, so nobody proposes them again in three months. **A rejection also keeps its reason**, otherwise someone will raise it again.

| Option | Why it was rejected | Under what condition to reopen |
| --- | --- | --- |
| <replace a component> | <cost is a wash, performance is not the bottleneck, would need another product family> | <customer demands integration / extra cost ≤0.1 unit> |
