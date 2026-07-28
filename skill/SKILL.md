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
- 资源：`skill` | `pack` | `channel` | `post` | `media` | `user` | `header`/`footer`/`site-settings`/`blog-settings`/`directory-settings`/`guide-settings`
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
| `/guide` 科普页文案 | `guide-settings`（`hero.*` / `sections.*` / `cta.*`） |
| `/packs/<slug>` 套装页 | 对应 `pack` 的字段（`steps` 用 `--json-body`，见下方数组的坑） |
| `/course/<slug>` 训练营页 | 对应 `course` 的字段（见下方「训练营」一节；数组 audience/edges/days 用 `--json-body`） |
| skill 详情页 | 对应 `skill` 字段 |
| 博客详情正文 | `post` 的 `content`（用 `set-body`） |

### 五个核心页面的字段清单（全部实测可读可写，`test/page-coverage.sh`）

| 页面 | 命令 | 核心字段 |
|---|---|---|
| **① skill 详情页** | `skill <slug>` | `titleZh` 中文名 · `title` 英文原名 · `shortDescription` · `editorVerdict` 编辑结论 · `source.installationCommand` 安装命令 · `evidence.githubStars`/`usageCount` · `difficulty`/`testStatus`/`platforms`<br>正文：`testSummary`、`additionalContent` → 用 `set-body --field`<br>数组：`audience`/`notFor`/`pros`/`limitations`/`demoCases`/`faq` → `--json-body`<br>演示视频：`demoVideo` → 见下方「演示视频」一节 |
| **② 博客** | 详情 `post <slug>`<br>列表页头 `blog-settings` | `title` · `excerpt` · `category`(tutorial\|case-study\|review) · `publishedAt` · `coverImage`(media id)<br>正文 `content` → `set-body --md-file`<br>列表页：`blog-settings` 的 `title`/`description` |
| **③ 技能场景组合包** | `pack <slug>` | `name` · `tagline` · `outcome` 跑完拿到什么 · `audience` 给谁用 · `installMinutes`/`runMinutes`/`verifiedAt`<br>数组：`prerequisites`、`steps` → `--json-body`（`steps[].skill` 写 skill **id**）<br>演示视频：`demoVideo` → 见下方「演示视频」一节 |
| **④ 排行榜列表页** | `directory-settings` | `title` · `description` · `leaderboardTitle` |
| **⑤ 类别页/频道** | `channel <slug>` | `name` · `hero.heading`/`hero.lead`/`hero.leaderboardTitle` · `sections.packsTitle`/`packsHint`/`leaderboardHint`（留空用站点默认）<br>数组：`scenarios` → `--json-body` |
| **菜单栏 / 页脚** | `header` / `footer` | `header.navItems`(数组，`--json-body`) · `header.cta`<br>`footer.copyright` · `footer.brandDescription` · `footer.columns`(数组) |

