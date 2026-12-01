# 发布（维护者）

本仓库的发布通道是 **npm Trusted Publishing（OIDC）**：打 tag → GitHub Actions 发布，
**不需要任何长期 token**，产物带 provenance 签名（npm 页面可见「Built and signed on GitHub Actions」）。

## 一次性配置（已做过就跳过）

1. npm 包页 → **Settings** → **Trusted publishing** → 添加 **GitHub Actions**：
   - Organization or user: `xiao2005-cloud`
   - Repository: `product-spec-audit`
   - Workflow filename: `release.yml`
   - Environment: 留空
2. 仓库里已有 `.github/workflows/release.yml`（本仓库自带，不需要新建）。

配好之后，npm 侧不再需要 `NPM_TOKEN`，也**不建议**保存任何免 2FA 的 granular token。

### 坑一：新连接的 Allowed actions 默认只允许「staged publish」

2026-09-03 之后建立的 Trusted Publisher 连接，**默认只勾了 `npm stage publish`**，直接 `npm publish`
需要另外勾上。症状非常像「配置没配对」但其实配对了：

- Actions 里 `POST /-/npm/v1/oidc/token/exchange/package/<pkg>` 返回 **201**（OIDC 认证成功），
- 紧接着 `PUT https://registry.npmjs.org/<pkg>` 返回 **403 `OIDC permission denied for this action`**，
- npm 页面的版本列表里还会出现一个 `0.0.0-stage` 占位版。

修法：npm 包页 → **Settings** → **Trusted publishing** → 编辑该连接 → 在 **Allowed actions** 里
**勾上 `npm publish`**（要发 dist-tag 就顺带勾 `npm dist-tag`）→ 保存后重跑 workflow。
参照：[npm-staged publishing 文档](https://docs.npmjs.com/cli/v11/commands/npm-stage)。

### 坑二：怎么确认「到底匹配没匹配」

仓库里有 `.github/workflows/oidc-claims.yml`（手动触发，不发布任何东西）：它把 GitHub 签发的
OIDC 令牌声明打印出来（`repository` / `workflow_ref` / `environment` / `sub`）。
拿这四个值和 npm 侧连接逐字对照，比猜快得多：

- `repository` → Repository
- `workflow_ref` 里 `.github/workflows/` 之后的文件名 → Workflow filename（**只写文件名**）
- `environment` 为 `(absent)` → Environment 必须留空

## 发一版

```bash
# 1. 改版本号（语义化：修 bug → patch，加能力 → minor，破坏性 → major）
npm version patch --no-git-tag-version   # 或 minor / major
# 2. 写 CHANGELOG.md 顶部一条（「## 1.5.1」小节）
# 3. 提交并打 tag
git add -A && git commit -m "chore(release): 1.5.1"
git tag v1.5.1
git push origin main --follow-tags
# 4. Actions 会跑 release.yml：校 tag 与 package.json 一致 → 文档自检 → npm publish --provenance
```

跑完在 https://www.npmjs.com/package/product-spec-audit 应该看到新版本与 provenance 标记。

两个实测细节：

- **`npm publish` 返回 `202` 是成功，不是失败**：日志里会出现 `Your package is being processed and may take a few minutes to become available`，
  紧接着 `PUT ... 202`。之后 `npm view <pkg>@<ver>` 可能还要等几十秒到几分钟才查得到（实测约 1 分钟）。
  这期间 `npm view` 报 `E404 No match found for version`，**不要**因此重跑发布。
- **推 tag 会触发发布**，所以不要为了「重试」而重复推同一个 tag：同版本二次发布会以 `E403 cannot publish over` 失败，
  白白多一条红叉。要重试已发布失败的版本，用 Actions 页的 **Run workflow**（`workflow_dispatch`，非 tag 触发时按
  `package.json` 版本发布，会跳过 tag 校验）。

## 手工兜底（Actions 不可用时）

```bash
npm login --auth-type=web --registry=https://registry.npmjs.org
npm publish --registry=https://registry.npmjs.org
# 交互式会提示 Enter OTP：此时打开验证器 App 输入当时的 6 位
```

两条注意：

- **新包名的第一次发布**会出现一个公开的占位版本 `0.0.0-stage`（npm 的 staged publishing 机制，用来先占住名字），
  真实版本生效后 `latest` 会指向真实版本，占位版可以不管。
- **不要**把「免 2FA」的 granular token 长期留在 `~/.npmrc` 或 CI 里；用完就撤销，日常走 OIDC。

## 发布后自检

```bash
npm view product-spec-audit version dist.integrity --registry=https://registry.npmjs.org
# 干净目录里真装一次（本地缓存可能骗人，务必加 --prefer-online）
mkdir /tmp/t && cd /tmp/t && npm init -y && \
  npm i product-spec-audit@latest --prefer-online --no-audit --no-fund && \
  ls node_modules/product-spec-audit/skills
```

`skills/` 下应有六个目录：`product-spec-audit`、`-brief`、`-define`、`-explore`、`-figure`、`-psirt`。
