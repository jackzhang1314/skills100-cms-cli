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
  media: 'media', pack: 'packs', packs: 'packs', post: 'posts', posts: 'posts',
  skill: 'skills', skills: 'skills', user: 'users', users: 'users',
}
const SLUGGED = new Set(['skills', 'verticals', 'posts', 'packs'])
const GLOBALS = new Set(['header', 'footer', 'homepage', 'site-settings', 'blog-settings', 'directory-settings'])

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

const buildData = (sets, jsonStr) => {
  const raw = jsonStr?.startsWith('@') ? readFileSync(jsonStr.slice(1), 'utf8') : jsonStr
  const data = raw ? JSON.parse(raw) : {}
  for (const s of sets ?? []) {
    const i = s.indexOf('=')
    if (i < 0) throw new Error(`--set 需 key=value：${s}`)
    data[s.slice(0, i)] = coerce(s.slice(i + 1))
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

资源: skill | channel | post | media | user | header | footer | homepage | site-settings | blog-settings | directory-settings
动作(集合): list | get <slug|id> | create | update <slug|id> | delete <slug|id>
动作(global): get | update
skill 专用: publish | unpublish | add-channel | remove-channel
富文本(markdown): get-body <slug> [--field <名>] | set-body <slug> [--field <名>] --md "<md>" | --md-file <路径>
其它: whoami | setup-agent | --help

选项: --json | --set key=value | --json-body '<json>'|@文件 | --where '<json>' | --limit N | --sort f | --field <名> | --md <md> | --md-file <路径> | --channel <slug> | --scenario <v> | --status <s> | --primary

示例:
  skills100 setup-agent                                  # 把 skill 装进各 AI 工具
  skills100 whoami
  skills100 skill list --status published --limit 5
  skills100 skill update <slug> --set title="新标题"
  skills100 post set-body <slug> --md-file draft.md
  skills100 skill set-body <slug> --field additionalContent --md "## 用法…"

⚠️ skill 内容须真实、来源可核验、人工收录，禁止 AI 批量编造。`

const main = async () => {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      channel: { type: 'string' }, depth: { type: 'string' }, field: { type: 'string' },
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
    if (action === 'update') out(await api('POST', `/api/globals/${resource}`, buildData(values.set, values['json-body'])), asJson)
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
    case 'create': out(await api('POST', `/api/${coll}`, buildData(values.set, values['json-body'])), asJson); break
    case 'update': { if (!target) throw new Error('需要 <slug|id>'); out(await api('PATCH', `/api/${coll}/${await resolveId(coll, target)}`, buildData(values.set, values['json-body'])), asJson); break }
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
