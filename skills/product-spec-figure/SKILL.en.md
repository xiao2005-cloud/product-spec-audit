---
name: product-spec-figure
description: The figure pipeline for product spec documents: collapse hand-drawn Pillow scripts into "one skeleton + one semantic palette + one list of pits", so that every new figure only writes content and never re-writes the boilerplate. Use it when a spec document needs an architecture / data-path / boundary / timing figure, or when existing figures must be redrawn to a new baseline, or need footers and conclusion bars added.
whenToUse: The user says "draw a figure for this section", "redraw this figure", "these figures do not look alike", "the numbers on the figure do not match the table"; a spec document body needs a figure, or the figure index needs an entry; or a pile of py scripts that each import their own modules and each write their own wrap() need to be collapsed into one.
---

# Product-spec figures

The problem is concrete: in the figure scripts, the `import` + `def` boilerplate is 21.0% of all code lines (574/2735), 13.5%–33.7% per file, and close to 40% once the call sites are counted. `wrap()` exists in 5 separate implementations and the table helper `tbl()` in 3. In other words, every new figure re-writes the same pile of code; and the pits already stepped in (text crossing a line, `)` alone at the start of a line, missing overflow assertions) recur again and again because nobody wrote them down.

This skill freezes that 21% into a skeleton and the pits into checks. **It produces no conclusions — it produces figures off which a human can read the conclusions.**

## When to use it

- A section of the spec document needs a figure: architecture, data path, boundary / failure domain, timing or latency budget, package presentation.
- Existing figures must be redrawn to a new baseline, or need the footer (data source / formula / version) and the "three hard conclusions" bar added.
- Several figure scripts have inconsistent style and need to converge on one palette and one type scale.

**Not applicable**: general data visualisation (trends, distributions, scatter) → use a charting tool, not hand-drawn Pillow; purely decorative illustration → do not draw it, deleting it is clearer.

## The three-step flow

### 1. Fix the proposition (decide what this figure has to prove)

Write one sentence stating the question this figure answers, for example "why the critical loop is not computed in the main controller" or "which domain, once removed, leaves the safety argument hanging". If you cannot write that sentence, do not draw yet — a figure without a proposition always ends up as a table re-laid-out, and the reader gets nothing from it that the table did not already say.

At the same time fix three things:
- **What the reader already knows**: what has this section just said? The figure only has to add "spatial relation / ordering / boundary ownership"; it must not repeat the body text.
- **The three hard conclusions**: write the "three hard conclusions from this figure" block at the bottom of the figure now. If you cannot write three, the proposition is too weak.
- **Where the numbers come from**: which row of which spec table does each number on the figure come from? Quote it (parameterise with placeholders) rather than creating a second copy of the number inside the figure.

### 2. Build the skeleton (copy, do not re-write)

```bash
# directory: <spec dir>/figures/, file name NN_中文名.py (NN is the creation ordinal, not the section number)
cp <this skill>/assets/skeleton.py  figures/NN_中文名.py
```

The file name pattern `NN_中文名.py` (two-digit prefix + the figure's name in the document's language) is a file name, so it is left as the project writes it.

After opening it, change only `main()`: the `header()` title, some `box()` calls, `arrow()` connections, `box(..., "amber", maxw=...)` conclusion bar, `footer()` data source. **Do not add a `wrap()`, do not add font loading, do not add an arrow function.** When you need a dashed rectangle, a table or a legend, add a private helper inside that file (`_dash_rect` and the like) — do not start a new script.

Run it:

```
python figures\NN_中文名.py out.png
```

⚠️ **Use an interpreter that has Pillow**: check first with `python -c "import PIL; print(PIL.__version__)"` — printing 9.x / 10.x / 12.x is fine. Machines usually carry several pythons and one of them has no Pillow; when you see `ModuleNotFoundError: No module named 'PIL'`, do not suspect the code — switch interpreter or `pip install pillow`. (Inside DSH, `$DSH_HOME/dsh-runtimes/*/dependencies/python/python.exe` usually has it; on Windows `C:\msys64\mingw64\bin\python.exe` often does not.)

