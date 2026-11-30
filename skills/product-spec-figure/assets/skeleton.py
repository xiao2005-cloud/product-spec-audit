# -*- coding: utf-8 -*-
"""产品规格示意图最小骨架（Pillow 手绘 + S=2 超采样）。

跑法：用任意带 Pillow 的解释器即可（自检 `python -c "import PIL; print(PIL.__version__)"`）。
  python skeleton.py out.png        # 不给参数就写到临时目录
换系统只需要两件事：①Pillow 装上；②`f()` 能找到一个中文字体——默认按
`SPEC_FIGURE_FONT_DIR` → Windows/macOS/Linux 常见字体目录的顺序找，找不到时可显式指定：
  set SPEC_FIGURE_FONT_DIR=D:\fonts             （Windows cmd）
  export SPEC_FIGURE_FONT_DIR=/usr/share/fonts  （bash）
新图：复制成 NN_中文名.py，只改 main()；输出用 Path(__file__).with_suffix(".png")，不要相对路径。
"""
import math, os, re, sys, tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

S = 2                       # 超采样倍数：逻辑坐标/线宽/字号全部 ×S，末尾 LANCZOS 缩回
W, H = 1720, 420            # 逻辑画布；常用 1720 或 1900，超宽例外 2400x1912

# 字体目录与候选字体名：先认微软雅黑（Windows），再退到各系统的 CJK 字体。
FONT_DIRS = [Path(p) for p in (
    os.environ.get("SPEC_FIGURE_FONT_DIR"),
    r"C:\Windows\Fonts",
    "/System/Library/Fonts",
    "/Library/Fonts",
    "/usr/share/fonts/truetype",
    "/usr/share/fonts",
    "/usr/local/share/fonts",
) if p]
FONT_NAMES = [n.strip() for n in (os.environ.get("SPEC_FIGURE_FONT_NAMES") or
              "msyh.ttc,msyhbd.ttc,simhei.ttf,simsun.ttc,NotoSansCJK-Regular.ttc,NotoSansCJK-Bold.ttc,"
              "SourceHanSansSC-Regular.otf,DejaVuSans.ttf").split(",") if n.strip()]
# 语义固定，不按喜好换色：主链路=蓝 生效/通过=绿 并行/扩展=紫 代价/例外=琥珀 禁止/失效=红
SEM = {"blue": ("#1d4ed8", "#eff6ff"), "green": ("#047857", "#ecfdf5"),
       "purple": ("#6d28d9", "#f5f3ff"), "amber": ("#b45309", "#fffbeb"),
       "red": ("#b91c1c", "#fef2f2")}
INK, INK2, INK3 = "#0f172a", "#334155", "#64748b"        # 主 / 次 / 注释
TOKEN = re.compile(r"(R\d+|§\d+(?:\.\d+)?|\d+(?:\.\d+)?\s?(?:mm²|MHz|GHz|kHz|MB|KB|%|ms|µs|us|ns|pin|℃)?)")
# 行首禁则（右括号/句读不得出现在行首）、行尾禁则（左括号不得留在行尾）。
# 用转义写：全角 ） 和半角 ) 肉眼几乎分不开，写成字面量必然漏掉一个（踩过）。
NO_LEAD = "\uff09)\uff0c\u3002\u3001\uff1b\uff1a\uff1f\uff01,.;:?!%\u005d\u3011\u300b\u300d\u300f\u3015"
NO_TAIL = "\uff08(\u3010\u300a\u300c\u300e\u3014\u005b"
_fc = {}
_fp = {}

def _font_file(bold=False):
    """按 FONT_DIRS × FONT_NAMES 找第一个存在的字体文件；粗体优先带 bold 的名字。

    找不到就抛 SystemExit 并说清怎么办——比 ImportError/OSError 的栈更像人话。
    """
    key = "bold" if bold else "regular"
    if key in _fp: return _fp[key]
    names = FONT_NAMES
    if bold:
        biased = [n for n in names if re.search(r"bd|bold|black|heavy|semibold", n, re.I)]
        names = biased + [n for n in names if n not in biased]
    for d in FONT_DIRS:
        for n in names:
            p = d / n
            if p.exists(): _fp[key] = p; return p
    for d in FONT_DIRS:                      # 再退一步：目录里任意字体文件（macOS 的 PingFang 之类不在候选名里）
        try: candidates = sorted(list(d.glob("*.tt[cf]")) + list(d.glob("*.otf")))
        except OSError: candidates = []
        if candidates:
            print(f"提示：候选字体名都没找到，改用 {candidates[0]}；中文若显示成方块，"
                  f"设 SPEC_FIGURE_FONT_NAMES 指定一个中文字体文件", file=sys.stderr)
            _fp[key] = candidates[0]; return candidates[0]
    raise SystemExit(
        "找不到可用字体：设环境变量 SPEC_FIGURE_FONT_DIR 指向含中文字体的目录"
        "（或 SPEC_FIGURE_FONT_NAMES 指定文件名），例如 D:\\fonts 或 /usr/share/fonts"
    )

def f(size, bold=False):
    """字体对象按 (字重,字号) 缓存——每次重建会明显拖慢渲染。"""
    key = ("bold" if bold else "regular", int(size * S))
    if key not in _fc: _fc[key] = ImageFont.truetype(str(_font_file(bold)), key[1])
    return _fc[key]

def f_bold(size):
    return f(size, True)     # 块标题/大标题一律用它

