import {
  registerI18n,
  initLanguage,
  locale,
  table,
  t,
} from 'tinker-share/lib/i18n'
import en from '../i18n/en-US.json'
import zh from '../i18n/zh-CN.json'
registerI18n({ 'en-US': en, 'zh-CN': zh })

export async function initLocale() {
  await initLanguage()
  document.documentElement.lang = locale()
}

// Driver codes, telemetry and team names pass through without translation.
export function label(text: string) {
  const labels = table<Record<string, string>>()
  return Object.hasOwn(labels, text) ? labels[text] : text
}

export function message(
  key: keyof typeof en,
  values: Record<string, string | number>,
) {
  return t(key, values)
}
