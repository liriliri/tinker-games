import * as T from 'three'
import { loft } from '../../../../../lib/models/geometry'
import { canvas2d, canvasTexture } from '../../../../../lib/textures/canvas'
import { assets } from '../assets'
import { PaintedParts, tube } from '../parts'
import type { CarEntry, DetailLevel } from '../types'
import { surface, type Profile } from './profile'

const shell: Profile = [
  [-0.139, 0.095, 0.118, -0.05],
  [-0.134, 0.106, 0.13, -0.048],
  [-0.124, 0.117, 0.141, -0.041],
  [-0.104, 0.124, 0.152, -0.031],
  [-0.082, 0.133, 0.159, -0.019],
  [-0.06, 0.136, 0.159, -0.01],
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
    // Crown bands cross the UV seam at the centre of the rear shell.
    for (const edge of [0, 1024]) {
      for (const [width, colour] of [
        [203, team.primary],
        [174, team.accent],
        [156, '#141927'],
        [124, team.primary],
      ] as const) {
        x.fillStyle = colour
        x.beginPath()
        x.moveTo(edge - width, 0)
        x.lineTo(edge + width, 0)
        x.lineTo(edge + width * 0.36, 226)
        x.lineTo(edge, 268)
        x.lineTo(edge - width * 0.36, 226)
        x.fill()
      }
    }
    // Swept temples leave a pearl gap between the crown and the side bands.
    for (const side of [-1, 1]) {
      x.save()
      x.translate(512, 0)
      x.scale(side, 1)
      for (const [inset, colour] of [
        [0, team.primary],
        [13, team.accent],
        [19, '#171c28'],
      ] as const) {
        x.fillStyle = colour
        x.beginPath()
        x.moveTo(105 + inset, 0)
        x.lineTo(286 - inset * 2, 0)
        x.quadraticCurveTo(300 - inset, 82, 405 - inset * 3, 154 - inset)
        x.quadraticCurveTo(199, 122 - inset, 105 + inset, 0)
        x.fill()
      }
      x.restore()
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
    // Close the polar seam with a painted crown and contrasting pinline.
    x.fillStyle = team.accent
    x.fillRect(0, 0, 1024, 19)
    x.fillStyle = '#141927'
    x.fillRect(0, 0, 1024, 15)
    x.font = 'italic 900 76px sans-serif'
    x.textAlign = 'center'
    x.fillStyle = 'white'
    x.strokeStyle = '#111829'
    x.lineWidth = 7
    for (const u of [0, 190, 834, 512, 1024]) {
      const y = u === 512 ? 157 : u % 1024 === 0 ? 180 : 310
      x.save()
      x.translate(u, y)
      x.scale(u === 190 || u === 834 ? 0.72 : 1, 1)
      x.strokeText(String(driver.number), 0, 0)
      x.fillText(String(driver.number), 0, 0)
      x.restore()
    }
    return canvasTexture(c)
  })
}
// The same elliptical sections locate the trim and the painted shell.
function onShell(y: number, angle: number, lift = 0) {
  let i = 1
  while (shell[i][0] < y) i++
  const a = shell[i - 1],
    b = shell[i]
  const t = (y - a[0]) / (b[0] - a[0])
  const at = (k: number) => T.MathUtils.lerp(a[k], b[k], t)
  return new T.Vector3(
    (at(1) + lift) * Math.sin(angle),
    y,
    at(3) - (at(2) + lift) * Math.cos(angle),
  )
}

// Use a smooth compound curve for the reflective surface. Following the
// shell's linear sections directly puts visible kinks in the horizon.
function lensPoint(u: number, v: number, border = 0, offset = 0) {
  const temple = u * u
  const a = u * (1.68 - 0.12 * v ** 4 + border * 5)
  const y =
    0.008 + 0.006 * temple + v * (0.036 - 0.016 * temple * temple + border)
  const crown = 0.007 * v * v + 0.002 * v
  return new T.Vector3(
    (0.156 - crown + offset) * Math.sin(a),
    y,
    -(0.178 - crown - 0.005 * v + offset) * Math.cos(a),
  )
}

