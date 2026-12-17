import * as T from 'three'

export function inspector(scene: T.Scene, invalidate: () => void) {
  const panel = document.querySelector('aside')!
  const wire = document.querySelector<HTMLElement>('#wire')!
  const caps = document.querySelector<HTMLElement>('#caps')!
  const color = document.querySelector<HTMLInputElement>('input[type=color]')!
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
  function choice(container: string, title: string, action: () => void) {
    const parent = panel.querySelector(container)!
    const button = document.createElement('button')
    button.title = title
    button.setAttribute('aria-label', title)
    button.onclick = () => {
      markActive(button)
      action()
      invalidate()
    }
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
  color.oninput = () => {
    markColor()
    applyColor()
    invalidate()
  }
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
    const url = new URL(`./matcaps/${name}.png`, import.meta.url).href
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
  return (renderer: T.WebGLRenderer, camera: T.Camera) => {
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
