import models from './models'
import { fishDefinition } from './share/definition'
import type { Profile } from './share/types'
import * as T from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  abs,
  cos,
  float,
  fract,
  fwidth,
  length,
  mix,
  sin,
  smoothstep,
  texture,
  uv,
  vec2,
  vec3,
  vec4,
  vertexColor,
} from 'three/tsl'
import { surface, tube } from './share/geometry'
import { RAY_MAP, satin } from './share/scales'
import { addLips } from './share/mouth'
// Spots follow the soft fin rays as they spread from the root.
const spottedFin = new MeshStandardNodeMaterial({
  vertexColors: true,
  map: RAY_MAP,
  emissiveMap: RAY_MAP,
  emissive: 0xffc8ac,
  emissiveIntensity: 0.065,
  bumpMap: RAY_MAP,
  bumpScale: 0.009,
  roughness: 0.54,
  color: new T.Color(1.37, 1.31, 1.29),
  side: T.DoubleSide,
})
const finUv = uv()
const finCellY = finUv.y.mul(16)
const finCellX = finUv.x.mul(8).add(sin(finCellY.floor().mul(21)).mul(0.33))
const finD = length(fract(vec2(finCellX, finCellY)).sub(0.5).mul(vec2(1, 0.84)))
const finAa = fwidth(finD).max(0.018)
const finSpot = float(1)
  .sub(smoothstep(float(0.14).sub(finAa), float(0.14).add(finAa), finD))
  .mul(smoothstep(0.12, 0.42, finUv.x))
const finBase = vertexColor()
  .rgb.mul(texture(RAY_MAP).rgb)
  .mul(vec3(1.37, 1.31, 1.29))
spottedFin.colorNode = vec4(mix(finBase, vec3(0.045, 0.047, 0.085), finSpot), 1)

