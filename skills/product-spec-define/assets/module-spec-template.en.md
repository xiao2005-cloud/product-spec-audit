---
title: <block ID> Module Name
type: 工程说明
created: 2026-01-01
updated: 2026-01-01
tags: [module spec]
状态: 草案
---

# <block ID> Module Name

One synthesizable block per file. Name it `<block-id>_<english-name>.md`, and join both modes with an
underscore for dual-mode blocks (e.g. `X-45_UART_LIN.md`). The `type: 工程说明` frontmatter is what makes this
document audited as a *module spec* rather than as a spec table (`audit.types`); keep the `状态` key in
Chinese with one of 草案 / 讨论稿 / 待评审 / 已定稿 / 作废.

| Item | Value |
| --- | --- |
| Block | `<block ID>` (row N of the module list in the spec definition) |
| Subsystem | SUB-n |
| Bus interface | APB (via the bus bridge) / AHB slave |
| Base address | `0x________` (row N of the address-map sheet) / 📐 unassigned |
| Source of truth | size and deltas live in appendix B; this file only expands them |
| Status | draft |

## 1. Functional boundary

Say what the block does in three sentences, then a table of what it explicitly does **not** do.
Every "not doing X" needs a reason: an unexplained boundary invites the next person to add it back.

| Not doing | Why |
| --- | --- |
| (e.g. no pin driving; PWM belongs to the timer block) | the output stage sits on the actuator side; doing it here would create a second source of truth |

## 2. Register set

**Offset table first, bit-field detail second** — two tables over the same register names. Eight hard rules
(the first three are machine-checked by `RG-01`…`RG-03`, the fourth and fifth by `RG-04` / `RG-05`,
the seventh by `RG-07`, the eighth by `RG-08`, the sixth is on you):

1. **One offset = one 32-bit word.** Anything ≥33 bits must be split into two offsets, and you must state
   **which write starts the operation** and what the hardware does on a half write.
2. **Offsets are 4-byte aligned and unique.** A contiguous window uses range notation (`0x040–0x07F` + `FILTER0–15`).
3. **Bit positions are `[hi:lo]`** with `hi ≤ 31`; a single bit is `[n]`.
4. **Every register named in the bit-field table must be defined in the offset table.**
5. **Every field name cited in prose must have a bit number in the bit-field table.** Citing `IBI_OVR` in a
   judgement, an error table or a state machine while the bit-field table has no such field means it is
   undefined. Names inside the reference-comparison section (10) are exempt.
6. **Write the read-back semantics**: clear-on-write-1 or clear-on-write-0, what happens when software writes
   a read-only bit, and the reset value.
7. **One bit-field table explains all 32 bits.** Unlisted bits are reserved and the document must say so
   ("read 0, write ignored"); holes between two fields must be named (`CTL[3]`, `ADDR[15:10]`) — otherwise a
   reader cannot tell a reserved bit from a field whose row went missing.
8. **The reset value agrees with the per-bit descriptions.** A table saying `0x0000_0000` while a field says
   "default 1" means software follows the table and verification follows the prose — they diverge at reset.
   Any bit set in the reset value must have a bit-field definition.

| Offset | Name | Access | Reset | Purpose |
| --- | --- | --- | --- | --- |
| 0x000 | `CTL` | RW | `0x0000_0000` | control |
| 0x004 | `STAT` | R / W1C | `0x0000_0000` | status |

| Register | Bit | Field | Meaning |
| --- | --- | --- | --- |
| `CTL` | `[0]` | `EN` | enable |
| `CTL` | `[4:1]` | `MODE` | operating mode (see 3); fields pack upward from `EN` with no holes |
| `STAT` | `[0]` | `BUSY` | busy (read-only) |

**Reserved bits**: every bit not listed in the bit-field table is reserved — read 0, write ignored; the same holds above the top field. Holes between two fields must be named (e.g. `CTL[6:5]`), otherwise a reader cannot tell reserved from missing.

## 3. States and behaviour

Draw the states in text (`IDLE → SETUP → ACCESS → IDLE`); for each transition give the trigger and the exit.
Where two states can both write a register, say here which one wins.

## 4. Error reporting

Two levels: the **module interrupt bit** (for software to locate the fault) and the **ESM bit**
(non-maskable, for safety mechanisms). List trigger, maskability and who may clear it. If the block raises
no ESM bit, say so explicitly.

| Event | Module interrupt | ESM bit | Maskable | Clears by |
| --- | --- | --- | --- | --- |
| check failed | `STAT.ERR` | allocation TBD | no | software, write 1 |

## 5. Parameters and timing

**Always as formulas, never a hard-coded frequency**: `t_tick = PSC / f_apb`, `baud = f_bus / (16 × DIV)`.
Give ranges, defaults, and what happens when the clock stops.

## 6. Pins and clocks

How many pins (which pin-mux window, and whether they can be unexposed), clock domain (can `f_apb` be
asynchronous to `f_bus`), reset group, and whether it keeps working in each low-power state.

## 7. Acceptance criteria

Testable items, one per line — never "shall meet the spec". Keep the count consistent with the index table.

1. After reset `CTL.EN = 0` and every read-only status reads 0.
2. …

## 8. Implementation and DFT

Scan-chain hookup, whether any test-only register is added (default: none), MBIST coverage, how gated
clocks are tested.

## 9. Still waiting on system level

| Open item | Blocked by | What changes once decided |
| --- | --- | --- |
| base address and instance offsets | address map not yet narrowed for this generation | the "Base address" row above + the address map |

Never leave this section empty: an empty one claims "no unknowns", and a module spec is written precisely
while the system level is still open.

## 10. Reference implementation comparison

If a comparable design exists, compare item by item (what it does / what this block does: adopted, adapted,
rejected / why). **If there is no comparable reference, write "no comparison available"** — do not delete the
section: deleting it makes the next reader think nobody looked.

| Reference behaviour | This block | Why |
| --- | --- | --- |
| (what the reference does) | rejected | (why — a rejection needs a reason too) |

## 11. Revision history

| Version | Date | Round | Change |
| --- | --- | --- | --- |
| 0.1 | 2026-01-01 | — | first version, split out of the module chapter of the chip-level design spec |
