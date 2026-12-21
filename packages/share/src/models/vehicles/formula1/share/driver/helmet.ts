import * as T from 'three'
import { loft } from '../../../../../lib/three/geometry'
import { canvas2d, canvasTexture } from '../../../../../textures/share/canvas'
import { assets } from '../assets'
import { PaintedParts, tube } from '../parts'
import type { CarEntry, DetailLevel } from '../types'
import { surface, type Profile } from './profile'

const shell: Profile = [
  [-0.139, 0.105, 0.134, -0.031],
  [-0.134, 0.115, 0.145, -0.029],
  [-0.124, 0.12, 0.15, -0.026],
  [-0.09, 0.129, 0.153, -0.019],
  [-0.06, 0.136, 0.154, -0.009],
  [-0.041, 0.14, 0.154, -0.004],
  [0, 0.143, 0.154, 0],
  [0.046, 0.142, 0.151, 0.002],
  [0.068, 0.137, 0.146, 0.004],
  [0.089, 0.128, 0.136, 0.006],
  [0.11, 0.113, 0.12, 0.007],
  [0.127, 0.094, 0.101, 0.008],
  [0.141, 0.069, 0.074, 0.009],
  [0.15, 0.038, 0.041, 0.009],
  [0.154, 0.001, 0.001, 0.009],
]
export function helmetTextureKey(
  { team, driver }: CarEntry,
  high: boolean,
): string {
  return 'helmet/' + [high, team.primary, team.accent, driver.number].join('/')
}

export function paintHelmet(entry: CarEntry, high: boolean) {
  const { team, driver } = entry
  return assets.texture(helmetTextureKey(entry, high), () => {
    const scale = high ? 1 : 0.5
    const { c, x } = canvas2d(1024 * scale, 512 * scale)
    x.scale(scale, scale)
    x.fillStyle = '#fcf8ee'
    x.fillRect(0, 0, 1024, 512)
    const stripe = Array.from({ length: 129 }, (_, i) => {
      const a = Math.abs(i - 64) / 64
      return 327 - 156 * Math.sin(a * 2.7) ** 3
    })
    for (const [offset, height, color] of [
      [-18, 10, team.accent],
      [0, 61, team.primary],
      [67, 19, team.accent],
      [96, 350, team.primary],
    ] as const) {
      x.beginPath()
      stripe.forEach((y, i) => x.lineTo(i * 8, y + offset))
      for (let i = stripe.length - 1; i >= 0; i--)
        x.lineTo(i * 8, stripe[i] + offset + height)
      x.fillStyle = color
      x.fill()
    }
    x.fillStyle = '#101421'
    x.fillRect(0, 485, 1024, 27)
    for (const [w, color] of [
      [158, team.primary],
      [114, team.accent],
      [92, team.primary],
    ] as const) {
      x.fillStyle = color
      x.fillRect(512 - w / 2, 0, w, 192)
    }
    x.font = 'italic 900 76px sans-serif'
    x.textAlign = 'center'
    x.fillStyle = 'white'
    x.strokeStyle = '#111829'
    x.lineWidth = 7
    for (const u of [147, 877, 512]) {
      const y = u === 512 ? 157 : 337
      x.strokeText(String(driver.number), u, y)
      x.fillText(String(driver.number), u, y)
    }
    return canvasTexture(c)
  })
}
function shield(detail: DetailLevel, border: number) {
  const n = detail === 'high' ? 48 : detail === 'medium' ? 30 : 8
  const rows = detail === 'low' ? 4 : 9
  return loft(
    Array.from({ length: rows }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j) => {
        const v = (i * 2) / (rows - 1) - 1,
          u = 1 - (j * 2) / n
        const a = u * (1.54 - 0.14 * v ** 4 + border * 4)
        const y = 0.005 + 0.006 * u * u + v * (0.044 - 0.019 * u ** 4 + border)
        const r = 0.149 + border * 0.5 - 0.004 * v * v
        return new T.Vector3(r * Math.sin(a), y, -(r + 0.018) * Math.cos(a))
      }),
    ),
  )
}
function hardware() {
  const parts = new PaintedParts()
  for (const s of [-1, 1]) {
    for (const [r, x, color] of [
      [0.017, 0.15, 0x10141d],
      [0.012, 0.154, 0x89929a],
      [0.007, 0.157, 0x292e34],
      [0.003, 0.16, 0xcdd6dc],
    ]) {
      parts.add(
        new T.CylinderGeometry(r, r, 0.004, 20)
          .rotateZ(Math.PI / 2)
          .translate(s * x, 0.009, -0.022),
        color,
      )
    }
    for (let k = 0; k < 3; k++) {
      const x = 0.013 + k * 0.013
      parts.add(
        new T.CapsuleGeometry(0.004, 0.018, 3, 8)
          .rotateZ(-s * 0.28)
          .translate(x * s, -0.097, -0.173 + 4.5 * x * x),
        0x121721,
      )
    }
    for (let i = 0; i < 3; i++) {
      const a = 0.48 + i * 0.12
      parts.add(
        tube(
          [0.06, 0.073, 0.083].map((y, k) => [
            s * Math.sin(a) * (0.141 - 0.004 * k),
            y,
            -Math.cos(a) * (0.144 - 0.005 * k),
          ]),
          0.004,
          6,
        ),
        0x101521,
      )
    }
  }
  return parts.finish()
}
export function createHelmet(entry: CarEntry, detail: DetailLevel) {
  const high = detail === 'high'
  const profile = detail === 'low' ? shell.filter((_, i) => i % 2 === 0) : shell
  const root = new T.Group()
  root.name = 'helmet'
  root.position.set(0, 0.674, -0.159)
  root.scale.setScalar(0.7)
  const glass = assets.texture('helmet/glass', () => {
    const { c, x } = canvas2d(64, 256)
    const grad = x.createLinearGradient(0, 0, 0, 256)
    for (const [p, color] of [
      [0, '#060816'],
      [0.18, '#193a58'],
      [0.34, '#64bdd9'],
      [0.38, '#245278'],
      [0.62, '#11182e'],
      [1, '#362341'],
    ] as const)
      grad.addColorStop(p, color)
    x.fillStyle = grad
    x.fillRect(0, 0, 64, 256)
    return canvasTexture(c)
  })
  root.add(
    new T.Mesh(
      assets.geometry('shell/' + detail, () =>
        surface(profile, high ? 64 : detail === 'medium' ? 40 : 10),
      ),
      new T.MeshStandardMaterial({
        map: paintHelmet(entry, high),
        roughness: 0.26,
      }),
    ),
    new T.Mesh(
      assets.geometry('shield/' + detail, () => shield(detail, 0.004)),
      new T.MeshStandardMaterial({ color: 0x090b10 }),
    ),
    new T.Mesh(
      assets.geometry('glass/' + detail, () =>
        shield(detail, 0).scale(1.027, 1, 1.027),
      ),
      new T.MeshStandardMaterial({
        map: glass,
        roughness: 0.14,
        metalness: 0.25,
      }),
    ),
  )
  if (high)
    root.add(
      new T.Mesh(
        assets.geometry('helmet/trim', hardware),
        new T.MeshStandardMaterial({ vertexColors: true }),
      ),
    )
  return root
}
