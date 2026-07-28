#!/usr/bin/env node
/**
 * skills100 内容管理 CLI（独立包，零项目依赖）
 * -------------------------------------------------------------------
 * 通过 Payload REST API + API Key 管理 skills100 线上内容，无需打开后台、无需登录。
 * 富文本(markdown)走网站的服务端接口 /next/cms/richtext，因此本 CLI 不依赖项目代码。
 *
 * 环境变量（放 ~/.zshrc 或项目 .env）：
 *   SKILLS100_API_URL   线上站地址（默认 https://skills100-production.up.railway.app）
 *   SKILLS100_API_KEY   Payload Users 的 API Key（写操作必需）
 *
 * ⚠️ 红线：skill 内容必须真实、来源可核验、人工收录，禁止 AI 批量编造。
 */
import { readFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

// —— 轻量 .env 加载（当前目录有 .env 且变量未在环境里时才补上，零依赖）——
const loadDotenv = () => {
  const p = join(process.cwd(), '.env')
  if (!existsSync(p)) return
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '')
    }
  }
}
loadDotenv()

const API_URL = (process.env.SKILLS100_API_URL || 'https://skills100-production.up.railway.app').replace(/\/$/, '')
const API_KEY = process.env.SKILLS100_API_KEY || ''

const COLLECTIONS = {
  channel: 'verticals', channels: 'verticals', vertical: 'verticals', verticals: 'verticals',
  course: 'courses', courses: 'courses',
  media: 'media', pack: 'packs', packs: 'packs', post: 'posts', posts: 'posts',
  skill: 'skills', skills: 'skills', user: 'users', users: 'users',
}
const SLUGGED = new Set(['skills', 'verticals', 'posts', 'packs', 'courses'])
const GLOBALS = new Set(['header', 'footer', 'homepage', 'site-settings', 'blog-settings', 'directory-settings', 'guide-settings'])

const authHeaders = (withBody) => {
  const h = {}
  if (API_KEY) h['Authorization'] = `users API-Key ${API_KEY}`
  if (withBody) h['Content-Type'] = 'application/json'
  return h
}

const api = async (method, path, body) => {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: authHeaders(body !== undefined),
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) {
    const msg = data?.errors?.[0]?.message ?? data?.error ?? data?.message ?? text ?? res.statusText
    throw new Error(`HTTP ${res.status} · ${msg}`)
  }
  return data
}

// 按扩展名给上传文件标 MIME。Payload 的 Media 白名单按 mimetype 校验，标错会被拒。
const MIME_BY_EXT = {
  '.avif': 'image/avif', '.gif': 'image/gif', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg',
  '.mov': 'video/quicktime', '.mp4': 'video/mp4', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webm': 'video/webm', '.webp': 'image/webp',
}

/**
 * 上传一个本地文件到 Media 集合（图片或视频）。
 *
 * 这是 CLI 唯一走 multipart 的地方 —— 其余接口都是 JSON。Payload 的 /api/media
 * 收 multipart：file 字段是二进制，_payload 字段是那条 media 记录的 JSON（alt 等）。
 * 千万别手动设 Content-Type，让 fetch 自己带 boundary，否则服务端解析不了。
 *
 * 存储走服务端配置：线上配了 R2 就落 R2，没配就落本地磁盘——CLI 这边无需关心。
 */
const uploadMedia = async (filePath, alt) => {
  if (!existsSync(filePath)) throw new Error(`找不到文件：${filePath}`)
  const buf = readFileSync(filePath)
  const name = filePath.split('/').pop()
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : ''
  const mime = MIME_BY_EXT[ext]
  if (!mime) throw new Error(`不支持的文件类型：${ext || '(无扩展名)'}\n  只收 ${Object.keys(MIME_BY_EXT).join(' / ')}`)
  const fd = new FormData()
  fd.set('file', new Blob([buf], { type: mime }), name)
  fd.set('_payload', JSON.stringify({ alt: alt ?? name }))
  const res = await fetch(`${API_URL}/api/media`, { method: 'POST', headers: authHeaders(false), body: fd })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) {
    const msg = data?.errors?.[0]?.message ?? data?.error ?? data?.message ?? text ?? res.statusText
    throw new Error(`HTTP ${res.status} · ${msg}`)
  }
  return data?.doc ?? data
}

