import getUrlParam from 'licia/getUrlParam'
import { WebGPURenderer } from 'three/webgpu'
import { preloadBattleTextures } from './game/rendering/textures'
import { Game } from './game/game'
import { preloadEagleModel } from './game/rendering/models'
import { GameUI } from './ui/gameUI'
import { preloadMenuAssets } from './ui/mainMenu'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import { DiagnosticsPanel, isDev } from 'tinker-share/lib/debug'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import './ui/style.css'

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

async function init() {
  const [textures] = await Promise.all([
    preloadBattleTextures(),
    initLanguage(),
    preloadMenuAssets(),
    preloadEagleModel(),
  ])

  const root = document.getElementById('game') as HTMLElement
  const canvas = document.createElement('canvas')
  canvas.id = 'stage'
  const uiContainer = document.createElement('div')
  root.append(canvas, uiContainer)

  const renderer = new WebGPURenderer({
    canvas,
    antialias: true,
    forceWebGL: getUrlParam('renderer') === 'webgl',
  })
  await renderer.init()

  const ui = new GameUI(uiContainer)
  const game = new Game(canvas, renderer, ui, textures)
  game.start()
  if (isDev()) {
    const diagnostics = new DiagnosticsPanel(root, { renderer: game.renderer })
    diagnostics.addWireframe(game.scene)
    Object.assign(window, { game })
  }
}

init()
