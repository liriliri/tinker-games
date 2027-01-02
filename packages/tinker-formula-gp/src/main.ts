import { initLanguage, locale, registerI18n } from 'tinker-share/lib/i18n'
import { DiagnosticsPanel, GpuProfile } from 'tinker-share/lib/debug'
import type { Engine, RenderFlags } from './game/game'
import type { FrontEndConfig } from './game/types'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import { GameUI } from './ui/gameUI'
import './ui/style.css'

declare global {
  interface Window {
    FORMULA_ENGINE?: Engine
  }
}

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

async function init() {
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
      filenamePrefix: 'formula-gp-gpu',
      context: () => ({
        quality: engine.qualityTier,
        weather: engine.weather.id,
        camera: engine.rig.mode,
        fps: engine.fps,
      }),
    })
    engine.gpuProfile = gpuProfile
    const diagnostics = new DiagnosticsPanel(root, {
      enabled: true,
      renderer: engine.renderer,
      fps: () => engine.fps,
    })
    diagnostics.addWireframe(engine.scene)
    diagnostics.addStats(() => [
      ['internal', engine.postfx.internalResolution.join('x')],
      [
        'quality',
        engine.qualityPreference === 'auto'
          ? `auto (${engine.qualityTier})`
          : engine.qualityTier,
      ],
      ['sim', `${engine.stats.simMs.toFixed(2)} ms`],
      ['render', `${engine.stats.renderMs.toFixed(2)} ms`],
      ['camera', engine.rig.mode],
      ...(gpuProfile.enabled && gpuProfile.lastSample
        ? [
            ['gpu', `${gpuProfile.lastSample.gpuRenderMs.toFixed(2)} ms`] as [
              string,
              string,
            ],
          ]
        : []),
    ])
    const gpuState = {
      enabled: gpuProfile.supported ? gpuProfile.enabled : 'unavailable',
    }
    const gpuBinding = diagnostics.add(gpuState, 'enabled', {
      label: 'GPU profiling',
    })
    if (gpuProfile.supported) {
      diagnostics.on('change', (obj, prop, value) => {
        if (obj === gpuState && prop === 'enabled')
          gpuProfile.setEnabled(Boolean(value))
      })
    } else {
      const input = gpuBinding.container.querySelector('input')
      if (input) input.disabled = true
    }
    const renderPassItems: readonly [keyof RenderFlags, string][] = [
      ['shadows', '阴影'],
      ['roadMirror', '屏幕反射 SSR'],
      ['cockpitMirror', '后视镜'],
      ['fog', '大气雾 / 空气雾'],
      ['particles', '粒子'],
      ['weatherRain', '雨滴效果'],
      ['antialias', '抗锯齿 SMAA'],
    ]
    const postFxItems: readonly [keyof RenderFlags, string][] = [
      ['bloom', '泛光 Bloom'],
      ['grade', '饱和度 / 色彩矩阵'],
      ['vignette', '暗角'],
      ['flare', '太阳眩光 / 鬼影'],
      ['tonemap', '色调映射曲线'],
      ['grain', '胶片噪点 / 抖动'],
      ['lens', '畸变 / 色散'],
      ['sharpen', '机内锐化'],
      ['drops', '镜头水珠 (雨天)'],
    ]
    const renderState: RenderFlags = { ...engine.renderFlags }
    const renderInputs = new Map<keyof RenderFlags, HTMLInputElement>()
    const setGroup = (keys: readonly (keyof RenderFlags)[], value: boolean) => {
      for (const key of keys) {
        renderState[key] = value
        engine.setRenderFlag(key, value)
        const input = renderInputs.get(key)
        if (input) input.checked = value
      }
    }
    const addGroupHeader = (
      title: string,
      keys: readonly (keyof RenderFlags)[],
    ) => {
      const row = document.createElement('div')
      row.style.cssText =
        'display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px 4px;border-top:1px solid rgba(255,255,255,0.12);font-size:11px;color:#d1d5db;'
      const label = document.createElement('span')
      label.textContent = title
      label.style.fontWeight = '600'
      const actions = document.createElement('div')
      actions.style.cssText = 'display:flex;gap:4px;'
      for (const [text, value] of [
        ['全开', true],
        ['全关', false],
      ] as const) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.textContent = text
        btn.style.cssText =
          'padding:2px 6px;font-size:10px;line-height:1.3;border:1px solid rgba(255,255,255,0.2);border-radius:3px;background:rgba(255,255,255,0.08);color:#e5e7eb;cursor:pointer;'
        btn.addEventListener('click', () => setGroup(keys, value))
        actions.appendChild(btn)
      }
      row.append(label, actions)
      diagnostics.addHtml(row)
    }
    const addToggleGroup = (
      title: string,
      items: readonly [keyof RenderFlags, string][],
    ) => {
      addGroupHeader(
        title,
        items.map(([key]) => key),
      )
      for (const [key, label] of items) {
        const binding = diagnostics.add(renderState, key, { label })
        const input = binding.container.querySelector('input')
        if (input instanceof HTMLInputElement) renderInputs.set(key, input)
      }
    }
    const allKeys = [...renderPassItems, ...postFxItems].map(([key]) => key)
    addGroupHeader('全部开关', allKeys)
    addToggleGroup('渲染通道', renderPassItems)
    addToggleGroup('后处理', postFxItems)
    diagnostics.on('change', (obj, prop, value) => {
      if (obj === renderState && typeof prop === 'string') {
        engine.setRenderFlag(prop as keyof RenderFlags, Boolean(value))
      }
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
    ui.openMenu(laps, startRace, (visible, showCar = visible) => {
      raceCanvas.style.display = visible ? 'none' : ''
      title.setCarVisible(showCar)
      title.setVisible(visible)
      if (visible) game?.pause()
      else game?.start()
    })
    ui.hideLoading()
  } catch (error) {
    ui.showLoadError(error)
    console.error(error)
  }
}

void init()
