import Phaser from 'phaser'
import { BootScene } from './game/scenes/BootScene'
import { MenuScene } from './game/scenes/MenuScene'
import { GameScene } from './game/scenes/GameScene'
import { bindRenderScale } from './lib/scale'
import { DESIGN_HEIGHT, DESIGN_WIDTH } from './lib/layout'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import { toCss } from './lib/util'
import { COLORS } from './ui/constants'

registerI18n(
  { 'en-US': enUS, 'zh-CN': zhCN },
  {
    fonts: {
      'en-US':
        '"Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "Varela Round", "Nunito", "Trebuchet MS", "Helvetica Neue", Arial, sans-serif',
      'zh-CN':
        '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif',
    },
  },
)

async function init() {
  await initLanguage()

  new Phaser.Game({
    type: Phaser.AUTO,
    width: DESIGN_WIDTH,
    height: DESIGN_HEIGHT,
    parent: document.body,
    backgroundColor: toCss(COLORS.background),
    render: {
      antialias: true,
      antialiasGL: true,
      roundPixels: false,
    },
    // Sound comes from Howler, so Phaser needs no audio context of its own.
    audio: {
      noAudio: true,
    },
    // Phaser keeps the gamepad plugin off unless it is asked for.
    input: {
      gamepad: true,
    },
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    callbacks: {
      postBoot: (game) => {
        bindRenderScale(game)
      },
    },
    scene: [BootScene, MenuScene, GameScene],
  })
}

init()