function shield(detail: DetailLevel, seal: boolean) {
  const n = detail === 'high' ? 36 : detail === 'medium' ? 24 : 12
  const rows = detail === 'low' ? 6 : detail === 'high' ? 10 : 8
  if (!seal) {
    return loft(
      Array.from({ length: rows + 1 }, (_, i) =>
        Array.from({ length: n + 1 }, (_, j) =>
          lensPoint(1 - (2 * j) / n, (2 * i) / rows - 1),
        ),
      ),
    )
  }
  // Walk the lens boundary once, using exactly the same edge samples.
  const edge: [number, number][] = []
  for (const side of [1, -1]) {
    for (let j = 0; j < n; j++) edge.push([side * (1 - (2 * j) / n), -side])
    for (let i = 0; i < rows; i++)
      edge.push([-side, side * ((2 * i) / rows - 1)])
  }
  const seat = edge.map(([u, v]) => {
    const p = lensPoint(u, v, 0.006)
    return onShell(
      p.y,
      u * (1.71 - 0.12 * v ** 4),
      detail === 'low' ? -0.011 : -0.003,
    )
  })
  return loft(
    [
      seat,
      edge.map(([u, v]) => lensPoint(u, v, 0.004, -0.003)),
      edge.map(([u, v]) => lensPoint(u, v, 0.002, -0.0005)),
      edge.map(([u, v]) => lensPoint(u, v)),
    ],
    { closed: true },
  )
}

