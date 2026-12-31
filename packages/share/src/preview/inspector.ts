import Component from 'licia/Component'
import * as T from 'three'
import type { PreviewRenderer } from './renderer'

export class Inspector extends Component {
  readonly draw: (renderer: PreviewRenderer, camera: T.Camera) => void

  constructor(panel: HTMLElement, scene: T.Scene, invalidate: () => void) {
    super(panel)
    this.setHtml(`
      <h2>Display mode</h2>
      <div id="modes"></div>
      <section id="wire" hidden>
        <h2>Wireframe color</h2>
        <div>
          <label title="Custom color"
            ><input type="color" aria-label="Custom color"
          /></label>
        </div>
      </section>
      <section id="caps" hidden>
        <h2>MatCap material</h2>
        <div></div>
      </section>
    `)
    const wire = this.find('#wire').get(0) as HTMLElement
    const caps = this.find('#caps').get(0) as HTMLElement
    const color = this.find('input[type=color]').get(0) as HTMLInputElement
    const actions = new Map<HTMLButtonElement, () => void>()
    this.listen(
      'click',
      'button',
      (event: { curTarget: HTMLButtonElement }) => {
        actions.get(event.curTarget)?.()
      },
    )
    color.value = localStorage.getItem('wireColor') || '#d1d5db'
    const lines = new T.MeshBasicMaterial({
      wireframe: true,
      color: color.value,
      depthTest: true,
    })
    const matcap = new T.MeshMatcapMaterial()
    const textures = new Map<string, T.Texture>()
    const loader = new T.TextureLoader()
    let mode = 'Shaded'
    function markActive(element: HTMLElement) {
      element
        .parentElement!.querySelector('[aria-current]')
        ?.removeAttribute('aria-current')
      element.setAttribute('aria-current', 'true')
    }
    const choice = (container: string, title: string, action: () => void) => {
      const parent = this.find(container).get(0) as HTMLElement
      const button = document.createElement('button')
      button.title = title
      button.setAttribute('aria-label', title)
      actions.set(button, () => {
        markActive(button)
        action()
        invalidate()
      })
      parent.insertBefore(button, parent.querySelector('label'))
      return button
    }
    for (const label of [
      'Shaded',
      'Shaded wireframe',
      'MatCap',
      'MatCap wireframe',
      'Wireframe',
    ]) {
      const button = choice('#modes', label, () => {
        mode = label
        wire.hidden = !mode.toLowerCase().includes('wireframe')
        caps.hidden = !mode.startsWith('MatCap')
      })
      button.textContent = label
      if (label === mode) button.click()
    }
    const swatches = new Map<string, HTMLElement>()
    for (const value of [
      '#d1d5db',
      '#ffffff',
      '#38bdf8',
      '#4ade80',
      '#fbbf24',
      '#f472b6',
    ]) {
      const button = choice('#wire div', value, () => {
        color.value = value
        applyColor()
      })
      button.style.backgroundColor = value
      swatches.set(value, button)
    }
    function applyColor() {
      lines.color.set(color.value)
      localStorage.setItem('wireColor', color.value)
    }
    function markColor() {
      markActive(swatches.get(color.value) ?? wire.querySelector('label')!)
    }
    this.listen('input', 'input[type=color]', () => {
      markColor()
      applyColor()
      invalidate()
    })
    markColor()
    const preset = localStorage.getItem('matcap') || 'porcelain'
    for (const name of [
      'porcelain',
      'clay',
      'metal',
      'gold',
      'jade',
      'graphite',
    ]) {
      const url = new URL(`./matcaps/${name}.jpg`, import.meta.url).href
      const button = choice('#caps div', name, () => {
        if (!textures.has(name)) {
          const texture = loader.load(url, invalidate)
          texture.colorSpace = T.SRGBColorSpace
          textures.set(name, texture)
        }
        matcap.matcap = textures.get(name)!
        matcap.needsUpdate = true
        localStorage.setItem('matcap', name)
      })
      button.style.backgroundImage = `url("${url}")`
      if (name === preset) button.click()
    }
    this.draw = (renderer, camera) => {
      scene.overrideMaterial =
        mode === 'Wireframe' ? lines : mode.startsWith('MatCap') ? matcap : null
      renderer.render(scene, camera)
      if (mode.endsWith(' wireframe')) {
        renderer.autoClear = false
        scene.overrideMaterial = lines
        renderer.render(scene, camera)
        renderer.autoClear = true
      }
      scene.overrideMaterial = null
    }
  }
}
