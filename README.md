# product-spec-audit

把「一个模糊的产品想法」推进到「一份能被评审、被砍、被报价的规格定义」，并把送评审前的机械检查交给脚本。

English: [README.en.md](./README.en.md).

A [DeepSeek Harness](https://github.com/deepseek-ai) bundle: six product-spec skills (`brief` / `explore` / `define` / `audit` / `figure` / `psirt`), their templates, and the scripts that check the result. Markdown files in your repo are the only storage — no host tools, no install scripts, no network, no third-party dependencies.

## 一眼看清

| 信号 | 本包 |
| --- | --- |
| 运行时 | DSH `>= 0.2.0-rc.5`（`engines.dsh`；版本不符会在安装时被拦下并说明原因） |
| 扩展点 | 只注册一个技能提供者（`ctx.skills.registerProvider`），指向包内 `skills/`；不注册 host 工具、不注入系统提示、不改宿主配置 |
| 本地跑什么 | 六份 `SKILL.md`（另有 `SKILL.en.md`）+ 九个 node 脚本；源码可读，无构建、无压缩 |
| 写文件 | 只有三处，都由你显式触发：`spec-init --mode write/sync` 补 `_spec-config.json`、建空 `_facts.json` 骨架、补抽件索引。只填空，不覆盖 |
| 网络 / 凭据 / 遥测 / 生命周期脚本 | 全都没有。`scripts` 里只有 `check:docs`（本地自查文档条数） |
| 依赖与许可 | 只用 `node:fs` / `node:path` / `node:url`（Node ≥ 18）；MIT |

目录列表不是安全审查。能自证清白的是三份文件：`cordis.patch.yml`（只有一行 `insert`）、`index.js`（不到 200 行，只做目录注册与监听）、`package.json` 里没有生命周期脚本。九个脚本不依赖 DSH 就能单独跑。

**它判什么、判不了什么**：能判存在性、可解析性、集合一致——结构、算术、口径、术语、溯源、论证、图文、流程、追溯、留痕十类各有一部分可机械判定；完整性够不够、口径之争选哪个、边界是否同构、并集是否重叠、定级是否合理，判不了，靠 `docs/DEFECT-CATALOG.md` 末尾的七道人工闸。**「全部通过」只等于「这一轮能机械判定的部分没有命中」，不是合规认证。** 开箱时大部分规则是关的（术语反向检查、编号对账、引文核验、追溯、PSIRT 留痕都要先在 `_spec-config.json` 里填本项目的事实），没填的规则会在输出里明说「跳过」。

## 六个技能

| 技能 | 阶段 | 什么时候用 | 产出 |
| --- | --- | --- | --- |
| `product-spec-brief` | 提问时 | 接到一个要判断的问题，答之前先解码 | 五块前置简报：类型 / 必答清单 / 已定结论 / 还开着的项 / 历史错法 |
| `product-spec-explore` | S0–S2 | 还没有规格表，或既有规格被质疑要回到场景层 | 探索纪要：场景矩阵、边界命题、需求并集草案、待验证清单 |
| `product-spec-define` | S3–S5 | 探索纪要过门禁，要落成规格表 | 规格定义：带归属 / 来源 / 置信度 / 面积代价的规格表 + 封装与 SKU + 损益 + 评审预演 + 开放问题，并维护决策台账 |
| `product-spec-figure` | S4 | 要出架构图 / 数据通路图 / 边界图 / 时序示意图 | 一张图的脚本（Pillow 骨架 + 语义配色 + 页脚数据源 + 三条硬结论），并登记到正文图件目录 |
| `product-spec-audit` | 门禁 | 规格表写完、送评审前；每轮修订后 | 自动检查报告 + 人工审查清单 + 整改项 |
| `product-spec-psirt` | 交付后 | 要发 CRA Art. 14 通知、做 PSIRT 演练、审事件记录 | 留痕检查报告（缺件 / 时限 / 对外闸门 / 占位符 / 跨件口径）+ 人记纪律 |

## 安装

需要 DSH `>= 0.2.0-rc.5`，包名 `product-spec-audit`。

1. **插件索引**（推荐）：插件 → 实验性插件 → 自定义插件索引 → 添加索引源 → 「发现」页找到本插件 → 安装。
2. **npm / tarball**：`npm i product-spec-audit`，或 `npm pack` 后 `dsh plugin add ./product-spec-audit-1.5.0.tgz`。
3. **本地目录**（改代码时用）：把目录 link 进 profile 的 `node_modules`，或用 `plugin_manager` 的 `install_bundle` 指向目录。软链安装时 `files` 白名单不生效，整目录都随包走。

打包前先看 `npm pack --dry-run --json` 的实际清单：`skills` / `lib` / `docs` / `scripts` 是整目录收的，目录里留下的 `_bak` / `_snapshot` 之类备份会被打进 tarball。改完文档跑一次 `npm run check:docs`（= `node scripts/check-docs.mjs`）：缺陷条数的唯一真值是 `docs/DEFECT-CATALOG.md` 的条目行，README、METHODOLOGY、`define/SKILL.md`、`locale` 里写的数都由它核对。

安装后技能列表里应出现六个 `product-spec-*`。**迁移**：整目录复制到新位置 → 卸载旧记录 → 用新路径重装；旧记录不删会出现两套同名技能。包内没有状态，唯一状态是 profile 里那条安装记录指向的路径。

## 使用

不用记命令，先说一句话——技能靠触发词选：

| 你说什么 | 谁接 |
| --- | --- |
| 「用产品规划方法梳理一下这个想法：<一句话>」 | `explore` |
| 「把探索纪要落成规格表」 | `define` |
| 「这个方案值不值得做？<问题>」 | `brief` |
| 「规格写完，送评审前查一遍」 | `audit` |
| 「这张图按新口径重画」 | `figure` |
| 「审一下这套漏洞响应记录」 | `psirt` |

生成的文档默认落在当前工作目录的 `product-spec/`。规格表写完后跑检查：

```bash
node <本包目录>/skills/product-spec-audit/scripts/audit.mjs product-spec/20_规格定义.md
```

退出码 `0` = 没到线，`1` = 到线，`2` = 参数或配置错误；`--json` 输出结构化结果。口径可调：`--fail-on error|warn|never`（或 `audit.failOn`），命令行压过配置，五个脚本都认（`audit` / `fact-guard` / `consistency-scan` / `trace-check` / `psirt-check`）。

九个脚本都能独立跑（Node ≥ 18 即可；下表路径省略 `skills/product-spec-` 前缀）：改一处之前先用 `impact.mjs` 查它被复制到了哪里；开新规格目录先用 `spec-init.mjs` 摆平关键文件。

| 脚本 | 用法 | 查什么 |
| --- | --- | --- |
| `define/scripts/spec-init.mjs` | `<规格目录> [--mode detect\|write\|sync\|check] [--json] [--out <清单>]` | `_spec-config.json` 的文档名逐键报 保持 / 新增 / 漂移 / 不同 / 待确认；抽件索引有没有漏登记；列「同一个数出现在多份文档」的事实表候选（**不写值**） |
| `define/scripts/consistency-scan.mjs` | `<目录\|文件...> [--json] [--config]` | 同一件事在多处是否还一致：表结构、章号、合计、编号范围与上限、计数句与编号实数、失效名词引用、引用文件是否存在。传目录会递归（跳过 `_bak`/`node_modules`/点开头目录） |
| `define/scripts/impact.mjs` | `<关键词…> [--dir] [--all] [--json] [--config]` | 这个说法/数值出现在哪些文件哪一节（检索工具，不作判决）：命中行 + 同值副本 + 关联实体 |
| `define/scripts/truth-table-check.mjs` | `[<目录\|文件...>] [--config] [--json] [--verbose]` | 正本表复算（`pow2` / `sum` / `ceil` / `eq` 四型）与 `TT-02`「同一实体+属性在另一张表里又列一遍」 |
| `audit/scripts/audit.mjs` | `<规格文档.md> [--json] [--config]` | 单份文档自洽：章节、归属、合计、置信度、引脚、开放问题、安全论证、锚点、副本。一次一份，传目录会报错并指路 `consistency-scan` |
| `audit/scripts/fact-guard.mjs` | `<目录\|文件...> [--facts <表>] [--suggest] [--json] [--config]` | 同一事实在多份文档里是否被写成不同值（`FX-01`–`FX-04`）；契约档地址是否被复写（`FX-05`）；台账引文是否逐字（`FX-06`）；编号族定义行是否越界（`FX-07`）；正文与正本表冲突（`FX-10`）；外部能力声明是否带出处（`FX-11`） |
| `audit/scripts/trace-check.mjs` | `[<规格目录>] [--dir] [--verbose] [--json] [--config]` | 需求真源 / 证据包 / 测试库 / 用例脚本 / 追溯矩阵五处编号闭环（C1–C12） |
| `psirt/scripts/psirt-check.mjs` | `[<规格目录>] [--dir] [--case <编号>] [--json] [--config]` | 事件记录能否自证：必备件、三段时限、对外闸门、占位符、72 h 分段、越界词、跨件分数、索引登记 |
| `brief/scripts/brief.mjs` | `[--spec <文档>] [--config] "问题原文"` | 答之前列出必答项、已定结论与还开着的项 |

**第一次在新目录里跑，先做三件事**（否则看到的大半是「还没写」而不是「写错了」）：

1. `node .../spec-init.mjs <规格目录> --mode write`：补齐文档名、抽件索引，建一份只有键名的空 `_facts.json` 骨架（值要人确认后手填）。
2. 只有两三级标题的草稿会被当成「章节草稿」（`audit.sectionProfile = "auto"`）：只报一行 `SC-00`，不逐条报缺章。要按完整规格查，加够章节或设 `"full"`。
3. `FM-01`（缺 YAML frontmatter）默认 warn；要在 CI 里拦就设 `audit.frontmatter = "error"`。

**跨文件规则必须整目录跑**：`CN-01`（手写「共 N 条」对编号实数）、`GL-01`（术语禁用词被裸用）、`SUM`/`IDX`（汇总与编号范围要读配套文件）都依赖「扫描集里恰好有那份源文件」。只传一个文件时源文件不在集里，规则**跳过**而不是报错——输出照样是绿的，但它没查。只传一个文件时脚本会打印「本次只扫了 1 个文件」，并把用到哪些集外文件写进「跳过」行。

## 语言

默认中文；切英文不动判据——同一份规则、同一套行号与规则号，只换说法。三个入口，优先级从高到低：

| 入口 | 作用范围 | 怎么写 |
| --- | --- | --- |
| `--lang en` | 一次调用 | `node … audit.mjs 20_规格定义.md --lang en` |
| `SPEC_LANG=en` | 一次会话，压过配置 | 在别人配好的目录里临时看英文输出，不改人家的文件 |
| `_spec-config.json` 的 `locale.lang` | 这个目录的长期选择 | `{ "locale": { "lang": "en" } }` |

技能正文由 `index.js` 按同一语言挑：英文时读 `SKILL.en.md`，缺了回落 `SKILL.md` 并在 stderr 说一句。插件卡片上的技能说明另由 `cordis.patch.yml` 的 `config.lang` 决定。

**不翻译的是判据字面量**：`归属` / `轮次` / `不要写` / `开放问题` / `置信度` / `编号` / `日期` / `状态`、状态档位、`（推演，非需求）` 以及被检文档里的表头与取值——这些是规则要比对的对象，翻了规则就不认。英文读者要换成自己的表头，改 `audit.headers.*`、`confidence.headingWords`、`docs.*`。脚本引用的行内容、文档名、路径一律照抄。

英文文件：`README.en.md`、`docs/DEFECT-CATALOG.en.md`、`docs/METHODOLOGY.en.md`、各技能目录下的 `SKILL.en.md`、模板 `spec-template.en.md` / `ledger-template.en.md`。

## 项目配置 `_spec-config.json`

脚本不认识任何「本项目的」文档名和术语，全从**规格目录**里的 `_spec-config.json` 读。查找顺序：`--config <文件>` → `<目标文档所在目录>/_spec-config.json` → `<目标文档所在目录>/product-spec/_spec-config.json` → 内置默认值。示例：[spec-config.example.json](spec-config.example.json)。

| 配置项 | 作用 | 默认 |
| --- | --- | --- |
| `docs.spec` / `docs.explore` / `docs.review` | 规格、探索、评审文档名 | `20_规格定义.md` / `10_探索纪要.md` / `30_评审与前瞻.md` |
| `docs.ledger` / `docs.changelog` / `docs.glossary` | 决策台账、变更史、术语表 | `00_决策台账.md` / `90_变更史.md` / `05_术语与缩语表.md` |
| `docs.facts` | 事实表（跨文档对账用） | `_facts.json` |
| `attribution.values` | 规格表「归属」列的合法取值 | 空（只查该列是否为空） |
| `retirement.pairs` / `retirement.terms` / `retirement.verbs` | 已停用的「实体 × 机制」、已砍掉的方案名、判定「停用」的动词 | 空（跳过）；空（跳过）；不再 / 改作 / 删除 / 废弃 / 取消 / 撤销 / 停用 |
| `safety.levels` / `safety.carriers` | 安全等级声明与实现机制词表 | SIL/ASIL/PL；锁步、1oo1D、1oo2D 等 |
| `anchors.keywords` / `anchors.patterns` / `anchors.internal` | 外部锚点词、锚点形态、内部轮次标记 | 通用经验词表 |
| `citations.markers` / `citations.aliases` | 「这段在引用别处」的提示词 | 源文档 / 原文档 / 讨论稿… |
| `counts.units` / `counts.suppress` / `counts.ids` | 计数句的量词、「已在解释差额」的限定词、编号前缀（`CN-01`/`CN-02`） | 条/项/个/处…；实际/不含/其中…；空（自动识别） |
| `glossary.forbidColumns` / `glossary.allowHints` / `glossary.minLength` | 「不要写」列名、「在讨论禁用本身」的标记词、最短词长（`GL-01`） | 不要写/禁用/不写/别写；不要写/避免/统一叫…；3 |
| `facts.implDocs` / `facts.addressSource` | 实现契约档的文件名前缀（这些文档里地址只许引用、不许写字面量，`FX-05`）与地址构建脚本名（只进报错文案） | 空（不查 FX-05）；空 |
| `extracts.dir` / `extracts.index` / `extracts.minFragment` / `extracts.tolerance` | 原文抽件目录、索引文件名、最短片段长度、OCR 容错上限（`FX-06`） | 空（不查 FX-06）；`_extract_index.json`；20；0（只认逐字） |
| `openQuestions.minItems` / `openQuestions.authoritative` | 开放问题条数下限（只在点名的真源里生效）与真源文档名（`OP-02d`） | 0（不设下限）；空（不指定真源） |
| `confidence.headingWords` / `confidence.requiredMarks` / `confidence.legendWindow` | 图例标题词（大小写不敏感）、必须出现的档位、标题往下看多少行（`CF-01`） | 置信度/confidence/图例/legend；✅ 与 📐；8 |
| `confidence.marks` | 档位登记表（标记 → 含义）；用第五档就加一行，图例校验与计数都按它走 | ✅ 已定 / 🔵 待输入 / 📐 推演 / 🚫 未取得 |
| `audit.profiles` / `audit.specDocs` | 哪些文件名前缀「不按规格表要求」（跳过 `skip` 里的规则并明写「按类型跳过」）；哪些显式算「规格定义式」（`RP-01` 只对它们要求评审预演） | 空（全规则照跑 / 按内容推断） |
| `audit.sectionProfile` / `audit.draftMaxSections` | 必备章节要不要：`auto`＝二级标题不超过 N 个就当草稿（只报 `SC-00`）、`full`＝一律按完整规格、`chapter`＝一律当草稿 | `auto`；4 |
| `audit.frontmatter` | 缺 YAML frontmatter 的等级（`FM-01`）：`warn` / `error` / `off` | `warn` |
| `audit.headers.attribution` / `.round` / `.openSection` / `.ledger` | 表头词：归属列、修订表轮次列、开放问题章节、决策台账必需列。内置词含常用英文（`Attribution`、`Round`/`Revision`、`Open questions`…；台账另有 `Decision`/`Basis`/`Status` 组，任一组词全在表里即命中）。**`Owner` 故意不收**——它常指待办负责人，收进来会把普通表格当规格表；用 `Owner` 就把它加进 `.attribution`。四项逐项覆盖，只写 `attribution` 不会抹掉其余三项 | 归属；轮次；开放问题/待决/未决/待验证/验证清单；[[决策,依据,状态], [Decision,Basis,Status], [Decision,Rationale,Status]] |
| `audit.sectionWords` | `SC-01…SC-08` 的额外章节词：`{ "SC-04": ["actuator drive"] }`，按子串、大小写不敏感地并进该章标题正则 | 空（只用内置词） |
| `audit.types` / `audit.registerTypes` | 文档自述类型（frontmatter `type:`）→ 该类型跳过的规则号；以及寄存器类规则（`RG-01…RG-05`）对哪些类型生效。只有模块规格这类文档才有「偏移表 + 位域表」结构，别的文档跑寄存器规则只会误报 | `{}`；`["工程说明"]` |
| `audit.docScopes` / `audit.clockTiers` / `audit.trackedIds` / `audit.moduleRowId` / `audit.revision` | 判断「哪些文档是模块规格」的口径（`types` 与 `paths` 取并集，`types: null` 沿用 `registerTypes`，`paths` 是相对路径通配）；本设计的档位频率清单（留空＝本项目没有这个概念，`NUM-01` 不启用）；已在别处跟踪的编号正则（`NUM-01` 跳过这些）；模块清单行首编号模式（`FX-08`）；修订表的族与方向（`tables: [{ glob, order }]` 逐族声明，`glob` 是相对路径通配、`order` 为 `asc` 新行在表尾 / `desc` 新行在表头下方；未写的键沿用默认，空数组时退回旧的 `scope`／`order` 写法） | 空（按 `registerTypes` 判）；空；空；`^[A-Z]{1,3}-\\d+$`；`tables: []`（退回 `moduleSpec`／`asc`） |
| `audit.idSets` | 编号正本表（`IDREF-01`）：每项 `{ name, source: { doc, heading, rowPattern, expandRanges }, refPattern, ignoreRows, historyDocs }`。`rowPattern` 与 `refPattern` 都必须含 `(?<id>…)` 捕获组——规则只从这一组拿编号，因此中断号／引脚号／通道号／错误码走的是同一个机制，规则里没有任何具体编号知识；`expandRanges` 默认 true，把「85–88」这类区间展开逐个登记；`ignoreRows` 逐行豁免（修订行等）；空数组＝本项目没有这个概念，规则不启用 | `[]` |
| `audit.failOn` | 退出码口径：`error` / `warn` / `never`（观察期用） | `error` |
| `allow` | 已知豁免：`[{ file, rule, contains, reason }]`。`contains` 是**行内容子串指纹**（不是行号，行号会因插行错位）；配了却一条也没匹配到的豁免报 `AL-01`（`audit` 与 `consistency-scan` 各判各自能报的规则号） | `[]` |
| `trace.requirements` / `trace.evidence` / `trace.tests` / `trace.hazards` / `trace.matrix` | 四份真源与追溯矩阵的文件名（`matrix` 与 `requirements` 都非空才跑） | 空（整项跳过） |
| `trace.cases` / `trace.toolAllow` / `trace.expectedRequirements` | 产生用例清单的脚本、工具白名单、预期需求条数 | 空；空；0（不校验条数） |
| `trace.landingValues` / `trace.closureValues` / `trace.gapIds` | 落地形态取值、闭环六类取值、缺口编号全集 | 空（跳过并说明） |
| `trace.section*` / `trace.statsPrefix` / `trace.closure*Header` / `trace.settledMark` | 版面锚点（章节标题前缀、统计句开头、小节标题、「已补」写法） | `## 二、`/`## 三、`；`**统计`；`### 4.2`/`### 4.3`；`已补` |
| `psirt.dir` / `psirt.index` | 事件记录库目录、把记录库指出去的索引层文件名 | 空（整项跳过） |
| `psirt.requiredPrefixes` / `psirt.baselinePattern` / `psirt.caseName` | 每案必备件前缀、基线文件名形态、案件目录名正则 | 空；`^baseline_v\d+\.md$`；`^PSIRT-\d{4}-\d{3}$` |
| `psirt.acknowledgeHours` / `psirt.notifyHours` / `psirt.reportHours` | 受理 / 首次对外 / 最终报告三段时限（小时） | 24；72；336 |
| `psirt.outboundMarkers` / `psirt.placeholders` / `psirt.bannedWords` / `psirt.notifySections` | 对外标记词、占位符、对外件禁用词、72 h 通知必备分段 | 已发送；`⟦`/TODO/TBD；空；空 |

没配的项明说跳过，不假装查过。未知字段直接报错（避免拼错后静默失效），`null` 显式清空某项默认值，`_` 开头的键与 `$schema` 当注释忽略；配置文件允许带 UTF-8 BOM。

**开放问题是唯一允许用指针满足的章节**：有条目就逐条查「决定哪个数」（`OP-03`）；只有一行指针指得出去就 ✅；指不出去是 `OP-02b` error（文件不存在）/ `OP-02c` warn（文档里没这一节）；既无条目也无指针是 `OP-02` error；两者都写是 `OP-04` info。指针写法是「详见 / 参见 / 另见 / 见 + 文件名（+ `§三`、`第 3 章`）」，章节号支持阿拉伯数字与中文数字，只认能落到标题上的指针。

## 事实表 `_facts.json`

只在会被多份文档引用的值上登记（「一数一处」）。形状见 [facts.example.json](facts.example.json)（值全虚构，复制到 `<规格目录>/_facts.json` 再改）。

**`entities` / `addressMap` / `capacities`：单源事实。** 关键区别：`sizes` 是白名单但**不做正断言**（散文里合法写法太多，做正断言必然误报），真正干活的是四条反向断言。

| 字段 | 写什么 | 报哪条 |
| --- | --- | --- |
| `aliases` | 同一实体的其他叫法 | 认实体用，不写只认实体名 |
| `sizes` / `bases` / `scales` | 合法尺寸 / 基址 / 模块量级，**只进报错文案** | `FX-01` / `FX-02` / `FX-04` |
| `forbidValues` / `forbidBases` / `forbidScales` / `forbidActions` | 绝不可能属于它的尺寸 / 基址 / 量级 / 动作，命中即 error | `FX-01` / `FX-02` / `FX-04` / `FX-03` |
| `source` | 出处（`20_规格定义.md §二 …`），随报错打印 | 不判，只帮定位 |

顶层还可写 `capacities`（`{"8KB": ["实体A"]}`）与 `addressMap`（`{"0x40000000": ["实体A"]}`）：从值出发抓「A 的容量被写到 B 头上」，与从实体出发的 `forbidValues` 互补，写哪边都行。

**`numbering`：编号族的归属（`FX-07`）。**

```json
"numbering": {
  "pointerWords": ["指针", "详见", "参见", "见", "→"],
  "families": [
    { "id": "X", "re": "X-\\d{2}", "owners": ["20_规格定义.md", "70_需求追溯矩阵.md"] },
    { "id": "R", "re": "R\\d{1,4}", "owners": ["90_变更史.md"], "exclude": ["R0"] }
  ]
}
```

`owners` 是「家」，可以多个（真源与汇总矩阵都算），可带目录（`sub/70_某矩阵.md`）。非家文件里出现定义行即 error，**同时带指针词与家的名字**才算合法指针行。`exclude` 用于同形不同义（该短号在别处是器件代号或版本代号）。字段写错（不是数组、缺 `id`、`owners` 空、`re` 非法）直接退出码 2 并指出哪一族哪个键。

**`objects`：对象.属性的正本（`FX-10`）。** `entities` 管「这个值归谁」，`objects` 管「这个对象的这个属性等于多少」。真实事故：一块存储区的**配置容量** 512 KB（2 的幂，硬件定）与**链接用量** 384 KB（软件挑）各写一处，单独看都对，于是长期没人发现它们矛盾；更糟的是当时把规则照**现状**写成「链接 ≤ 配置」，192 < 256 一路通过，错误被固化成标准。

| 字段 | 写什么 |
| --- | --- |
| `aliases` | 该对象在正文里的叫法（禁值检查靠它认行） |
| `doc` / `section` | 正本表所在文档（必填，不在扫描集里只报 ⚠️）与标题（给了就只在该标题到下一个同级标题之间找） |
| `attrs` | `{ 属性: { label, value, rule } }`：正本表里那一行的行名、正确值、复算规则 |
| `attrs.*.rule` | `pow2`＝2 的幂且在 4 KB–16 MB；`eq:<另一属性>`＝两者必须相等；省略＝只查「正本里写了这个值」 |
| `forbid` | 该对象在正文里**不得再出现**的旧值（`384KB`） |

三条判据按「应该」写，不按「现状」写：① 正本表里每个属性必须占一行并写出登记值；② 相等关系写 `eq:`，想留余量就在表里写清「余多少、为什么」，而不是把规则放宽成 `≤`；③ 正文只引用、不重抄——`forbid` 的值在正本表之外出现即报，但同一行带否定词（不合法／不得／作废…）视为解释为什么错，放行。

值按量纲归一（`512KB` 与 `524288B` 同值），纯数字按整数比，其余按字符串包含；跨文档不做禁值（同一个数在上一代规格里可能是另一个对象的合法值）。

**日常维护四步**：① `fact-guard.mjs <目录> --suggest` 出候选，复制进去改（它只给候选，不猜哪个对）；② 手工写进 `_facts.json`；③ `forbidValues` 跟着报警长——每次 `FX-01` 说「某实体被写成某尺寸」，当场判断是文档错（改文档）还是这个值本来不属于它（加进它的 `forbidValues`，并加进真正属主的 `sizes`/`capacities`）；④ 值变了就改事实表本身，不在事实表边上补充说明；事实表与规格表冲突时改哪边要留一条变更记录。

## `spec-init.mjs`：关键文件由脚本生成

关键文件写错时不会报错——脚本找不到就当作「没配」，整类检查静默跳过，输出照样「全部通过」。所以要能自己生成、也能自己发现漂移：

| 模式 | 做什么 | 对已有值 |
| --- | --- | --- |
| `detect`（默认） | 只报告：逐键给出 保持 / 新增 / 漂移 / 不同 / 待确认 | 不改文件 |
| `write` | 补空位：写 `_spec-config.json` 的新键、补 `_extract_index.json` 里没登记的抽件 | 只填空，不覆盖 |
| `sync` | 修漂移：配置值指向的文件已不存在时改成检测到的那份 | 只动「指向不存在文件」的键 |
| `check` | 给提交钩子用：有漂移、缺必填、索引坏就 exit 1 | 不改文件 |

三条规矩：① **只填空不覆盖**——配置值一旦非空就视为「人已定」，否则手调的 `attribution.values`、`retirement.terms` 下次跑就被抹掉；② **两处都是真文件时报「不同」不改**——这时脚本没有资格判定谁是需求真源，只把分歧和同名族清单摆出来；③ **猜不出就报「待确认」**——`docs.spec` 与 `docs.ledger` 会额外标「必填，得人工填」，不自己编文件名充数。

生成物带产地标记：

```json
"_generated": { "by": "product-spec-audit/lib/spec-init.mjs", "schema": 1, "lastRun": "…" }
```

事实表只给候选：把「同一地址 / 同一个带单位的数在多份文档里出现 ≥2 次」列出来（`--out` 可存 markdown），**值一律不写进 `_facts.json`**——哪条算单源事实、以哪个为准是人的判断。

接进提交钩子：`node skills/product-spec-define/scripts/spec-init.mjs product-spec --mode check`。

## 目录结构

```
product-spec-audit/
├── package.json             # bundle 清单，dsh.bundle.patch → cordis.patch.yml
├── cordis.patch.yml         # 只插入本包自己的 provider 行，无任何路径
├── index.js                 # 技能提供者：import.meta.url 定位 ./skills，可自由迁移
├── lib/spec-config.mjs      # 项目配置的加载与校验（零依赖）
├── lib/i18n.mjs             # 中文/英文二选一
├── spec-config.example.json # 规格目录可配置项的示例
├── facts.example.json       # 事实表示例：单源事实、编号族归属、对象属性正本
├── locale/{en,zh}.json      # 插件面板的标题与描述
├── icon.svg
├── docs/
│   ├── METHODOLOGY.md       # 方法论：四条定律、七阶段门禁、十四要素、反模式库
│   └── DEFECT-CATALOG.md    # 缺陷目录：十类 77 条真实缺陷 + 能抓它们的规则（或「只能人工」）
└── skills/
    ├── product-spec-explore/    SKILL.md + references/question-bank.md
    ├── product-spec-brief/      SKILL.md + scripts/brief.mjs
    ├── product-spec-define/     SKILL.md + assets/{spec,ledger}-template.md
    │                            + scripts/{consistency-scan,impact,spec-init,truth-table-check}.mjs
    ├── product-spec-figure/     SKILL.md + assets/skeleton.py + references/palette.md
    ├── product-spec-psirt/      SKILL.md + scripts/psirt-check.mjs
    └── product-spec-audit/      SKILL.md + scripts/{audit,fact-guard,trace-check}.mjs
```

所有路径在运行时由本包自身位置推导：`index.js` 用 `fileURLToPath(new URL('./skills/', import.meta.url))` 定位技能目录，并把模块目录当作每个技能的 `resourceBase`；`cordis.patch.yml` 只插一行、不写 `config`。所以整目录复制到任意位置、改名、换盘符后重装一次即可，目录内文件一个都不用改。

## 限制

- **只自动跑可机械判定的规则**；边界同构性、并集重叠、数字自相矛盾没有可靠判法，只能人工。
- **词表类规则默认关闭**：归属取值、失效名词、安全机制是项目知识，不配就跳过，不替你做判断。
- **事实表要自己写**：精度完全取决于 `_facts.json`，脚本不会替你去 datasheet 里找。
- **不构成合规认证**：通过只说明没踩到已知的机械错误。
- 只处理 Markdown 表格与标题结构；规格若在 Excel 或在线文档里，先导出 Markdown。

## 已验证与未验证

已验证：包清单可被 DSH 插件管理器识别并应用；六个技能 frontmatter 合法；`index.js` 在原地与「复制到临时目录 + 改名」两种情形下列出同样六个技能，`resourceBase` 指向的脚本、参考、模板都存在；九个脚本在真实规格文档与其副本上跑过，含配置缺省、配置错误、BOM、`--config` 指向不存在文件等路径；`spec-init` 在真实目录上逐键「保持」、在 fixture 上走通「缺项 → write 补齐 → 幂等 → 改名后 detect 报漂移 / check exit 1 / sync 修正」与「两份都真时不改」；`trace-check` 与它移植来源的 Python 脚本在两轮人为变异上逐条同序报出同一批不一致；`psirt-check` 在真实演练记录上零误报、在三份造坏的反例上分别命中缺件/占位符/缺段；配图骨架在 Pillow 上出图成功，行首禁则与两道溢出断言实测过；全包扫描无绝对路径残留。

未验证：技能在新会话里的自动触发准确率——取决于描述与你的表述是否匹配。先用一句自然语言试一次，不触发就补该技能的 `whenToUse`。

## 反馈

误报优先——一条误报比十条漏报更伤，它会让人把整类检查关掉。开 issue 请附最小复现片段，并写清三件事：规则号（如 `GL-01`）、那段文档长什么样、这条规则本该放过什么。没有仓库账号就发邮件到 **e_way@163.com**（主题以 `product-spec-audit` 开头）。本包无遥测，所以看不到谁装了、谁在用。

## 变更记录

见 [CHANGELOG.md](CHANGELOG.md)。

## 许可

[MIT](LICENSE)。方法论见 [docs/METHODOLOGY.md](docs/METHODOLOGY.md)，缺陷归档见 [docs/DEFECT-CATALOG.md](docs/DEFECT-CATALOG.md)。

## 发布（维护者）

发布走 **npm Trusted Publishing（OIDC）**：打 tag → GitHub Actions 发布，不需要任何长期 token，产物带 provenance 签名。

```bash
npm version minor --no-git-tag-version   # 改版本号并写 CHANGELOG
git add -A && git commit -m "chore(release): 1.7.0"
git tag v1.7.0 && git push origin main --follow-tags
```

完整步骤、手工兜底（交互式 2FA）与发布后自检见 [`docs/RELEASING.md`](docs/RELEASING.md)。
