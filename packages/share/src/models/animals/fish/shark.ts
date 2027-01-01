import * as T from 'three'
import { cos, dot, exp, float, mix, sin, smoothstep, vec2, vec3 } from 'three/tsl'
import models from './models'
import { fishDefinition } from './share/definition'
import type { Anatomy, Profile } from './share/types'
import { bisect, surface } from './share/geometry'
import { sweptFin } from './share/fins'

const slate = new T.MeshStandardMaterial({
  vertexColors: true,
  side: T.DoubleSide,
  roughness: 0.56,
})
function fin(rows: [number, number, number][], thickness: number) {
  return sweptFin(rows, thickness, [0x243846, 0x537083, 0x9ba8b0])
}

// Trace a narrow crease along the curved skin, tapering both ends.
function crease(
  { model, section, midline }: Anatomy,
  side: number,
  x: number,
  y: number,
  height: number,
  bow: number,
  width: number,
) {
  const black = new T.Color(0x101c26)
  const geo = surface(30, 10, (u, a) => {
    const t = 2 * u - 1
    const px = x + bow * t * t
    const p = section(px)
    const py = y + t * height
    const z = p.z * Math.sqrt(Math.max(0, 1 - ((py - midline(px)) / p.y) ** 2))
    const r = width * (1 - t * t)
    return [px + r * Math.cos(a), py, side * z - r * Math.sin(a), black]
  })
  model.add(new T.Mesh(geo, slate))
}

const centerY = (x: number) =>
  -0.016 + 0.166 * T.MathUtils.smoothstep(x, 0.72, 1.22)