def wrap(text, width, size, bold=False):
    """按逻辑像素宽度断行；CJK 逐字断，标点按行首/行尾禁则+悬挂处理。"""
    font, limit, lines, cur = f(size, bold), width * S, [], ""
    for ch in text:
        if ch == "\n":
            lines.append(cur); cur = ""
        elif font.getlength(cur + ch) <= limit or not cur:
            cur += ch
        elif ch in NO_LEAD and cur:                # 悬挂标点：宁可略微超出，也不让 `）`/`，` 独占行首
            cur += ch
        elif cur[-1] in NO_TAIL and len(cur) > 1:  # `（` 不许留在行尾：带一个字下去（下一行以括号开头，合法）
            lines.append(cur[:-1]); cur = cur[-1] + ch
        else:
            lines.append(cur); cur = ch
    lines.append(cur)
    return lines

def _runs(d, x, y, text, size, bold=False):
    """数字/编号（TOKEN）用主文字色高亮，其余次级色；返回宽度（逻辑像素）。"""
    font, fx = f(size, bold), x
    for part in TOKEN.split(text):
        if part:
            d.text((fx * S, y * S), part, font=font, fill=INK if TOKEN.fullmatch(part) else INK2)
            fx += font.getlength(part) / S
    return fx - x

def box(d, x, y, w, h, title, body="", color="blue", maxw=None,
        pad=12, radius=8, lw=2, ts=15, bs=12):
    """圆角块：标题+正文。maxw 是正文可用宽度；两道断言是它的全部价值（块不出画布、文字不压出块底）。"""
    stroke, fill = SEM[color]
    assert x + w <= W and y + h <= H, f"块溢出画布：{title} 右下=({x+w},{y+h}) 画布=({W},{H})"
    d.rounded_rectangle([x * S, y * S, (x + w) * S, (y + h) * S],
                        radius=radius * S, fill=fill, outline=stroke, width=lw * S)
    cx, cy = x + pad, y + pad
    if title:
        d.text((cx * S, cy * S), title, font=f_bold(ts), fill=stroke); cy += ts + 8
    for line in wrap(body, maxw or (w - 2 * pad), bs):
        _runs(d, cx, cy, line, bs); cy += bs * 1.6
    assert cy <= y + h, f"文字压出块底：{title} 文字底={cy:.0f} 块底={y + h}"
    return y + h

def arrow(d, x1, y1, x2, y2, color="blue", lw=2, head=9):
    """atan2 三角箭头：Pillow 没有箭头 API，必须手画三角形。"""
    stroke, ang, a = SEM[color][0], math.atan2(y2 - y1, x2 - x1), head * 0.55
    bx, by = x2 - head * math.cos(ang), y2 - head * math.sin(ang)     # 线止于箭头根部
    d.line([x1 * S, y1 * S, bx * S, by * S], fill=stroke, width=lw * S)
    d.polygon([(x2 * S, y2 * S), ((bx + a * math.sin(ang)) * S, (by - a * math.cos(ang)) * S),
               ((bx - a * math.sin(ang)) * S, (by + a * math.cos(ang)) * S)], fill=stroke)

def header(d, title, subtitle=""):
    d.text((48 * S, 28 * S), title, font=f_bold(28), fill=INK)
    d.text((48 * S, 72 * S), subtitle, font=f(14), fill=INK3)          # 副标题写「这张图回答什么」
    d.line([48 * S, 100 * S, (W - 48) * S, 100 * S], fill="#e2e8f0", width=1 * S)
    return 112                                                          # 内容起始 y

def footer(d, source, formula="", vid="V-1"):
    """页脚纪律：数据源/口径 + 公式 + 版本号 + 「以表格为准」，一处都不许少。"""
    y = H - 46
    d.line([48 * S, (y - 10) * S, (W - 48) * S, (y - 10) * S], fill="#e2e8f0", width=1 * S)
    d.text((48 * S, y * S), f"数据源/口径来源：{source}｜公式：{formula or '—'}｜{vid}\n"
                            "图上任何数字以规格表格为准。", font=f(10), fill=INK3, spacing=6 * S)

def main():
    img = Image.new("RGB", (W * S, H * S), "white"); d = ImageDraw.Draw(img)
    header(d, "主控 → 协处理核 → 存储域 数据通路（骨架示例）", "抄这几个函数，不要重写第六套 wrap()")
    box(d, 48, 132, 440, 104, "主控", "调度与通信，主频 200 MHz，面积 1.8 mm²", "blue")
    box(d, 640, 132, 440, 104, "协处理核", "固定功能加速，延迟 4.2 µs，无固件依赖", "green")
    box(d, 1232, 132, 440, 104, "存储域", "共享 SRAM 256 KB，双端口，需写仲裁", "purple")
    arrow(d, 492, 184, 636, 184); arrow(d, 1084, 184, 1228, 184)
    box(d, 48, 252, 1624, 96, "读这张图的三条硬结论",
        "① 主控只做调度，实时环不落主控，时钟门控关断不影响 4.2 µs 延迟。\n"
        "② 协处理核无固件依赖，上电即生效，安全论证落在这里。\n"
        "③ 存储域 256 KB 共享，两侧同地址写入会互相踩，仲裁不可省。", "amber", maxw=1560)
    footer(d, "示例规格文档 §3.2（R12）", "延迟 = 队列 + 计算 + 回写", "V-1")
    # 输出路径：`python skeleton.py out.png` 就写 out.png；不给参数时写到临时目录，
    # 免得骨架试跑往规格目录里丢一张没登记的图（图必须登记进图件目录才算交付）。
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.gettempdir()) / "product-spec-figure-skeleton.png"
    img.resize((W, H), Image.LANCZOS).save(out)
    print(f"OK {out} size={W}x{H} S={S}")

if __name__ == "__main__":
    main()
