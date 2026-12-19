import { createI18n, type Locale } from 'tinker-share/lib/i18n'

interface Messages {
  level: string
}

const messages: Record<Locale, Messages> = {
  en: {
    level: 'Level',
  },
  'zh-CN': {
    level: '关卡',
  },
}

export const { t, initLanguage } = createI18n(messages)
