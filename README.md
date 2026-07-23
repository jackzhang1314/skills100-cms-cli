# @skills100/cms

skills100 网站的**内容管理 CLI**。用命令行更新线上内容（skill / 频道 / 博客 / 媒体），无需打开 Payload 后台、无需登录。配套一个 skill 文档，可一键装进 Claude Code / Codex / Cursor 等 AI 工具。

底层：Payload REST API + API Key。零项目依赖，纯 Node（≥18）。

## 安装

```bash
# 方式一：全局安装（发到 npm / 私有 registry 后）
npm install -g @skills100/cms

# 方式二：直接从本目录安装
npm install -g .

# 方式三：不装，直接跑（在本目录）
node bin/skills100.mjs --help
```

## 配置（必需）

拿到 API Key（找项目负责人，或在 `/admin` 用户页 Enable API Key 生成），在 `~/.zshrc` 里加：

```bash
export SKILLS100_API_URL="https://skills100-production.up.railway.app"
export SKILLS100_API_KEY="你的-api-key"
```

改完 `source ~/.zshrc`（或重开终端）。也支持在项目目录放 `.env`（同名两个变量）。

> ⚠️ API Key = 网站后台完整写权限，别提交进仓库、别发公开群。泄露就去 `/admin` 重新生成。

## 一键把 skill 装进 AI 工具

```bash
skills100 setup-agent
```

它会检测你装了哪些 AI 工具（Claude Code / Codex / Cursor / OpenCode / Factory Droid），把 `skills100-cms` skill 复制进各自的 `skills/` 目录。**重启编辑器后**，AI 就知道怎么用这个 CLI 帮你改网站了。

## 验证 & 常用命令

```bash
skills100 whoami                                         # 验证 key
skills100 skill list --status published --limit 5
skills100 skill update <slug> --set title="新标题"
skills100 skill publish <slug>                           # 发布（草稿不公开可见）
skills100 post set-body <slug> --md-file draft.md        # 博客正文用 markdown
skills100 --help                                         # 全部命令
```

## 内容真实性红线

skill 内容必须**真实、来源可核验、人工收录**，禁止 AI 批量编造。本 CLI 只把编辑动作自动化。

## 发布到 npm（维护者）

```bash
cd packages/skills100-cli
npm publish --access public      # 需先 npm login；私有可用 --access restricted 或私有 registry
```
