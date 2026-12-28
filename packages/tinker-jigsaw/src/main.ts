import Phaser from 'phaser'
import { COLORS } from './game/constants'
import { GalleryScene } from './game/scenes/GalleryScene'
import { GameScene } from './game/scenes/GameScene'
import { FIELD_WIDTH, GAME_HEIGHT } from './lib/layout'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import { bindRenderScale } from './lib/scale'

registerI18n(
  { 'en-US': enUS, 'zh-CN': zhCN },
  {
    fonts: {
      'en-US':
        '"Iowan Old Style", Palatino, "Palatino Linotype", "Songti SC", serif',
      'zh-CN':
        '"Songti SC", "STSong", "Source Han Serif SC", "Noto Serif SC", "PingFang SC", serif',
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
    backgroundColor: COLORS.page,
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
    scene: [GalleryScene, GameScene],
  })
}

init()
