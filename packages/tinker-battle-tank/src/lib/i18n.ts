type Locale = 'en' | 'zh-CN'

interface Messages {
  title: string
  onePlayer: string
  twoPlayers: string
  p1Controls: string
  p2Controls: string
  playerOne: string
  playerTwo: string
  p1: string
  p2: string
  stage: string
  enemies: string
  lives: string
  score: string
  stageClear: string
  gameOver: string
  eagleDestroyed: string
  allDead: string
  allCleared: string
  nextStage: string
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
    p1Controls: 'P1 · WASD MOVE · J FIRE',
    p2Controls: 'P2 · ARROWS MOVE · / FIRE',
    playerOne: 'PLAYER 1',
    playerTwo: 'PLAYER 2',
    p1: 'P1',
    p2: 'P2',
    stage: 'STAGE',
    enemies: 'ENEMY',
    lives: 'LIVES',
    score: 'SCORE',
    stageClear: 'STAGE CLEAR',
    gameOver: 'GAME OVER',
    eagleDestroyed: 'The eagle has fallen',
    allDead: 'All tanks destroyed',
    allCleared: 'Every stage cleared!',
    nextStage: 'NEXT STAGE',
    restart: 'RESTART',
    menu: 'MENU',
    paused: 'PAUSED',
    resume: 'RESUME',
  },
  'zh-CN': {
    title: '坦克大战',
    onePlayer: '单人游戏',
    twoPlayers: '双人游戏',
    p1Controls: 'P1 · WASD 移动 · J 开火',
    p2Controls: 'P2 · 方向键移动 · / 开火',
    playerOne: '玩家 1',
    playerTwo: '玩家 2',
    p1: 'P1',
    p2: 'P2',
    stage: '关卡',
    enemies: '敌军',
    lives: '生命',
    score: '得分',
    stageClear: '过关',
    gameOver: '游戏结束',
    eagleDestroyed: '老鹰基地被摧毁',
    allDead: '所有坦克被消灭',
    allCleared: '全部关卡已通过！',
    nextStage: '下一关',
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