const profile: Profile = {
  id: 'lion',
  rings: [
    [-0.83, 0.025, 0.016],
    [-0.742, 0.131, 0.075],
    [-0.6, 0.147, 0.091],
    [-0.38, 0.294, 0.166],
    [-0.14, 0.48, 0.235],
    [0.11, 0.543, 0.283],
    [0.34, 0.5, 0.31],
    [0.55, 0.412, 0.326],
    [0.7, 0.337, 0.294],
    [0.816, 0.258, 0.24],
    [0.94, 0.162, 0.17],
    [1.005, 0.076, 0.097],
    [1.02, 0, 0],
  ],
  eye: {
    x: 0.636,
    radius: 0.1088,
    iris: 0xea7337,
    offsetY: 0.067,
    glint: true,
  },
  colors: [0xea3d19, 0xf4461e, 0xffcfb7, 0xed421c],
  markings({ x, v, restHeight, pigment }) {
    const cheek = smoothstep(0.28, 0.9, x)
    const band = x
      .sub(v.mul(0.09))
      .sub(v.mul(v).mul(0.12))
      .add(sin(v.mul(5).add(x.mul(6))).mul(0.021))
      .add(cheek.mul(cheek).mul(0.3))
      .add(cheek.mul(v).mul(0.13))
      .add(
        smoothstep(0.54, 0.88, x).mul(
          v.mul(v).mul(0.21).sub(v.mul(0.11)),
        ),
      )
    const phase = band
      .mul(4.75)
      .add(sin(restHeight.mul(31).add(x.mul(12))).mul(0.018))
    const stripe = abs(fract(phase).sub(0.5))
    const width = cos(x.mul(11).add(v.mul(3))).mul(0.028).add(0.159)
    const white = float(1).sub(
      smoothstep(width.sub(0.018), width.add(0.018), stripe),
    )
    let out = mix(
      pigment,
      vec3(1, 0.89, 0.84),
      white.mul(float(1).sub(smoothstep(0.84, 0.97, x))),
    )
    out = mix(out, vec3(1, 0.75, 0.66), smoothstep(0.62, 0.96, v.negate()).mul(0.75))
    return { pigment: out }
  },
  midline: (x) => -0.21 * T.MathUtils.smoothstep(x, 0.32, 0.94),
  stroke(fin, side, stroke, bend) {
    fin.rotation.y =
      side * (1.24 + 0.19 * Math.cos(stroke) + 0.14 * side * bend)
    fin.rotation.z = 0.045 * Math.cos(stroke)
    fin.rotation.x = side * (0.045 + 0.075 * Math.sin(stroke - 0.5))
  },
  addTail(tail) {
    const caudalTint = new T.Color()
    const caudal = surface(46, 80, (u, a) => {
      const v = Math.cos(a)
      const angle = 1.39 * v
      const reach = 0.65 * u
      return [
        0.065 - reach * (0.48 + 0.52 * Math.cos(angle)),
        0.085 * v + reach * 0.59 * Math.sin(angle),
        Math.sin(a) * (0.075 - 0.07 * u),
        caudalTint.set(0xd9e3f5),
      ]
    })
    tail.add(new T.Mesh(caudal, spottedFin))
  },
  addBody({ model, section, midline, addFlexible, finColor }) {
    const wine = new T.Color(0x391e29)
    const ivory = new T.Color(0xffeee4)
    const tint = new T.Color()
    // Each spine has a broad dark socket, a banded shaft and a pale lance tip.
    const spines = [
      [0.45, 0.632, 0.87],
      [0.34, 0.36, 1.21],
      [0.23, 0.067, 1.43],
      [0.115, -0.21, 1.41],
      [0, -0.46, 1.33],
      [-0.11, -0.746, 1.17],
      [-0.215, -0.96, 0.97],
    ]
    for (const [x, end, top] of spines) {
      const root = section(x).y + midline(x) - 0.087
      const spike = surface(80, 14, (u, a) => {
        const r =
          (0.021 +
            0.052 * (1 - u) ** 2.5 +
            0.015 * Math.exp(-((u - 0.91) ** 2) / 0.0014)) *
          Math.min(1, (1 - u) * 12)
        const band = T.MathUtils.smoothstep(
          Math.cos((top - root) * u * 42),
          -0.25,
          0.18,
        )
        tint
          .copy(finColor)
          .lerp(ivory, Math.max(band, T.MathUtils.smoothstep(u, 0.87, 0.9)))
        tint.lerp(wine, 1 - T.MathUtils.smoothstep(u, 0.08, 0.6))
        return [
          T.MathUtils.lerp(x, end, u) -
            0.022 * Math.sin(Math.PI * u) +
            r * Math.cos(a),
          T.MathUtils.lerp(root, top, u),
          -r * Math.sin(a),
          tint,
        ]
      })
      model.add(new T.Mesh(spike, satin))
    }
    for (const sign of [-1, 1]) {
      const soft = surface(44, 64, (u, a) => {
        const angle = 0.78 * Math.cos(a)
        return [
          -0.34 - 0.35 * u * Math.cos(angle) + 0.16 * Math.sin(angle),
          sign *
            (0.19 +
              0.34 * u * Math.cos(angle) +
              (0.16 + 0.12 * u) * Math.sin(angle)),
          -sign * 0.038 * Math.sin(a) * (1 - 0.9 * u),
          tint.set(0xd1daef),
        ]
      })
      addFlexible(soft, spottedFin)
    }
  },
  addSide({ model, section, midline }, paddle, side) {
    paddle.position.set(0.213, -0.192, side * 0.281)
    const tint = new T.Color()
    // Rays are traced from the upper leading edge to two trailing streamers.
    // Each pair of tips is joined by a recessed curved membrane.
    const tips = [
      [1.33, 0.61],
      [1.18, 0.32],
      [1.07, 0.068],
      [0.96, -0.15],
      [0.75, -0.32],
      [0.78, -0.59],
      [0.51, -0.72],
      [0.21, -0.65],
    ]
    const valleys = [
      [0.89, 0.43],
      [0.79, 0.19],
      [0.74, -0.065],
      [0.68, -0.3],
      [0.45, -0.54],
      [0.265, -0.61],
      [0.078, -0.49],
    ]
    const pearl = new T.Color(0xfff1e2)
    const smoke = new T.Color(0x8c98ac)
    const copper = new T.Color(0xc76539)
    const fan = surface(60, 180, (u, a) => {
      const ray = (1 - Math.cos(a)) * 3.5
      const i = Math.min(6, Math.floor(ray)),
        f = ray - i
      const fold = 4 * f * (1 - f)
      const [x0, y0] = tips[i],
        [x1, y1] = tips[i + 1],
        [cx, cy] = valleys[i]
      const x =
        T.MathUtils.lerp(x0, x1, f) +
        (0.57 + (0.44 * i) / 6) * fold * (cx - 0.5 * (x0 + x1)) * u * u
      const y =
        T.MathUtils.lerp(y0, y1, f) +
        0.55 * fold * (cy - 0.5 * (y0 + y1)) * u * u
      const t = u + 0.032 * Math.sin(3 * ray + u * 7)
      tint.set(0x272433).lerp(smoke, T.MathUtils.smoothstep(t, 0.25, 0.72))
      tint.lerp(
        copper,
        0.5 * Math.exp(-((t - 0.405) ** 2) / 0.0027) +
          0.53 * Math.exp(-((t - 0.72) ** 2) / 0.0019),
      )
      tint.lerp(
        pearl,
        Math.exp(-((t - 0.594) ** 2) / 0.008) +
          T.MathUtils.smoothstep(t, 0.68, 0.91),
      )
      tint.multiplyScalar(
        0.81 +
          0.19 * (1 - fold) -
          0.37 * Math.exp(-((fold - 0.21) ** 2) / 0.012),
      )
      tint.lerp(pearl, 0.39 * Math.exp(-9 * fold))
      tint.multiplyScalar(1 - 0.38 * T.MathUtils.smoothstep(u, 0.975, 1))
      return [
        -u * x,
        u * y +
          0.043 * Math.cos(a) * (1 - u) +
          0.092 * Math.cos(a) * Math.sin(Math.PI * u),
        0.025 * (1 - 0.9 * u) * Math.sin(a) +
          side * u * (0.049 * fold + 0.041 * Math.sin(ray)),
        tint,
      ]
    })
    paddle.add(new T.Mesh(fan, satin))
    // Trace the rear edge of the operculum over the curved cheek.
    const gill = []
    for (let j = 0; j <= 24; j++) {
      const t = j / 24
      const p = section(0.475 - 0.184 * Math.sin(t * Math.PI) + 0.104 * t)
      const v = 0.26 - 1.14 * t
      gill.push(
        new T.Vector3(
          p.x,
          p.y * v + midline(p.x),
          side * (p.z * Math.sqrt(1 - v * v) + 0.002),
        ),
      )
    }
    tube(model, 0xc33619, 0.008, gill)
    tube(model, 0xe45530, 0.014, [
      new T.Vector3(0.927, -0.276, side * 0.163),
      new T.Vector3(0.912, -0.323, side * 0.206),
      new T.Vector3(0.937, -0.367, side * 0.249),
    ])
    for (const rear of [false, true]) {
      const pelvic = surface(36, 30, (u, a) => {
        const width = 0.098 * Math.sin(Math.PI * u) ** 0.8
        const swing = rear
          ? -0.22 * u * u + 0.12 * u
          : 0.11 * Math.sin(Math.PI * u)
        return [
          (rear ? 0.16 : 0.46) + swing + width * Math.cos(a),
          -0.418 - u * (rear ? 0.48 : 0.369),
          side * (0.075 + 0.117 * u) + 0.34 * width * Math.sin(a),
          tint.set(0x312a36).lerp(smoke, u * u),
        ]
      })
      model.add(new T.Mesh(pelvic, spottedFin))
    }
  },
  addMouth(body) {
    addLips(body, {
      width: 0.174,
      center: 0.013,
      opening: 0.047,
      drop: -0.078,
      color: 0xffd5bd,
      detail(mouth, segments, sides) {
        const { model } = body
        for (const sign of [-1, 1]) {
          const points = []
          for (let i = 0; i <= segments; i += 4) {
            const p = new T.Vector3().fromBufferAttribute(
              mouth.attributes.position,
              i * sides + (sign > 0 ? 0 : sides / 2),
            )
            p.y += sign * 0.008
            points.push(p)
          }
          tube(model, 0xffc6aa, 0.017, points)
        }
      },
    })
  },
}
/** Public model definition — importable on its own. */
export const lionfish = fishDefinition(models.lionfish, profile)

export default profile
