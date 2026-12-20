import { Game } from './game/game'
import { initLanguage, registerI18n, t } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import './ui/style.css'

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

async function init() {
  await initLanguage()
  document.title = t('cubeLabel')
  new Game()
}

init()
