import { Game } from './game/Game'
import { GameUI } from './ui/GameUI'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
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
}

init()