const encodeWhere = (where, params, prefix = 'where') => {
  for (const [k, v] of Object.entries(where)) {
    const key = `${prefix}[${k}]`
    if (Array.isArray(v)) v.forEach((it, i) => encodeWhere(it, params, `${key}[${i}]`))
    else if (v && typeof v === 'object') encodeWhere(v, params, key)
    else params.append(key, String(v))
  }
  return params
}

const coerce = (v) => {
  if (v === 'true') return true
  if (v === 'false') return false
  if (v === 'null') return null
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v)
  return v
}

/**
 * 把 "a.b.c" 这样的路径写成嵌套对象。
 *
 * 之前是 data["a.b.c"] = v 直接当字面 key 发出去，Payload 不认识这个字段就静默丢弃，
 * 还照样返回 200 —— CLI 于是报「更新成功」，但值根本没写进去。
 * 分组字段（sections.packsTitle、source.creator、meta.title、evidence.usageCount…）全中招。
 */
const setDeep = (target, path, value) => {
  const keys = path.split('.')
  // 数组下标（navItems.0.label 这种）一律拒绝：
  // 这里只会生成 { navItems: { 0: {...} } } —— 一个对象，不是数组。
  // Payload 收到非数组会把整个数组字段**清空**（实测把站点导航清成了 []）。
  // 数组必须整体替换，走 --json-body。
  if (keys.some((k) => /^\d+$/.test(k))) {
    throw new Error(
      `--set 不支持数组下标：${path}\n` +
      `  数组字段（navItems / steps / channels / scenarios …）必须整体替换，否则会把整个数组清空。\n` +
      `  改用：--json-body '{"${keys[0]}":[ … 完整数组 … ]}'\n` +
      `  先用 \`get --json\` 取出当前值，改完再整体写回。`,
    )
  }
  let node = target
  for (let i = 0; i < keys.length - 1; i += 1) {
    const key = keys[i]
    if (typeof node[key] !== 'object' || node[key] === null) node[key] = {}
    node = node[key]
  }
  node[keys[keys.length - 1]] = value
}

const buildData = (sets, jsonStr) => {
  const raw = jsonStr?.startsWith('@') ? readFileSync(jsonStr.slice(1), 'utf8') : jsonStr
  const data = raw ? JSON.parse(raw) : {}
  for (const s of sets ?? []) {
    const i = s.indexOf('=')
    if (i < 0) throw new Error(`--set 需 key=value：${s}`)
    setDeep(data, s.slice(0, i), coerce(s.slice(i + 1)))
  }
  return data
}

const isNumericId = (s) => /^\d+$/.test(s)

const resolveId = async (coll, idOrSlug) => {
  if (isNumericId(idOrSlug) || !SLUGGED.has(coll)) return idOrSlug
  const params = new URLSearchParams({ depth: '0', limit: '1' })
  encodeWhere({ slug: { equals: idOrSlug } }, params)
  const r = await api('GET', `/api/${coll}?${params}`)
  if (!r?.docs?.length) throw new Error(`${coll} 中找不到 slug="${idOrSlug}"`)
  return r.docs[0].id
}

/** 取嵌套路径的值，用于写后核验。 */
const getDeep = (obj, path) =>
  path.split('.').reduce((node, key) => (node == null ? undefined : node[key]), obj)

/**
 * 写完立刻回读，逐个字段核对是否真的落库。
 *
 * Payload 对不认识的字段是静默丢弃 + 照样返回 200 的，
 * 所以「请求成功」根本不等于「值写进去了」——不核验就会一直以为改好了。
 * 只核验标量：数组/对象整体替换的语义比较复杂，留给 --json-body 自己负责。
 */