The skeleton already provides (this list is the contract, do not delete items):
- `f()` / `f_bold()`: cached font objects. **No hard-coded system path**: the order is `SPEC_FIGURE_FONT_DIR` (settable) → the usual Windows/macOS/Linux font directories, looking for `msyh.ttc` / `NotoSansCJK` / `simhei` / `DejaVuSans`; when nothing is found it names the fix ("set `SPEC_FIGURE_FONT_DIR`") instead of dumping an OS stack trace.
- `wrap()`: CJK per-character line breaking + **line-start prohibition** (`)`/`）`, `」`, `，`, `。` and the like may not begin a line — handled by hanging punctuation) + line-end prohibition (`（`, `【` may not end a line).
- `box()`: rounded rectangle + title + body, `maxw` constrains the text width, **two `assert`s** (the block stays inside the canvas, the text does not push past the block bottom).
- `arrow()`: a triangle head drawn by hand with `math.atan2` (Pillow has no arrow API).
- `header()` / `footer()`: the footer automatically carries the data-source line and the "the table is authoritative" statement.
- `SEM` semantic colour table, `TOKEN` regex (auto-highlights numbers / IDs in the body text).

Supersampling is uniformly `S = 2`: every coordinate, line width and font size is multiplied by S, and the end is downscaled with `LANCZOS`.

### 3. Register it (a figure that is not in the index does not exist)

1. Write the `.png` next to the script with the same name: build the path with `pathlib.Path(__file__).with_suffix(".png")`, **never a relative path**.
2. Register the figure's number and file name in the **figure index table** in the spec document body.
3. At the reference site, write one sentence in the fixed wording, and make that sentence say what the figure is and what it is not.

## How to use the skeleton (minimal example)

```python
header(d, "Main controller → coprocessor core → storage domain data path", "Subtitle: the question this figure answers is 'why the critical loop is not computed in the main controller'")
box(d, 48, 132, 440, 104, "Main controller", "Scheduling and comms, 200 MHz, area 1.8 mm²", "blue")
box(d, 640, 132, 440, 104, "Coprocessor core", "Fixed-function acceleration, latency 4.2 µs, no firmware dependency", "green")
box(d, 1232, 132, 440, 104, "Storage domain", "Shared SRAM 256 KB, dual port, write arbitration required", "purple")
arrow(d, 492, 184, 636, 184)
box(d, 48, 252, 1624, 96, "Three hard conclusions from this figure", "① …\n② …\n③ …", "amber", maxw=1560)
footer(d, "spec doc §3.2 (R12)", "latency = queue + compute + write-back", "V-1")
```

Those strings are content, so they are written in the document's own language (the example above is English; a Chinese spec would pass Chinese labels — the skeleton does not care).

Coordinates are logical pixels (1720×420 canvas). When there are more blocks, raise `H`; do not shrink the type.

## Layout and palette

**Semantics are fixed; colours are not chosen by taste.** See [references/palette.md](references/palette.md): the V2 palette (`#1d4ed8` blue / `#047857` green / `#6d28d9` purple / `#b45309` amber / `#b91c1c` red), the three text colours, the type scale (large title 26–34, body 11–13, annotation 9–11, **minimum 8.5**), radii and line widths by level (cell 4–6 / 1×S, block 7–8 / 2×S, domain 12–16 / 3×S), and the canvas width (default 1720 or 1900, ultra-wide exception 2400×1912).

When an old figure still uses V1 (the `#2f5fd0` family), **keep the whole figure in V1** and only add content, never recolour it; redrawn and new figures use V2 throughout. Two blues coexisting in one figure make readers assume they mean different things.

## Six pits stepped in repeatedly

