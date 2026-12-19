/**
 * FORMULA GP — entry point.
 *
 * Boots the engine, installs the loading overlay, and starts the loop.
 * Everything interesting lives in src/core/engine.ts.
 */

import { initLanguage, locale, registerI18n, t } from 'tinker-share/lib/i18n'
import enUS from './i18n/en-US.json'
import zhCN from './i18n/zh-CN.json'
import { installDiagnostics, installAudit } from './core/debug'
import { Engine } from './core/engine'

declare global {
  interface Window {
    FORMULA_ENGINE?: Engine
  }
}

registerI18n({ 'en-US': enUS, 'zh-CN': zhCN })

async function boot() {
  installAudit()
  await initLanguage()
  document.documentElement.lang = locale()
  const app = document.getElementById('app')
  if (!app)
    throw new Error('Formula GP: #app container is missing from index.html')

  const overlay = document.createElement('div')
  overlay.id = 'formula-loading'
  Object.assign(overlay.style, {
    position: 'absolute',
    inset: '0',
    display: 'flex',
    zIndex: '50',
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'column',
    background: 'radial-gradient(circle at 50% 45%, #131a24 0%, #05070c 70%)',
    color: '#e8edf3',
    font: '600 13px/1.6 "Helvetica Neue", Helvetica, Arial, sans-serif',
    letterSpacing: '3px',
    transition: 'opacity 500ms ease',
  })
  overlay.innerHTML = `
  <div style="font:800 34px/1 Helvetica,Arial,sans-serif;letter-spacing:10px;margin-bottom:14px">FORMULA GP</div>
  <div style="opacity:.55">${t('buildingCircuit')}</div>
`
  app.appendChild(overlay)

  const engine = new Engine(app, {
    timeOfDay: 15.2,
    weather: 'dry',
    laps: 24,
    detail: 'high',
  })

  engine
    .init()
    .then(() => {
      engine.start()
      overlay.style.opacity = '0'
      const fade = window.setTimeout(() => overlay.remove(), 550)
      engine.lifetime.signal.addEventListener(
        'abort',
        () => {
          clearTimeout(fade)
          overlay.remove()
        },
        { once: true },
      )

      installDiagnostics(engine, app)
    })
    .catch((err: unknown) => {
      const detail =
        err instanceof Error ? (err.stack ?? err.message) : String(err)
      overlay.textContent = detail
      overlay.style.whiteSpace = 'pre-wrap'
      overlay.style.color = '#ff6b6b'
      console.error(err)
    })

  // Handy for debugging from the console.
  window.FORMULA_ENGINE = engine
}
void boot()
