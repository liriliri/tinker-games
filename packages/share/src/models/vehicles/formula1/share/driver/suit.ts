import * as T from 'three'
import { canvas2d, canvasTexture } from '../../../../../lib/textures/canvas'
import { assets } from '../assets'
import { PaintedParts, tube } from '../parts'
import { soften, surface, type Profile } from './profile'
import type { DetailLevel } from '../types'

const navy = 0x161e2d,
  orange = 0xd9431e
const chest: Profile = [
  [0.206, 0.122, 0.092, -0.32],
  [0.266, 0.136, 0.105, -0.31],
  [0.3, 0.144, 0.107, -0.295],
  [0.316, 0.147, 0.11, -0.29],
  [0.326, 0.143, 0.107, -0.284],
  [0.375, 0.155, 0.113, -0.25],
  [0.46, 0.172, 0.124, -0.195],
  [0.525, 0.19, 0.123, -0.139],
  [0.562, 0.198, 0.109, -0.116],
  [0.598, 0.18, 0.092, -0.118],
  [0.618, 0.12, 0.079, -0.13],
  [0.646, 0.089, 0.072, -0.14],
]
export function torso(detail: DetailLevel) {
  const rows =
    detail === 'low'
      ? chest.filter((_, i) => i % 2 === 0 || i === chest.length - 1)
      : chest
  return surface(rows, detail === 'high' ? 40 : detail === 'medium' ? 24 : 7)
}
export function harness() {
  const p = new PaintedParts()
  const rows = chest.slice(1, -1)
  for (const s of [-1, 1]) {
    const strap = rows.map(([y, w, d, z]) => {
      const x = s * T.MathUtils.smoothstep(y, 0.28, 0.544) * 0.089 + s * 0.026
      const front = z - d * Math.sqrt(1 - (x / w) ** 2)
      return [x, y, front - 0.009]
    })
    strap.push(
      [s * 0.112, 0.625, -0.131],
      [s * 0.111, 0.598, -0.056],
      [s * 0.102, 0.535, -0.058],
    )
    const path = new T.CatmullRomCurve3(
      strap.map(([x, y, z]) => new T.Vector3(x, y, z)),
    )
    const ribbon = new T.PlaneGeometry(0.048, 1, 6, 44)
    const pos = ribbon.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const a = path.getPointAt(0.5 - pos.getY(i)),
        dx = pos.getX(i)
      pos.setXYZ(
        i,
        a.x + dx,
        a.y,
        a.z + dx * a.x * 4.6 * T.MathUtils.smoothstep(-a.z, 0.1, 0.21),
      )
    }
    ribbon.computeVertexNormals()
    p.add(ribbon, orange)
    for (const edge of [0, 1, 5, 6]) {
      const pts = Array.from({ length: 45 }, (_, i) =>
        new T.Vector3().fromBufferAttribute(pos, i * 7 + edge).toArray(),
      )
      const seam = edge === 1 || edge === 5
      p.add(tube(pts, seam ? 0.0009 : 0.0016, 48, 5), seam ? 0xff9b67 : navy)
    }
    const [x, y, z] = strap[5]
    for (const dy of [-0.026, 0, 0.026])
      p.add(
        new T.BoxGeometry(0.057, 0.008, 0.013)
          .rotateY(-s * 0.38)
          .translate(x, y + dy, z + dy * 0.86 - 0.008),
        0xb9c0cb,
      )
    for (const dx of [-0.026, 0.026])
      p.add(
        new T.BoxGeometry(0.006, 0.075, 0.012)
          .rotateX(0.7)
          .translate(x + dx, y, z + dx * s * 0.4 - 0.008),
        navy,
      )
  }
  p.add(
    tube(
      rows.map(([y, , d, z]) => [0, y, z - d - 0.002]),
      0.003,
    ),
    0x858a92,
  )
  p.add(
    new T.CylinderGeometry(0.036, 0.036, 0.023, 28)
      .rotateX(2.15)
      .translate(0, 0.304, -0.417),
    navy,
  )
  p.add(
    new T.CylinderGeometry(0.024, 0.024, 0.012, 24)
      .rotateX(2.15)
      .translate(0, 0.312, -0.43),
    0xbfc3c7,
  )
  p.add(
    new T.BoxGeometry(0.033, 0.011, 0.014).translate(0, 0.315, -0.437),
    0xd92721,
  )
  return p.finish()
}
export function sleeve(length: number, fore: boolean, detail: DetailLevel) {
  const fineSleeve = fore && detail === 'high'
  const profile = fore
    ? [
        [-0.62, 0.014],
        [-0.56, 0.046],
        [-0.45, 0.055],
        [-0.38, 0.052],
        [-0.33, 0.056],
        [-0.22, 0.053],
        [-0.13, 0.05],
        ...(fineSleeve
          ? [
              [-0.04, 0.048],
              [0.05, 0.046],
              [0.13, 0.043],
              [0.19, 0.042],
              [0.22, 0.041],
              [0.25, 0.042],
              [0.28, 0.039],
              [0.32, 0.037],
              // Form both rolled edges on the sleeve itself. Beyond the
              // second roll the opening turns inward, inside the palm heel.
              [0.362, 0.036],
              [0.375, 0.039],
              [0.385, 0.04],
              [0.398, 0.038],
              [0.436, 0.038],
              [0.446, 0.0395],
              [0.458, 0.0395],
              [0.47, 0.038],
              [0.487, 0.036],
              [0.495, 0.033],
              [0.5, 0.023],
            ]
          : [
              [0.015, 0.045],
              [0.04, 0.048],
              [0.105, 0.042],
              [0.14, 0.045],
              [0.2, 0.041],
              [0.22, 0.046],
              [0.28, 0.045],
              [0.37, 0.04],
              [0.4, 0.041],
              [0.5, 0.035],
              [0.55, 0.03],
            ]),
      ]
    : [
        [-0.71, 0.015],
        [-0.68, 0.039],
        [-0.61, 0.059],
        [-0.51, 0.068],
        [-0.4, 0.07],
        [-0.34, 0.067],
        [-0.31, 0.066],
        [-0.22, 0.063],
        [-0.18, 0.066],
        [-0.1, 0.063],
        [0.15, 0.054],
        [0.21, 0.058],
        [0.24, 0.055],
        [0.28, 0.057],
        [0.39, 0.052],
        [0.46, 0.053],
        [0.57, 0.041],
        [0.62, 0.015],
      ]
  const rows = fineSleeve
    ? soften(profile)
    : detail === 'low'
      ? profile.filter((_, i) => i % 3 === 0 || i === profile.length - 1)
      : profile
  const g = surface(
    rows.map(([t, r]) => [t * length, 0.86 * r, 0.81 * r, 0]),
    detail === 'high' ? 24 : detail === 'medium' ? 16 : 5,
  )
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / length
    if (fineSleeve) {
      const angle = Math.atan2(pos.getZ(i), pos.getX(i))
      const fold =
        Math.sin(3 * angle + 14 * y) + 0.45 * Math.sin(5 * angle - 18 * y)
      const fade = 1 - T.MathUtils.smoothstep(y, 0.18, 0.35)
      const radius = 1 + 0.014 * fold * fade
      pos.setXYZ(
        i,
        pos.getX(i) * radius,
        pos.getY(i) + 0.0015 * fold * fade,
        pos.getZ(i) * radius,
      )
    } else if (Math.abs(y) < 0.39)
      pos.setY(i, pos.getY(i) + 0.004 * Math.sin(pos.getX(i) * 47 + y * 13))
  }
  g.computeVertexNormals()

  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++)
    uv.setY(i, (uv.getY(i) + (fore ? 0 : 1)) * 0.5)
  return g
}