const verifyWrite = async (readPath, data, label) => {
  const flat = []
  const walk = (obj, prefix) => {
    for (const [k, v] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${k}` : k
      if (v !== null && typeof v === 'object' && !Array.isArray(v)) walk(v, path)
      else if (!Array.isArray(v)) flat.push([path, v])
    }
  }
  walk(data, '')
  if (!flat.length) return
  let after
  try { after = await api('GET', readPath) } catch { return }
  const doc = after?.doc ?? after
  const bad = flat.filter(([path, want]) => {
    const got = getDeep(doc, path)
    return got !== want && String(got ?? '') !== String(want ?? '')
  })
  if (bad.length) {
    console.error(`\n⚠️  ${label}：以下字段未写入（服务端可能不认识该字段名）：`)
    for (const [path, want] of bad) {
      console.error(`     ${path}  期望=${JSON.stringify(want)}  实际=${JSON.stringify(getDeep(doc, path))}`)
    }
    process.exitCode = 1
  }
}

const out = (data, asJson) => {
  if (asJson) { console.log(JSON.stringify(data, null, 2)); return }
  const d = data
  const payload = d && typeof d === 'object' && 'doc' in d ? d.doc : d
  const rows = Array.isArray(payload?.docs) ? payload.docs : Array.isArray(payload) ? payload : [payload]
  for (const r of rows) {
    if (r && typeof r === 'object') {
      const bits = ['id', 'slug', 'title', 'name', '_status', 'email']
        .filter((k) => r[k] !== undefined).map((k) => `${k}=${JSON.stringify(r[k])}`)
      console.log(bits.join('  ') || '(ok)')
    } else console.log(r)
  }
  if (payload?.totalDocs !== undefined) console.log(`— 共 ${payload.totalDocs} 条`)
  if (d?.message) console.log(`✓ ${d.message}`)
}

// —— setup-agent：把随包的 SKILL.md 装进各 AI 工具的 skills 目录 ——
const AGENT_DIRS = [
  { name: 'Claude Code', dir: '.claude/skills' },
  { name: 'Codex', dir: '.codex/skills' },
  { name: 'Cursor', dir: '.cursor/skills' },
  { name: 'OpenCode', dir: '.config/opencode/skills' },
  { name: 'Factory Droid', dir: '.factory/skills' },
  { name: '通用(.agents)', dir: '.agents/skills' },
]
const setupAgent = () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const skillSrc = join(here, '..', 'skill', 'SKILL.md')
  if (!existsSync(skillSrc)) throw new Error(`找不到随包 SKILL.md：${skillSrc}`)
  const home = homedir()
  let installed = 0
  for (const a of AGENT_DIRS) {
    const base = join(home, a.dir)
    // 只装进“已存在该工具配置目录”的（父目录存在才装，避免给没装的工具乱建目录）
    const toolRoot = join(home, a.dir.split('/')[0])
    if (!existsSync(toolRoot)) { console.log(`· 跳过 ${a.name}（未检测到）`); continue }
    const dest = join(base, 'skills100-cms')
    mkdirSync(dest, { recursive: true })
    copyFileSync(skillSrc, join(dest, 'SKILL.md'))
    console.log(`✓ ${a.name}: ${join(dest, 'SKILL.md')}`)
    installed++
  }
  console.log(installed ? `\n完成，装进 ${installed} 个工具。重启编辑器后 skill 生效。` : '\n未检测到任何 AI 工具目录。')
  console.log('别忘了配置环境变量 SKILLS100_API_KEY（见 README）。')
}

const HELP = `skills100 内容管理 CLI

用法: skills100 <资源> <动作> [目标] [选项]

资源: skill | pack | course | channel | post | media | user | header | footer | homepage | site-settings | blog-settings | directory-settings | guide-settings
动作(集合): list | get <slug|id> | create | update <slug|id> | delete <slug|id>
动作(global): get | update
媒体上传: media upload <文件路径> [--alt "描述"]   # 图片/视频，传进媒体库拿 id
skill 专用: publish | unpublish | add-channel | remove-channel
富文本(markdown): get-body <slug> [--field <名>] | set-body <slug> [--field <名>] --md "<md>" | --md-file <路径>
其它: whoami | setup-agent | --help

选项: --json | --set key=value | --json-body '<json>'|@文件 | --where '<json>' | --limit N | --sort f | --field <名> | --md <md> | --md-file <路径> | --alt <描述> | --channel <slug> | --scenario <v> | --status <s> | --primary

示例:
  skills100 setup-agent                                  # 把 skill 装进各 AI 工具
  skills100 whoami
  skills100 skill list --status published --limit 5
  skills100 skill update <slug> --set title="新标题"
  skills100 media upload ./demo.mp4 --alt "演示视频"      # 传视频，拿到 id 后挂到 demoVideo
  skills100 skill update <slug> --json-body '{"demoVideo":{"upload":22}}'   # 用 id 挂上
  skills100 skill update <slug> --json-body '{"demoVideo":{"embedUrl":"https://www.bilibili.com/video/BVxxxx"}}'  # 或贴链接
  skills100 post set-body <slug> --md-file draft.md
  skills100 skill set-body <slug> --field additionalContent --md "## 用法…"

⚠️ skill 内容须真实、来源可核验、人工收录，禁止 AI 批量编造。`

const main = async () => {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      alt: { type: 'string' }, channel: { type: 'string' }, depth: { type: 'string' }, field: { type: 'string' },
      help: { short: 'h', type: 'boolean' }, json: { type: 'boolean' }, 'json-body': { type: 'string' },
      limit: { type: 'string' }, md: { type: 'string' }, 'md-file': { type: 'string' },
      page: { type: 'string' }, primary: { type: 'boolean' }, scenario: { type: 'string' },
      set: { multiple: true, type: 'string' }, sort: { type: 'string' }, status: { type: 'string' },
      search: { type: 'string' }, where: { type: 'string' },
    },
  })
  const [resource, action, target] = positionals
  const asJson = Boolean(values.json)

  if (values.help || !resource) { console.log(HELP); return }
  if (resource === 'setup-agent') { setupAgent(); return }
  if (resource === 'whoami') { out((await api('GET', '/api/users/me'))?.user, asJson); return }

  if (GLOBALS.has(resource)) {
    if (action === 'update') {
      const data = buildData(values.set, values['json-body'])
      out(await api('POST', `/api/globals/${resource}`, data), asJson)
      await verifyWrite(`/api/globals/${resource}?depth=0`, data, `global ${resource}`)
    }
    else out(await api('GET', `/api/globals/${resource}?depth=${values.depth ?? 1}`), asJson)
    return
  }

  const coll = COLLECTIONS[resource]
  if (!coll) throw new Error(`未知资源：${resource}（--help）`)

  const richtext = async (write) => {
    if (!target) throw new Error('需要 <slug|id>')
    const fieldName = values.field ?? 'content'
    const id = await resolveId(coll, target)
    if (write) {
      const markdown = values['md-file'] ? readFileSync(values['md-file'], 'utf8') : values.md
      if (markdown === undefined) throw new Error('需要 --md 或 --md-file')
      out(await api('POST', '/next/cms/richtext', { collection: coll, id, field: fieldName, markdown }), asJson)
    } else {
      const r = await api('GET', `/next/cms/richtext?collection=${coll}&id=${id}&field=${fieldName}`)
      console.log(r?.markdown ?? '')
    }
  }

  switch (action) {
    case 'list': {
      const params = new URLSearchParams(); const and = []
      if (values.where) and.push(JSON.parse(values.where))
      if (coll === 'skills') {
        if (values.status) and.push({ _status: { equals: values.status } })
        if (values.scenario) and.push({ 'channels.scenario': { equals: values.scenario } })
        if (values.search) and.push({ title: { like: values.search } })
        if (values.channel) and.push({ 'channels.vertical': { equals: await resolveId('verticals', values.channel) } })
      } else if (values.status) and.push({ _status: { equals: values.status } })
      if (and.length === 1) encodeWhere(and[0], params)
      else if (and.length > 1) encodeWhere({ and }, params)
      params.set('limit', values.limit ?? '30'); params.set('depth', values.depth ?? '0')
      if (values.sort) params.set('sort', values.sort); if (values.page) params.set('page', values.page)
      out(await api('GET', `/api/${coll}?${params}`), asJson); break
    }
    case 'get': { if (!target) throw new Error('需要 <slug|id>'); out(await api('GET', `/api/${coll}/${await resolveId(coll, target)}?depth=${values.depth ?? 1}`), asJson); break }
    case 'upload': {
      // 唯一能把本地文件（图片/视频）传进媒体库的命令。用法：media upload <路径> [--alt "描述"]
      if (coll !== 'media') throw new Error('upload 只用于 media：skills100 media upload <文件路径> [--alt "描述"]')
      if (!target) throw new Error('需要文件路径：skills100 media upload ./demo.mp4 --alt "演示视频"')
      const doc = await uploadMedia(target, values.alt)
      out(doc, asJson)
      if (!asJson) console.log(`\n媒体 id = ${doc?.id}　url = ${doc?.url}\n把它挂到 skill/pack 的演示视频：\n  skills100 skill update <slug> --json-body '{"demoVideo":{"upload":${doc?.id}}}'`)
      break
    }
    case 'create': out(await api('POST', `/api/${coll}`, buildData(values.set, values['json-body'])), asJson); break
    case 'update': {
      if (!target) throw new Error('需要 <slug|id>')
      const id = await resolveId(coll, target)
      const data = buildData(values.set, values['json-body'])
      out(await api('PATCH', `/api/${coll}/${id}`, data), asJson)
      await verifyWrite(`/api/${coll}/${id}?depth=0`, data, `${coll}/${target}`)
      break
    }
    case 'delete': { if (!target) throw new Error('需要 <slug|id>'); out(await api('DELETE', `/api/${coll}/${await resolveId(coll, target)}`), asJson); break }
    case 'get-body': await richtext(false); break
    case 'set-body': await richtext(true); break
    case 'publish': case 'unpublish': {
      if (coll !== 'skills') throw new Error('publish 仅 skill'); if (!target) throw new Error('需要 <slug|id>')
      out(await api('PATCH', `/api/skills/${await resolveId(coll, target)}`, { _status: action === 'publish' ? 'published' : 'draft' }), asJson); break
    }
    case 'add-channel': case 'remove-channel': {
      if (coll !== 'skills') throw new Error('仅 skill'); if (!target) throw new Error('需要 <slug|id>'); if (!values.channel) throw new Error('需要 --channel')
      const id = await resolveId('skills', target); const vid = await resolveId('verticals', values.channel)
      const skill = await api('GET', `/api/skills/${id}?depth=0`); const channels = Array.isArray(skill.channels) ? [...skill.channels] : []
      if (action === 'add-channel') { if (!values.scenario) throw new Error('需要 --scenario'); channels.push({ isPrimary: Boolean(values.primary), scenario: values.scenario, vertical: vid }) }
      else { const before = channels.length; for (let i = channels.length - 1; i >= 0; i--) { const cv = channels[i]?.vertical; if (String(cv && typeof cv === 'object' ? cv.id : cv) === String(vid)) channels.splice(i, 1) } if (channels.length === before) throw new Error('不在该频道') }
      out(await api('PATCH', `/api/skills/${id}`, { channels }), asJson); break
    }
    default: throw new Error(`未知动作：${action}（--help）`)
  }
}

main().catch((e) => { console.error(`✗ ${e instanceof Error ? e.message : String(e)}`); process.exitCode = 1 })
