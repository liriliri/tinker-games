import { addEye } from './eyes'
import * as T from 'three'
import { profiles, type Species } from './profiles'
import { skinFor, satin } from './scales'
const MATERIALS = new Map<number, T.MeshStandardMaterial>()
function paint(color: number) {
  if (!MATERIALS.has(color))
    MATERIALS.set(color, new T.MeshStandardMaterial({ color, roughness: 0.27 }))
  return MATERIALS.get(color)!
}
function tube(
  parent: T.Object3D,
  color: number,
  r: number,
  points: T.Vector3[],
) {
  const curve = new T.CatmullRomCurve3(points)
  parent.add(new T.Mesh(new T.TubeGeometry(curve, 24, r, 8), paint(color)))
}
function surface(
  segments: number,
  sides: number,
  vertex: (u: number, a: number) => [number, number, number, T.Color],
) {
  const uv: number[] = []
  const points: number[] = [],
    colors: number[] = [],
    indices: number[] = []
  for (let i = 0; i <= segments; i++) {
    for (let j = 0; j < sides; j++) {
      const [x, y, z, c] = vertex(i / segments, (j * 2 * Math.PI) / sides)
      uv.push(i / segments, 0.5 + 0.49 * Math.cos((j * 2 * Math.PI) / sides))
      points.push(x, y, z)
      colors.push(c.r, c.g, c.b)
      if (i) {
        const a = (i - 1) * sides + j,
          b = (i - 1) * sides + ((j + 1) % sides)
        indices.push(a, b, a + sides, b, b + sides, a + sides)
      }
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

// Closed tapered elliptical sections follow the swept fin's center line.
function blade(
  parent: T.Object3D,
  color: number,
  x: number,
  y: number,
  z: number,
  dx: number,
  dy: number,
  width: number,
  sweep = 0,
  banded = false,
) {
  const length = Math.hypot(dx, dy)
  const base = new T.Color(color)
  const warm = new T.Color(0xffe7a4)
  const tint = new T.Color()
  const geo = surface(36, 36, (u, a) => {
    const edge = Math.sin(Math.PI * u) ** 0.51
    const cross =
      width * edge * (0.46 + u * 1.03) * Math.cos(a) +
      sweep * Math.sin(Math.PI * u)
    tint.copy(base).lerp(warm, 0.12 * u + 0.53 * u ** 6)
    if (banded && Math.sin(u * 21) > 0.32) tint.set(0xffebc2)
    tint.multiplyScalar(
      0.94 + 0.06 * Math.cos((28 * cross) / (width * (u + 0.45))),
    )
    return [
      dx * u - (dy * cross) / length,
      dy * u + (dx * cross) / length,
      Math.sin(a) * edge * width * 0.26,
      tint,
    ]
  })
  const fin = new T.Mesh(geo, satin)
  fin.position.set(x, y, z)
  parent.add(fin)
  return fin
}
const templates = new Map<Species, T.Group>()
export function buildFish(kind: Species) {
  const cached = templates.get(kind)
  if (cached) return cached.clone()
  const {
    rings,
    eye: [eyeX, eyeR],
    colors,
  } = profiles[kind]
  const [back, flank, belly, fin] = colors
  const curve = new T.CatmullRomCurve3(rings.map((r) => new T.Vector3(...r)))
  function bisect(from: number, to: number, inside: (t: number) => boolean) {
    let lo = from,
      hi = to
    for (let i = 0; i < 16; i++) {
      const mid = (lo + hi) / 2
      if (inside(mid)) lo = mid
      else hi = mid
    }
    return { lo, hi }
  }
  function section(x: number) {
    const { lo, hi } = bisect(0, 1, (t) => curve.getPoint(t).x < x)
    return curve.getPoint((lo + hi) / 2)
  }
  function muzzle(x: number, y: number) {
    if (kind !== 'tetra') return x
    const smile = Math.exp(-(((y + 0.08) / 0.06) ** 2))
    return x + T.MathUtils.smoothstep(x, 0.72, 0.93) * (0.047 * smile - 0.036)
  }
  const model = new T.Group()
  const coords: number[] = []
  const flankColor = new T.Color(flank)
  const backColor = new T.Color(back)
  const bellyColor = new T.Color(belly)
  const finColor = new T.Color(fin)
  const skin = new T.Color()
  const trunk = surface(128, 72, (u, a) => {
    const p = curve.getPoint(u)
    const v = Math.cos(a)
    const c = skin
      .copy(flankColor)
      .lerp(backColor, T.MathUtils.smoothstep(v, 0.02, 1))
      .lerp(bellyColor, T.MathUtils.smoothstep(-v, 0.15, 0.83))
    const x = p.x,
      y = p.y * v
    c.lerp(finColor, 1 - T.MathUtils.smoothstep(x, -0.74, -0.5))
    coords.push(x, v)
    return [muzzle(x, y), y, p.z * Math.sin(a), c]
  })
  trunk.setAttribute('uv', new T.Float32BufferAttribute(coords, 2))
  const positions = trunk.attributes.position
  const flex = []
  for (let i = 0; i < positions.count; i++)
    flex.push(0, 0, Math.max(0, -positions.getX(i) / 0.78) ** 2)
  trunk.morphTargetsRelative = true
  trunk.morphAttributes.position = [new T.Float32BufferAttribute(flex, 3)]
  const skinMesh = new T.Mesh(trunk, skinFor(kind))
  skinMesh.name = 'spine'
  model.add(skinMesh)
  const tail = new T.Group()
  tail.name = 'tail'
  tail.position.x = -0.76
  model.add(tail)
  const fast = kind === 'shark' || kind === 'sword'
  const fork = fast || kind === 'tetra'
  const caudalFin = new T.Color(fin)
  const caudalGold = new T.Color(0xffdc85)
  const caudalBlush = new T.Color(0xff7b84)
  const caudalTint = new T.Color()
  const caudal = surface(46, 80, (u, a) => {
    const v = Math.cos(a)
    const reach =
      kind === 'shark' && v > 0 ? 0.61 : fast ? 0.46 : fork ? 0.405 : 0.3
    const span = fast
      ? 0.31 + 0.24 * v * v
      : fork
        ? 0.31 + 0.38 * v * v
        : 0.55 - 0.14 * v * v
    const lobes = kind === 'tetra' ? Math.sin(Math.PI * u) * v * v : 0
    const x =
      0.055 - u * span + 0.006 * Math.sin(v * 31) * u ** 6 + 0.085 * lobes
    const y =
      v *
      (0.058 +
        reach *
          (fork && !fast
            ? u * u * (3 - 2 * u) + 0.16 * Math.sin(Math.PI * u)
            : u ** 0.86))
    const rays = Math.sin(v * 39)
    const z = Math.sin(a) * (0.042 * (1 - u) + 0.011) * (1 + 0.11 * rays)
    caudalTint.copy(caudalFin).lerp(caudalGold, u ** 5 * 0.56)
    if (kind === 'tetra') caudalTint.lerp(caudalBlush, v * v * 0.53)
    if (kind === 'lion' && Math.sin(u * 19) > 0.48) caudalTint.set(0xffeacc)
    caudalTint.multiplyScalar(1.02 + 0.045 * rays * u)
    return [x, y, z, caudalTint]
  })
  tail.add(new T.Mesh(caudal, satin))
  if (kind === 'lion') {
    for (let i = 0; i < 9; i++)
      blade(
        model,
        fin,
        0.44 - i * 0.097,
        0.25 - i * 0.014,
        0,
        -0.23 - i * 0.053,
        0.59 - i * 0.036,
        0.061,
        0.068,
        true,
      )
  } else if (kind !== 'puffer') {
    const sail = kind === 'butterfly'
    const dorsalFin = new T.Color(fin)
    const dorsalGold = new T.Color(0xffe2a2)
    const dorsalTint = new T.Color()
    const dorsal = surface(36, 40, (u, a) => {
      const w = Math.cos(a)
      const x =
        0.02 -
        (sail ? 0.64 : fast ? 0.28 : 0.47) * u +
        (sail ? 0.44 : 0.31) * w * (1 - u ** 1.5) +
        (fast ? 0.083 : 0.19) * Math.sin(u * Math.PI)
      const y =
        section(0.1).y * (0.68 + 0.18 * w * (1 - u)) +
        u * (sail ? 0.35 : fast ? 0.5 : 0.39) +
        (fast ? 0 : 0.08) * Math.sin(Math.PI * u) * w
      const z = Math.sin(a) * 0.052 * (1 - u)
      dorsalTint.copy(dorsalFin).lerp(dorsalGold, u ** 5 * 0.45)
      dorsalTint.multiplyScalar(1 + 0.1 * Math.cos(w * 24))
      return [x, y, z, dorsalTint]
    })
    model.add(new T.Mesh(dorsal, satin))
    blade(model, fin, -0.04, -section(-0.04).y * 0.74, 0, -0.43, -0.23, 0.084)
  }
  if (kind === 'sword') {
    const bill = new T.Mesh(
      new T.ConeGeometry(0.056, 0.74, 24),
      paint(0x227ccc),
    )
    bill.position.x = 1.13
    bill.rotation.z = -Math.PI / 2
    model.add(bill)
  }
  if (kind === 'puffer') {
    const cone = new T.ConeGeometry(0.047, 0.14, 12)
    const spikes = new T.InstancedMesh(cone, paint(0xc5df4b), 62)
    model.add(spikes)
    const spike = new T.Object3D()
    for (let i = 0; i < 62; i++) {
      const x = -0.48 + (i % 7) * 0.152,
        a = i * 2.4
      const p = section(x)

      spike.position.set(x, p.y * Math.cos(a), p.z * Math.sin(a))
      spike.quaternion.setFromUnitVectors(
        new T.Vector3(0, 1, 0),
        new T.Vector3(x - 0.15, Math.cos(a), Math.sin(a)).normalize(),
      )
      spike.updateMatrix()
      spikes.setMatrixAt(i, spike.matrix)
    }
  }
  for (const side of [-1, 1]) {
    const paddle = new T.Group()
    paddle.name = side === 1 ? 'port' : 'starboard'
    const base = kind === 'puffer' ? 0.12 : 0.22
    const ring = section(base)
    paddle.position.set(base, -ring.y * 0.23, side * ring.z * 0.92)
    model.add(paddle)
    if (kind === 'lion') {
      for (let j = 0; j < 6; j++)
        blade(
          paddle,
          fin,
          0,
          0,
          0,
          -0.84 + j * 0.071,
          0.19 - j * 0.16,
          0.086,
          0,
          true,
        )
    } else
      blade(
        paddle,
        fin,
        0,
        0,
        0,
        fast ? -0.72 : -0.48,
        fast ? -0.27 : -0.13,
        fast ? 0.11 : 0.155,
        0.037,
      )
    addEye(model, kind, side, section(eyeX), eyeR)
    if (fast) {
      for (let i = 0; i < 3; i++) {
        const x = 0.39 + i * 0.048
        tube(
          model,
          0x102e59,
          0.009,
          [-0.45, 0, 0.45].map((v) => {
            const p = section(x + 0.05 * v * v)
            return new T.Vector3(
              p.x,
              v * p.y,
              side * p.z * Math.sqrt(1 - v * v),
            )
          }),
        )
      }
    }
  }
  const nose = rings[rings.length - 1][0]
  if (kind === 'puffer') {
    const lips = new T.Mesh(
      new T.TorusGeometry(0.08, 0.031, 10, 32),
      paint(0xff9f44),
    )
    lips.position.set(nose - 0.012, -0.067, 0)
    lips.rotation.y = Math.PI / 2
    lips.name = 'lips'
    model.add(lips)
  } else {
    const width =
      kind === 'tetra'
        ? 0.273
        : kind === 'shark'
          ? 0.226
          : kind === 'sword'
            ? 0.101
            : 0.138
    const opening = kind === 'tetra' ? 0.029 : kind === 'shark' ? 0.061 : 0.027
    const center =
      kind === 'tetra'
        ? 0.119
        : kind === 'shark'
          ? 0.099
          : kind === 'sword'
            ? 0.056
            : 0.078
    const segments = 80,
      sides = 24
    const mouthDark = new T.Color(0x491420)
    const mouthLight = new T.Color(0xf77466)
    const mouthTint = new T.Color()
    const mouth = surface(segments, sides, (u, a) => {
      const t = 2 * u - 1
      const y =
        -center * (1 - (kind === 'tetra' ? 0.54 : 0.69) * t * t) +
        opening * (1 - t * t) * (0.5 * Math.cos(a) + 0.06)
      const z = t * width
      const { lo } = bisect(0.48, 1, (t) => {
        const p = curve.getPoint(t)
        return (y / p.y) ** 2 + (z / p.z) ** 2 < 1
      })
      const x = muzzle(curve.getPoint(lo).x, y)
      const c = mouthTint
        .copy(mouthDark)
        .lerp(mouthLight, T.MathUtils.smoothstep(-Math.cos(a), 0.45, 1))
      return [x + 0.004 + 0.004 * Math.sin(a), y, z, c]
    })
    const lips = new T.Mesh(
      mouth,
      new T.MeshStandardMaterial({
        vertexColors: true,
        side: T.DoubleSide,
        roughness: 0.8,
      }),
    )
    if (kind === 'shark') {
      for (let i = -5; i <= 5; i++) {
        const t = i * 0.153
        const tooth = new T.Mesh(
          new T.ConeGeometry(0.016, 0.038 * (1 - t * t), 10),
          paint(0xfff7dd),
        )
        const sample = mouth.attributes.position
        const index = Math.round(((1 + t) * segments) / 2) * sides + sides / 6
        tooth.position.fromBufferAttribute(sample, index)
        tooth.position.x += 0.004
        tooth.rotation.z = Math.PI
        model.add(tooth)
      }
    }
    lips.name = 'lips'
    model.add(lips)
  }
  templates.set(kind, model)
  return model.clone()
}
