import { initLanguage, locale, registerI18n } from 'tinker-share/lib/i18n'
import { DiagnosticsPanel, GpuProfile } from 'tinker-share/lib/debug'
import type { Engine } from './game/game'
import type { FrontEndConfig } from './game/types'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import { installObcAudit } from 'tinker-share/lib/shaders/obcAudit'
import getUrlParam from 'licia/getUrlParam'
import { GameUI } from './ui/gameUI'
import './ui/style.css'

declare global {
  interface Window {
    FORMULA_ENGINE?: Engine
  }
}

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

async function init() {
  installObcAudit()
  await initLanguage()
  document.documentElement.lang = locale()

  const root = document.getElementById('game')
  if (!root)
    throw new Error('Formula GP: #game container is missing from index.html')

  const uiContainer = document.createElement('div')
  uiContainer.className = 'formula-ui'
  root.append(uiContainer)
  const ui = new GameUI(uiContainer)

  const laps = 3
  let game: Engine | undefined
  const raceCanvas = document.createElement('canvas')
  raceCanvas.id = 'stage'
  const createRace = async (config?: FrontEndConfig) => {
    game?.dispose({ keepUI: true })
    game = undefined
    const { Engine } = await import('./game/game')
    root.prepend(raceCanvas)
    const engine = new Engine(raceCanvas, ui, {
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
    const gpuProfile = new GpuProfile(engine.renderer, {
      trackGroup: 'Formula GP GPU',
      filenamePrefix: 'formula-gp-gpu',
      modelName: (object) => {
        let node = object
        let name = ''
        while (node !== engine.scene) {
          if (node === engine.player.model.group) return 'Player car'
          if (node.name.startsWith('Car:')) return 'AI cars'
          if (!name && node.name) name = node.name
          if (!node.parent) break
          node = node.parent
        }
        return name || object.type
      },
      frameContext: () => ({
        trackS: Math.round(engine.player.vehicle.trackS),
        resolutionScale: engine.resolutionScale,
        camera: engine.rig.mode,
      }),
      context: () => ({
        quality: engine.qualityTier,
        weather: engine.weather.id,
        camera: engine.rig.mode,
        fps: Number(engine.fps.toFixed(1)),
      }),
    })
    engine.gpuProfile = gpuProfile
    const diagnostics = new DiagnosticsPanel(root, {
      enabled: true,
      controls: [
        {
          type: 'toggle',
          label: 'GPU profiling',
          getValue: () => gpuProfile.enabled,
          setValue: (enabled) => gpuProfile.setEnabled(enabled),
          disabled: !gpuProfile.supported,
          text: gpuProfile.supported ? undefined : () => 'unavailable',
        },
      ],
      renderer: engine.renderer,
      fps: () => engine.fps,
      rows: () => [
        ['sim', `${engine.stats.simMs.toFixed(2)} ms`],
        ['render', `${engine.stats.renderMs.toFixed(2)} ms`],
        ['camera', engine.rig.mode],
      ],
    })
    engine.lifetime.signal.addEventListener(
      'abort',
      () => {
        gpuProfile.dispose()
        diagnostics.destroy()
      },
      { once: true },
    )
  }

  try {
    if (getUrlParam('ui') === '0') {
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
      ui.openMenu(
        title.circuit,
        laps,
        startRace,
        (visible, showCar = visible) => {
          raceCanvas.style.display = visible ? 'none' : ''
          title.setCarVisible(showCar)
          title.setVisible(visible)
          if (visible) game?.pause()
          else game?.start()
        },
      )
    }
    ui.hideLoading()
  } catch (error) {
    ui.showLoadError(error)
    console.error(error)
  }
}

void init()
