import * as T from 'three'
import { reefLights } from 'tinker-share/models/environments/reef/lights'
import { reefGarden, fishSchool } from 'tinker-share/models/environments/reef'
import { sunlight } from './sunlight'

export function reef(scene: T.Scene) {
  const { key, rim } = reefLights(scene)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const c = canvas.getContext('2d')!
  const fill = c.createRadialGradient(64, 64, 22, 64, 64, 64)
  fill.addColorStop(0, '#b7ffff09')
  fill.addColorStop(0.75, '#a1efff4a')
  fill.addColorStop(0.91, '#d1ffffaa')
  fill.addColorStop(1, '#88ffff00')
  c.fillStyle = fill
  c.fillRect(0, 0, 128, 128)
  c.strokeStyle = 'white'
  c.lineCap = 'round'
  c.lineWidth = 9
  c.beginPath()
  c.arc(64, 64, 48, 3.72, 4.35)
  c.stroke()
  const glass = new T.SpriteMaterial({
    map: new T.CanvasTexture(canvas),
    opacity: 0.63,
    depthWrite: false,
  })
  const mist = new T.BufferGeometry()
  mist.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      Array.from({ length: 600 }, () => [
        36 * Math.random() - 18,
        12 * Math.random() - 6,
        -2 - 5 * Math.random(),
      ]).flat(),
      3,
    ),
  )
  const plankton = new T.Points(
    mist,
    new T.PointsMaterial({
      size: 1.65,
      sizeAttenuation: false,
      color: 0xc3fbff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
  )
  scene.add(plankton)
  const drift = new T.Group()
  scene.add(drift)
  const bubbles = Array.from({ length: 100 }, () => {
    const b = new T.Sprite(glass)
    b.position.set(Math.random() * 36 - 18, Math.random() * 10 - 5, -2)
    b.scale.setScalar(0.018 + Math.random() ** 4 * 0.23)
    drift.add(b)
    return b
  })
  const view = { width: 6, x: 0, y: 0 }
  const background = [
    reefGarden.create({ view }),
    fishSchool.create({ view }),
    fishSchool.create({ view, direction: -1 }),
  ]
  for (const model of background) scene.add(model.root)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const layers = [
    { name: 'ocean', speed: 0.85 },
    { name: 'shelf', speed: 2.65 },
    { name: 'coral-left', speed: 4.65 },
    { name: 'coral-right', speed: 5.8 },
  ].map(({ name, speed }) => ({
    element: document.querySelector<HTMLElement>('.lagoon .' + name),
    speed,
  }))
  const illuminate = sunlight(scene)

  return (dt: number, width: number, hero: T.Vector3, intro: boolean) => {
    const time = illuminate(dt)

    const dx = intro ? 0.38 * Math.sin(time * 0.36) : (0.81 * hero.x) / width
    const dy = intro ? 0.1 * Math.cos(time * 0.5) : 0.085 * hero.y
    view.x = T.MathUtils.damp(view.x, reduced.matches ? 0 : dx, 3.5, dt)
    view.y = T.MathUtils.damp(view.y, reduced.matches ? 0 : dy, 3.5, dt)
    const { x, y } = view
    view.width = width
    for (const model of background) model.update?.(reduced.matches ? 0 : dt)
    drift.position.set(-1.21 * x, -1.21 * y, 0)
    plankton.position.set(
      0.25 * Math.sin(time * 0.33) - 0.57 * x,
      0.34 * Math.sin(time * 0.4) - 0.57 * y,
      0,
    )
    for (const { element, speed } of layers) {
      if (element)
        element.style.transform = `translate3d(${-x * speed}vmin,${y * speed}vmin,0)`
    }
    rim.intensity = 4 + Math.sin(time * 2.3) * 0.85
    key.position.x = -3 + Math.sin(time * 1.46) * 1.8
    if (reduced.matches) return
    for (const b of bubbles) {
      b.position.x += dt * 0.085 * Math.sin(time * 2 + b.position.y)
      b.position.y += dt * (0.15 + b.scale.x * 2)
      if (b.position.y > 5.2) b.position.y = -5.2
    }
  }
}
