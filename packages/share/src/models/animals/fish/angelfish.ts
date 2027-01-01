import models from './models'
import { fishDefinition } from './share/definition'
import type { Profile } from './share/types'
import * as T from 'three'
import { abs, cos, float, max, min, mix, sin, smoothstep, vec3 } from 'three/tsl'
import { surface, ringSampler } from './share/geometry'
import { satin } from './share/scales'
import { addLips } from './share/mouth'

const profile: Profile = {
  id: 'angelfish',
  rings: [
    [-0.84, 0.02, 0.01],
    [-0.76, 0.138, 0.045],
    [-0.63, 0.17, 0.073],
    [-0.38, 0.414, 0.14],
    [-0.13, 0.603, 0.194],
    [0.12, 0.665, 0.21],
    [0.35, 0.579, 0.194],
    [0.58, 0.39, 0.15],
    [0.79, 0.133, 0.085],
    [0.93, 0.061, 0.05],
    [0.95, 0, 0],
  ],
  eye: { x: 0.59, radius: 0.09512, iris: 0xb7b6ac, yaw: 0.34 },
  colors: [0xf6a42b, 0xffb337, 0xffdfa1, 0xb9d1e9],
  scaleDensity: [1.85, 1.12],
  flank: (x, y, z) => [x, z, y],
  flex: (y) => 1 - T.MathUtils.smoothstep(Math.abs(y), 0.18, 0.85),
  markings({ x, v, pigment }) {
    const h = abs(v)
    const sweep = max(0, h.sub(0.51))
    const front = float(0.21)
      .sub(v.mul(v).mul(0.075))
      .sub(sweep.mul(sweep).mul(2.32))
    const rear = float(-0.326)
      .add(sin(v.mul(4)).mul(0.055))
      .sub(sweep.mul(sweep).mul(1.93))
    const bars = min(abs(x.sub(front)).sub(0.074), abs(x.sub(rear)).sub(0.095))
    const veil = smoothstep(0.31, 0.68, h).mul(
      float(1).sub(smoothstep(rear.sub(0.11), rear.sub(0.08), x)),
    )
    const veilShade = float(0.92)
      .add(cos(x.sub(h.mul(0.74)).mul(87)).mul(0.08))
      .add(cos(x.sub(h.mul(0.74)).mul(174)).mul(0.04))
    let out = mix(pigment, vec3(0.54, 0.68, 0.86).mul(veilShade), veil)
    out = mix(
      out,
      vec3(0.012, 0.036, 0.16),
      float(1).sub(smoothstep(-0.007, 0.007, bars)),
    )
    return {
      pigment: out,
      coverageScale: float(1).sub(max(veil, smoothstep(0.46, 0.74, h))),
    }
  },
  addTail(tail, caudalFin) {
    const caudalTint = new T.Color()
    const caudal = surface(46, 80, (u, a) => {
      const v = Math.cos(a)
      const span = 0.47 + 0.17 * v * v
      const rays = Math.cos(v * 38)
      caudalTint
        .set(0x172e64)
        .lerp(caudalFin, T.MathUtils.smoothstep(u * span, 0.14, 0.16))
      caudalTint.multiplyScalar(0.94 + 0.06 * rays)
      return [
        0.065 - u * span,
        v * (0.105 + 0.39 * u),
        Math.sin(a) * (0.073 - 0.067 * u) * (1 + 0.1 * rays),
        caudalTint,
      ]
    })
    tail.add(new T.Mesh(caudal, satin))
  },
  addBody({ skinMesh, addFlexible }) {
    const backColor = new T.Color(profile.colors[0])
    // Horizontal sections (height, leading edge, trailing edge) extend
    // the flank pattern continuously over the dorsal and anal fins.
    function sail(sign: number, rows: number[][]) {
      const outline = new T.CatmullRomCurve3(
        rows.map(([h, f, b]) => new T.Vector3(h, f, b)),
      )
      const ring = ringSampler(outline)
      const uv: number[] = []
      const geo = surface(96, 64, (u, a) => {
        const { x: h, y: front, z: rear } = ring(u)
        const x = T.MathUtils.lerp(rear, front, 0.5 + 0.5 * Math.cos(a))
        uv.push(x, sign * h)
        return [x, sign * h, -sign * Math.sin(a) * 0.073 * (1 - u), backColor]
      })
      geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
      addFlexible(geo, skinMesh.material)
    }
    sail(1, [
      [0.08, -0.36, -0.55],
      [0.39, 0.37, -0.77],
      [0.63, 0.31, -0.74],
      [0.86, 0.012, -0.605],
      [1.04, -0.31, -0.69],
      [1.21, -0.71, -0.94],
      [1.33, -1.08, -1.2],
      [1.34, -1.23, -1.23],
    ])
    sail(-1, [
      [0.08, -0.37, -0.55],
      [0.38, 0.32, -0.77],
      [0.59, 0.135, -0.74],
      [0.79, -0.22, -0.73],
      [0.97, -0.55, -0.83],
      [1.07, -0.79, -0.95],
      [1.11, -1.015, -1.015],
    ])
  },
  addSide({ model, finColor, section }, paddle, side) {
    const base = section(0.22)
    paddle.position.set(0.22, -base.y * 0.23, side * base.z * 0.92)
    const blue = new T.Color(0x192f61)
    const streamer = surface(44, 16, (u, a) => [
      0.32 - 0.54 * u * u + 0.052 * (1 - u) * Math.cos(a),
      -0.51 - 0.65 * u + 0.03 * Math.cos(a) * (1 - u),
      side * (0.055 + 0.057 * u) + 0.019 * Math.sin(a) * (1 - u),
      side === 1 ? finColor : blue,
    ])
    model.add(new T.Mesh(streamer, satin))
    const fan = surface(32, 40, (u, a) => [
      -u * (0.4 + 0.088 * Math.cos(a)),
      (0.04 + 0.14 * u) * Math.cos(a) - 0.025 * u,
      0.029 * Math.sin(a) * (1 - 0.85 * u),
      finColor,
    ])
    paddle.add(new T.Mesh(fan, satin))
  },
  addMouth(body) {
    addLips(body, { width: 0.061, center: 0.012 })
  },
}
/** Public model definition — importable on its own. */
export const angelfish = fishDefinition(models.angelfish, profile)

export default profile