改哪一层拿不准就先 `get --json` 看一眼真实结构，别照记忆拼字段名 ——
Payload 对不认识的字段是**静默丢弃 + 返回 200**，CLI 会回读核对并以退出码 1 告诉你没写进去。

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
  "title": "英文原名（保留来源仓库里的原名，用于核验）",
  "titleZh": "中文名（前台以它为主，英文原名作副标）",
  "slug": "english-slug", "shortDescription": "≤220字",
  "icon": 20, "platforms": ["claude-code"], "difficulty": "beginner",
  "officialURL": "https://…", "sourceURL": "https://…", "installURL": "https://…",
  "primaryScenario": "data-analysis", "scenarios": ["data-analysis"],
  "channels": [{ "vertical": 2, "scenario": "product-selection", "isPrimary": true }],
  "primaryVertical": 2, "editorVerdict": "点评",
  "problems": [{ "title": "问题", "description": "描述" }],
  "audience": [{ "text": "人群" }], "limitations": [{ "text": "局限" }],
  "source": { "creator": "作者", "repository": "https://…", "skillPath": "skills/x", "sourceType": "community-repository", "installationCommand": "npx skills add …" },
  "evidence": { "selectionReason": "理由", "verifiedAt": "2026-01-01T00:00:00.000Z", "evidenceURLs": [{ "label": "来源", "url": "https://…" }] },
  "primaryCTA": { "label": "查看来源", "url": "https://…", "newTab": true },
  "_status": "draft"
}
```

## 套装（pack）——「一件事配一组技能」的流水线
```bash
skills100 pack list
skills100 pack get lead-gen-pipeline --json
skills100 pack update lead-gen-pipeline --set tagline="从找到人到收到回复，装齐就能开工。"
```

顶层字段：`name` `slug` `vertical` `order` `tagline` `audience` `installMinutes`
`runMinutes` `verifiedAt` `prerequisites[]` `outcome` `steps[]` `meta`
（`eyebrow` 已弃用，前台不再渲染）。

- `outcome` 跑完手上会有什么 —— 页头那块白卡，写**成品**不写过程
- `prerequisites[]` 开工前要备齐的（`{ "text": "…" }`），渲染成「你得先有什么」
- `installMinutes` 装完这几个要多久 / `runMinutes` 全程要多久 / `verifiedAt` 来源核验日期

### pack 创建最小模板（`--json-body @pack.json`）
必填：`name` `slug` `vertical` `tagline` `prerequisites`（至少一条）`steps`（每步必填 `title` + `skill`）。
```jsonc
{
  "name": "从零搭一条外贸获客流水线",
  "slug": "lead-gen-pipeline",          // 只能小写英文/数字/短横线，中文名不会自动生成
  "vertical": 1,                        // 频道 id，用 `skills100 channel list` 查
  "tagline": "从找到人到收到回复，装齐就能开工。",
  "prerequisites": [{ "text": "一份说得清卖点的产品资料" }],
  "steps": [{ "title": "把目标客户找出来", "skill": 183 }]  // skill id 用 `skills100 skill list` 查
}
```
每个 `steps[]` 有六个字段：
- `title` 这一步要办的事（人话，别写 skill 名）
- `skill` 关联的技能 id
- `note` 这一步的提醒（**可空**；空着就不显示，不要拿技能简介来凑）
- `activationPrompt` 用户照抄给 AI 的第一句话；要用户自己填的地方写成 **【中文方括号】**
- `checkpoint` AI 会在这里停下来问什么（用 AI 口吻写：「我会…你来…」）
- `output` 这一步跑完手上多了什么 —— 前台渲染成两张卡之间的「↓ 交给下一步：…」

`output` 留空则不画连接行。**步骤本来就并列的套装**（如按平台分支的广告投放）就该留空，
不要为了好看硬编一个产出物。

## 频道（channel）的区块文案
```bash
skills100 channel update cross-border --set sections.packsTitle="爆款上架流水线"
```
`sections` 下三个字段（`packsTitle` / `packsHint` / `leaderboardHint`）留空则用站点默认值，
不同频道可以有各自的叫法。

## /guide 科普页文案（guide-settings）
```bash
skills100 guide-settings get --json
skills100 guide-settings update --set sections.installTitle="三步装上"
```
只有叙事骨架在 CMS 里：`hero.heading` / `hero.headingEm`（主标题被强调的后半句）/ `hero.lead`、
`sections.{compare|anatomy|loading|versus|install|create}{Title|Hint}`、
`cta.{title|body|primaryLabel|secondaryLabel}`、`meta.*`。
页面里的对话演示、文件树、书架三层、对比表格是**模板结构**，不在 CMS，要改得改代码。

### post 创建最小模板（`--json-body @post.json`）
必填：`title` `excerpt` `content` `coverImage` `category`。
`content` 是 Lexical 结构，**建议先建个占位再用 `set-body` 写 markdown**，别手拼节点。
```jsonc
{
  "title": "标题", "slug": "english-slug", "excerpt": "摘要",
  "category": "tutorial",               // tutorial | case-study | review
  "coverImage": 20,                     // 已有 media id，`skills100 media list` 查
  "content": { "root": { "type": "root", "format": "", "indent": 0, "version": 1, "direction": "ltr",
    "children": [{ "type": "paragraph", "format": "", "indent": 0, "version": 1, "direction": "ltr",
      "children": [{ "type": "text", "detail": 0, "format": 0, "mode": "normal", "style": "", "text": "占位", "version": 1 }] }] } }
}
```
```bash
skills100 post create --json-body @post.json
skills100 post set-body english-slug --md-file draft.md   # 正文正式写这里
```

## 训练营（course）—— 线下培训落地页
一条 `course` = 一个 `/course/<slug>` 落地页，结构固定、内容全字段化。新开训练营就 `create` 一条。
```bash
skills100 course list
skills100 course get geo-seo-ads --json
skills100 course update <slug> --set lead="新的定位话术"        # 标量字段直接 --set
skills100 course update <slug> --json-body '{"demoVideo":{"embedUrl":"https://www.bilibili.com/video/BVxxxx"}}'  # 挂课程介绍视频
```
- 标量字段（`--set`）：`name` `eyebrow` `lead` `ctaLabel` `ctaNote` `edgesTitle` `scheduleTitle` `enroll.title` `enroll.text` `order`
- 数组（`--json-body` 整体替换）：`audience`(`[{text}]`) · `edges`(`[{title,body}]`) · `days`(`[{num,title,goal,morningLabel,morning,afternoonLabel,afternoon,aiSummary}]`)
  - `days[].morning`/`afternoon` 是「每行一条」的多行文本（`\n` 分隔），前台按行渲染成列表
- 视频：`demoVideo`（同 skill/pack，见下「演示视频」一节），显示在 hero 与课表之间
- 创建必填：`name` `slug`（小写英文短横线）`lead`

## 上传图片 / 视频（media upload）
CLI 唯一能把本地文件传进媒体库的命令。图片和视频都走它，存储由服务端决定（线上落 R2）。
```bash
skills100 media upload ./demo.mp4 --alt "演示视频"     # 传完打印 media id 和 url
skills100 media upload ./cover.png --alt "封面"
```
- 只收 jpg/jpeg/png/webp/avif/gif/svg + mp4/webm/mov；类型按**文件实际内容**校验，改扩展名骗不过。
- 传完拿到 `id`，再用这个 id 去挂到某个字段（下面「演示视频」）。
- 其余所有字段引用图片/视频，都是填**已有 media id**（`skills100 media list` 查），CLI 不会替你新建。

## 演示视频（skill / pack 的 demoVideo）
skill 和 pack 都有一个可选 `demoVideo` 组，显示在详情页固定位置（skill：Summary 与 SKILL.md 之间；
pack：「跑完拿到什么」与「开工前先备齐」之间）。`upload`/`embedUrl` 都空则前台不显示。
子字段：`upload`（自托管视频 id）、`embedUrl`（外链）、`title`（自托管视频的封面标题）、`poster`（封面图 id）。
```bash
# 方式一：自托管视频 —— 先上传拿 id，再挂上。建议同时给 title，没设 poster 时会用它生成封面卡（避免黑屏）
skills100 media upload ./demo.mp4 --alt "演示"        # → 记下 id，比如 42
skills100 skill update <slug> --json-body '{"demoVideo":{"upload":42,"title":"3分钟看懂客户背调流程"}}'

