import getUrlParam from 'licia/getUrlParam'
import { WebGPURenderer } from 'three/webgpu'
import { chime, enableAudio } from './lib/audio'
import { Game } from './game/game'
import { initLanguage, registerI18n } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import { Overlay, type Screen } from './ui/overlay'
import './ui/style.css'

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

async function init() {
  await initLanguage()

  const root = document.getElementById('game') as HTMLElement
  const overlay = new Overlay(root, toggle)
  const game = new Game()
  overlay.bind(game)
  const canvas = overlay.canvas
  const renderer = new WebGPURenderer({
    canvas,
    alpha: true,
    antialias: true,
    forceWebGL: getUrlParam('renderer') === 'webgl',
  })
  await renderer.init()

  function resize() {
    game.resize()
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    renderer.setSize(innerWidth, innerHeight)
  }
  resize()
  window.addEventListener('resize', resize)

  let screen: Screen = 'intro'
  function show(next: Screen) {
    screen = next
    game.keys.clear()
    overlay.render(next)
    if (next === 'end' && !overlay.muted)
      chime(game.won ? [523, 659, 784, 1046] : [330, 247, 165])
  }
  function toggle() {
    if (!overlay.muted) enableAudio()
    if (screen === 'playing') show('paused')
    else {
      if (screen !== 'paused') game.reset()
      show('playing')
    }
  }
  show('intro')

  window.addEventListener('keydown', (e) => {
    if (e.target === overlay.sound && e.key === 'Enter') return
    if (e.key.startsWith('Arrow')) game.keys.add(e.key)
    if (e.repeat) return
    if (
      e.key === ' ' ||
      e.key === 'Enter' ||
      (e.key === 'Escape' && (screen === 'playing' || screen === 'paused'))
    ) {
      e.preventDefault()
      toggle()
    }
  })
  window.addEventListener('keyup', (e) => game.keys.delete(e.key))
  window.addEventListener('blur', () => {
    if (screen === 'playing') show('paused')
  })

  function move(e: PointerEvent) {
    if (screen === 'playing')
      game.target.set(
        ((2 * e.clientX) / innerWidth - 1) * game.width,
        5 - (10 * e.clientY) / innerHeight,
      )
  }
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerdown', move)

  let last = performance.now()
  void renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    if (screen === 'playing' || screen === 'intro') {
      game.update(dt, screen === 'intro')
      if (screen === 'playing') {
        overlay.update()
        if (!game.lives || game.won) show('end')
      }
    }
    renderer.render(game.scene, game.camera)
  })
}

init()
