# product-spec-audit

把「一个模糊的产品想法」推进到「一份可以被评审、被砍、被报价的规格定义」，中间不跳步。

English: [README.en.md](./README.en.md).

A [DeepSeek Harness](https://github.com/deepseek-ai) bundle that adds six product-spec skills (`brief` / `explore` / `define` / `audit` / `figure` / `psirt`), the templates they fill, and the scripts that check the result before it goes to review. It ships no host tools: everything happens on Markdown files in your repo, so the output is reviewable, diffable, and committable. No install scripts, no network calls, no third-party dependencies.

## 一眼看清：它在你机器上做什么、不做什么

| 信号 | 本包 |
| --- | --- |
| **运行时** | DSH `>= 0.2.0-rc.5`（`engines.dsh`，版本对不上会在安装时被拦下并说明原因）。在 0.2.2-rc.5 上实测。 |
| **碰哪个扩展点** | 只注册一个技能提供者（`ctx.skills.registerProvider`），指向包内 `skills/` 目录。不注册 host 工具，不注入系统提示，不改任何宿主配置。 |
| **本地跑什么** | 六份 `SKILL.md`（纯 Markdown，模型读）+ 八个 node 脚本。全部源码可读，不压缩、不打包、没有构建步骤。每份技能另有 `SKILL.en.md` 英文版。 |
| **语言** | 中文默认；`--lang en` / `SPEC_LANG=en` / `_spec-config.json` 的 `locale.lang` 切英文，判据不变（见下文「语言」）。 |
| **文件系统** | 读：你指定的规格目录。写：只有三处，且都由你显式触发——`spec-init --mode write/sync` 补 `_spec-config.json`、建空的 `_facts.json` 骨架、补抽件索引；三条都只填空，不覆盖已有值。 |
| **网络** | 无。全包没有 `http` / `https` / `net` / `tls` / `fetch` / `child_process`。 |
| **凭据** | 不需要，也没有可填的地方。 |
| **生命周期脚本** | 无 `preinstall` / `install` / `postinstall` / `prepare`。`scripts` 里只有 `check:docs`（本地自查文档条数）。 |
| **依赖** | 零运行时依赖，只用 `node:fs` / `node:path` / `node:url`（Node ≥ 18）。 |
| **遥测** | 无。所以**我们也看不到谁装了、谁在用**——反馈只能靠邮件。 |
| **许可** | MIT。 |

维护者 `Sean.X`，反馈 **e_way@163.com**。两类信我都收：误报（优先，请带规则号 + 触发它的那段文档 + 本该放过什么）和「这条判据在我们行业不成立」（请说明你们的形态差在哪）。DSH 的技能接口若在后续版本变化导致装不上或技能不出现，也请写信——我会修，但不承诺同日响应。

**一句提醒**：目录列表不是安全审查。本包最能自己证明清白的是 `cordis.patch.yml`（只有一行 `insert`）、`index.js`（不到 200 行，只做目录注册与监听）和 `package.json` 里没有生命周期脚本——三份加起来一分钟能读完。八个检查脚本不需要 DSH 就能单独跑，可以先在废纸篓里试。

## 先说边界（三十秒版）

- **它是**一套「规格文档的机械检查器 + 四个写作技能」：六个技能里四个负责写（前置解码、探索、成型、配图），两个负责查（一致性审查、事件留痕）。能判的是存在性、可解析性、集合一致，判不了「这个方案好不好」。
- **它不是合规认证**：SIL/ASIL/CRA 的结论不因本工具通过而成立；它只保证「你说的话在文档内部自洽」。
- **机器能查的是「有形状的那部分」**：结构（重复行、列数、编号、缺章）、算术（合计 = 分项之和、声明条数 = 条目实数）、口径（同一个量在多处、同值副本）、术语（术语表「不要写」列被正文违反）、溯源（来源只写内部轮次、引文非逐字）、论证（声明了等级却没有机制行）、图文（引用的图不存在）、流程（配置漂移、扫描集不全）、追溯（真源 / 证据 / 用例 / 矩阵五处编号闭环）、留痕（三段时限、占位符、跨件口径）——十类里每一类都有一部分能被脚本接管。
- **但没有一类能被脚本判完**：完整性够不够、口径之争该选哪个、边界是否同构、并集是否重叠、数字是否自相矛盾、等级够不够、定级是否合理，统统靠 `docs/DEFECT-CATALOG.md` 末尾那七道人工闸。**别把「全部通过」读成「没问题」**——它只等于「这一轮能机械判定的部分没有命中」。
- **开箱时大部分规则是关的**：术语反向检查、编号对账、引文核验、追溯 C1–C12、PSIRT 留痕都需要在 `_spec-config.json` 里先填本项目的事实（文档名、词表、编号族）。没填的规则会在输出里明说「跳过」，结论行也会带出「跳过几条」。
- **反馈**：见文末「贡献与反馈」。误报优先——一条误报比十条漏报更伤，因为它会让人把整类检查关掉。

## 它解决什么问题

硬件、芯片、平台类产品规划最常见的失败不是「想得不够多」，而是四类结构性缺失：

1. **边界没定就先定规格** —— 于是规格表变成功能愿望清单，集成度、失效域、延迟预算三者互相打架。
2. **规格没有代价** —— 每条指标都「要」，但没人说它值多少 mm²、多少 BOM、多少良率。
3. **来源与置信度混同** —— 训练记忆里的行业常识、二手拆解、自己推的数和 datasheet 实证写成同一种陈述，评审时无法分辨哪些能签字。
4. **呈现层被跳过** —— 引脚没数过、封装装不下、SKU 裁剪靠感觉，规格很好但卖不出去。

方法论的每一条判据，都对应上面某一类失败。

## 六个技能

| 技能 | 阶段 | 什么时候用 | 产出 |
| --- | --- | --- | --- |
| `product-spec-brief` | 提问时 | 接到一个需要判断的问题，答之前先解码：什么类型、必答哪些、以前定过什么 | 一份五块的前置简报（类型 / 必答清单 / 已定结论 / 还开着的项 / 历史错法） |
| `product-spec-explore` | S0–S2 | 还没有规格表；想法只有一句话；或者既有规格被质疑要回到场景层 | 探索纪要（默认 `10_探索纪要.md`）：场景矩阵、边界命题、需求并集草案、待验证清单 |
| `product-spec-define` | S3–S5 | 探索纪要通过门禁，要落成规格表 | 规格定义（默认 `20_规格定义.md`）：带归属 / 来源 / 置信度 / 面积代价的规格表 + 封装与 SKU + 损益 + 评审预演 + 开放问题，并同步维护决策台账（默认 `00_决策台账.md`） |
| `product-spec-figure` | S4（呈现） | 要出架构图 / 数据通路图 / 边界图 / 时序示意图，或既有图要按新口径重画 | 一张图的脚本（Pillow 骨架 + 语义配色 + 页脚数据源 + 三条硬结论），并登记到正文图件目录 |
| `product-spec-audit` | 门禁 | 规格表写完、送评审前；或每轮修订后 | 自动检查报告 + 人工审查清单 + 整改项 |
| `product-spec-psirt` | 交付后 | 要发 CRA Art. 14 通知、做 PSIRT 演练、审一整套事件记录，或给新项目搭记录库 | 留痕检查报告（缺件 / 时限 / 对外闸门 / 占位符 / 跨件口径）+ 一段必读的人记纪律 |

六个技能共用一套判据。`product-spec-audit` 的自动检查覆盖其中**可机械判定**的部分：章节完整性、归属列缺失、面积合计与分项不符、表内重复行、置信度图例缺失、引脚预算缺失、开放问题既没条目也没指向真源的指针（或指针指不出去）、安全等级没有对应机制、机制停用后论证悬空、来源没有外部锚点、假设未标「（推演，非需求）」、同值数字跨节副本、评审预演缺失、未采纳警告未闭环、与决策台账未对账、契约档地址被复写、台账引文非逐字、需求/证据/测试/危害四处编号闭环（`trace-check` C1–C12）。`product-spec-psirt` 管的是事件记录的自证性（缺件、时限、对外闸门、占位符、跨件口径）。语义类判据（边界同构性、并集是否重叠、数字是否自相矛盾、定级是否合理、修复是否真有效）没有可靠的自动判法，仍需按人工清单过一遍。

## 安装

需要 DSH `>= 0.2.0-rc.5`。包名 `product-spec-audit`。

1. **从插件索引安装**（推荐）：插件 → 实验性插件 → 打开「自定义插件索引」→ 添加索引源 → 在「发现」页找到本插件 → 安装。
2. **从 npm 或 tarball 安装**：`npm i product-spec-audit`，或 `npm pack` 出 tarball 后 `dsh plugin add ./product-spec-audit-1.4.0.tgz`。
3. **从本地目录安装**（改代码时用）：把本目录 link 进 profile 的 `node_modules`，或在 `plugin_manager` 里用 `install_bundle` 指向目录。目录形式是软链安装，`files` 白名单不生效，所有文件都随目录走。

打包时注意：`files` 白名单里的 `skills` / `lib` / `docs` / `scripts` 是整目录收的，**目录里不许放备份**。改规则前留的 `_bak`、`_snapshot`、`_old` 之类目录会被一起打进 tarball（`package.json` 里用 `!**/_bak/**` 兜住了 `_bak`，但兜不住你想不到的名字），发布前先看 `npm pack --dry-run --json` 的实际清单。

**改完文档跑一次 `npm run check:docs`**（= `node scripts/check-docs.mjs`）。缺陷条数的唯一真值是 `docs/DEFECT-CATALOG.md` 里的条目行，README / METHODOLOGY / `define/SKILL.md` / `locale` 里写的数由它核对；编号重复、某类跳号、条目少一列、条目点名的规则在覆盖关系表里没有对应行，它都会指出来。之所以要用脚本核：手写的数一定会漂，除非每次都由实数派生——一旦写成第二真值，漂了也没人说得清差在哪几条。

安装后在技能列表里应能看到 `product-spec-*` 六个技能。**迁移**：先整目录复制到新位置，再卸载旧记录、用新路径重装；旧记录不删会出现两套同名技能。同一个 profile 里不要并存两份拷贝。包内没有状态，唯一的状态是 profile 里那条安装记录指向的路径。

## 使用

**不用记命令，先说一句话。** 技能靠触发词选，不必点名：

| 你说什么 | 谁接 | 它会做什么 |
| --- | --- | --- |
| 「用产品规划方法梳理一下这个想法：<一句话>」 | `explore` | 按 S0–S2 一次问一层：场景矩阵 → 边界命题 → 需求并集草案 → 待验证清单 |
| 「把探索纪要落成规格表」 | `define` | 出带归属 / 来源 / 置信度 / 代价的规格表 + 封装与 SKU + 损益 + 评审预演 + 开放问题，并维护决策台账 |
| 「这个方案值不值得做？<问题>」 | `brief` | 答之前先给五块前置简报：类型 / 必答清单 / 已定结论 / 还开着的项 / 历史错法 |
| 「规格写完，送评审前查一遍」 | `audit` | 跑自动检查 + 人工清单，给出整改项 |
| 「这张图按新口径重画」 | `figure` | 生成一张图的脚本（骨架 + 配色 + 页脚数据源 + 三条硬结论），并登记到图件目录 |
| 「审一下这套漏洞响应记录」 | `psirt` | 缺件 / 时限 / 对外闸门 / 占位符 / 跨件口径 |

命令行用法：

1. 需要探索时直接说「用产品规划方法梳理一下这个想法」，技能按 S0–S2 推进，一次只问一层问题。
2. 生成的文档放在你指定的目录（默认当前工作目录下的 `product-spec/`）。
3. 规格表写完后跑检查：

   ```bash
   node <本包目录>/skills/product-spec-audit/scripts/audit.mjs product-spec/20_规格定义.md
   ```

   加 `--json` 输出结构化结果，便于接 CI。退出码 `0` = 没到线，`1` = 到线，`2` = 参数或配置错误。

   **退出码口径可调**：默认「有 error 才返回 1」，`--fail-on warn` 让 warn 也拦，`--fail-on never` 在观察期一律返回 0（结果照打）。也可以在 `_spec-config.json` 里设 `audit.failOn` 定基线，命令行覆盖配置。五个检查脚本都认这个开关（`audit` / `fact-guard` / `consistency-scan` / `trace-check` / `psirt-check`）。

八个脚本都可以独立跑，不依赖 DSH 运行时（只要 Node ≥ 18）。改一处之前，先用 `impact.mjs` 查它被复制到了哪里；开一个新规格目录之前，先用 `spec-init.mjs` 把关键文件摆平：

| 脚本 | 用法 | 查什么 |
| --- | --- | --- |
| `skills/product-spec-define/scripts/spec-init.mjs` | `<规格目录> [--mode detect\|write\|sync\|check] [--json] [--out <候选清单>]` | 关键文件与目录是否还对着：`_spec-config.json` 的文档名逐键报**保持 / 新增 / 漂移 / 不同 / 待确认**，抽件索引是否漏登记；顺便列出「同一个数出现在多份文档」的事实表候选（**值不写入**） |
| `skills/product-spec-audit/scripts/audit.mjs` | `<规格文档.md> [--json] [--config <配置>]` | 单份文档自身是否自洽（章节、归属、合计、置信度、引脚、开放问题、安全论证、锚点、副本）。一次只核一份；传目录会明确报错并指路 `consistency-scan` |
| `skills/product-spec-audit/scripts/fact-guard.mjs` | `<目录|文件...> [--facts <事实表>] [--suggest] [--json] [--config <配置>]` | 同一事实（容量、基址、动作）在多份文档里是否被写成不同值；契约档里地址有没有被复写（`FX-05`）；台账引文是不是逐字（`FX-06`）；同一个编号是不是在两份文档里各有一份定义行（`FX-07`） |
| `skills/product-spec-define/scripts/consistency-scan.mjs` | `<目录\|文件...> [--json] [--config <配置>]` | 同一件事在多处是否还一致（表结构、章号、合计、编号范围与上限、计数句与编号实数、失效名词引用）。**传目录**会递归展开（跳过 `_bak`/`node_modules`/点开头目录）；跨文件规则要整目录跑，只传一个文件它会明说「本次只扫了 1 个文件」 |
| `skills/product-spec-define/scripts/impact.mjs` | `<关键词…> [--dir <目录>] [--all] [--json] [--config <配置>]` | 这个说法/数值出现在哪些文件、哪一节（**检索工具，不作判决**）：命中行 + 同值数字副本 + 关联实体 |
| `skills/product-spec-brief/scripts/brief.mjs` | `[--spec <规格文档>] [--config <配置>] "问题原文"` | 在答之前列出必答项、已定结论与还开着的项 |
| `skills/product-spec-audit/scripts/trace-check.mjs` | `[<规格目录>] [--dir <目录>] [--verbose] [--json] [--config <配置>]` | 需求真源 / 证据包 / 测试库 / 用例脚本 / 追溯矩阵 五处编号是否闭合（C1–C12：需求集合、状态、统计、测试列、证据列、反向矩阵、缺口数、缺口编号、三段闭环、断点处置、自查数字、落地形态） |
| `skills/product-spec-psirt/scripts/psirt-check.mjs` | `[<规格目录>] [--dir <目录>] [--case <案件编号>] [--json] [--config <配置>]` | 事件记录能不能自证：必备件齐不齐、三段时限、对外闸门（时间/收件范围/审批人）、占位符、72 h 分段、越界词、跨件分数一致、索引层有没有登记 |

**第一次在一个新目录里跑，先做三件事**（否则看到的大半是「还没写」，不是「写错了」）：

1. 跑 `node .../spec-init.mjs <规格目录> --mode write`：补齐 `docs` 里的文档名、抽件索引，并建一份空 `_facts.json` 骨架（只有键名，没有值——值要人确认后手填）。
2. 只有两三级标题的草稿会被自动当成「章节草稿」（`audit.sectionProfile = "auto"`）：只报一行 `SC-00` 说明，不逐条报「缺少 X 章节」。要按完整规格检查就加够章节，或设成 `"full"`。
3. `FM-01`（缺 YAML frontmatter）默认是 warn 而不是 error：frontmatter 是团队约定，不是规格缺陷。想让它在 CI 里拦住，设 `audit.frontmatter = "error"`。

**跨文件规则必须整目录跑。** `CN-01`（手写的「共 N 条」对编号实数）、`GL-01`（术语表禁用词被裸用）、`SUM`/`IDX`（汇总与编号范围要读配套文件）都依赖「扫描集里恰好有那份源文件」：只传一个文件时，源文件不在集里，规则会**跳过**而不是报错——输出照样是绿的，但它没查。所以：

- 想查全：`node .../consistency-scan.mjs product-spec`（直接把目录传进去，自动递归）。
- 只传一个文件时，脚本会打印「提示：本次只扫了 1 个文件…」，并把实际用了哪些集外文件写进「跳过」行（例如「CN-01 的编号实数取自整个规格目录：`95_…md` 不在本次扫描集里」）。
- 一个文件里的章节自洽（归属列、合计、置信度、引脚、开放问题）用 `audit.mjs`，它一次一份，传目录会直接报错指路。

## 语言

默认中文。切英文不动任何判据——同一份规则、同一套行号与规则号，只换说法。三个入口，优先级从高到低：

| 入口 | 作用范围 | 怎么用 |
| --- | --- | --- |
| `--lang en` | 一次调用 | `node …/skills/product-spec-audit/scripts/audit.mjs 20_规格定义.md --lang en` |
| `SPEC_LANG=en` | 一次会话（压过配置） | 在别人配好的目录里临时看一眼英文输出，不改人家的文件 |
| `_spec-config.json` 的 `locale.lang` | 这个目录的长期选择 | `{ "locale": { "lang": "en" } }` |

技能正文由 `index.js` 按同一语言挑：英文时读 `SKILL.en.md`，缺了就回落 `SKILL.md` 并在 stderr 说一句（漏译一个技能不该让整包不可用）。插件卡片上的技能说明另由 `cordis.patch.yml` 的 `config.lang` 决定，与上面三者无关。

**不翻译的东西**：`归属` / `轮次` / `不要写` / `开放问题` / `置信度` 这类**判据字面量**——它们是规则要比对的对象，翻了规则就不认了。英文读者要换成自己的表头，改 `audit.headers.*`、`confidence.headingWords`、`docs.*`（见 `spec-config.example.json`）。被检文档里的原文（行内容、文件名、路径）一律照抄。

英文文档：`README.en.md`、`docs/DEFECT-CATALOG.en.md`、`docs/METHODOLOGY.en.md`、各技能目录下的 `SKILL.en.md`、模板 `spec-template.en.md` / `ledger-template.en.md`。

## 目录结构

```
product-spec-audit/
├── package.json             # bundle 清单，dsh.bundle.patch 指向 cordis.patch.yml
├── cordis.patch.yml         # 只插入本包自己的 provider 行，无任何路径
├── index.js                 # 技能提供者：用 import.meta.url 定位 ./skills，可自由迁移
├── lib/spec-config.mjs      # 项目配置的加载与校验（零依赖）
├── lib/i18n.mjs             # 中文/英文二选一：--lang / SPEC_LANG / locale.lang
├── README.en.md             # 英文 README（与本文逐节对应）
├── spec-config.example.json # 规格目录可配置项的示例（文档名、归属取值、词表）
├── facts.example.json       # 事实表示例：单源事实（尺寸/基址/禁配动作）与编号族的归属（FX-07）
├── locale/{en,zh}.json      # 插件面板的标题与描述
├── icon.svg                 # 原创图标
├── docs/
│   ├── METHODOLOGY.md       # 完整方法论：四条定律、七阶段门禁、十四要素、反模式库
│   ├── METHODOLOGY.en.md    # 英文版
│   └── DEFECT-CATALOG.md    # 缺陷目录：十类 77 条真实缺陷，以及能抓它们（或只能人工）的规则
│                              #   英文版 DEFECT-CATALOG.en.md；每个技能目录下另有 SKILL.en.md
└── skills/
    ├── product-spec-explore/
    │   ├── SKILL.md
    │   └── references/question-bank.md
    ├── product-spec-brief/
    │   ├── SKILL.md
    │   └── scripts/brief.mjs
    ├── product-spec-define/
    │   ├── SKILL.md
    │   ├── assets/{spec-template.md, ledger-template.md}
    │   └── scripts/{consistency-scan.mjs, impact.mjs, spec-init.mjs}   # spec-init：关键文件的生成与漂移检测
    ├── product-spec-figure/
    │   ├── SKILL.md
    │   ├── assets/skeleton.py            # Pillow 画图骨架：字体、断行、圆角块、箭头、页脚
    │   └── references/palette.md         # 语义配色与字号层级
    ├── product-spec-psirt/
    │   ├── SKILL.md                      # 记录库摆法 + 15 条人记纪律 + 查不到的三类
    │   └── scripts/psirt-check.mjs       # 缺件 / 时限 / 对外闸门 / 占位符 / 跨件一致
    └── product-spec-audit/
        ├── SKILL.md
        └── scripts/{audit.mjs, fact-guard.mjs, trace-check.mjs}
```

## 为什么可以自由迁移

所有路径都在运行时由本包自身的位置推导，清单和补丁里不出现任何绝对路径：

- `index.js` 用 `fileURLToPath(new URL('./skills/', import.meta.url))` 定位技能目录，再把这个模块自己的目录当作每个技能的 `resourceBase`，所以 `references/`、`assets/`、`scripts/` 里的相对引用也跟着一起搬。
- `cordis.patch.yml` 只插入一行 `product-spec-audit`，不写 `config`，因此不存在「配置里钉死了旧路径」这种迁移失败。
- 技能目录被监听：增删技能或改 frontmatter 会触发注册表刷新，改正文则在下次加载时生效，不需要改配置或重装。

复制整个目录到任意位置、改名、换盘符、换机器后再安装一次即可，目录内的文件一个都不用改。

## 项目配置 `_spec-config.json`

脚本不认识任何「本项目的」文档名和术语，它们从**规格目录**里的 `_spec-config.json` 读；没有这个文件就用通用默认值。查找顺序：`--config <文件>` → `<目标文档所在目录>/_spec-config.json` → `<目标文档所在目录>/product-spec/_spec-config.json` → 内置默认值。示例见包根 [spec-config.example.json](spec-config.example.json)。

| 配置项 | 作用 | 默认 |
| --- | --- | --- |
| `docs.spec` / `docs.explore` / `docs.review` | 规格、探索、评审文档名 | `20_规格定义.md` / `10_探索纪要.md` / `30_评审与前瞻.md` |
| `docs.ledger` / `docs.changelog` / `docs.glossary` | 决策台账、变更史、术语表 | `00_决策台账.md` / `90_变更史.md` / `05_术语与缩语表.md` |
| `docs.facts` | 事实表（跨文档对账用） | `_facts.json` |
| `attribution.values` | 规格表「归属」列允许的取值 | 空（只查该列是否为空） |
| `retirement.pairs` | 已停用的「实体 × 机制」组合 | 空（跳过悬空论证检查） |
| `retirement.terms` | 已被砍掉的方案名 | 空（跳过失效引用检查） |
| `retirement.verbs` | 判定「停用」的动词 | 不再 / 改作 / 删除 / 废弃 / 取消 / 撤销 / 停用 |
| `safety.levels` / `safety.carriers` | 安全等级声明与实现机制词表 | SIL/ASIL/PL；锁步、1oo1D、1oo2D 等 |
| `anchors.keywords` / `anchors.patterns` / `anchors.internal` | 外部锚点词、锚点形态、内部轮次标记 | 通用经验词表 |
| `citations.markers` / `citations.aliases` | 「这段在引用别处」的提示词 | 源文档 / 原文档 / 讨论稿… |
| `counts.units` / `counts.suppress` / `counts.ids` | 计数句的量词、「已在解释差额」的限定词、编号前缀清单（`CN-01`/`CN-02` 用） | 条/项/个/处…；实际/不含/其中…；空（自动识别） |
| `glossary.forbidColumns` / `glossary.allowHints` / `glossary.minLength` | 术语表「不要写」列名、「在讨论禁用本身」的标记词、参与检查的最短词长（`GL-01` 用） | 不要写/禁用/不写/别写；不要写/避免/统一叫…；3 |
| `facts.implDocs` / `facts.addressSource` | 「实现契约档」的文件名前缀（这些文档里地址只许引用、不许写字面量，`FX-05` 用）与地址构建脚本的名字（只用于报错文案） | 空（不查 FX-05）；空 |
| `extracts.dir` / `extracts.index` / `extracts.minFragment` / `extracts.tolerance` | 原文抽件目录、抽件索引文件名、参与核验的最短片段长度、OCR 抽件的容错上限（`FX-06` 用） | 空（不查 FX-06）；`_extract_index.json`；20；0（只认逐字） |
| `openQuestions.minItems` / `openQuestions.authoritative` | 开放问题条数下限（只在点名的真源文档里生效）与真源文档名（`OP-02d` 用） | 0（不设下限）；空（不指定真源） |
| `confidence.headingWords` / `confidence.requiredMarks` / `confidence.legendWindow` | 图例标题里可能出现的词（大小写不敏感）、图例区必须出现的档位、标题往下看多少行（`CF-01` 用） | 置信度/confidence/图例/legend；✅ 与 📐；8 |
| `confidence.marks` | 档位登记表（标记 → 含义）。项目用第五档就加一行，图例校验与标记计数都按它走（`CF-02`/`CF-03` 用；图例里出现未登记的标记会被点出来） | ✅ 已定 / 🔵 待输入 / 📐 推演 / 🚫 未取得 |
| `audit.profiles` / `audit.specDocs` | 文档类型：哪些文件名前缀「不按规格表要求」（跳过 `skip` 里的规则，报告里明写「按类型跳过」）；哪些文档显式算「规格定义式」（`RP-01` 只对它们要求评审预演） | 空（全规则照跑 / 按内容推断） |
| `audit.sectionProfile` / `audit.draftMaxSections` | `SC-0x` 必备章节是否要求：`auto`＝二级标题不超过 N 个就当草稿（只报一行 `SC-00`）、`full`＝一律按完整规格、`chapter`＝一律当草稿 | `auto`；4 |
| `audit.frontmatter` | 缺 YAML frontmatter 的等级（`FM-01`）：`warn` / `error` / `off` | `warn` |
| `audit.headers.attribution` / `.round` / `.openSection` / `.ledger` | 表头词：归属列、修订表的轮次列、开放问题章节、决策台账必需列。默认词表已含常用英文（`Attribution`、`Round`/`Revision`、`Open questions`/`Open issues`/`Pending questions`，`ledger` 另有 `Decision`/`Basis`/`Status` 组——任一组词全在表里即命中）。**`Owner` 故意不收**：英文文档里它常指待办负责人，收进来会把普通表格当规格表；用 `Owner` 就把这个词加进 `.attribution`（`spec-init` 检测到会替你提议）。四项**逐项覆盖**：只写 `attribution` 不会把其余三项抹掉 | 归属 / Attribution；轮次 / Round / Revision；开放问题/待决/未决/待验证/验证清单 / Open questions/Open issues/Pending questions；[[决策,依据,状态], [Decision,Basis,Status], [Decision,Rationale,Status]] |
| `audit.sectionWords` | `SC-01…SC-08` 的额外章节词：`{ "SC-04": ["actuator drive"] }`。内置词表覆盖常见中英文（场景/needs/scope、存储/memory、汇总/summary…），这里按子串、大小写不敏感地并进该章的标题正则。团队自己的章节名写这里；`spec-init` 认出一个「像某章但内置词认不出」的标题时会提议补哪一组 | 空（只用内置词） |
| `audit.failOn` | 退出码口径：`error`＝有 error 才返回 1、`warn`＝有 warn 就返回 1、`never`＝一律返回 0（观察期用） | `error` |
| `trace.requirements` / `trace.evidence` / `trace.tests` / `trace.hazards` / `trace.matrix` | 四份真源与追溯矩阵的文件名（`trace-check` 用；`matrix` 与 `requirements` 都非空才跑） | 空（整项跳过） |
| `trace.cases` / `trace.toolAllow` / `trace.expectedRequirements` | 产生用例清单的脚本、工具白名单、预期需求条数 | 空；空；0（不校验条数） |
| `trace.landingValues` / `trace.closureValues` / `trace.gapIds` | 落地形态取值、闭环六类取值、缺口编号全集 | 空（跳过对应检查并说明） |
| `trace.section*` / `trace.statsPrefix` / `trace.closure*Header` / `trace.settledMark` | 版面锚点（章节标题前缀、统计句开头、§四 两小节标题、「已补」的写法） | `## 二、`/`## 三、`/…；`**统计`；`### 4.2`/`### 4.3`；`已补` |
| `psirt.dir` / `psirt.index` | 事件记录库目录、把记录库指出去的索引层文件名 | 空（整项跳过） |
| `psirt.requiredPrefixes` / `psirt.baselinePattern` / `psirt.caseName` | 每案必备件前缀、基线文件名形态、案件目录名正则 | 空；`^baseline_v\d+\.md$`；`^PSIRT-\d{4}-\d{3}$` |
| `psirt.acknowledgeHours` / `psirt.notifyHours` / `psirt.reportHours` | 受理 / 首次对外 / 最终报告三段时限（小时） | 24；72；336 |
| `psirt.outboundMarkers` / `psirt.placeholders` / `psirt.bannedWords` / `psirt.notifySections` | 对外标记词、占位符、对外件禁用的内部用语、72 h 通知必备分段 | 已发送；`⟦`/TODO/TBD；空；空 |

规则是：**没配的项明说跳过，不假装检查过**。未知字段会直接报错（避免拼错后静默失效），`null` 用于显式清空某项默认值，`_` 开头的键与 `$schema` 当注释忽略。配置文件允许带 UTF-8 BOM。

`extracts.dir` 指的那个目录里放原文抽件（`.txt` / `.md`，抽一次就不再变），再用 `_extract_index.json` 声明「文档里怎么写这个来源 → 抽件文件名」：

```json
{
  "documents": [
    { "match": "61508-2", "file": "iec61508_2.txt" },
    { "match": "61800-5-2", "file": "", "note": "原册是扫描件、无文本层，抽不出文本" }
  ]
}
```

`file` 留空是**有意的表达**：这个来源我认得，但没有可用抽件。这类行报成「无法核验 N 行」而不是「未声明的来源」——两者要分开：前者要你去补抽件（或做 OCR），后者只要在索引里登记一行。来源按「所在小节标题 + 同表的出处/来源列」认，所以一张表同时引两本标准也不会认错；认不出来的行只计数，不猜。

引文比对分三级，报告里分开计数（`逐字 N｜忽略空白标点 N｜近似 N｜未命中 N`）：

1. **逐字**——抽件里能找到完全一样的串。
2. **忽略空白与标点**——PDF 抽出来的文本会在换行处断词、把连字符留在行尾，这条把空白与标点都去掉再比。
3. **近似**——只在配了 `extracts.tolerance`（>0）时启用，相似度不低于 `1 - tolerance` 就算命中，并按 info 报出相似度。**只该对 OCR 抽件开**：扫描件没有文本层，只能 OCR，而 OCR 会把 `IEC` 认成 `1EC`、把词间空格吃掉。不配容错的话，这些噪声会被报成「引文被改写」——那是最坏的一种误报，报几次就没人再信这条规则了。容错命中仍是 info：差值既可能是 OCR 噪声，也可能真是改写，得看原文定。

对 `ocr: true` 的抽件还多一档：片段整段匹配不上时，按 24 字符窗口算「对上了百分之几」。够一半就报 info「引文在 OCR 抽件里只对上 X%」，不够一半才报「OCR 抽件里找不到」。分这一档是因为 OCR 的**整行漏检**很常见（跨栏断行、被图压住的文字），一行的后半截被吃掉时，前一句其实对得上——这种情况跟「这一句在原文里根本不是这么写的」必须分开报，否则读的人没法判断该去改引文还是该去重新 OCR。

（实践结论：同一份扫描件用 300 / 400 / 500 dpi 各 OCR 一遍，逐页取字符最多的一版、再把其它版本里没出现在主版的行补上，比任何单一 dpi 都完整——单档 dpi 在整页排版复杂的页上会成片漏行。）

### 开放问题：真源写条目，别处写指针

「开放问题」是唯一允许**用指针满足**的章节。判据分三态：

| 状态 | 报法 |
| --- | --- |
| 有条目（列表项或表行） | 照常检查每条有没有绑定「决定哪个数」（`OP-03`） |
| 只有一行指针，且指得出去 | ✅「本节是指针 → `30_评审与前瞻.md` §三（真源在那里，不在本地复述）」 |
| 指针指不出去 | `OP-02b` error（文件不存在）、`OP-02c` warn（那份文档里没有这一节） |
| 既没条目也没指针 | `OP-02` error |

指针的写法是「详见 / 参见 / 另见 / 见 + 文件名（+ 可选的 `§三`、`第 3 章`）」，章节号支持阿拉伯数字与中文数字。**只认能落到标题上的指针**——「见上文」这类指不出去的写法不认，因为它让人以为「这儿有答案，只是不在这页」。

同一节里**既写条目又给指针**会报 `OP-04` info：同一件事维护两份，改一处忘一处，最后说的不是一回事。

条数下限是可选的，而且只在点名的真源文档里生效（`openQuestions.minItems` + `openQuestions.authoritative`，默认 0 = 不设）。**这里刻意不设「至少三条」**：这类阈值说不出误报来源，实际效果是逼人把一条指针拆成三行填充内容——规则一旦产出这种东西，就是规则错了。真源不空着就够了，数量多少由问题本身决定。

### 事实表长什么样：`facts.example.json`

`_facts.json` 有两块内容，形状都在包根 [facts.example.json](facts.example.json) 里（值全是虚构的，复制成 `<规格目录>/_facts.json` 再改）：

- **`entities` / `addressMap` / `capacities`**——单源事实。实体名 → 允许的尺寸与基址、明确不可能的取值与动作，加一句 `source`（报错时会连出处一起打出来）。没登记的事实不查，登记错的会照着错的一直报。
- **`numbering`**——编号族的归属（`FX-07` 用）。分族之后同一个短号会在两份文档里各被定义一遍，`families` 就是把这个「谁有资格定义这个号」写下来：

```json
"numbering": {
  "pointerWords": ["指针", "详见", "参见", "见", "→"],
  "families": [
    { "id": "X", "re": "X-\\d{2}", "owners": ["20_规格定义.md", "70_需求追溯矩阵.md"] },
    { "id": "R", "re": "R\\d{1,4}", "owners": ["90_变更史.md"], "exclude": ["R0"] }
  ]
}
```

`owners` 是「家」（可以多个：真源与汇总矩阵都算）；非家文件里出现定义行就报 error，**只有同时带指针词与家的名字**（如 `` `HG-03` 定义见 95_危害分析与日志.md §八 ``）才算合法的指针行——只带一个「见」字的句子不算，否则「不再见 3 月」这种备注就能把它放过去。`exclude` 用于同形不同义：某个短号在别处指的是别的东西（例如它是器件代号或版本代号，不是本族的编号）时，把这个值登记进去，首格是它的行就不算定义行。`numbering.families` 写错（不是数组、缺 `id`、`owners` 不是非空数组、`re` 不是合法正则）会直接退出码 2 并指出是哪一族的哪个键。

#### `entities` 里每个字段是什么意思

| 字段 | 写什么 | 报哪条规则 |
| --- | --- | --- |
| `aliases` | 同一个实体的其他叫法（文档里用到就要能认出来） | 认实体用；不写就只认实体名 |
| `sizes` | 这个实体**合法**的尺寸（`8KB`、`512B`…）。**只用于报错文案**，本身不做正断言 | `FX-01` 报错时打印「它的容量是 …」 |
| `forbidValues` | 这个实体**绝不可能**是这些尺寸。命中即 error | `FX-01` |
| `bases` | 合法基址（同样只用于文案） | `FX-02` 报错时打印 |
| `forbidBases` | 绝不可能属于它的基址 | `FX-02` |
| `scales` | 模块**量级**（`64KB`/`128KB`/`1MB` 这类规模档，与「容量」区分开） | `FX-04` 报错时打印 |
| `forbidScales` | 绝不可能的量级 | `FX-04` |
| `forbidActions` | 这个实体**不可能执行**的动作（如 `导出密钥`） | `FX-03` |
| `source` | 出处（`20_规格定义.md §二 示例实体行`），随报错一起打印 | 不判，只帮人定位 |

关键区别：`sizes` 是**白名单但不做正断言**（散文里合法写法太多，做正断言必然误报），真正干活的是 `forbidValues` / `forbidBases` / `forbidScales` / `forbidActions` 这四条**反向断言**。顶层还能写一份按「值 → 归属实体」的 `capacities`（`{"8KB": ["示例实体 A"]}`）和 `addressMap`（`{"0x40000000": ["示例实体 A"]}`）：它们是**从值出发**的归属表，用来抓「A 的容量被写到 B 头上」；`forbidValues` 则是**从实体出发**的黑名单，用来抓「B 被写成了它不可能是的值」。两者互补，写哪一边都行。

#### 怎么进去、怎么更新

1. **先让脚本给候选。** `node skills/product-spec-audit/scripts/fact-guard.mjs <规格目录> --suggest` 会把「大写 token 紧邻的尺寸」「紧邻的基址」列出来候选实体，复制进去改。它只给候选，不猜哪个对。
2. **手工写进 `_facts.json`。** 只有会被多份文档引用的值才登记（「一数一处」）——登记了的事实脚本就不再容忍第二种写法，登记不重要的事实只是给自己找活。
3. **`forbidValues` 是跟着报警长的。** 每次 `FX-01` 说「某实体被写成了某尺寸」，当场判断：是文档写错了（改文档），还是这个值本来就不属于它（把值加进这个实体的 `forbidValues`，并把值加进真正属主的 `sizes`/`capacities`）。这样下一次同样的错就是机械可抓的。
4. **值变了就改事实表，别在事实表边上补充说明。** 事实表与规格表冲突时，改哪一边要留一条变更记录；`FX-06` 的台账引文核验管的是另一件事（原文引文），不要混用。

## 关键文件由脚本生成：`spec-init.mjs`

规格目录里有一批**关键文件与目录**：`_spec-config.json` 里那六份文档名、原文抽件目录与索引、PSIRT 记录库、追溯矩阵那五处真源。它们写错时不会报错——脚本找不到就当作「没配」，整类检查静默跳过，输出照样「全部通过」。所以要让它们能自己生成、也能自己发现漂移：

| 模式 | 做什么 | 对已有值 |
| --- | --- | --- |
| `detect`（默认） | 只报告：逐键给出 保持 / 新增 / 漂移 / 不同 / 待确认 | 不改文件 |
| `write` | 补空位：写 `_spec-config.json` 的新键、补 `_extract_index.json` 里没登记的抽件 | **只填空，不覆盖** |
| `sync` | 修漂移：配置值指向的文件已不存在时，改成检测到的那份 | 只动「指向不存在文件」的键 |
| `check` | 给提交钩子用：有漂移、缺必填、索引坏就 exit 1 | 不改文件 |

三条规矩（都是被真实事故逼出来的）：

1. **只填空，不覆盖。** 配置里的值一旦非空就视为「人已定」，生成器不再改它。反过来做的话，用户手调的 `attribution.values`、`retirement.terms` 下次跑生成器就被抹掉了。
2. **两处都是真文件时报「不同」，不改。** 检测说 `40_功能安全核心规格.md`、配置写 `41_信息安全核心规格.md`，两个都真实存在——这时脚本没有资格判定谁是需求真源，只把分歧摆出来（附上同名族清单），由人定。
3. **猜不出就报「待确认」。** `docs.spec` 与 `docs.ledger` 缺了会额外标「必填，得人工填」，不会自己编一个文件名充数。

生成物会带产地标记：

```json
"_generated": {
  "by": "product-spec-audit/lib/spec-init.mjs",
  "schema": 1,
  "note": "值一旦被手改，脚本不再覆盖它（只有 sync 会修指向不存在文件的键）",
  "lastRun": "2026-11-25T06:35:12.004Z"
}
```

事实表只给候选：脚本把「同一地址/同一个带单位的数在多份文档里出现 ≥2 次」的清单打出来（或用 `--out` 存成 markdown），**值一律不写进 `_facts.json`**——哪条算单源事实、该以哪个为准，是人的判断。

接进提交钩子：

```bash
node skills/product-spec-define/scripts/spec-init.mjs product-spec --mode check
```

## 插件层配置

本包自带 provider（provider 名 `product-spec-audit`，rank 300），不插入 `@deepseek-ai/dsh-skill-filesystem`，所以插件层面没有可配置项。技能名、描述、`whenToUse` 写在各自 `SKILL.md` 的 frontmatter 里；`disable-model-invocation` 与 `user-invocable` 按 DSH 约定解析，写错会让该技能被整体跳过并在宿主日志里留一条警告。

## 限制与边界

- **只自动跑可机械判定的规则。** 边界同构性、并集重叠、数字自相矛盾这类判断没有可靠的自动判法，只能人工；缺陷目录里每条都标了「能抓到它的规则」或「只能人工」。
- **词表类规则默认关闭。** 归属取值、失效名词、安全机制这些是项目知识，脚本猜不出来；不配就是跳过，不会用一套别人的词表替你做判断。
- **事实表要自己写。** `fact-guard.mjs` 的精度完全取决于 `_facts.json` 里的单源事实，脚本不会替你去 datasheet 里找。
- **不构成合规认证。** 检查通过只说明这份文档没有踩到已知的机械错误，不代表规格本身正确、完整或安全。
- **中文文档、中文判据。** 规则与模板面向中文评审场景；换英文写规格可以跑，但锚点与停用词表需要自己配。
- 只处理 Markdown 表格与标题结构；规格若在 Excel 或在线文档里，需要先导出 Markdown。

## 已验证与未验证

已验证：包清单可被 DSH 的插件管理器识别并应用；六个技能的 frontmatter 合法（kebab-case name + description）；`index.js` 在原地与「复制到临时目录 + 改名」两种情形下都列出同样的六个技能，`resourceBase` 指向的脚本、参考、模板均存在；八个脚本在真实规格文档与其副本上跑过，含配置缺省、配置错误、BOM、`--config` 指向不存在文件等路径；`spec-init.mjs` 在真实规格目录上 13 个键全「保持」、在 fixture 上走通「缺项 → write 补齐 → 幂等 → 改名后 detect 报漂移 / check exit 1 / sync 修正」与「两份都是真文件时报不同且 write、sync 都不改」；`trace-check.mjs` 与它移植来源的 Python 脚本在两轮人为变异上逐条同序报出同一批不一致（10 条与 11 条）；`psirt-check.mjs` 在真实演练记录上零误报、在三份人为造坏的反例上分别命中缺件/占位符/缺段；配图骨架在同一台机器的 Pillow 上出图成功，行首禁则与两道溢出断言都实测过；全包扫描无绝对路径残留。

首次「真跑一遍」时修掉了 `audit.mjs` 里三条会误报的启发式：分组列（子系统 / 模块）与修订记录（轮次 / 版本）不再触发同行重复检查；`<50ns 变成 >1µs` 这类大小写比较不再被当成 `<占位>`；探索纪要的「待验证清单」按「验证方式 + 影响面」判，不套规格表「决定哪个数」的严格度。三条都有回归样本。

未验证：技能在新会话里的自动触发准确率 —— 这取决于描述与你的表述是否匹配。装好后建议先用一句自然语言试一次，不触发就补该技能的 `whenToUse`。

## 发布（维护者）

发布走 **npm Trusted Publishing（OIDC）**：打 tag → GitHub Actions 发布，不需要任何长期 token，产物带 provenance 签名。

```bash
npm version patch --no-git-tag-version   # 改版本号并写 CHANGELOG
git add -A && git commit -m "chore(release): 1.5.1"
git tag v1.5.1 && git push origin main --follow-tags
```

完整步骤、手工兜底（交互式 2FA）与发布后自检见 [`docs/RELEASING.md`](docs/RELEASING.md)。

## 贡献与反馈

问题、误报、想要的新规则，请开 issue 并附上最小的复现文档（一段能触发该规则的 Markdown 片段即可）。误报比漏报更值得优先处理：一条会误报的规则会让人关掉整套检查。

没有仓库账号、或者只是想说一句「这条检查在我们项目里没法用」，直接发邮件到 **e_way@163.com**（主题建议以 `product-spec-audit` 开头）。误报请一并写清三件事：规则号（如 `GL-01`）、那段文档长什么样、以及这条规则本来应该放过什么——有这三样就能定位，不必附整个项目。

## 变更记录

见 [CHANGELOG.md](CHANGELOG.md)。

## 许可

[MIT](LICENSE)。方法论正文见 [docs/METHODOLOGY.md](docs/METHODOLOGY.md)，缺陷归档见 [docs/DEFECT-CATALOG.md](docs/DEFECT-CATALOG.md)。
