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
