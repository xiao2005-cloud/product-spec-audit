/**
 * 输出语言。
 *
 * 中文默认：这套判据是从中文规格文档里长出来的，中文表述更紧。英文读者用
 * `--lang en`（脚本）、`SPEC_LANG=en`（环境变量）或 `_spec-config.json` 的
 * `locale.lang` 切换；插件卡片上的技能说明用 bundle 配置的 `lang`。
 *
 * 这里只做一件事：同一句话的中英两份里挑一份。不做机器翻译——
 * 「逐字截取」「口径之争」这类话机翻出来就变味，而判据差一个字就判错。
 *
 * 英文缺失时退回中文而不是报错：漏译一句不该让检查脚本崩掉，
 * 读者看到中文也仍能读懂规则号与行号。
 *
 * @module product-spec-audit/lib/i18n
 */

/** 支持的语言。 */
export const LANGS = ['zh', 'en']
/** 未指定时用哪种语言。 */
export const DEFAULT_LANG = 'zh'
/** 环境变量名：临时切换不用改文件。 */
export const LANG_ENV = 'SPEC_LANG'

/**
 * 每种语言额外接受的写法。表里没有的按语言码本身前缀匹配，
 * 所以加语言只要动 `LANGS`，这里不必跟着改。
 */
const LANG_ALIASES = {
  zh: ['zh', 'cn', 'chinese'],
  en: ['en', 'english'],
}

/** "zh-CN" / "ZH" / "cn" → 'zh'；无法识别返回 undefined（不静默当英文）。 */
export function normalizeLang(value) {
  if (typeof value !== 'string') return undefined
  const text = value.trim().toLowerCase()
  if (!text) return undefined
  for (const lang of LANGS) {
    const aliases = LANG_ALIASES[lang] ?? [lang]
    if (aliases.some((alias) => text.startsWith(alias))) return lang
  }
  return undefined
}

/** 「zh 或 en」——报错文案要跟着 `LANGS` 走，不能让提示与实现各说一套。 */
function langNames(sep = ' 或 ', sepEn = ' or ') {
  return { zh: LANGS.join(sep), en: LANGS.join(sepEn) }
}

/**
 * 语言优先级：`--lang` > `SPEC_LANG` > `_spec-config.json` 的 `locale.lang` > 中文。
 * 环境变量压过配置，是为了「在别人配好的目录里临时看一眼英文输出」不用改文件。
 */
export function resolveLang({ explicit, config, env = process.env } = {}) {
  return (
    normalizeLang(explicit) ??
    normalizeLang(env?.[LANG_ENV]) ??
    normalizeLang(config?.locale?.lang) ??
    DEFAULT_LANG
  )
}

/**
 * 解析 `--lang` 本身出错时的消息：这时还不知道用户要哪种语言（正是它写错了），
 * 所以两种语言一起给，不猜。
 */
function langError(zh, en) {
  return new Error(`${zh} / ${en}`)
}

/** 从 argv 里取走 `--lang`（`--lang en` 与 `--lang=en` 都认）。 */
export function takeLang(argv) {
  const args = [...argv]
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--lang') {
      const value = args[index + 1]
      if (value === undefined || value.startsWith('-')) {
        const names = langNames()
        throw langError(`--lang 后面缺少取值（${names.zh}）`, `--lang requires a value (${names.en})`)
      }
      const lang = normalizeLang(value)
      if (!lang) {
        const names = langNames()
        throw langError(`--lang 只认 ${names.zh}（收到「${value}」）`, `--lang accepts only ${names.en} (got "${value}")`)
      }
      return { lang, rest: args.filter((_, k) => k !== index && k !== index + 1) }
    }
    if (arg.startsWith('--lang=')) {
      const value = arg.slice('--lang='.length)
      const lang = normalizeLang(value)
      if (!lang) {
        const names = langNames()
        throw langError(`--lang 只认 ${names.zh}（收到「${value}」）`, `--lang accepts only ${names.en} (got "${value}")`)
      }
      return { lang, rest: args.filter((_, k) => k !== index) }
    }
  }
  return { lang: undefined, rest: args }
}

/**
 * 生成 `t(zh, en)`。语言为英文时取英文；没写英文就退回中文。
 * `t.lang` / `t.en` 供需要分支的少数地方用（例如「本次未查：…」这类拼接）。
 */
export function makeT(lang) {
  const useEn = lang === 'en'
  const t = (zh, en) => (useEn ? (en === undefined ? zh : en) : zh)
  t.lang = useEn ? 'en' : 'zh'
  t.en = useEn
  return t
}
