import Phaser from 'phaser'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import { BootScene } from './game/scenes/BootScene'
import { GameScene } from './game/scenes/GameScene'

registerI18n(
  { 'en-US': enUS, 'zh-CN': zhCN },
  {
    fonts:
      '"DIN Alternate", "Avenir Next Condensed", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Source Han Sans SC", sans-serif',
  },
)

async function init() {
  await initLanguage()

  new Phaser.Game({
    type: Phaser.WEBGL,
    width: window.innerWidth,
    height: window.innerHeight,
    parent: document.body,
    backgroundColor: '#060c16',
    render: {
      antialias: true,
      antialiasGL: true,
      roundPixels: false,
    },
    input: {
      activePointers: 2,
    },
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
    },
    scene: [BootScene, GameScene],
  })
}

init()
