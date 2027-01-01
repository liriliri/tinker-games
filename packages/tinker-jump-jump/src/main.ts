import getUrlParam from 'licia/getUrlParam'
import { WebGPURenderer } from 'three/webgpu'
import { Game } from './game/game'
import { GameUI } from './ui/gameUI'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import './ui/style.css'

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

async function init() {
  await initLanguage()

  const root = document.getElementById('game') as HTMLElement
  const canvas = document.createElement('canvas')
  const uiContainer = document.createElement('div')
  uiContainer.className = 'ui-root'
  root.append(canvas, uiContainer)

  const renderer = new WebGPURenderer({
    canvas,
    antialias: true,
    forceWebGL: getUrlParam('renderer') === 'webgl',
  })
  await renderer.init()

  const ui = new GameUI(uiContainer)
  const game = new Game(renderer, ui)
  game.start()
}

init()
