import * as THREE from 'three'
import { mergeGeometries } from '../../../../../lib/three/geometry'
import { canvas2d, canvasTexture } from '../../../../../textures/share/canvas'
import { assets } from '../assets'

export const GRIP_X = 0.132
export const GRIP_Z = 0.02

const _qA = new THREE.Quaternion(),
  _vA = new THREE.Vector3(),
  _vB = new THREE.Vector3(0, 1, 0)
function aimY(
  g: THREE.BufferGeometry,
  dx: number,
  dy: number,
  dz: number,
): THREE.BufferGeometry {
  _vA.set(dx, dy, dz).normalize()
  return g.applyQuaternion(_qA.setFromUnitVectors(_vB, _vA))
}

function gloveGeometry(side: number): THREE.BufferGeometry[] {
  const s = side
  const out: THREE.BufferGeometry[] = []
  const palm = new THREE.SphereGeometry(1, 12, 9)
  palm.scale(0.021, 0.045, 0.03)
  palm.translate(s * 0.019, 0.004, 0.003)
  out.push(palm)

  const FY = [0.031, 0.011, -0.009, -0.028]
  const LEN = [1.0, 1.0, 0.94, 0.86]
  for (let i = 0; i < 4; i++) {
    const y = FY[i],
      k = LEN[i],
      r = 0.0098 - i * 0.0007
    const knuck = new THREE.SphereGeometry(r * 1.14, 8, 6)
    knuck.translate(s * 0.014, y, -0.01)
    out.push(knuck)

    const prox = new THREE.CapsuleGeometry(r, 0.021 * k, 2, 8)
    aimY(prox, -s * 0.62, 0, -0.78)
    prox.translate(s * 0.005, y, -0.021)
    out.push(prox)

    const tip = new THREE.CapsuleGeometry(r * 0.86, 0.016 * k, 2, 8)
    aimY(tip, -s * 0.96, 0, -0.28)
    tip.translate(-s * 0.015, y - 0.001, -0.026)
    out.push(tip)
  }

  const thumb = new THREE.CapsuleGeometry(0.0108, 0.03, 3, 8)
  aimY(thumb, -s * 0.2, 0.9, -0.39)
  thumb.translate(s * 0.014, 0.044, -0.012)
  out.push(thumb)

  for (const g of out) {
    g.rotateZ(0.3 * s)
    g.translate(s * GRIP_X, 0, GRIP_Z)
  }
  return out
}

export function wheelGeometry(high: boolean) {
  const parts: THREE.BufferGeometry[] = []
  const colors: number[] = []
  function add(g: THREE.BufferGeometry, hex: number) {
    const c = new THREE.Color(hex)
    for (let i = 0; i < g.attributes.position.count; i++)
      colors.push(c.r, c.g, c.b)
    parts.push(g)
  }
  const outline = new THREE.Shape()
  outline.moveTo(-0.068, 0.089)
  for (const [x, y] of [
    [0.068, 0.089],
    [0.133, 0.064],
    [0.147, 0.042],
    [0.139, -0.06],
    [0.07, -0.087],
    [-0.07, -0.087],
    [-0.139, -0.06],
    [-0.147, 0.042],
    [-0.133, 0.064],
  ])
    outline.lineTo(x, y)
  outline.closePath()
  const face = new THREE.ExtrudeGeometry(outline, {
    depth: 0.022,
    bevelSize: 0.005,
    bevelThickness: 0.004,
    bevelSegments: 1,
  })
  add(face.translate(0, 0, -0.011), 0x191c24)
  const button = (x: number, y: number, r: number, color: number) => {
    const g = new THREE.CylinderGeometry(r, r, 0.013, high ? 12 : 6)
    add(g.rotateX(Math.PI / 2).translate(x, y, 0.021), color)
  }
  for (const side of [-1, 1]) {
    add(
      new THREE.CapsuleGeometry(0.022, 0.082, 2, 8)
        .rotateZ(side * 0.3)
        .translate(side * GRIP_X, 0, GRIP_Z),
      0x242634,
    )
    add(
      new THREE.BoxGeometry(0.055, 0.092, 0.009)
        .rotateY(side * 0.24)
        .translate(side * 0.088, 0, -0.029),
      0x9499a2,
    )
    if (high) {
      for (const part of gloveGeometry(side)) add(part, 0xe1e5ed)
      add(
        new THREE.BoxGeometry(0.028, 0.052, 0.012)
          .rotateZ(side * 0.3)
          .translate(side * 0.15, 0, 0.048),
        0x202836,
      )
      for (let i = 0; i < 4; i++)
        button(
          side * 0.087,
          0.052 - i * 0.026,
          0.009,
          [0xff4247, 0x38e3fc, 0xffc72a, 0x70e08b][i],
        )
    } else
      add(
        new THREE.SphereGeometry(1, 8, 6)
          .scale(0.037, 0.055, 0.037)
          .translate(side * GRIP_X, 0, GRIP_Z),
        0xe1e5ed,
      )
    button(side * 0.049, -0.05, 0.017, side > 0 ? 0x208bfa : 0xff3838)
  }
  button(0, -0.051, 0.02, 0xf8c320)
  if (high)
    for (let i = -6; i <= 6; i++)
      button(
        i * 0.009,
        0.076,
        0.0036,
        i < 0 ? 0x39fa80 : i < 4 ? 0xff4444 : 0x408bff,
      )
  const g = mergeGeometries(parts)
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  return g
}

export function instrument(gear: number) {
  return assets.texture('driver/gear/' + gear, () => {
    const { c, x } = canvas2d(256, 144)
    x.fillStyle = '#091522'
    x.fillRect(0, 0, 256, 144)
    x.textAlign = 'center'
    x.font = 'bold 110px monospace'
    x.fillStyle = '#fff'
    x.fillText(gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear), 128, 114)
    x.font = 'bold 22px monospace'
    x.fillStyle = '#59efff'
    x.fillText('GEAR', 128, 24)
    for (const side of [-1, 1])
      for (let i = 0; i < 8; i++) {
        x.fillStyle = i < 2 ? '#ff5656' : i < 4 ? '#ffd23d' : '#3ae3bd'
        x.fillRect(105 + side * 85, 12 + 16 * i, 44, 10)
      }
    return canvasTexture(c)
  })
}
