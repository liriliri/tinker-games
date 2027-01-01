import { sweptFin } from './share/fins'
import * as T from 'three'
import { abs, exp, float, length, mix, pow, smoothstep, vec2, vec3 } from 'three/tsl'
import models from './models'
import { fishDefinition } from './share/definition'
import type { Profile } from './share/types'
import { surface } from './share/geometry'

const steel = new T.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.38,
  metalness: 0.13,
  side: T.DoubleSide,
})

function foil(rows: [number, number, number][], thickness: number, silver = 0) {
  return sweptFin(rows, thickness, [0x071d3b, 0x334d73, 0xc7d8eb], silver)
}

const profile: Profile = {
  id: 'sword',
  // Continue the upper jaw through the bill to keep a single smooth silhouette.
  rings: [
    [-0.82, 0, 0],
    [-0.773, 0.061, 0.046],
    [-0.69, 0.058, 0.044],
    [-0.51, 0.091, 0.071],
    [-0.26, 0.162, 0.118],
    [-0.032, 0.216, 0.158],
    [0.122, 0.254, 0.177],
    [0.278, 0.231, 0.163],
    [0.412, 0.169, 0.137],
    [0.508, 0.112, 0.099],
    [0.596, 0.05, 0.064],
    [0.686, 0.035, 0.047],
    [0.86, 0.024, 0.035],
    [1.048, 0.009, 0.014],
    [1.136, 0, 0],
  ],
  midline(x) {
    return (
      -0.014 +
      0.025 * T.MathUtils.smoothstep(-0.48, -0.07, -x) +
      0.053 * T.MathUtils.smoothstep(x, 0.38, 0.66) +
      0.046 * T.MathUtils.smoothstep(x, 0.66, 1.24)
    )
  },
  eye: {
    x: 0.356,
    radius: 0.043,
    iris: 0x687d98,
    yaw: 0.235,
    pitch: 0.1,
    inset: 0.909,
    offsetY: -0.025,
    glint: true,
  },
  sides: 128,
  cheek(x, y, z) {
    // A shallow orbital rim blends into the ridge at the base of the bill.
    const dx = (x - 0.356) / 0.058
    const dy = (y - 0.023) / 0.049
    const r = Math.hypot(dx, dy)
    const rim = 0.074 * Math.exp(-(((r - 1) / 0.41) ** 2))
    const socket = 0.068 * Math.exp(-1.65 * r * r)
    const brow =
      0.064 * Math.exp(-0.54 * dx * dx - 4 * (dy - 1 + 0.17 * dx) ** 2)
    return z * (1 + rim + brow - socket)
  },
  colors: [0x102949, 0x92a8c5, 0xe3e9ef, 0x314d72],
  fineScales: true,
  markings({ x, v, restHeight, pigment }) {
    const bill = smoothstep(0.43, 0.63, x)
    const border = float(0.35)
      .sub(smoothstep(0.15, 0.47, x).mul(0.36))
      .sub(bill.mul(0.72))
    const cape = smoothstep(border.sub(0.026), border.add(0.026), v)
    const slate = mix(
      vec3(0.013, 0.042, 0.101),
      vec3(0.004, 0.014, 0.044),
      smoothstep(0.66, 1, v),
    )
    let out = mix(pigment, slate, cape)
    const silver = float(1).sub(smoothstep(-0.46, 0.09, v.add(bill.mul(0.14))))
    out = mix(
      out,
      vec3(0.84, 0.88, 0.95),
      silver.mul(float(1).sub(bill)).mul(0.84),
    )
    out = mix(out, vec3(0.021, 0.052, 0.106), bill.mul(0.58))
    const gill = x.sub(0.122).sub(v.mul(v).mul(0.073))
    const gate = smoothstep(-0.79, -0.55, v).mul(
      float(1).sub(smoothstep(0.31, 0.44, v)),
    )
    out = out.mul(
      float(1).sub(exp(gill.mul(gill).mul(-550)).mul(gate).mul(0.34)),
    )
    out = mix(
      out,
      vec3(0.004, 0.014, 0.037),
      float(1).sub(smoothstep(0.003, 0.008, abs(gill))).mul(gate),
    )
    const socket = vec2(x, restHeight).sub(vec2(0.356, 0.009)).div(vec2(0.058, 0.049))
    const orbit = length(socket)
    out = out.mul(float(1).sub(exp(orbit.mul(orbit).mul(-1.45)).mul(0.82)))
    out = out.mul(
      float(1).sub(exp(pow(abs(orbit.sub(0.73)), 2).mul(-12)).mul(0.54)),
    )
    return { pigment: out }
  },
  addTail(tail) {
    const geo = foil(
      [
        [-0.349, -0.314, -0.314],
        [-0.295, -0.223, -0.266],
        [-0.18, -0.128, -0.205],
        [-0.067, 0.006, -0.143],
        [0, 0.064, -0.134],
        [0.071, 0.018, -0.148],
        [0.23, -0.129, -0.228],
        [0.355, -0.267, -0.311],
        [0.411, -0.37, -0.37],
      ],
      0.046,
    )
    tail.add(new T.Mesh(geo, steel))
  },
  addBody({ addFlexible }) {
    const dorsal = foil(
      [
        [0.136, 0.246, -0.289],
        [0.235, 0.187, -0.183],
        [0.34, 0.112, -0.137],
        [0.45, 0.014, -0.149],
        [0.544, -0.105, -0.18],
        [0.602, -0.198, -0.198],
      ],
      0.032,
    )
    const second = foil(
      [
        [0.026, -0.41, -0.675],
        [0.105, -0.53, -0.618],
        [0.143, -0.621, -0.621],
      ],
      0.014,
    )
    const anal = foil(
      [
        [-0.041, -0.235, -0.493],
        [-0.111, -0.31, -0.558],
        [-0.19, -0.403, -0.55],
        [-0.246, -0.49, -0.543],
        [-0.297, -0.562, -0.562],
      ],
      0.018,
      0.44,
    )
    for (const geo of [dorsal, second, anal]) {
      addFlexible(geo, steel)
    }
  },
  addSide(_body, paddle, side) {
    paddle.position.set(0.106, -0.154, side * 0.134)
    paddle.add(
      new T.Mesh(
        foil(
          [
            [0.024, 0.032, -0.034],
            [-0.068, -0.045, -0.136],
            [-0.191, -0.202, -0.256],
            [-0.31, -0.415, -0.415],
          ],
          0.017,
          0.88,
        ),
        steel,
      ),
    )
  },
  stroke(fin, side, t, bend) {
    fin.rotation.y = side * (0.62 + 0.09 * Math.sin(t) + 0.15 * side * bend)
    fin.rotation.z = 0.043 * Math.cos(t)
    fin.rotation.x = side * 0.12 * Math.sin(t)
  },
  addMouth({ model, section, midline }) {
    const chin = new T.Color(0xbacadd),
      rim = new T.Color(0xf0f3fc),
      tint = new T.Color()
    // The jaw starts inside the cheek and narrows to a free lower lip.
    function lip(x: number) {
      const t = (x - 0.35) / 0.239
      return -0.093 + 0.033 * t + 0.021 * Math.sin(Math.PI * t)
    }
    function width(x: number) {
      return (
        0.112 * Math.max(0, Math.sin((Math.PI * (x - 0.195)) / 0.394)) ** 0.82
      )
    }
    const jaw = surface(52, 40, (u, a) => {
      const x = 0.195 + 0.394 * u
      const depth = 0.121 * Math.sin(Math.PI * u) ** 0.89 * (1 - 0.33 * u)
      const v = Math.cos(a)
      tint.copy(chin).lerp(rim, 0.5 + 0.5 * v)
      return [
        x,
        lip(x) + v * (v > 0 ? 0.006 : depth),
        width(x) * Math.sin(a),
        tint,
      ]
    })
    model.add(new T.Mesh(jaw, steel))
    const slit = surface(48, 36, (u, a) => {
      const x = 0.35 + 0.239 * u
      const y = lip(x) + 0.004
      const p = section(x)
      const z = p.z * Math.sqrt(Math.max(0, 1 - ((y - midline(x)) / p.y) ** 2))
      const edge = Math.max(width(x), z) + 0.009 * Math.sin(Math.PI * u)
      return [
        x,
        y + 0.011 * Math.cos(a) * Math.sin(Math.PI * u),
        Math.sin(a) * edge,
        tint.set(0x060e1c),
      ]
    })
    const mouth = new T.Mesh(slit, steel)
    mouth.name = 'lips'
    model.add(mouth)
  },
}
/** Public model definition — importable on its own. */
export const swordfish = fishDefinition(models.swordfish, profile)

export default profile
