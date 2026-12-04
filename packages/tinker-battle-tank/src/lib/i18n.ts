type Locale = 'en' | 'zh-CN'

interface Messages {
  title: string
  onePlayer: string
  twoPlayers: string
  p1Controls: string
  p2Controls: string
  touchControls: string
  p1: string
  p2: string
  stage: string
  enemies: string
  lives: string
  score: string
  fire: string
  gameOver: string
  eagleDestroyed: string
  allDead: string
  allCleared: string
  player1: string
  player2: string
  pts: string
  total: string
  restart: string
  menu: string
  paused: string
  resume: string
}

const messages: Record<Locale, Messages> = {
  en: {
    title: 'BATTLE TANK',
    onePlayer: '1 PLAYER',
    twoPlayers: '2 PLAYERS',
    p1Controls: 'P1 · WASD / PAD · J FIRE',
    p2Controls: 'P2 · ARROWS / PAD · / FIRE',
    touchControls: 'P1 · DRAG TO MOVE · TAP FIRE',
    p1: 'P1',
    p2: 'P2',
    stage: 'STAGE',
    enemies: 'ENEMY',
    lives: 'LIVES',
    score: 'SCORE',
    fire: 'FIRE',
    gameOver: 'GAME OVER',
    eagleDestroyed: 'The eagle has fallen',
    allDead: 'All tanks destroyed',
    allCleared: 'Every stage cleared!',
    player1: 'PLAYER I',
    player2: 'PLAYER II',
    pts: 'PTS',
    total: 'TOTAL',
    restart: 'RESTART',
    menu: 'MENU',
    paused: 'PAUSED',
    resume: 'RESUME',
  },
  'zh-CN': {
    title: '坦克大战',
    onePlayer: '单人游戏',
    twoPlayers: '双人游戏',
    p1Controls: 'P1 · WASD / 手柄 · J 开火',
    p2Controls: 'P2 · 方向键 / 手柄 · / 开火',
    touchControls: 'P1 · 拖动移动 · 点击开火',
    p1: 'P1',
    p2: 'P2',
    stage: '关卡',
    enemies: '敌军',
    lives: '生命',
    score: '得分',
    fire: '开火',
    gameOver: '游戏结束',
    eagleDestroyed: '老鹰基地被摧毁',
    allDead: '所有坦克被消灭',
    allCleared: '全部关卡已通过！',
    player1: 'PLAYER I',
    player2: 'PLAYER II',
    pts: 'PTS',
    total: '合计',
    restart: '重新开始',
    menu: '主菜单',
    paused: '已暂停',
    resume: '继续游戏',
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

export function t(key: keyof Messages): string {
  return messages[locale][key]
}
