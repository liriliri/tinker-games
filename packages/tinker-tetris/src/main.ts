import Phaser from 'phaser'
import { BootScene } from './scenes/BootScene'
import { MenuScene } from './scenes/MenuScene'
import { GameScene } from './scenes/GameScene'
import { bindRenderScale } from './lib/scale'
import { DESIGN_HEIGHT, DESIGN_WIDTH } from './lib/layout'
import { initLanguage } from './lib/i18n'
import { toCss } from './lib/util'
import { COLORS } from './ui/constants'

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
    // Sound is synthesised with the Web Audio API, so Phaser needs no
    // audio context of its own.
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
