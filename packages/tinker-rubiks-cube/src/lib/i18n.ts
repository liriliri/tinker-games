import { createI18n, type Locale } from 'tinker-share/lib/i18n'

interface Messages {
  sizeLabel: string
  scramble: string
  hint: string
  hintStop: string
  best: string
  movesLabel: string
  webglError: string
  cubeLabel: string
  confirmScrambleTitle: string
  confirmSizeTitle: string
  confirmCancel: string
  confirmOk: string
}

const messages: Record<Locale, Messages> = {
  en: {
    sizeLabel: '{{n}}',
    scramble: 'Scramble',
    hint: 'Auto-solve',
    hintStop: 'Stop auto-solve',
    best: 'Best {{time}}',
    movesLabel: 'Moves',
    webglError:
      'This browser cannot run WebGL, so the cube cannot be shown. Try a newer Chrome, Edge, or Safari, or turn on hardware acceleration.',
    cubeLabel: "Rubik's Cube",
    confirmScrambleTitle: 'Scramble and lose progress?',
    confirmSizeTitle: 'Change size and lose progress?',
    confirmCancel: 'Cancel',
    confirmOk: 'Confirm',
  },
  'zh-CN': {
    sizeLabel: '{{n}}',
    scramble: '打乱',
    hint: '自动还原',
    hintStop: '停止还原',
    best: '最佳 {{time}}',
    movesLabel: '步数',
    webglError:
      '当前浏览器不支持 WebGL，无法显示 3D 魔方。请换用新版 Chrome / Edge / Safari，或在设置里开启硬件加速。',
    cubeLabel: '魔方',
    confirmScrambleTitle: '打乱并放弃当前进度？',
    confirmSizeTitle: '切换阶数并放弃当前进度？',
    confirmCancel: '取消',
    confirmOk: '确认',
  },
}

export const { t, initLanguage } = createI18n(messages)
