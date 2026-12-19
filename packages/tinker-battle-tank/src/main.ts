import { Game } from './game/game'
import { preloadEagleModel } from './game/models'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import './ui/style.css'

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

const TITLE_BANNER = 'images/title_banner.png'

function preloadImage(src: string) {
  return new Promise<void>((resolve) => {
    const image = new Image()
    image.onload = () => resolve()
    image.onerror = () => resolve()
    image.src = src
  })
}

function revealApp() {
  // Wait one frame so the menu layout / banner can paint under the boot screen.
  requestAnimationFrame(() => {
    document.body.classList.remove('is-booting')
  })
}

async function init() {
  await Promise.all([
    initLanguage(),
    preloadImage(TITLE_BANNER),
    preloadEagleModel(),
  ])

  const game = new Game()
  game.start()

  if (import.meta.env.DEV) {
    ;(window as unknown as { __battleTank?: Game }).__battleTank = game
  }

  revealApp()
}

init()