const profile: Profile = {
  id: 'shark',
  rings: [
    [-0.82, 0, 0],
    [-0.76, 0.081, 0.067],
    [-0.62, 0.101, 0.088],
    [-0.42, 0.158, 0.138],
    [-0.205, 0.25, 0.221],
    [0.04, 0.353, 0.297],
    [0.237, 0.383, 0.331],
    [0.47, 0.356, 0.314],
    [0.68, 0.297, 0.275],
    [0.81, 0.266, 0.236],
    [0.91, 0.195, 0.198],
    [1.009, 0.115, 0.147],
    [1.072, 0.047, 0.081],
    [1.1, 0, 0],
  ],
  midline: centerY,
  muzzle(x, y) {
    y += centerY(x)
    const jaw = T.MathUtils.smoothstep(x, 0.69, 0.96)
    return (
      x +
      jaw *
        (0.029 * Math.exp(-((y + 0.132) ** 2) / 0.0011) -
          0.009 * Math.exp(-((y + 0.09) ** 2) / 0.00055))
    )
  },
  eye: {
    x: 0.667,
    radius: 0.04,
    iris: 0x414348,
    glint: true,
    inset: 0.889,
    pitch: 0.41,
    yaw: 0.31,
    offsetY: 0.045,
  },
  sides: 160,
  cheek(x, y, z) {
    // Sculpt a continuous brow and a shallow recess into both cheeks.
    const dx = x - 0.667
    const dy = y - 0.119
    const brow =
      0.019 *
      Math.exp(-((dx / 0.119) ** 2) - ((dy - 0.039 + 0.27 * dx) / 0.033) ** 2)
    const socket = 0.009 * Math.exp(-((dx / 0.053) ** 2) - (dy / 0.046) ** 2)
    return z * (1 + (brow - socket) / 0.255)
  },
  colors: [0x637585, 0x334958, 0xf1ede3, 0x344652],
  fineScales: true,
  markings({ x, v, restHeight }) {
    const edgeY = mix(float(-0.54), float(0.13), smoothstep(0.02, 0.79, x))
      .add(smoothstep(0.12, 0.76, x.negate()).mul(0.49))
      .sub(smoothstep(0.78, 1.09, x).mul(0.49))
    const fleck = sin(x.mul(124).add(sin(v.mul(47))))
      .mul(0.014)
      .add(cos(x.mul(253).add(v.mul(19))).mul(0.009))
      .add(sin(x.mul(49)).mul(0.018))
    const ivory = float(1).sub(
      smoothstep(edgeY.sub(0.014), edgeY.add(0.014), v.add(fleck)),
    )
    const back = mix(
      vec3(0.038, 0.065, 0.09),
      vec3(0.14, 0.19, 0.234),
      smoothstep(0.12, 0.96, v),
    )
    let out = mix(back, vec3(0.82, 0.814, 0.766), ivory)
    const socket = vec2(x.sub(0.667), restHeight.sub(0.103)).mul(vec2(17, 20))
    out = out.mul(float(1).sub(exp(dot(socket, socket).negate()).mul(0.72)))
    const brow = restHeight.sub(0.124).add(x.sub(0.667).mul(0.27)).mul(4)
    out = out.mul(
      float(1).sub(
        exp(brow.mul(brow).mul(-95).sub(x.sub(0.68).mul(x.sub(0.68)).mul(78))).mul(
          0.61,
        ),
      ),
    )
    return { pigment: out }
  },
  addTail(tail) {
    const tailGeo = fin(
      [
        [-0.41, -0.282, -0.282],
        [-0.349, -0.159, -0.241],
        [-0.211, -0.043, -0.18],
        [-0.079, 0.028, -0.132],
        [0.015, 0.059, -0.14],
        [0.094, 0.016, -0.178],
        [0.242, -0.125, -0.25],
        [0.292, -0.178, -0.272],
        [0.303, -0.193, -0.296],
        [0.354, -0.248, -0.313],
        [0.434, -0.359, -0.359],
      ],
      0.061,
    )
    tail.add(new T.Mesh(tailGeo, slate))
  },
  addBody({ addFlexible }) {
    const dorsal = fin(
      [
        [0.218, 0.29, -0.205],
        [0.359, 0.199, -0.153],
        [0.52, 0.074, -0.148],
        [0.643, -0.048, -0.164],
        [0.708, -0.178, -0.178],
      ],
      0.052,
    )
    const second = fin(
      [
        [0.059, -0.402, -0.665],
        [0.15, -0.501, -0.607],
        [0.209, -0.605, -0.605],
      ],
      0.023,
    )
    const anal = fin(
      [
        [-0.097, -0.302, -0.631],
        [-0.182, -0.363, -0.566],
        [-0.255, -0.478, -0.571],
        [-0.316, -0.599, -0.599],
      ],
      0.025,
    )
    for (const geo of [dorsal, second, anal]) {
      addFlexible(geo, slate)
    }
  },
  addSide(_body, paddle, side) {
    paddle.position.set(0.188, -0.176, side * 0.238)
    const wing = fin(
      [
        [0.039, 0.087, -0.128],
        [-0.018, 0.082, -0.228],
        [-0.146, -0.099, -0.342],
        [-0.289, -0.381, -0.487],
        [-0.389, -0.683, -0.683],
      ],
      0.049,
    )
    paddle.add(new T.Mesh(wing, slate))
  },
  stroke(fin, side, t, bend) {
    fin.rotation.y = side * (1.025 + 0.083 * Math.sin(t) + 0.12 * side * bend)
    fin.rotation.z = 0.04 * Math.cos(t)
    fin.rotation.x = side * 0.085 * Math.sin(t)
  },
  addGills(body, side) {
    for (let i = 0; i < 3; i++)
      crease(
        body,
        side,
        0.306 - 0.056 * i,
        0.034 - 0.022 * i,
        0.133,
        0.027,
        0.0056,
      )
    crease(body, side, 0.873, 0.059, 0.009, 0.004, 0.009)
  },
  addMouth({ model, section, midline, curve, muzzle }) {
    // Fit the opening and teeth to the same elliptical cross sections.
    const probe = new T.Vector3()
    function jaw(t: number, h: number) {
      const y = -0.092 + 0.051 * t ** 4 + h * (1 - t ** 4)
      const { lo: tip } = bisect(0.5, 1, (u) => {
        const p = curve.getPoint(u, probe)
        return p.y + y > midline(p.x)
      })
      const lo = curve.getPoint(tip, probe).x
      const x = lo - (lo - 0.59) * t * t
      const p = section(x)
      const z =
        Math.sign(t) *
        p.z *
        Math.sqrt(Math.max(0, 1 - ((y - midline(x)) / p.y) ** 2))
      return new T.Vector3(muzzle(x, y - midline(x)), y, z)
    }
    const gum = new T.Color(0x9c5450)
    const tint = new T.Color()
    const slit = surface(76, 22, (u, a) => {
      const t = 2 * u - 1,
        v = Math.cos(a)
      const p = jaw(t, 0.026 * v)
      tint.set(0x260f15).lerp(gum, Math.max(0, -v) ** 6)
      const lift = 0.005 + 0.004 * Math.sin(a)
      return [p.x + lift * (1 - t * t), p.y, p.z + lift * t, tint]
    })
    const lips = new T.Mesh(slit, slate)
    lips.name = 'lips'
    model.add(lips)
    // Fan the triangles around the jaw, keeping each base on the upper lip.
    const points: number[] = []
    function toothPoint(t: number, h: number) {
      const p = jaw(t, h)
      points.push(p.x + 0.012 * (1 - t * t), p.y, p.z + 0.013 * t)
    }
    for (let i = -13; i <= 13; i++) {
      const t = i / 14.5
      toothPoint(t - 0.032, 0.019)
      toothPoint(t + 0.032, 0.019)
      toothPoint(t * (1 - 0.073 * (1 - t * t)), -0.012)
    }
    const teeth = new T.BufferGeometry()
    teeth.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    teeth.computeVertexNormals()
    model.add(
      new T.Mesh(
        teeth,
        new T.MeshStandardMaterial({ color: 0xfff8e9, side: T.DoubleSide }),
      ),
    )
  },
}
/** Public model definition — importable on its own. */
export const shark = fishDefinition(models.shark, profile)

export default profile
