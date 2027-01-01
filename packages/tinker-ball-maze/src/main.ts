import getUrlParam from 'licia/getUrlParam'
import { WebGPURenderer } from 'three/webgpu'
import { Game, diagnosticRows } from './game/game'
import { GameUI } from './ui/gameUI'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import { DiagnosticsPanel, isDev } from 'tinker-share/lib/debug'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import './ui/style.css'

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

async function init() {
  await initLanguage()

  const root = document.querySelector<HTMLDivElement>('#game')!
  const canvas = document.createElement('canvas')
  const uiContainer = document.createElement('div')
  root.append(canvas, uiContainer)

  const renderer = new WebGPURenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    forceWebGL: getUrlParam('renderer') === 'webgl',
  })
  await renderer.init()

  const ui = new GameUI(uiContainer)
  const game = new Game(renderer, ui)
  game.start()
  if (!isDev()) return
  Object.assign(window, { game })

  const diagnostics = new DiagnosticsPanel(root, {
    renderer: game.renderer,
  })
  diagnostics.addStats(() => diagnosticRows(game.stats, game.frameIntervals))
  diagnostics.addWireframe(game.scene)
}

init()
