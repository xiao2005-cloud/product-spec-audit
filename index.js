/**
 * Relocatable skill provider for the product-spec-audit bundle.
 *
 * Every path is derived from this module's own location, so the bundle works
 * after being copied or moved anywhere: no absolute path appears in the
 * manifest, the patch, or the code. The provider re-reads frontmatter on each
 * catalog lookup and the body on each load, and invalidates the registry when
 * the bundled `skills/` tree changes.
 *
 * @module product-spec-audit
 */

import { watch } from 'node:fs'
import { access, readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DEFAULT_LANG, LANG_ENV, normalizeLang } from './lib/i18n.mjs'

const PROVIDER_NAME = 'product-spec-audit'
const SKILLS_DIR = fileURLToPath(new URL('./skills/', import.meta.url))
const RANK = 300
const SOURCE = 'custom'
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
/** 中文是默认（SKILL.md）；英文版是同目录的 SKILL.en.md。 */
const EN_SUFFIX = '.en.md'

/** Strip one layer of matching quotes from a YAML scalar. */
function unquote(value) {
  const text = value.trim()
  if (text.length >= 2) {
    const first = text[0]
    const last = text[text.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return first === '"' ? text.slice(1, -1).replace(/\\"/g, '"') : text.slice(1, -1).replace(/''/g, "'")
    }
  }
  return text
}

/** Parse a `[a, b]` YAML flow sequence, or return undefined when not one. */
function flowSequence(value) {
  const text = value.trim()
  if (!text.startsWith('[') || !text.endsWith(']')) return undefined
  const inner = text.slice(1, -1).trim()
  if (!inner) return []
  return inner.split(',').map((item) => unquote(item))
}

/**
 * Parse the leading YAML frontmatter of a skill file. Only the scalar and
 * one-level mapping forms the bundled skills use are supported; anything else
 * is kept as a plain string so an unusual skill still loads.
 */
function parseFrontmatter(text) {
  const normalized = text.replace(/^\uFEFF/, '')
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(normalized)
  if (!match) return { data: {}, body: normalized }

  const data = {}
  let parent
  for (const raw of match[1].split(/\r?\n/)) {
    if (!raw.trim() || /^\s*#/.test(raw)) continue
    const indent = /^[ \t]*/.exec(raw)[0].length
    const line = raw.slice(indent)
    const separator = line.indexOf(':')
    if (separator < 0) continue
    const key = line.slice(0, separator).trim()
    const value = line.slice(separator + 1).trim()
    if (!key) continue
    if (value === '' && indent === 0) {
      parent = key
      data[key] = {}
      continue
    }
    if (indent > 0 && parent && data[parent] && typeof data[parent] === 'object') {
      data[parent][key] = unquote(value) ?? value
      continue
    }
    parent = undefined
    const sequence = flowSequence(value)
    data[key] = sequence ?? unquote(value)
  }
  return { data, body: normalized.slice(match[0].length) }
}

/** Read the strict boolean frontmatter forms; anything else disables the skill. */
function readBoolean(value, fallback) {
  if (value === undefined) return { value: fallback }
  if (typeof value === 'boolean') return { value }
  const text = String(value).trim().toLowerCase()
  if (['true', 'yes', 'on', '1'].includes(text)) return { value: true }
  if (['false', 'no', 'off', '0'].includes(text)) return { value: false }
  return { value: fallback, invalid: value }
}

/** Describe one skill file, or return undefined with the reason it was skipped. */
async function readCandidate(file, directory) {
  const text = await readFile(file, 'utf8')
  const { data } = parseFrontmatter(text)
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  const description = typeof data.description === 'string' ? data.description.trim() : ''
  if (!KEBAB.test(name)) return { warning: `${file}: invalid or missing skill name` }
  if (!description) return { warning: `${file}: missing description` }

  // 与 DSH 内置 skill provider 同语义：缺省时两条都可调用；`disable-model-invocation: true`
  // 才是「关掉模型自动调用」。旧键（disableModelInvocation / modelInvocable / userInvocable）
  // 官方会直接报错，这里同样不猜——静默接受两种写法，只会让「我明明关了它却还在自动触发」。
  const legacy = [
    ['disableModelInvocation', 'disable-model-invocation'],
    ['modelInvocable', 'disable-model-invocation'],
    ['userInvocable', 'user-invocable'],
  ].find(([old]) => Object.hasOwn(data, old))
  if (legacy) {
    return { warning: `${file}: frontmatter field "${legacy[0]}" is unsupported; use "${legacy[1]}"` }
  }

  const disableModel = readBoolean(data['disable-model-invocation'], false)
  const user = readBoolean(data['user-invocable'], true)
  if (disableModel.invalid !== undefined || user.invalid !== undefined) {
    return { warning: `${file}: invalid invocation flag` }
  }

  return {
    candidate: {
      name,
      description,
      ...(typeof data.whenToUse === 'string' && data.whenToUse.trim() ? { whenToUse: data.whenToUse.trim() } : {}),
      invocation: { modelInvocable: disableModel.value !== true, userInvocable: user.value !== false },
      source: SOURCE,
      provider: PROVIDER_NAME,
      path: file,
      resourceBase: { kind: 'directory', path: directory },
      rank: RANK,
      locator: file,
      ...(data.metadata && typeof data.metadata === 'object' ? { metadata: data.metadata } : {}),
    },
  }
}

/** 英文版存在吗（一次 access，不读内容）。 */
async function hasEnglish(file) {
  try {
    await access(file)
    return true
  } catch {
    return false
  }
}

/**
 * 按语言选技能文件：中文用 SKILL.md，英文优先 SKILL.en.md。
 * 英文版缺失时退回中文并在日志里说一次——静默退回会让人以为「英文版写了却没生效」。
 */
async function pickFile(directory, base, lang, warned) {
  if (lang !== 'en') return base
  const english = base.endsWith('.md') && !base.endsWith(EN_SUFFIX) ? `${base.slice(0, -3)}${EN_SUFFIX}` : undefined
  if (!english) return base
  if (await hasEnglish(english)) return english
  if (!warned.has(english)) {
    warned.add(english)
    console.warn(`[product-spec-audit] ${english} 不存在，回落到中文版（lang=en 只影响有这个文件的地方）`)
  }
  return base
}

/** Enumerate the bundled skills as provider candidates. */
async function listSkills(lang) {
  let entries
  try {
    entries = await readdir(SKILLS_DIR, { withFileTypes: true })
  } catch {
    return []
  }

  const candidates = []
  const warned = new Set()
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const directory = join(SKILLS_DIR, entry.name)
    // SKILL.en.md 与 SKILL.md 并列放在同一个技能目录里，所以列目录时要把英文版排除，
    // 否则一个技能会被当成两个（名字相同 → 注册表里后一个覆盖前一个，看起来像随机丢失）。
    if (entry.isFile() && entry.name.endsWith(EN_SUFFIX)) continue
    const base = entry.isDirectory() ? join(directory, 'SKILL.md') : entry.name.endsWith('.md') ? directory : undefined
    if (!base) continue
    const file = entry.isDirectory() ? await pickFile(directory, base, lang, warned) : base
    try {
      const result = await readCandidate(file, entry.isDirectory() ? directory : SKILLS_DIR)
      if (result.candidate) candidates.push(result.candidate)
      else if (result.warning) console.warn(`[product-spec-audit] ${result.warning}`)
    } catch (error) {
      if (error?.code !== 'ENOENT') console.warn(`[product-spec-audit] cannot read ${file}: ${error?.message ?? error}`)
    }
  }
  return candidates
}

/** Load the complete body of one previously listed candidate. */
async function loadSkill(candidate) {
  if (typeof candidate?.locator !== 'string') return undefined
  let text
  try {
    text = await readFile(candidate.locator, 'utf8')
  } catch {
    return undefined
  }
  const { data, body } = parseFrontmatter(text)
  if (data.name !== candidate.name) return undefined
  return {
    ...candidate,
    description: typeof data.description === 'string' && data.description.trim() ? data.description.trim() : candidate.description,
    content: body,
  }
}

/** 当前语言：apply 时按「环境变量 > bundle 配置 > 中文」定一次。 */
let activeLang = DEFAULT_LANG

const provider = {
  name: PROVIDER_NAME,
  list: () => listSkills(activeLang),
  get: (candidate) => loadSkill(candidate),
}

/** Cordis plugin name. */
export const name = 'product-spec-audit'
/** Service required by this provider. */
export const inject = ['skills']

/** Register the relocatable provider and follow the bundled skills directory. */
export function apply(ctx, config = {}) {
  // 语言优先级与脚本一致：SPEC_LANG 环境变量 > bundle 配置 lang > 中文。
  // 两个入口各管一头（技能正文 vs 脚本输出），但用户只需要记一个说法。
  activeLang = normalizeLang(process.env?.[LANG_ENV]) ?? normalizeLang(config?.lang) ?? DEFAULT_LANG
  ctx.skills.registerProvider((control) => {
    let watcher
    const invalidate = () => {
      try {
        control.invalidate()
      } catch {
        /* a disposed registration needs no invalidation */
      }
    }
    try {
      watcher = watch(SKILLS_DIR, { depth: 1, persistent: false }, invalidate)
      // watcher 出错只影响「改动后立刻刷新」，不影响读技能（每次 list/get 都重新读盘）：
      // 但静默失败会让人误以为「改了文件却没生效」是缓存问题，所以说明一次。
      watcher.on('error', (error) => {
        console.warn(`[product-spec-audit] 目录监听失效（不影响读取，只是改动后要重启才刷新）：${error?.message ?? error}`)
        try {
          watcher?.close()
        } catch {
          /* already closed */
        }
        watcher = undefined
      })
    } catch (error) {
      watcher = undefined
      console.warn(`[product-spec-audit] 未能监听 ${SKILLS_DIR}（不影响读取，只是改动后要重启才刷新）：${error?.message ?? error}`)
    }
    control.signal.addEventListener('abort', () => {
      try {
        watcher?.close()
      } catch {
        /* already closed */
      }
    }, { once: true })
    return provider
  })
}
