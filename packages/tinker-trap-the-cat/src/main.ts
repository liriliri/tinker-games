import Phaser from 'phaser'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import { GAME_HEIGHT, GAME_WIDTH } from './lib/layout'
import { GameScene } from './game/scenes/GameScene'
import { bindRenderScale } from './lib/scale'

registerI18n(
  { 'en-US': enUS, 'zh-CN': zhCN },
  {
    fonts: {
      'en-US': '"Helvetica Neue", Arial, sans-serif',
      'zh-CN':
        '"PingFang SC", "Microsoft YaHei", "Helvetica Neue", Arial, sans-serif',
    },
  },
)

async function init() {
  await initLanguage()

  new Phaser.Game({
    type: Phaser.AUTO,
    width: GAME_WIDTH,
    height: GAME_HEIGHT,
    parent: document.body,
    backgroundColor: '#ffffff',
    render: {
      antialias: true,
      antialiasGL: true,
      roundPixels: false,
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
    scene: [GameScene],
  })
}

init()
