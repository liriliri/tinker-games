import isStr from 'licia/isStr'
import startWith from 'licia/startWith'
import strTpl from 'licia/strTpl'

type Locale = 'en' | 'zh-CN'

const messages = {
  en: {
    title: 'type shooter',
    newGame: 'new game',
    settings: 'settings',
    about: 'about',
    resume: 'resume',
    back: 'back',
    backToTitle: 'back to title',
    sound: 'sound',
    music: 'music',
    settingsTitle: 'settings',
    pausedTitle: 'game paused',
    finalScore: 'final score',
    youReached: 'you reached',
    accuracy: 'accuracy',
    longestStreak: 'longest streak',
    newPersonalBest: 'new personal best',
    wave: 'wave',
    waveClear: 'wave {{n}} clear',
    score: 'score',
    hint: 'type the words to shoot!\nenter for emp',
    credits: 'a typing shooter inspired by ztype\nbuilt with phaser 3',
  },
  'zh-CN': {
    title: 'type shooter',
    newGame: '新游戏',
    settings: '设置',
    about: '关于',
    resume: '继续',
    back: '返回',
    backToTitle: '回到标题',
    sound: '音效',
    music: '音乐',
    settingsTitle: '设置',
    pausedTitle: '游戏暂停',
    finalScore: '最终得分',
    youReached: '到达波次',
    accuracy: '准确率',
    longestStreak: '最长连击',
    newPersonalBest: '刷新个人最佳',
    wave: '波次',
    waveClear: '第 {{n}} 波 清空',
    score: '得分',
    hint: '敲出单词即可射击！\n回车释放电磁脉冲',
    credits: '灵感来自 ztype 的打字射击游戏\n基于 phaser 3 构建',
  },
}

type MessageKey = keyof typeof messages.en

function detectLocaleFallback(): Locale {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase()
  return startWith(locale, 'zh') ? 'zh-CN' : 'en'
}

let locale: Locale = detectLocaleFallback()

export async function initLanguage(): Promise<void> {
  if (typeof tinker === 'undefined') return
  try {
    const language = await tinker.getLanguage()
    if (isStr(language)) {
      locale = startWith(language.toLowerCase(), 'zh') ? 'zh-CN' : 'en'
    }
  } catch {
    // Keep Intl locale fallback.
  }
}

export function t(key: MessageKey): string {
  return messages[locale][key]
}

export function tf(
  key: MessageKey,
  vars: Record<string, string | number>,
): string {
  return strTpl(messages[locale][key], vars)
}

export function getFontFamily(): string {
  return '"Avenir Next", "DIN Alternate", "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif'
}
