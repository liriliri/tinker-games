import { initLanguage, locale, registerI18n } from 'tinker-share/lib/i18n'
import { Engine } from './game/game'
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

  const canvas = document.createElement('canvas')
  canvas.id = 'stage'
  const uiContainer = document.createElement('div')
  uiContainer.className = 'formula-ui'
  root.append(canvas, uiContainer)

  const ui = new GameUI(uiContainer)
  const game = new Engine(canvas, ui, {
    timeOfDay: 15.2,
    weather: 'dry',
    laps: 24,
    detail: 'high',
  })
  window.FORMULA_ENGINE = game

  try {
    await game.init()
    game.start()
    ui.hideLoading()
    installDiagnostics(game, root)
  } catch (error) {
    ui.showLoadError(error)
    console.error(error)
  }
}

void init()
