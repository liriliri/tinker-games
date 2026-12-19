import { createI18n, type Locale } from 'tinker-share/lib/i18n'

interface Messages {
  youWin: string
  gameOver: string
  selectLevel: string
  level_beginner: string
  level_intermediate: string
  level_expert: string
}

const messages: Record<Locale, Messages> = {
  en: {
    youWin: 'You win!',
    gameOver: 'Game over!',
    selectLevel: 'Select Level',
    level_beginner: 'Beginner',
    level_intermediate: 'Intermediate',
    level_expert: 'Expert',
  },
  'zh-CN': {
    youWin: '你赢了！',
    gameOver: '游戏结束！',
    selectLevel: '选择难度',
    level_beginner: '初级',
    level_intermediate: '中级',
    level_expert: '高级',
  },
}

export const { t, initLanguage, getFontFamily } = createI18n(messages, {
  fonts: {
    en: '"Helvetica Neue", Arial, sans-serif',
    'zh-CN':
      '"PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif',
  },
})
