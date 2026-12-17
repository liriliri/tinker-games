import type { Species } from 'tinker-share/models/fish'

type Locale = 'en' | 'zh-CN'

interface Messages {
  title: string
  evolved: string
  hint: string
  controls: string
  start: string
  pause: string
  paused: string
  resume: string
  lost: string
  won: string
  retry: string
  best: string
  score: string
  eaten: string
  sound: string
  goal: string
  species: Record<Species, string>
}

const messages: Record<Locale, Messages> = {
  en: {
    title: 'Hungry Fish',
    evolved: 'Evolved into ',
    species: {
      tetra: 'Tetra',
      butterfly: 'Butterflyfish',
      puffer: 'Puffer',
      lion: 'Lionfish',
      sword: 'Swordfish',
      shark: 'Shark',
    },
    hint: 'Eat smaller fish · Evolve into a shark',
    controls: 'Move with mouse, touch or arrow keys',
    start: 'Dive in',
    pause: 'Pause',
    paused: 'Paused',
    resume: 'Resume',
    lost: 'Game over',
    won: 'King of the reef!',
    retry: 'Play again',
    best: 'Best',
    score: 'Score',
    eaten: 'Fish eaten',
    sound: 'Sound',
    goal: 'Grow to 100 cm · Avoid red markers',
  },
  'zh-CN': {
    title: '大鱼吃小鱼',
    evolved: '进化为',
    species: {
      tetra: '灯鱼',
      butterfly: '蝶鱼',
      puffer: '河豚',
      lion: '狮子鱼',
      sword: '剑鱼',
      shark: '鲨鱼',
    },
    hint: '从小灯鱼进化成鲨鱼',
    controls: '移动鼠标、触屏拖动或按方向键游动',
    start: '开始游戏',
    pause: '暂停',
    paused: '已暂停',
    resume: '继续游戏',
    lost: '游戏结束',
    won: '称霸海底！',
    retry: '再玩一次',
    best: '最高分',
    score: '得分',
    eaten: '吞食',
    sound: '音效',
    goal: '长到 100 cm 称霸海底 · 躲开红标鱼',
  },
}

function detectLocaleFallback(): Locale {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase()
  return locale.startsWith('zh') ? 'zh-CN' : 'en'
}

let locale: Locale = detectLocaleFallback()

export async function initLanguage(): Promise<void> {
  if (typeof tinker === 'undefined') return
  try {
    const language = await tinker.getLanguage()
    locale = language === 'zh-CN' ? 'zh-CN' : 'en'
  } catch {
    // Keep the Intl locale fallback already applied at module load.
  }
}

export function t(key: Exclude<keyof Messages, 'species'>): string {
  return messages[locale][key]
}

export function speciesName(kind: Species): string {
  return messages[locale].species[kind]
}
