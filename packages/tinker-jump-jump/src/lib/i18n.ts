import { createI18n, type Locale } from 'tinker-share/lib/i18n'

interface Messages {
  score: string
  best: string
  hint: string
  gameOver: string
  playAgain: string
  newBest: string
}

const messages: Record<Locale, Messages> = {
  en: {
    score: 'Score',
    best: 'Best',
    hint: 'Hold to charge · Release to jump',
    gameOver: 'Game Over',
    playAgain: 'Play Again',
    newBest: 'New best',
  },
  'zh-CN': {
    score: '分数',
    best: '最佳',
    hint: '长按蓄力 · 松手起跳',
    gameOver: '游戏结束',
    playAgain: '再玩一次',
    newBest: '新纪录',
  },
}

export const { t, initLanguage } = createI18n(messages)
