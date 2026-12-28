import Phaser from 'phaser'
import { COLORS } from './game/constants'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import { BootScene } from './game/scenes/BootScene'
import { GameScene } from './game/scenes/GameScene'
import { TitleScene } from './game/scenes/TitleScene'

registerI18n(
  { 'en-US': enUS, 'zh-CN': zhCN },
  {
    fonts:
      '"Avenir Next", "DIN Alternate", "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  },
)

const MAX_PIXEL_RATIO = 3

const parent = document.getElementById('game') as HTMLDivElement

function pixelRatio(): number {
  return Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)
}

/** The game size in device pixels, so the canvas stays sharp on HiDPI screens. */
function measure(): { width: number; height: number } {
  const ratio = pixelRatio()
  return {
    width: Math.max(1, Math.round(window.innerWidth * ratio)),
    height: Math.max(1, Math.round(window.innerHeight * ratio)),
  }
}

async function init(): Promise<void> {
  await initLanguage()
  const { width, height } = measure()

  const game = new Phaser.Game({
    type: Phaser.AUTO,
    width,
    height,
    parent,
    backgroundColor: COLORS.background,
    render: {
      antialias: true,
      antialiasGL: true,
      roundPixels: false,
    },
    scale: {
      // NONE is the only mode that honours `zoom`: the game renders in device
      // pixels and the canvas is scaled back down to CSS pixels. RESIZE would
      // stretch the canvas to the parent size and ignore the zoom entirely.
      mode: Phaser.Scale.NONE,
      zoom: 1 / pixelRatio(),
      expandParent: false,
    },
    scene: [BootScene, TitleScene, GameScene],
  })

  // The zoom has to follow the pixel ratio too, or moving the window to another
  // monitor would leave the canvas at the wrong CSS size.
  window.addEventListener('resize', () => {
    const ratio = pixelRatio()
    const next = measure()
    game.scale.setZoom(1 / ratio)
    game.scale.resize(next.width, next.height)
    // In NONE mode Phaser only rewrites the CSS size when the zoom is not 1,
    // so at pixel ratio 1 the canvas would keep its old on-screen size.
    game.canvas.style.width = `${next.width / ratio}px`
    game.canvas.style.height = `${next.height / ratio}px`
  })

  if (import.meta.env.DEV) {
    ;(window as unknown as { __typeShooter?: Phaser.Game }).__typeShooter = game
  }
}

void init()
