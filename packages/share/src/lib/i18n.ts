import I18n from 'licia/I18n'

/**
 * The shared i18n runtime. The message tables stay in the game — they are
 * that game's copy — so only the part that never differs lives here: how
 * the locale is detected, how Tinker hands the language over, and how a
 * message is looked up.
 *
 * The lookup comes from licia's `I18n`, which also understands dotted
 * paths (`'species.tetra'`) and fallback chains (`t(['a.b', 'c'])`).
 */

/** The two languages every game ships. */
export type Locale = 'en' | 'zh-CN'

/** The message keys whose value is a plain string. */
type MessageKey<T> = Extract<
  {
    [K in keyof T]: T[K] extends string ? K : never
  }[keyof T],
  string
>

/** The font stack per locale. One string means the same font everywhere. */
export interface FontStacks {
  en: string
  'zh-CN': string
}

export interface I18nOptions {
  fonts?: FontStacks | string
}

/** The locale the browser reports, before Tinker gets a say. */
export function detectLocaleFallback(): Locale {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase()
  return locale.startsWith('zh') ? 'zh-CN' : 'en'
}

/** The language Tinker reports, or the browser's when there is no bridge. */
export async function detectLocale(): Promise<Locale> {
  if (typeof tinker !== 'undefined') {
    try {
      const language = await tinker.getLanguage()
      if (typeof language === 'string') {
        return language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
      }
    } catch {
      // No Tinker bridge in a browser; the browser language stands.
    }
  }
  return detectLocaleFallback()
}

/**
 * The runtime behind one game's message tables.
 *
 * `t` fills `{{name}}` placeholders when it is given the values, so
 * `tf` is the same call with the values required.
 */
export function createI18n<T extends object>(
  tables: { en: T; 'zh-CN': T },
  options: I18nOptions = {},
) {
  const engine = new I18n(detectLocaleFallback(), tables)
  let active: Locale = detectLocaleFallback()

  const setLocale = (locale: Locale) => {
    active = locale
    engine.locale(locale)
  }

  const t = (
    key: MessageKey<T>,
    data?: Record<string, string | number>,
  ): string => engine.t(key, data)

  const tf = (
    key: MessageKey<T>,
    data: Record<string, string | number>,
  ): string => engine.t(key, data)

  const table = (): T => tables[active]

  const initLanguage = async (): Promise<void> => {
    setLocale(await detectLocale())
  }

  const getFontFamily = (): string => {
    const fonts = options.fonts
    if (!fonts) return ''
    return typeof fonts === 'string' ? fonts : fonts[active]
  }

  return {
    t,
    tf,
    table,
    setLocale,
    initLanguage,
    getFontFamily,
    get locale() {
      return active
    },
  }
}
