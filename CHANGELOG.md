# 变更记录

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号用 [语义化版本](https://semver.org/lang/zh-CN/)。

## [1.6.0] - 2026-12-04

### 修复

- **`consistency-scan` 的 IMG-01 认路径前缀**：原先一律把 `\d{2}_xxx.png` 当纯文件名，只在本文件同级与规格根两处找。文档一旦按「是什么」分进子目录（`figures/`、`../safety/`、`assets/`），一次搬迁就只剩「引用文件不存在」，把真问题淹没在假问题里。现在把紧邻的目录前缀一起拼上再解析，只写文件名的旧写法照旧认；同时加负向断言 `(?<![A-Za-z0-9_])`，形如 `abc_2024_1234.txt` 的长名不再被截成 `24_1234.txt` 误报。
- **`fact-guard` 的 FX-07 按文件名认家**：`numbering.families.owners` 一旦写成带目录的形式（`sub/70_某矩阵.md`），原判据 `owners.includes(basename(file))` 永不成立，该族所有定义行都被判成「写在了别处」，一次能报出数百条。现在 owners 与 `shortOwners` 都按文件名比对；报错里仍给家的完整路径。
- **`audit` 的开放问题指针认目录前缀**：`OP-02` 允许「本章只放指针」（详见 `x.md §三`），但解析指针的正则只认裸文件名，文件名里一带 `/`（`sub/70_某矩阵.md`、`../10_某纪要.md`）就整行不算指针，于是章节明明指着真源、却被判成「既没条目也没指针」。文档按「是什么」分层之后，凡指向子目录文档的指针全部踩中。现在文件名部分允许 `/` 与 `\`，指针落地仍然照旧校验「文件在不在、那个节号能不能落到标题上」。
- **`audit` 的 `CFG-04` 递归看子目录**：它校验「配置里每个 `match`／`specDocs` 前缀都对得上一个真实文档」，原来只读规格根目录。文档按「是什么」分进子目录（`safety/`、`security/`、`assets/`）以后，凡搬下去的文档都配不上前缀——一次报出二十余条「前缀写错＝这条规则只是没生效」，而真正写错的前缀就淹在里面。现在递归收集所有 `.md` 的文件名再比对；`node_modules` 与 `.git` 跳过。
- **`spec-init` 会提「正本表候选」**：表同时有属性列 + 值列、≥2 实体、值列过半带数字时，报出表名与三列列名；`--mode write` 写进 `truthTables` 且 **`attrs` 留空**（规则必须人定，猜宽松规则等于替错误背书）。`docs.spec` 未定的新项目退回扫目录内所有 `.md`。已在一份全新最小项目上端到端验证：候选 → 写入 → 人补四条规则 → 通过；三处数值变异分别被 `TT-01` 咬住，还原后通过。

### 新增

- **`fact-guard` 加 FX-11：外部 IP 能力声明必须带出处**。`_facts.json` 的 `claims` 段登记 subjects / assertions / cite / skipDocs：同行有 subject 与断言词而无出处 ⚠️，出处路径不存在 ❌。起因是一句「某外部模块必须外挂桥接才能连上互联」被当拓扑写了数轮，而该模块的 TRM 里原生支持这种从口——一句话没有出处，就会一路传下去。空项目四场景（无出处／带出处／路径不存在／路径存在）与真实规格三处变异均验证。
- **`fact-guard` 加 FX-10：对象.属性的正本**（`_facts.json` 的 `objects` 段）。`entities` 管「这个值归谁」，FX-10 管「这个对象的这个属性等于多少」。典型事故：一块存储区的**配置容量** 256 KB（2 的幂，硬件定）与**链接用量** 192 KB（软件挑）各写一处，单独看都对，于是一直没人发现它们矛盾；更糟的是检查把规则照**现状**写成「链接 ≤ 配置」，192 < 256 一路通过，错误被固化成标准。现在：① 正本表里每个属性必须占一行并写出登记值；② `rule` 复算（`pow2`＝2 的幂且在 4 KB–16 MB、`eq:<另一属性>`＝两者必须相等）；③ 正本表之外出现该对象名且带 `forbid` 旧值即报，但**同一行带否定词（不合法／不得／作废…）视为解释为什么错，放行**。值按量纲归一（`256KB` 与 `262144B` 同值），跨文档不做禁值。
- **`product-spec-define` 加 S6.6「同一事实只写一次：正本表」**（中英双份），规格模板 `7.0` 预留正本表位置：一行一属性（实体｜属性｜值｜依据）、正文只写「见正本表」、每属性配复算规则四型（离散／加和／取整／上限）、三语义分离（能力／实现／选择）。判据一句话：**检查规则按现状写宽松 = 把错误固化成标准**。
- **新脚本 `product-spec-define/scripts/truth-table-check.mjs`**（零依赖）：把「正本表复算」从项目脚本提升成通用引擎。读 `_spec-config.json` 的 `truthTables` 声明（`doc` / `section` / 列名 / `attrs`），定位正本表区域逐条复算 `pow2` / `sum` / `ceil` / `eq` 四型规则，并报 `TT-02`「同一实体+属性在另一张表里又列一遍」。**有意不提供 `≤`**：一个数在不同语义下可以合法地不同（配置容量受 2 的幂约束、物理划分是实现粒度、链接用量是软件选择），把规则照现状写成「≤」就等于允许两个值并存。实测变异：改链接用量、改资源块数、改配置容量、别处表格重抄一行——四种都被咬住（前三 exit 1，`TT-02` 需 `--fail-on warn`）。项目自己的脚本改成薄封装：调引擎 + 只留项目专有的常量检查。

## [1.5.1] - 2026-12-01

发布通道换成 Trusted Publishing（OIDC），并把「怎么发一版」写下来。这一版**不改任何判据**。

### 新增

- **GitHub Actions 发布工作流**（`.github/workflows/release.yml`）：推 `v*` tag 即发版，`permissions: id-token: write` + `npm publish --provenance`，不使用任何长期 token；发布前会校验「tag 与 `package.json` 版本一致」并跑一遍 `scripts/check-docs.mjs`。
- **`docs/RELEASING.md`**：一次性配置（npm 侧 Trusted Publisher 指向哪个仓/哪个 workflow 文件）、发版三步、Actions 不可用时的**手工兜底**（交互式 2FA），以及发布后自检（含「本地缓存会骗人，装验证要加 `--prefer-online`」这条实测教训）。
- **README 增「发布（维护者）」小节**，三步命令 + 指向上面的文档。

### 变更

- `package.json` 增 `publishConfig.access: "public"`，避免以后误发成私有包。

### 说明

- 新包名的**第一次**发布会先出现一个公开占位版本 `0.0.0-stage`（npm staged publishing 机制，用来占名），真实版本生效后 `latest` 指向真实版本，占位版不必处理。
- 本版之前（1.5.0）的 tarball 不含上述两个文档与工作流；要拿到它们请装 1.5.1。

## [1.5.0] - 2026-11-25

中英双语。默认仍是中文，切英文不改任何判据——同一份规则、同一套行号与规则号，只是把话换成另一种说。

### 新增

- **技能正文有英文版**：六个技能各加一份 `SKILL.en.md`（与中文版结构逐项对齐：标题数、表格行数、代码块数、规则号集合双向 diff 为空）。`index.js` 按语言挑文件：英文时优先读 `SKILL.en.md`，缺了就在 stderr 提示一次并回落中文——漏译一个技能不该让整包不可用。
- **脚本输出双语**：八个脚本（`audit` / `fact-guard` / `trace-check` / `psirt-check` / `consistency-scan` / `spec-init` / `brief` / `impact`）的每一条面向人的行都走同一句「中文一份、英文一份」，`--lang en` 后整套输出换语言，包括 `--help`、汇总行、结论行、跳过说明与 `--json` 里的说明字段。
- **语言有三个入口**：`--lang zh|en`（一次调用）、`SPEC_LANG=en`（一次会话，压过配置，方便在别人配好的目录里临时看一眼）、`_spec-config.json` 的 `locale.lang`（这个目录的长期选择）。优先级同此顺序。插件卡片上的技能说明另用 `cordis.patch.yml` 里的 `config.lang`，与脚本无关。
- **库层错误消息也跟着语言走**（`lib/spec-config.mjs` 的 `setConfigLang`）：配置写错时的消息是给「正在改 JSON 的人」看的，所以脚本解析出语言后会把它传给配置层。实测 `--lang en` 下 `locale.lang: "fr"` 报 `locale.lang accepts only "zh" or "en" (got "fr")`；而 `--lang` 本身写错时两种语言一起给（那时还不知道你要哪种）。
- **文档英文版**：`README.en.md`、`docs/DEFECT-CATALOG.en.md`（77 条逐类对齐）、`docs/METHODOLOGY.en.md`（含十条纪律，编号一一对应）、`skills/product-spec-define/assets/{spec-template,ledger-template}.en.md`；中文版各加一行指向英文版的互链。
- **章节词可以配了**（新配置项 `audit.sectionWords`）：`SC-01…SC-08` 八条章节判据原先是 `audit.mjs` 里的硬编码正则，认不出你的章节名就只能改代码。现在词表搬到 `lib/spec-config.mjs` 的 `SECTION_GROUPS`（唯一真源，`audit` 从这里取），每组可以再加词：`{ "SC-04": ["actuator drive"] }` 按子串、大小写不敏感地并进该组。内置词表这次也补了常用英文（needs/scenarios/scope、memory/storage、summary/totals…），`PL a` 这种带空格的写法单独列了 `PLa` 一份，免得子串匹配漏掉。
- **`spec-init` 会替你提议表头与章节词**（只读 `docs.spec`）：表头列名或章节名不按默认词写时——英文文档的 `Owner` 列、自造的 `3. Actuator drive` 小节——`--mode write` 把它补进 `audit.headers.*` / `audit.sectionWords.SC-0x`。三条边界写进代码注释：只读 `docs.spec` 一份（全目录扫表头会重演「普通表格被当规格表」）、默认词认得出就不提议（已配好的项目配置字节不变）、只按观测到的原词提议不翻译。配置里已有非空词表时只报「待确认」，不改文件；`--json` 多一个 `vocabulary` 段。
- **配置的表头词表改成逐键覆盖**：以前 `mergeSection` 只合并一层，写一个 `audit.headers.attribution` 会把 `round` / `openSection` / `ledger` 整块抹掉——写得越少反而越容易被自己的配置打回默认值。现在 `audit.headers` 与 `audit.sectionWords` 逐键合并（其余段仍是整块替换，以免动到已配项目）。
- **规格表的英文形态也认得**（`spec-init` 的 `idSpec`）：除「归属列」与「规格定义」外，表头同时有 `Confidence` 与 `Source`/`Cost`/`Area` 之类列也算规格表，省掉英文文档首跑时「找不到规格表」这一跳。实测在真实项目里只多命中三份早就按名字认领的文档，角色归属不变。

### 试用发现并修掉的问题

在空目录、三节中文草稿、三节英文草稿三个场景实跑后修的三处，以及顺带调低的两处噪声：

- **一份文档不再被填成两个角色**（`spec-init`）：`inferRoles` 的认领没有去重，目录里只有一份文档时，它会被同时写成 `docs.spec` 与 `docs.explore`（`idExplore` 把「场景与边界」这种小节名当成了探索纪要）。后果很安静：`impact` 会依据 `docs.explore` 把**规格正文**当「历史文档」降级，按历史口径少报。现在一份文档只占一个角色，`idExplore` 也排除带归属列的文档；被跳过的角色会在摘要里点名（`跳过 1 个角色：docs.explore（20_规格定义.md 已被 docs.spec 占用）——一份文档只占一个角色`）。同时把角色推断改成**两轮**：先按文件名扫一遍所有角色，再按内容兜底——逐角色「名字或内容」地试会让内容命中（分 2）抢在名字命中（分 6）之前占文件，实测一份叫「20_规格定义.md」、正文带「场景」小节的文档会被认成探索纪要。
- **`--mode write` 不再把默认值写进你的配置**（`spec-init`）：以前会写 `confidence.marks` 四条含义、`requiredMarks ["✅","📐"]`、`audit.profiles []`、`audit.specDocs []`——中文含义写进英文用户的配置，且这些值与库里默认值重复，日后改默认值对该项目不生效。现在只在文档**真的用了**标记时，登记**实际用到的**档位；空数组一律不写。
- **跳过就是跳过，不再写成「通过」**（`fact-guard`）：三条事实规则全靠 `_facts.json`，骨架还没填值时三条全跳过，结论行却印「跨文档事实对账：通过」。现在带出「（跳过 3 条：FX-05 / FX-06 / FX-07——这几条这次没查，别当成查过了）」，与 `consistency-scan` 的「跳过 N 条」同一条纪律。
- **英文文档的表头与章节名默认识别**：`SC-0x` 八条章节判据、开放问题章节、修订表轮次列都补了英文词；决策台账必需列改成「任一组词全在表里即命中」（中英各成一组，不必同一张表出现两种语言）。实测同一份英文草稿从「⚠️10（七条缺章全误报）」降到「⚠️2」，且那两条是真缺口（无置信度图例、无引脚预算）。**归属列只收 `归属` 与 `Attribution`，不收 `Owner`**——英文文档里 `Owner` 常是待办负责人，收进来会把普通表格当规格表（实测在真实项目里多认出一张「翻转条件」表，三个负责人被报成归属越界）。用 `Owner` 的项目把它写进 `audit.headers.attribution`。
- **`audit.draftMaxSections` 默认 2 → 4**：三节的草稿是最常见的起点，按 2 判会把它当完整规格，一次冒六七条缺章 warn。另外这条说明只在文档真会被查结构时才出现（profile 跳过 `SC-0x` 的文档不再打「本次不查 SC-01…08」）。

### 故意没翻译的地方

- **判据字面量**：`归属` / `轮次` / `不要写` / `开放问题` / `置信度` / `编号` / `日期` / `状态`、状态档位 `草案…已定稿`、标记 `（推演，非需求）`、以及被检文档里的表头与取值。这些是**判据要比对的东西**，翻译了规则就不认了。英文读者要换掉它们，改 `audit.headers.*`、`confidence.headingWords`、`docs.*` —— 见 `spec-config.example.json`。
- **被检文档的原文**：脚本引用的行内容、文档名、路径，一律照抄。

### 取舍

- **不做机器翻译**：`逐字截取`、`口径之争`、`已补` 这类词机翻出来就变味，而判据差一个字就判错。宁可人工写两份，也不让译文参与判定。
- **英文缺失退回中文而不是报错**：少一句英文说明，读者仍能看懂规则号与行号；脚本崩掉则什么也做不了。
- **`--json` 里的状态码值保持中文**（`保持 / 新增 / 漂移 / 不同 / 待确认`，`spec-init` 的 `rows[].status`）：外面可能已有脚本按码值过滤，译文只进 `note` / `reason`。

## [1.4.0] - 2026-11-25

首个公开版本。本版只做「放出前必须做的事」，没有新增判据。

### 改名

- 包名 `dsh-product-planning` → **`product-spec-audit`**（`package.json`、`cordis.patch.yml` 的 `name`、`index.js` 的 `@module`、`LICENSE`、README、`_generated.by` 同步）。原因不是喜好：`dsh-product-planning` 在 npm 上已被他人占用（`0.1.0`，2026-08-22 发布，且主题相近），而插件索引里的 `name` 就是 npm 包名——沿用旧名会让用户从「发现」页装到别人的包，且不易察觉。

### 修复

- **没有事实表不再算错误**（`fact-guard`）：新项目第一次跑一定没有 `_facts.json`，以前直接 `exit 2` 并打一行 `找不到事实表`，现在改成「跳过 FX-01 / FX-02 / FX-07」+ 结论行写「跨文档事实对账：跳过（没有 _facts.json，建立后才会开始对账）」，`exit 0`。FX-05 / FX-06 不依赖事实表，照常跑。
- **结论行自己带出「跳过几条」**（`consistency-scan`）：以前跳过 `VR-01`、`GL-01` 时仍然打印 `跨节一致性：通过`，只读末行的人（CLI、CI、agent）会以为全查过了。现在写成 `通过（跳过 2 条：VR-01、GL-01——这 2 条这次没查）`，全跑了才写 `通过（所有规则都跑了）`。
- **`spec-init --mode write/sync` 顺手建空事实表**：`_facts.json` 不存在时写一份只有键名的骨架（`entities` / `addressMap` / `capacities` / `numbering` 全空），并明确写「值要人确认后手填，脚本不猜」。这样 `fact-guard` 不再因为缺文件而空转，也不会因为「有文件但没值」被误当成查过了。
- **调用权限的语义与 DSH 对齐**（`index.js`）：`disable-model-invocation` 原来被当成 `modelInvocable` 直接读，写 `true` 反而变成「允许模型调用」——与官方 `parseInvocationPolicy` 相反。现在按官方规则：缺省两条都可调用，`disable-model-invocation: true` 才是关闭，`user-invocable: false` 才是关闭；旧键（`disableModelInvocation` / `modelInvocable` / `userInvocable`）直接报错并指出该用哪个键，不再静默接受两种写法。
- **「按草稿处理」写进结论行**（`audit`）：`SC-00` 以前只在 info 里说「本次不查 SC-01…08」，而结论行照样是「自动检查全部通过」——只读末行的人和 CI 会以为结构检查跑过了。现在结论行尾部带「（本次未查：SC-01…08 必备章节——按「章节草稿」处理…要按完整规格查就加够章节或设 `audit.sectionProfile = "full"`）」。这与上一版给 `consistency-scan` 加「跳过几条」是同一条纪律：跳过必须进摘要行。
- **配图技能不再绑死本机**（`product-spec-figure`）：`assets/skeleton.py` 的字体从写死 `C:\Windows\Fonts\msyh.ttc` 改成降级链（`SPEC_FIGURE_FONT_DIR` → Windows / macOS / Linux 常见字体目录 → 任意字体文件），走降级时在 stderr 提示「中文若显示成方块就设 `SPEC_FIGURE_FONT_NAMES`」；SKILL.md 里「必须用这个解释器」的绝对路径改成「用带 Pillow 的解释器，先自检 `python -c "import PIL"`」。

### 首跑噪声与可移植性（这一版的重点）

- **章节草稿不再被逐条报缺章**（`audit`）：`SC-01…08` 是按「完整规格表」写的判据，拿它要求一份刚起头的两章草稿，第一次跑就是一堆「缺少 X 章节」——人只会学会忽略告警。现在二级标题不超过 `audit.draftMaxSections`（默认 2）个时按草稿处理，只报一行 `SC-00` 说明；`audit.sectionProfile` 可选 `auto`（默认）/ `full` / `chapter`。实测：一份 11 行的草稿从「❌1 ⚠️8（exit 1）」变成「❌0 ⚠️5（exit 0）」，那 6 条缺章警告合成一行说明。
- **`FM-01`（缺 YAML frontmatter）默认降为 warn**：frontmatter 是团队约定，不是规格缺陷。要 CI 拦就设 `audit.frontmatter = "error"`，不想看就 `"off"`。
- **表头词可配置**（`audit.headers`）：归属列、修订表的轮次列、开放问题章节、决策台账必需列原来都写死中文关键词——换英文文档或换行业表头就等于放弃这些判据。现在词在配置里（`attribution` / `round` / `openSection` / `ledger`），判据认词、不认语言。
- **退出码口径可配**（`--fail-on error|warn|never`，配置 `audit.failOn`）：以前 error 级规则直接决定 exit code，CI 里要么拦不住（只写 warn 的规则）要么太拦（观察期的 error）。现在默认 `error`，可整体收紧到 `warn` 或放开到 `never`；`audit` / `fact-guard` / `consistency-scan` / `trace-check` / `psirt-check` 五个脚本口径一致，非默认口径会在结论行上方写明。
- **`audit.profiles` 写错会立刻报错并指出哪一条**：`profiles` 是对象数组（`{ name, match, skip }`），以前配置校验把它当字符串数组、或者干脆不校验——写错前缀等于那条 profile 永不生效，而报告照样「全部通过」。现在逐条校验 `name` / `match` / `skip` 并说明写错的后果（实测报错：`audit.profiles[0] 应该是对象（{ name, match, skip }）`）。
- **目录监听失败不再静默**（`index.js`）：`watch(SKILLS_DIR)` 失败以前被 `catch` 吞掉，表现为「改了技能文件但列表不刷新」，人只会怀疑缓存。现在打一行 `console.warn`，并说明「不影响读取，只是改动后要重启才刷新」（`list`/`get` 每次都重新读盘）。

### 文档

- README 开头加「先说边界（三十秒版）」：它是什么、**不是合规认证**、机器能查「有形状的那部分」但**没有一类能被脚本判完**（原来写成「机器只查五类、其余五类一条都不判」，与缺陷目录的覆盖关系表矛盾——算术、论证、图文都有规则）、开箱时大部分规则是关的、误报优先的反馈姿态。同时把「四个写作技能」修正为「六个技能里四个负责写、两个负责查」。
- README 再加一节「一眼看清：它在你机器上做什么、不做什么」——逐个信号列表（运行时与实测版本 / 碰哪个扩展点 / 本地跑什么 / 文件系统读写范围 / 网络 / 凭据 / 生命周期脚本 / 依赖 / 遥测 / 许可），末尾给出「目录列表不是安全审查，能自证清白的是 `cordis.patch.yml` + `index.js` + `package.json` 里没有生命周期脚本，一分钟能读完」。这一节是照着 npm 上同主题包的「Compatibility & permissions (at a glance)」学的：装之前愿意看代码的人少，愿意看一张表的人多。
- README「使用」段开头加「不用记命令，先说一句话」触发词表（六行：这句自然语言 → 谁接 → 它会做什么）。原来只写了一条自然语言示例，其余靠命令行；而技能本来就是靠触发词选的，先说清楚「你可以直接说话」比教命令更接近真实用法。
- **反馈入口写进包里**：README「贡献与反馈」给出邮箱 `e_way@163.com`（附「误报请带规则号 + 那段文档 + 本该放过什么」三件事），`package.json` 加 `bugs.email`（npm 与条目页都会读；`author` 只留名字，不公开邮箱），`locale/{en,zh}.json` 的描述末尾各加一句，让「还没装的人」在发现页就能看到怎么反馈——插件索引没有评论与评分，反馈通道只能靠包里写清楚。另写明「无遥测，所以我们看不到谁装了」这一后果。
- README「使用」段加**第一周清单**（先跑 `spec-init --mode write` 补文档名与空事实表、草稿会被当草稿、`FM-01` 默认 warn）与 `--fail-on` 说明；配置表补 `audit.*` 五组键与 `confidence.marks`。
- 清掉 `skills/product-spec-define/SKILL.md` 里遗留的两处厂商外设名。

更早版本（1.3.0 及以前）的逐条变更不再保留：判据本身写在 `docs/DEFECT-CATALOG.md`（长什么样 / 为什么发生 / 怎么防 / 防不住什么），工具纪律写在 `docs/METHODOLOGY.md` 的「把检查写成工具：十条纪律」。要看历史请查版本库。
