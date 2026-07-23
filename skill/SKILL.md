---
name: skills100-cms
description: >-
  用命令行更新 skills100 网站内容（skill / 频道 / 博客 / 媒体），无需打开 Payload 后台、无需登录。
  当用户想改 skill 标题/场景/状态、把 skill 加进某频道、发布/下架、列出/查询、更新博客或频道文案时使用。
  底层是独立 CLI `skills100`（Payload REST API + API Key）。
---

# skills100 内容管理 CLI（`skills100`）

用 `skills100 <资源> <动作>` 直接管理 skills100 **线上**内容。

## 🔴 内容真实性红线
- skill 内容必须**真实、来源可核验、人工收录**；**禁止 AI 批量编造**（假标题/来源/装机数/效果）。
- 本工具只把编辑动作自动化，不改变内容真实性要求。拿不准先问用户。

## 前置：环境变量
- `SKILLS100_API_URL`（默认线上地址）
- `SKILLS100_API_KEY`（写操作必需）—— 放 `~/.zshrc` 或项目 `.env`。没有就找负责人要；可在 `/admin` 用户页重生成。

## 用法
```
skills100 <资源> <动作> [目标] [选项]
```
- 资源：`skill` | `channel` | `post` | `media` | `user` | `header`/`footer`/`site-settings`/`blog-settings`/`directory-settings`
- 集合动作：`list` | `get <slug|id>` | `create` | `update <slug|id>` | `delete <slug|id>`；global：`get`/`update`
- skill 专用：`publish` | `unpublish` | `add-channel` | `remove-channel`
- 富文本：`get-body <slug> [--field 名]` | `set-body <slug> [--field 名] --md "<md>"|--md-file <路径>`
- 选项：`--json` `--set k=v` `--json-body '<json>'|@文件` `--where '<json>'` `--limit N` `--sort f` `--field 名` `--md`/`--md-file` `--channel` `--scenario` `--status` `--primary`

## 页面 ↔ 改哪里（对照表）
| 页面 | 改哪里 |
|---|---|
| 顶部导航(全站) | `header`（navItems/cta） |
| 页脚(全站) | `footer` |
| **首页 hero** | **`foreign-trade` 频道的 `hero`**（不是 homepage 全局！homepage 全局已废弃） |
| 其他频道页 hero | 对应 `channel` 的 `hero` |
| `/blog` 页 hero | `blog-settings` |
| `/skills` 目录页 hero | `directory-settings` |
| skill 详情页 | 对应 `skill` 字段 |
| 博客详情正文 | `post` 的 `content`（用 `set-body`） |

## 创建内容的坑（务必先读）
1. **新建默认草稿,公开站看不到** → 建完 `skills100 skill publish <slug>` 才可见。
2. **中文标题会生成烂 slug** → 创建时永远显式 `--set slug=<english>`。
3. 大 JSON 用 `--json-body @文件`。
4. **skill 必填字段极多且分散在各 tab**（连 `primaryCTA` 也必填），用完整模板别手拼。
5. 旧字段 `primaryScenario`/`scenarios` 用外贸场景值（如 `data-analysis`）；真正频道归属看 `channels`。
6. `channels[].scenario` 必须是该频道自己的场景 value。
7. `icon`(必填)/`coverImage`/`meta.image` 填**已有** media id（`skills100 media list` 查），CLI 传不了新图。
8. 别手填 `channelKeys`(自动派生) / `qualityScore`(由 `scores` 算)。

### skill 创建最小模板（存成 skill.json，`--json-body @skill.json`）
```jsonc
{
  "title": "标题", "slug": "english-slug", "shortDescription": "≤220字",
  "icon": 20, "platforms": ["claude-code"], "difficulty": "beginner",
  "officialURL": "https://…", "sourceURL": "https://…", "installURL": "https://…",
  "primaryScenario": "data-analysis", "scenarios": ["data-analysis"],
  "channels": [{ "vertical": 2, "scenario": "product-selection", "isPrimary": true }],
  "primaryVertical": 2, "editorVerdict": "点评",
  "problems": [{ "title": "问题", "description": "描述" }],
  "audience": [{ "text": "人群" }], "limitations": [{ "text": "局限" }],
  "usageSteps": [{ "title": "步骤", "description": "说明" }],
  "source": { "creator": "作者", "repository": "https://…", "skillPath": "skills/x", "sourceType": "community-repository", "installationCommand": "npx skills add …" },
  "evidence": { "selectionReason": "理由", "verifiedAt": "2026-01-01T00:00:00.000Z", "evidenceURLs": [{ "label": "来源", "url": "https://…" }] },
  "primaryCTA": { "label": "查看来源", "url": "https://…", "newTab": true },
  "_status": "draft"
}
```

## 富文本用 markdown（推荐）
博客正文 `post.content`、skill 的 `additionalContent`/`usageIntro`/`testSummary` 都能用 markdown 进出（服务端用官方转换器,前台渲染不变）。
```bash
skills100 post get-body my-post > draft.md
skills100 post set-body my-post --md-file draft.md
skills100 skill set-body my-skill --field additionalContent --md "## 补充…"
```
- 标准 markdown（标题/粗体/斜体/链接/列表/代码/引用）干净往返。
- ⚠️ 正文里的自定义区块(Banner/MediaBlock)markdown 表达不了；上传新图片仍需进 `/admin`。

## 排错
- `401` → key 没配/失效。`403` → 权限不够或字段不在白名单。`找不到 slug` → 先 `list` 确认拼写。
