import Phaser from 'phaser'
import { BootScene } from './game/scenes/BootScene'
import { MenuScene } from './game/scenes/MenuScene'
import { GameScene } from './game/scenes/GameScene'
import { bindRenderScale } from './lib/scale'
import { FIELD_WIDTH, GAME_HEIGHT } from './lib/layout'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'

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
    width: FIELD_WIDTH,
    height: GAME_HEIGHT,
    parent: document.body,
    backgroundColor: '#faf8ef',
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
    scene: [BootScene, MenuScene, GameScene],
  })
}

init()
