import { initLanguage, locale, registerI18n } from 'tinker-share/lib/i18n'
import type { Engine } from './game/game'
import type { FrontEndConfig } from './game/types'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import { installAudit, installDiagnostics } from './lib/debug'
import { GameUI } from './ui/gameUI'
import './ui/style.css'

declare global {
  interface Window {
    FORMULA_ENGINE?: Engine
  }
}

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

async function init() {
  installAudit()
  await initLanguage()
  document.documentElement.lang = locale()

  const root = document.getElementById('game')
  if (!root)
    throw new Error('Formula GP: #game container is missing from index.html')

  const uiContainer = document.createElement('div')
  uiContainer.className = 'formula-ui'
  root.append(uiContainer)
  const ui = new GameUI(uiContainer)

  const laps = 24
  let game: Engine | undefined
  const raceCanvas = document.createElement('canvas')
  raceCanvas.id = 'stage'
  const createRace = async (config?: FrontEndConfig) => {
    const { Engine } = await import('./game/game')
    root.prepend(raceCanvas)
    const engine = new Engine(raceCanvas, ui, {
      timeOfDay: 15.2,
      laps,
      detail: 'high',
    })
    try {
      await engine.init(config)
    } catch (error) {
      raceCanvas.remove()
      throw error
    }
    game = engine
    window.FORMULA_ENGINE = game
    installDiagnostics(game, root)
  }

  try {
    if (new URLSearchParams(location.search).get('ui') === '0') {
      await ui.showLoading('loadingRaceCode')
      await createRace()
      game?.start()
    } else {
      await ui.showLoading()
      const [{ TitleScene }, { prewarmTextures }] = await Promise.all([
        import('./game/titleScene'),
        import('./game/rendering/textures/prewarmTextures'),
      ])
      const titleCanvas = document.createElement('canvas')
      const backdrop = document.createElement('div')
      backdrop.className = 'formula-title-backdrop'
      backdrop.hidden = true
      backdrop.setAttribute('aria-hidden', 'true')
      backdrop.append(titleCanvas)
      root.prepend(backdrop)
      const title = new TitleScene(backdrop, titleCanvas)
      void prewarmTextures().catch((error) =>
        console.warn('[formula] texture prewarm failed', error),
      )
      await title.ready
      title.setVisible(true)
      const startRace = async (config: FrontEndConfig) => {
        title.setVisible(false)
        try {
          await createRace(config)
        } catch (error) {
          title.setVisible(true)
          throw error
        }
      }
      ui.openMenu(title.circuit, laps, startRace, (visible) => {
        raceCanvas.style.display = visible ? 'none' : ''
        title.setVisible(visible)
        if (visible) game?.pause()
        else game?.start()
      })
    }
    ui.hideLoading()
  } catch (error) {
    ui.showLoadError(error)
    console.error(error)
  }
}

void init()
