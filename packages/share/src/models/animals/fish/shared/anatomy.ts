import { addEye } from './eyes'
import * as T from 'three'
import { profiles, type Species } from './profiles'
import { skinFor } from './scales'
import { bisect, surface, ringSampler } from './geometry'
const templates = new Map<Species, T.Group>()
export function buildFish(kind: Species) {
  const cached = templates.get(kind)
  if (cached) return cached.clone()
  const profile = profiles[kind]
  const {
    rings,
    eye,
    colors,
    midline = () => 0,
    muzzle = (x: number) => x,
  } = profile
  const [back, flank, belly, fin] = colors
  const curve = new T.CatmullRomCurve3(rings.map((r) => new T.Vector3(...r)))
  const probe = new T.Vector3()
  function section(x: number) {
    const { lo, hi } = bisect(0, 1, (t) => curve.getPoint(t, probe).x < x)
    return curve.getPoint((lo + hi) / 2)
  }

  const model = new T.Group()
  const coords: number[] = []
  const flankColor = new T.Color(flank)
  const backColor = new T.Color(back)
  const bellyColor = new T.Color(belly)
  const finColor = new T.Color(fin)
  const skin = new T.Color()
  const ring = ringSampler(curve)
  const trunk = surface(128, profile.sides ?? 72, (u, a) => {
    const p = ring(u)
    const v = Math.cos(a)
    const c = skin
      .copy(flankColor)
      .lerp(backColor, T.MathUtils.smoothstep(v, 0.02, 1))
      .lerp(bellyColor, T.MathUtils.smoothstep(-v, 0.15, 0.83))
    const x = p.x,
      y = p.y * v
    const z = p.z * Math.sin(a)
    if (profile.flank) {
      const [px, pz, textureY] = profile.flank(x, y, z, v)
      coords.push(px, textureY)
      return [px, y + midline(x), pz, c]
    }
    c.lerp(finColor, 1 - T.MathUtils.smoothstep(x, -0.74, -0.5))
    coords.push(x, v)
    return [muzzle(x, y), y + midline(x), profile.cheek?.(x, y, z) ?? z, c]
  })
  trunk.setAttribute('uv', new T.Float32BufferAttribute(coords, 2))
  function flexSpine(geometry: T.BufferGeometry) {
    const positions = geometry.attributes.position
    const flex = new T.BufferAttribute(new Float32Array(positions.count * 3), 3)
    for (let i = 0; i < positions.count; i++) {
      const weight = Math.max(0, -positions.getX(i) / 0.78) ** 2
      flex.setZ(i, weight * (profile.flex?.(positions.getY(i)) ?? 1))
    }
    geometry.morphTargetsRelative = true
    geometry.morphAttributes.position = [flex]
  }
  flexSpine(trunk)
  const skinMesh = new T.Mesh(trunk, skinFor(kind, profile))
  skinMesh.name = 'spine'
  model.add(skinMesh)
  const tail = new T.Group()
  tail.name = 'tail'
  tail.position.x = -0.76
  model.add(tail)

  const body = {
    model,
    section,
    midline,
    muzzle,
    curve,
    addFlexible(geometry: T.BufferGeometry, material: T.Material) {
      flexSpine(geometry)
      const mesh = new T.Mesh(geometry, material)
      mesh.name = 'sail'
      model.add(mesh)
    },
    skinMesh,
    finColor,
  }
  profile.addTail(tail, finColor)
  profile.addBody(body)
  const head = section(eye.x)
  for (const side of [-1, 1]) {
    const paddle = new T.Group()
    paddle.name = side === 1 ? 'port' : 'starboard'
    model.add(paddle)
    profile.addSide(body, paddle, side)
    addEye(model, kind, side, head, midline(eye.x))
    profile.addGills?.(body, side)
  }
  profile.addMouth(body)
  templates.set(kind, model)
  return model.clone()
}