1. **Text crossing a line (no `maxw`)**: the body width equals the block width, so a few extra characters push onto the rounded corner or past the right edge. → Pass `maxw` to every `box()` and let `wrap()` break the lines; do not hand-place `\n` to fake the width.
2. **`)` alone at the start of a line**: CJK line breaking works per character, so a closing bracket or full stop gets flung to the start of the next line and looks like a typesetting accident. → `wrap()` has line-start prohibition: on hitting a prohibited character it **hangs** it (rather than breaking, it lets it slightly overflow the right edge). There is a subtler pit here too: **the full-width `）` and the half-width `)` are nearly indistinguishable to the eye**, so a prohibition set that only lists the half-width form fails silently — hence the skeleton writes the set with escapes such as `\uff09` instead of literals.
3. **Missing overflow assertion**: someone copies the loop that draws blocks but deletes `assert bottom <= H`, so the last block is drawn silently off-canvas and half of it is cropped with nobody noticing (`assert` is the only thing that raises its hand). → Keep both assertions the skeleton ships; do not comment them out to make the script "pass".
4. **Rebuilding the font object every time**: calling `ImageFont.truetype(...)` inside the loop makes a few dozen blocks an order of magnitude slower. → Always go through the `f()` / `f_bold()` cache.
5. **Relative paths**: the output is written as `"xxx.png"`, so running from another directory writes silently somewhere else (3 scripts in the history did exactly this). → `Path(__file__).with_suffix(".png")` or an absolute path.
6. **Figure numbers disagreeing with the spec table**: the figure hard-codes `256 KB`, the table is later changed to `192 KB`, and nobody updates the figure. → Any number you can take from the spec table should not be written a second time in the figure; if a literal is unavoidable it must appear together with the footer's data-source reference (`§x（R#）`), and the figure must go on the change-propagation checklist whenever the table changes.

## Coupling with the document

- **Registration**: the figure's number (`NN` + file name) goes into the figure index table in the spec document body. An unregistered figure will be deleted as an orphan file in the next revision round.
- **Reference wording** (copy it verbatim, do not improvise):

  > **图示**：`NN_名称.png`——画的是本节与 §x 的关系，不是新规格；图上任何数字以本节表格为准。

  That sentence — kept in Chinese because it is quoted verbatim into Chinese spec documents — carries three things: position (the relation between this section and §x), nature (the figure is not a specification and creates no new requirement), and precedence (table > figure). If your spec documents are written in English, translate the sentence once in the project's own style template and keep using that; nothing parses it.
- **Change propagation**: when a number in a table changes, first list the figures that quote it (the number in the figure is a copy), then decide whether to redraw or delete the figure.
- **Footer trio**: `数据源/口径来源：<doc> §x（R#）｜公式：…｜V-#` — every figure must carry it, and the version number travels with the figure, not with the document. This string is emitted literally by `assets/skeleton.py` (`footer()` also appends `图上任何数字以规格表格为准。`); to have English footer text, edit `assets/skeleton.py` — no checker parses it.

## Boundaries

- **Not a substitute for data visualisation**: trends, shares and distributions belong to a charting tool; a hand-drawn Pillow axis chart is both hard to change and hard to read.
- **Not decoration**: a figure without "three hard conclusions" is most likely occupying layout space.
- **Fonts cross platforms by a fallback chain, not by bundling fonts**: `f()` tries `SPEC_FIGURE_FONT_DIR` → the usual font directories of each OS → any `*.tt[cf]` / `*.otf` in turn; when everything fails it raises one sentence, "set SPEC_FIGURE_FONT_DIR", not a stack. CJK rendering quality depends on the font that is found, so look at the example figure first after switching machines.
- **Not a substitute for the body text**: the figure states the conclusion, the table gives the baseline, the body gives the argument. None of the three may stand in for another.

## Resources

- `assets/skeleton.py` — the runnable minimal skeleton (115 lines): font cache, `wrap()` with hanging punctuation and line-start / line-end prohibition, `box()` with `maxw` and two assertions, the `atan2` arrow, `header()` / `footer()`, the `SEM` semantic colour table, the `TOKEN` highlight regex; `main()` at the bottom produces a 1720×420 sample figure directly.
- `references/palette.md` — palette (V2 current / V1 legacy), semantic mapping, type scale, radius and line-width levels, canvas and supersampling conventions, and the discipline for text on figures.
