import replaceAll from 'licia/replaceAll'
import startWith from 'licia/startWith'

type Locale = 'en' | 'zh-CN'

interface Messages {
  subtitle: string
  marathon: string
  versus: string
  score: string
  lines: string
  level: string
  hold: string
  next: string
  player1: string
  player2: string
  round: string
  wins: string
  best: string
  paused: string
  resume: string
  gameOver: string
  retry: string
  menu: string
  nextRound: string
  rematch: string
  tetris: string
  tSpin: string
  miniTSpin: string
  backToBack: string
  combo: string
  perfectClear: string
  garbageIncoming: string
  garbageCount: string
  rows: string
  single: string
  double: string
  triple: string
  playerWins: string
  matchWinner: string
  controlSolo: string
  controlP1: string
  controlP2: string
  gamepadHint: string
}

const messages: Record<Locale, Messages> = {
  en: {
    subtitle: 'Stack the blocks, clear the lines, outplay your rival',
    marathon: 'Marathon',
    versus: 'Versus',
    score: 'SCORE',
    lines: 'LINES',
    level: 'LEVEL',
    hold: 'HOLD',
    next: 'NEXT',
    player1: 'PLAYER 1',
    player2: 'PLAYER 2',
    round: 'ROUND',
    wins: 'WINS',
    best: 'BEST',
    paused: 'PAUSED',
    resume: 'Resume',
    gameOver: 'GAME OVER',
    retry: 'Retry',
    menu: 'Menu',
    nextRound: 'Next Round',
    rematch: 'Rematch',
    tetris: 'TETRIS',
    tSpin: 'T-SPIN',
    miniTSpin: 'MINI T-SPIN',
    backToBack: 'BACK-TO-BACK',
    combo: 'COMBO',
    perfectClear: 'PERFECT CLEAR',
    garbageIncoming: 'GARBAGE INCOMING',
    garbageCount: 'GARBAGE ' + '{count}',
    rows: '{count} ROWS',
    single: 'SINGLE',
    double: 'DOUBLE',
    triple: 'TRIPLE',
    playerWins: 'PLAYER {player} WINS THE ROUND',
    matchWinner: 'PLAYER {player} WINS THE MATCH',
    controlSolo:
      '← → move · ↓ soft drop · ↑/Space hard drop · Z turn left · X turn right · C hold',
    controlP1:
      '← → move · ↓ soft drop · ↑ hard drop · , turn left · . turn right · / hold',
    controlP2:
      'A D move · S soft drop · W hard drop · Q turn left · E turn right · Shift hold',
    gamepadHint:
      'D-pad move · ↑ hard drop · lower or left button turns left · right button turns right · LB+RB hold',
  },
  'zh-CN': {
    subtitle: '堆起方块、消掉整行，和对手一决高下',
    marathon: '单人闯关',
    versus: '双人对战',
    score: '得分',
    lines: '消行',
    level: '等级',
    hold: '暂存',
    next: '预告',
    player1: '玩家 1',
    player2: '玩家 2',
    round: '回合',
    wins: '胜场',
    best: '最高分',
    paused: '已暂停',
    resume: '继续游戏',
    gameOver: '游戏结束',
    retry: '再来一局',
    menu: '主菜单',
    nextRound: '下一回合',
    rematch: '再战一场',
    tetris: 'TETRIS',
    tSpin: 'T-SPIN',
    miniTSpin: 'MINI T-SPIN',
    backToBack: '连续得分',
    combo: '连击',
    perfectClear: '全消',
    garbageIncoming: '垃圾来袭',
    garbageCount: '垃圾 ' + '{count}',
    rows: '{count} 行',
    single: '单行',
    double: '双行',
    triple: '三行',
    playerWins: '{player} 赢下本回合',
    matchWinner: '{player} 赢得整场比赛',
    controlSolo: '← → 移动 · ↓ 软降 · ↑/空格 硬降 · Z 左旋 · X 右旋 · C 暂存',
    controlP1: '← → 移动 · ↓ 软降 · ↑ 硬降 · , 左旋 · . 右旋 · / 暂存',
    controlP2: 'A D 移动 · S 软降 · W 硬降 · Q 左旋 · E 右旋 · Shift 暂存',
    gamepadHint:
      '十字键移动 · ↑ 硬降 · 下方或左侧键左旋 · 右侧键右旋 · LB+RB 暂存',
  },
}

function detectLocaleFallback(): Locale {
  const locale = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase()
  return startWith(locale, 'zh') ? 'zh-CN' : 'en'
}

let locale: Locale = detectLocaleFallback()

export async function initLanguage(): Promise<void> {
  if (typeof tinker === 'undefined') return
  try {
    const language = await tinker.getLanguage()
    locale = language === 'zh-CN' ? 'zh-CN' : 'en'
  } catch {
    // Keep Intl locale fallback already applied at module load.
  }
}

export function t(key: keyof Messages): string {
  return messages[locale][key]
}

/** Replaces {placeholders} in a message with the given values. */
export function tf(
  key: keyof Messages,
  values: Record<string, string>,
): string {
  return Object.entries(values).reduce(
    (text, [name, value]) => replaceAll(text, '{' + name + '}', value),
    messages[locale][key],
  )
}

export function getFontFamily(): string {
  return locale === 'zh-CN'
    ? '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif'
    : '"Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "Varela Round", "Nunito", "Trebuchet MS", "Helvetica Neue", Arial, sans-serif'
}
