import { Game, diagnosticRows } from './game/game'
import { GameUI } from './ui/gameUI'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import { installDiagnostics, isDev } from 'tinker-share/lib/debug'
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

  const ui = new GameUI(uiContainer)
  const game = new Game(canvas, ui)
  game.start()
  if (isDev()) Object.assign(window, { game })

  installDiagnostics({
    container: root,
    renderer: game.renderer,
    rows: () => diagnosticRows(game.stats, game.frameIntervals),
    style: {
      color: 'rgba(255, 246, 234, 0.95)',
      background: 'rgba(18, 14, 11, 0.72)',
      border: '1px solid rgba(196, 152, 82, 0.28)',
    },
  })
}

init()
