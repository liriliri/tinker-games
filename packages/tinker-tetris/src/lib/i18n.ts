import replaceAll from 'licia/replaceAll'
import startWith from 'licia/startWith'

type Locale = 'en' | 'zh-CN'

interface Messages {
  title: string
  subtitle: string
  marathon: string
  versus: string
  howToPlay: string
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
  soloControls: string
  versusControls: string
  controlP1: string
  controlP2: string
  soundOn: string
  soundOff: string
}

const messages: Record<Locale, Messages> = {
  en: {
    title: 'TETRIS',
    subtitle: 'Stack the blocks, clear the lines, outplay your rival',
    marathon: 'Marathon',
    versus: 'Versus',
    howToPlay: 'How to Play',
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
    soloControls:
      'Arrows move / soft drop - Up or X rotate - Z rotate back - C hold - Space hard drop',
    versusControls:
      'Player 1: arrows, X, Z, C, Space - Player 2: A D S, W, Q, E, Shift',
    controlP1: 'P1: arrows + Z X C + Space',
    controlP2: 'P2: A D S + W Q E + Shift',
    soundOn: 'Sound on',
    soundOff: 'Sound off',
  },
  'zh-CN': {
    title: '俄罗斯方块',
    subtitle: '堆起方块、消掉整行，和对手一决高下',
    marathon: '单人闯关',
    versus: '双人对战',
    howToPlay: '玩法说明',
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
    soloControls:
      '方向键移动 / 软降 - 方向键上或 X 顺时针 - Z 逆时针 - C 暂存 - 空格硬降',
    versusControls:
      '玩家 1：方向键 + X Z C + 空格 - 玩家 2：A D S + W Q E + Shift',
    controlP1: 'P1：方向键 + Z X C + 空格',
    controlP2: 'P2：A D S + W Q E + Shift',
    soundOn: '音效开',
    soundOff: '音效关',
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
