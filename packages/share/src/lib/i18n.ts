import I18n from 'licia/I18n'

/**
 * The shared i18n runtime. A game hands its two message tables over once, at
 * startup, and every `t()` in that game's bundle reads from this one runtime.
 *
 * The lookup comes from licia's `I18n`, which also understands dotted
 * paths (`'species.tetra'`) and fallback chains (`t(['a.b', 'c'])`).
 */

/** The two languages every game ships. */
export type Locale = 'en-US' | 'zh-CN'

/** The font stack per locale. One string means the same font everywhere. */
export interface FontStacks {
  'en-US': string
  'zh-CN': string
}

export interface I18nOptions {
  fonts?: FontStacks | string
}

/** The locale the browser reports, before Tinker gets a say. */
export function detectLocaleFallback(): Locale {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase()
  return locale.startsWith('zh') ? 'zh-CN' : 'en-US'
}

/** The language Tinker reports, or the browser's when there is no bridge. */
export async function detectLocale(): Promise<Locale> {
  if (typeof tinker !== 'undefined') {
    try {
      const language = await tinker.getLanguage()
      if (typeof language === 'string') {
        return language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en-US'
      }
    } catch {
      // No Tinker bridge in a browser; the browser language stands.
    }
  }
  return detectLocaleFallback()
}

type Tables = { 'en-US': object; 'zh-CN': object }

let engine: I18n | undefined
let tables: Tables | undefined
let options: I18nOptions = {}
let active: Locale = detectLocaleFallback()

/**
 * Hand this runtime a game's copy. A game calls it once, from its entry
 * point, before anything asks for a message.
 */
export function registerI18n(
  next: Tables,
  nextOptions: I18nOptions = {},
): void {
  tables = next
  options = nextOptions
  engine = new I18n(active, next)
}

/** Switch to a locale. */
export function setLocale(locale: Locale): void {
  active = locale
  engine?.locale(locale)
}

/** Ask Tinker for the language and switch to it. */
export async function initLanguage(): Promise<void> {
  setLocale(await detectLocale())
}

/**
 * The message for a key. `{{name}}` placeholders are filled in when the
 * values are given.
 */
export function t(key: string, data?: Record<string, string | number>): string {
  if (!engine) return ''
  const value = engine.t(key, data)
  return typeof value === 'string' ? value : ''
}

/** The same as `t`, with the placeholder values required. */
export function tf(key: string, data: Record<string, string | number>): string {
  return t(key, data)
}

/** The whole table for the active locale. */
export function table<T = Record<string, string>>(): T {
  return (tables ? tables[active] : {}) as unknown as T
}

/** The font stack for the active locale. */
export function getFontFamily(): string {
  const fonts = options.fonts
  if (!fonts) return ''
  return typeof fonts === 'string' ? fonts : fonts[active]
}

/** The locale in use. */
export function locale(): Locale {
  return active
}
