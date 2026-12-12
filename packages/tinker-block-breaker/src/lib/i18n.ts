import clamp from 'licia/clamp'
import startWith from 'licia/startWith'

type Locale = 'en' | 'zh-CN'

interface Messages {
  title: string
  subtitle: string
  play: string
  settings: string
  best: string
  score: string
  stage: string
  lives: string
  world1: string
  world2: string
  gameOver: string
  youWin: string
  continue: string
  menu: string
  levelClear: string
  secretStage: string
  pause: string
  resume: string
  newBest: string
  controls: string
  launch: string
  startStage: string
  soundOn: string
  soundOff: string
  help: string
  helpBricks: string
  helpPowerUps: string
  back: string
  guardian: string
  extraLife: string
  shattered: string
  bonusSurvivor: string
  bonusCompletion: string
  bonusOneMinute: string
  bonusTwoMinute: string
  bonusGuardian: string
  powerDivide: string
  powerEight: string
  powerBlaster: string
  powerSlow: string
  powerFast: string
  powerAttach: string
  powerTwin: string
  powerMini: string
  powerGrow: string
  powerLaser: string
  powerPhantom: string
  powerCatcher: string
  powerLife: string
  powerFlash: string
  powerX2: string
  powerX3: string
  helpBricksText: string
  helpPowerUpsText: string
  guardian1: string
  guardian2: string
  guardian3: string
  guardian4: string
  guardian5: string
  guardian6: string
  guardian7: string
  guardian8: string
  guardian9: string
  guardian10: string
}