# 方式二：贴外链（B站/YouTube，无需上传）——平台自带缩略图，不用管 title/poster
skills100 pack update <slug> --json-body '{"demoVideo":{"embedUrl":"https://www.bilibili.com/video/BVxxxx"}}'

# 换封面（可选）：poster 填一个图片 media id；优先级 poster > title 封面卡 > 条目自己的封面
skills100 skill update <slug> --json-body '{"demoVideo":{"upload":42,"poster":17}}'

# 撤下视频：子字段都置空
skills100 skill update <slug> --json-body '{"demoVideo":{"upload":null,"embedUrl":null,"title":null,"poster":null}}'
```
- `upload` 和 `embedUrl` 同时有值时，**优先用 upload**（自托管）。
- 外链只认 bilibili.com / b23.tv / youtube.com / youtu.be；其它链接前台退化成一个普通外链。
- **自托管视频封面**：优先 `poster`（图片）→ 否则用 `title`（没填则用条目标题）生成一张封面卡 → 否则条目封面图。
  `title`/封面卡只对自托管视频有意义；B站/YouTube 有平台缩略图，不经过这套。

## 富文本用 markdown（推荐）
博客正文 `post.content`、skill 的 `additionalContent`/`testSummary` 都能用 markdown 进出（服务端用官方转换器,前台渲染不变）。
```bash
skills100 post get-body my-post > draft.md
skills100 post set-body my-post --md-file draft.md
skills100 skill set-body my-skill --field additionalContent --md "## 补充…"
```
- 标准 markdown（标题/粗体/斜体/链接/列表/代码/引用）干净往返。
- ⚠️ 正文里的自定义区块(Banner/MediaBlock)markdown 表达不了；上传新图片仍需进 `/admin`。

## 排错
- `401` → key 没配/失效。`403` → 权限不够或字段不在白名单。`找不到 slug` → 先 `list` 确认拼写。
- **写完提示 ⚠️「以下字段未写入」** → 字段名写错了。Payload 对不认识的字段是静默丢弃 + 返回 200，
  CLI 会自动回读核对并以退出码 1 结束，别只看「Updated successfully」就当改好了。
- **`--sort` 报 "argument is ambiguous"** → 倒序值以 `-` 开头，必须写成 `--sort=-createdAt`（带等号）。
- 分组字段用点号路径：`--set source.creator="x"`、`--set meta.title="x"`、`--set sections.packsTitle="x"`。
- **数组字段不能用 `--set`**（`navItems` / `steps` / `channels` / `scenarios` / `audience` …）。
  `--set navItems.0.label=X` 会被拒绝——它生成的是对象不是数组，Payload 收到后会把**整个数组清空**。
  正确做法是整体替换：
  ```bash
  skills100 header get --json > nav.json   # 先取出当前值
  # 改完 nav.json 里的 navItems
  skills100 header update --json-body '{"navItems":[{"label":"Skills","url":"/skills"}, …]}'
  ```