function browBand(entry: CarEntry) {
  const { primary, accent, short } = entry.team
  const map = assets.texture(
    'helmet/brow/' + [short, primary, accent].join('/'),
    () => {
      const { c, x } = canvas2d(1024, 48)
      x.fillStyle = '#10131b'
      x.fillRect(0, 0, 1024, 48)
      x.fillStyle = primary
      x.fillRect(0, 0, 1024, 6)
      x.fillStyle = accent
      x.fillRect(0, 44, 1024, 4)
      x.font = 'italic 900 32px sans-serif'
      x.textAlign = 'center'
      x.fillStyle = '#f1f3f6'
      x.fillText(short.split('').join('  '), 512, 36, 310)
      return canvasTexture(c)
    },
  )
  const g = assets.geometry('helmet/brow', () =>
    loft(
      [0.63, 0.81, 1].map((v) =>
        Array.from({ length: 33 }, (_, i) =>
          lensPoint(1 - i / 16, v, 0, 0.0009),
        ),
      ),
    ),
  )
  return new T.Mesh(g, new T.MeshStandardMaterial({ map, roughness: 0.53 }))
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
        new T.CylinderGeometry(r, r, 0.004, 10)
          .rotateZ(Math.PI / 2)
          .translate(s * x, 0.009, -0.022),
        color,
      )
    }
    // The brow scoops taper back into the crown.
    for (const angle of [0.48, 0.59, 0.7]) {
      const path = [0.059, 0.067, 0.079, 0.084].map((y, i) =>
        onShell(y, s * angle, [-0.003, 0.001, 0, -0.004][i]).toArray(),
      )
      parts.add(tube(path, 0.004, 6, 5), 0x101521)
    }
    // Tear-off posts have a dark grommet and a small exposed screw head.
    for (const u of [0.49, 0.71]) {
      const pin = lensPoint(s * u, -0.1)
      for (const [radius, depth, color] of [
        [0.005, 0.003, 0x111721],
        [0.0029, 0.005, 0x89929c],
        [0.0013, 0.0055, 0x242932],
      ]) {
        parts.add(
          new T.CylinderGeometry(radius, radius, depth, 6)
            .translate(0, depth / 2 - 0.001, 0)
            .rotateX(-Math.PI / 2)
            .rotateY(-s * u * 1.68)
            .translate(pin.x, pin.y, pin.z),
          color,
        )
      }
    }
  }
  const latch = lensPoint(-0.19, -1)
  parts.add(
    new T.BoxGeometry(0.021, 0.011, 0.007)
      .rotateY(0.32)
      .translate(latch.x, latch.y - 0.002, latch.z),
    0x161c25,
  )
  parts.add(
    new T.BoxGeometry(0.014, 0.002, 0.004)
      .rotateY(0.32)
      .translate(latch.x - 0.001, latch.y, latch.z - 0.004),
    0x69747e,
  )
  // The chin grille flares into the cheek panels. Each row follows the
  // underlying shell so the bevel meets the paint along the full arc.
  const arc = (y: number, width: number, lift: number) =>
    Array.from({ length: 9 }, (_, i) => onShell(y, (1 - i / 4) * width, lift))
  parts.add(
    loft([
      arc(-0.12, 0.28, -0.002),
      arc(-0.115, 0.3, 0.004),
      arc(-0.08, 0.4, 0.005),
      arc(-0.073, 0.38, -0.002),
    ]),
    0x111520,
  )
  for (const y of [-0.106, -0.096, -0.086]) {
    const width = 0.25 + (y + 0.106) * 3
    parts.add(
      loft([
        arc(y - 0.002, width, 0.005),
        arc(y, width, 0.008),
        arc(y + 0.002, width, 0.004),
      ]),
      0x505866,
    )
  }
  // Carbon extraction lip over the rear vents, tapered into both temples.
  const rows = Array.from({ length: 17 }, (_, i) => {
    const u = i / 8 - 1,
      a = Math.PI - u * 1.18
    const y = 0.087 - 0.029 * u * u,
      depth = 1 - u * u
    return [
      onShell(y, a, -0.003),
      onShell(y - 0.008, a, 0.018 * depth),
      onShell(y - 0.014, a, 0.017 * depth),
      onShell(y - 0.021, a, -0.004),
    ]
  })
  parts.add(loft(rows, { closed: true, caps: true }), 0x212734)
  for (const angle of [-0.55, -0.32, 0.32, 0.55]) {
    parts.add(
      tube(
        [-0.082, 0, 0.082].map((d) =>
          onShell(0.057, Math.PI + angle + d, 0.001).toArray(),
        ),
        0.004,
        6,
      ),
      0x080c14,
    )
  }
  return parts.finish()
}
export function createHelmet(entry: CarEntry, detail: DetailLevel) {
  const high = detail === 'high'
  const profile =
    detail === 'low'
      ? shell.filter((_, i) => i % 2 === 0 || i === shell.length - 1)
      : shell
  const root = new T.Group()
  root.name = 'helmet'
  root.position.set(0, 0.677, -0.175)
  root.scale.setScalar(0.82)
  root.add(
    new T.Mesh(
      assets.geometry('shell/' + detail, () =>
        surface(profile, high ? 36 : detail === 'medium' ? 28 : 10),
      ),
      new T.MeshPhysicalMaterial({
        map: paintHelmet(entry, high),
        roughness: 0.36,
        clearcoat: high ? 0.68 : 0,
        clearcoatRoughness: 0.18,
      }),
    ),
    new T.Mesh(
      assets.geometry('shield/' + detail, () => shield(detail, true)),
      new T.MeshStandardMaterial({ color: 0x090b10 }),
    ),
    new T.Mesh(
      assets.geometry('glass/' + detail, () => shield(detail, false)),
      new T.MeshPhysicalMaterial({
        color: 0x14223b,
        roughness: high ? 0.075 : 0.15,
        metalness: 0.82,
        clearcoat: high ? 0.58 : 0,
        clearcoatRoughness: 0.085,
        iridescence: high ? 0.21 : 0,
        iridescenceIOR: 1.36,
        iridescenceThicknessRange: [180, 340],
      }),
    ),
  )
  if (high)
    root.add(
      browBand(entry),
      new T.Mesh(
        assets.geometry('helmet/trim', hardware),
        new T.MeshStandardMaterial({
          vertexColors: true,
          metalness: 0.38,
          roughness: 0.43,
        }),
      ),
    )
  return root
}