const messages: Record<Locale, Messages> = {
  en: {
    title: 'BLOCK BREAKER',
    subtitle: 'Smash the rainbow wall, stage after stage',
    play: 'Play',
    settings: 'Settings',
    best: 'BEST',
    score: 'SCORE',
    stage: 'STAGE',
    lives: 'LIVES',
    world1: 'LIGHT WORLD',
    world2: 'SHADOW WORLD',
    gameOver: 'GAME OVER',
    youWin: 'ALL 200 STAGES CLEARED',
    continue: 'Continue',
    menu: 'Menu',
    levelClear: 'STAGE CLEAR',
    secretStage: 'SECRET STAGE',
    pause: 'Paused',
    resume: 'Resume',
    newBest: 'NEW BEST',
    controls: 'Move to steer · tap or Space to launch and fire · P pauses',
    launch: 'TAP TO LAUNCH',
    startStage: 'START STAGE',
    soundOn: 'Sound on',
    soundOff: 'Sound off',
    help: 'How to play',
    helpBricks: 'Bricks',
    helpPowerUps: 'Power-ups',
    back: 'Back',
    guardian: 'GUARDIAN',
    extraLife: 'EXTRA LIFE',
    shattered: 'PADDLE SHATTERED',
    bonusSurvivor: 'No life lost',
    bonusCompletion: 'Everything destroyed',
    bonusOneMinute: 'Under one minute',
    bonusTwoMinute: 'Under two minutes',
    bonusGuardian: 'Guardian defeated',
    powerDivide: 'TRIPLE BALLS',
    powerEight: 'EIGHT BALLS',
    powerBlaster: 'BURNING BALLS',
    powerSlow: 'SLOW BALLS',
    powerFast: 'FAST BALLS',
    powerAttach: 'MAGNET PADDLE',
    powerTwin: 'TWIN PADDLE',
    powerMini: 'SMALL PADDLE',
    powerGrow: 'BIG PADDLE',
    powerLaser: 'LASERS',
    powerPhantom: 'GHOST PADDLE',
    powerCatcher: 'SAFETY FIELD',
    powerLife: 'EXTRA LIFE',
    powerFlash: 'CRITTERS ZAPPED',
    powerX2: 'SCORE x2',
    powerX3: 'SCORE x3',
    helpBricksText: [
      'Coloured brick — one hit, 50 points',
      'Steel brick — two hits, 10 + 50',
      'Green X brick — cannot be broken',
      'Phantom brick — fades out and comes back, no points',
      'Red bomb — breaks every brick around it',
      'Purple plague — grows new bricks around it',
      'Gold brick — 250 points',
      'Star brick — shows up for a few seconds. Hit it to enter the secret stage',
      'Critters deflect the ball. Smash them with the paddle or a laser',
      'Guardian — waits every 20th stage. Hit it until it breaks',
    ].join('\n'),
    helpPowerUpsText: [
      'D — every ball splits into three',
      '8 — every ball splits into eight',
      'B — burning balls go straight through bricks',
      'S / F — slower / faster balls',
      'A — balls stick to the paddle until you launch',
      'G / M — bigger / smaller paddle',
      'T — twin paddle with a gap in the middle',
      'P — a ghost paddle trails behind you',
      'L — fire lasers with the action button',
      'C — a field at the bottom saves three balls',
      '\u2605 — extra life',
      '\u26A1 — destroys every critter',
      '2x / 3x — score multiplier for 20 seconds, stacks',
    ].join('\n'),
    guardian1: 'PRISM WARDEN',
    guardian2: 'GLASS SENTINEL',
    guardian3: 'NEON KEEPER',
    guardian4: 'IRON HALO',
    guardian5: 'VOID WATCHER',
    guardian6: 'STORM CROWN',
    guardian7: 'EMBER TYRANT',
    guardian8: 'FROST MONARCH',
    guardian9: 'ECLIPSE ENGINE',
    guardian10: 'RAINBOW OVERLORD',
  },
  'zh-CN': {
    title: '打砖块',
    subtitle: '击碎彩虹砖墙，一关接一关',
    play: '开始游戏',
    settings: '设置',
    best: '最高分',
    score: '得分',
    stage: '关卡',
    lives: '生命',
    world1: '光明世界',
    world2: '暗影世界',
    gameOver: '游戏结束',
    youWin: '200 关全部通关',
    continue: '继续',
    menu: '主菜单',
    levelClear: '过关',
    secretStage: '隐藏关',
    pause: '已暂停',
    resume: '继续游戏',
    newBest: '新纪录',
    controls: '移动控制挡板 · 点击或空格发球和开火 · P 暂停',
    launch: '点击发球',
    startStage: '起始关卡',
    soundOn: '声音：开',
    soundOff: '声音：关',
    help: '玩法说明',
    helpBricks: '砖块',
    helpPowerUps: '道具',
    back: '返回',
    guardian: '守护者',
    extraLife: '生命 +1',
    shattered: '挡板被击碎',
    bonusSurvivor: '本关未失命',
    bonusCompletion: '全灭所有砖块与小怪',
    bonusOneMinute: '一分钟内过关',
    bonusTwoMinute: '两分钟内过关',
    bonusGuardian: '击败守护者',
    powerDivide: '球一分为三',
    powerEight: '球一分为八',
    powerBlaster: '烈焰球',
    powerSlow: '球速变慢',
    powerFast: '球速变快',
    powerAttach: '磁力挡板',
    powerTwin: '双挡板',
    powerMini: '挡板缩小',
    powerGrow: '挡板加长',
    powerLaser: '激光',
    powerPhantom: '幽灵挡板',
    powerCatcher: '底部护盾',
    powerLife: '生命 +1',
    powerFlash: '小怪全灭',
    powerX2: '得分 x2',
    powerX3: '得分 x3',
    helpBricksText: [
      '彩色砖 — 一击即碎，50 分',
      '钢砖 — 需要两击，10 + 50 分',
      '绿色 X 砖 — 无法击碎',
      '幻影砖 — 消失后还会回来，不计分',
      '红色炸弹 — 炸掉周围所有砖块',
      '紫色瘟疫 — 在周围长出新砖',
      '金砖 — 250 分',
      '五角星砖 — 只出现几秒，击中即可进入隐藏关',
      '小怪会偏转弹球，可用挡板撞碎或用激光消灭',
      '守护者 — 每 20 关出现一次，把它撞碎即可过关',
    ].join('\n'),
    helpPowerUpsText: [
      'D — 每个球一分为三',
      '8 — 每个球一分为八',
      'B — 烈焰球直接穿透砖块',
      'S / F — 球速变慢 / 变快',
      'A — 球会吸附在挡板上，按发球键放出',
      'G / M — 挡板加长 / 缩小',
      'T — 双挡板，中间有空隙',
      'P — 身后拖着一个幽灵挡板',
      'L — 按发球键发射激光',
      'C — 底部护盾可救回三个球',
      '\u2605 — 生命 +1',
      '\u26A1 — 消灭所有小怪',
      '2x / 3x — 20 秒内得分翻倍 / 三倍，可叠加',
    ].join('\n'),
    guardian1: '棱镜守卫',
    guardian2: '琉璃哨兵',
    guardian3: '霓虹看守',
    guardian4: '铁环',
    guardian5: '虚空观察者',
    guardian6: '风暴之冠',
    guardian7: '余烬暴君',
    guardian8: '霜之君主',
    guardian9: '日蚀引擎',
    guardian10: '彩虹霸主',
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

type GuardianKey =
  | 'guardian1'
  | 'guardian2'
  | 'guardian3'
  | 'guardian4'
  | 'guardian5'
  | 'guardian6'
  | 'guardian7'
  | 'guardian8'
  | 'guardian9'
  | 'guardian10'

/** The name of the guardian on a stage, counted from 1 for stage 20. */
export function guardianName(tier: number): string {
  const index = clamp(Math.round(tier), 1, 10)
  const key = ('guardian' + index) as GuardianKey
  return messages[locale][key]
}

export function getFontFamily(): string {
  return locale === 'zh-CN'
    ? '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif'
    : '"Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "Varela Round", "Nunito", "Trebuchet MS", "Helvetica Neue", Arial, sans-serif'
}