export function sleeveMap(primary: string) {
  return assets.texture('sleeve/' + primary, () => {
    const { c, x } = canvas2d(512, 1024)
    x.fillStyle = primary
    x.fillRect(0, 0, 512, 1024)

    for (const u of [128, 384]) {
      for (const y of [0, 512]) {
        x.beginPath()
        x.moveTo(u - 64, y + 440)
        x.bezierCurveTo(u - 96, y + 290, u - 23, y + 194, u - 18, y + 64)
        x.lineTo(u + 18, y + 64)
        x.bezierCurveTo(u + 23, y + 194, u + 96, y + 290, u + 64, y + 440)
        x.closePath()
        x.fillStyle = '#ffffff19'
        x.fill()
        x.strokeStyle = '#e86737'
        x.lineWidth = 4
        x.stroke()
      }
      x.beginPath()
      x.ellipse(u, 418, 72, 87, 0, 0, Math.PI * 2)
      x.fillStyle = '#f3eee3'
      x.fill()
      x.strokeStyle = '#f76831'
      x.stroke()
    }
    for (const [y, h, color] of [
      [509, 133, '#192433'],
      [532, 3, '#404a58'],
      [535, 27, '#121c2a'],
      [562, 3, '#404a58'],
      [614, 5, '#cf552a'],
      [629, 3, '#dce1df'],
    ] as const) {
      x.fillStyle = color
      x.fillRect(0, y, 512, h)
    }
    return canvasTexture(c)
  })
}

export function torsoMap(primary: string) {
  return assets.texture('torso/' + primary, () => {
    const { c, x } = canvas2d(1024, 512)
    x.fillStyle = primary
    x.fillRect(0, 0, 1024, 512)
    for (const u of [0, 512, 1024]) {
      for (let y = 154; y < 510; y += 48) {
        x.fillStyle = '#0003'
        x.fillRect(u - 160, y, 320, 3)
        x.fillStyle = '#ffffff24'
        x.fillRect(u - 160, y + 3, 320, 1)
      }
      for (const side of [-1, 1]) {
        x.beginPath()
        x.moveTo(u + side * 156, 0)
        x.quadraticCurveTo(u + side * 73, 275, u + side * 144, 512)
        x.lineTo(u + side * 256, 512)
        x.lineTo(u + side * 256, 0)
        x.fillStyle = '#0003'
        x.fill()
        x.strokeStyle = '#ffffff45'
        x.lineWidth = 3
        x.stroke()
      }
    }
    x.fillStyle = '#131c2a'
    x.fillRect(0, 0, 1024, 38)
    x.fillRect(0, 482, 1024, 30)
    return canvasTexture(c)
  })
}
