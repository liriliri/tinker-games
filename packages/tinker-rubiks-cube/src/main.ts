import getUrlParam from 'licia/getUrlParam'
import { WebGPURenderer } from 'three/webgpu'
import { Game } from './game/game'
import { GameUI } from './ui/gameUI'
import { initLanguage, registerI18n, t } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import './ui/style.css'

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

async function init() {
  await initLanguage()
  document.title = t('cubeLabel')

  const root = document.getElementById('game') as HTMLElement
  const ui = new GameUI(root)

  const renderer = new WebGPURenderer({
    antialias: true,
    alpha: true,
    forceWebGL: getUrlParam('renderer') === 'webgl',
  })
  await renderer.init()

  new Game(renderer, ui)
}

init()
