import * as T from 'three'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { positionLocal, reference, uv, vec3 } from 'three/tsl'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const UP = new T.Vector3(0, 1, 0)

function tint(geo: T.BufferGeometry, base: number, tip: number) {
  const pos = geo.attributes.position
  geo.computeBoundingBox()
  const { min, max } = geo.boundingBox!
  const colors = []
  const from = new T.Color(base)
  const to = new T.Color(tip)
  const c = new T.Color()
  for (let i = 0; i < pos.count; i++) {
    const h = (pos.getY(i) - min.y) / (max.y - min.y)
    c.copy(from).lerp(to, h * h)
    colors.push(c.r, c.g, c.b)
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  return geo
}

// Bake each patch once so individual twigs don't cost a draw call.
type SeaweedMaterial = (
  parameters: T.MeshStandardMaterialParameters,
  current: { value: number },
) => T.Material

function garden(side: number, near: boolean, createSeaweed: SeaweedMaterial) {
  let seed = side * (near ? 451 : 912)
  const random = () => T.MathUtils.seededRandom(seed++)
  const parts: T.BufferGeometry[] = []
  const blades: T.BufferGeometry[] = []
  const stone = (x: number, y: number, z: number, w: number, h: number) => {
    const rock = new T.SphereGeometry(1, 16, 10)
    const p = rock.attributes.position
    for (let i = 0; i < p.count; i++) {
      const f = 1 + 0.08 * Math.sin(5 * p.getX(i)) * Math.cos(6 * p.getY(i))
      p.setXYZ(i, p.getX(i) * w * f, p.getY(i) * h * f, p.getZ(i) * 0.45 * f)
    }
    rock.computeVertexNormals()
    parts.push(
      tint(rock, 0x051535, near ? 0x233a62 : 0x175982).translate(x, y, z),
    )
  }
  function branch(
    start: T.Vector3,
    angle: number,
    length: number,
    level: number,
  ) {
    const direction = new T.Vector3(
      Math.sin(angle),
      Math.cos(angle),
      random() * 0.36 - 0.18,
    ).normalize()
    const end = start.clone().addScaledVector(direction, length)
    const radius = 0.029 + level * 0.016
    const stem = new T.CylinderGeometry(radius - 0.009, radius, length, 7)
    const base = near ? 0xba2046 : 0x4b3892
    const tip = near ? 0xffad83 : 0xab7ef3
    const mid = start.clone().lerp(end, 0.5)
    stem.applyQuaternion(new T.Quaternion().setFromUnitVectors(UP, direction))
    parts.push(
      tint(stem, level === 0 ? tip : base, level < 2 ? tip : base).translate(
        mid.x,
        mid.y,
        mid.z,
      ),
    )
    parts.push(
      tint(
        new T.SphereGeometry(radius - 0.005, 7, 5),
        level === 0 ? tip : base,
        tip,
      ).translate(end.x, end.y, end.z),
    )
    if (level === 0) return
    branch(end, angle * 0.77 + random() * 0.48 - 0.24, length * 0.79, level - 1)
    branch(
      start.clone().lerp(end, 0.76),
      angle + (random() < 0.5 ? -1 : 1) * (0.57 + random() * 0.69),
      length * 0.67,
      level - 1,
    )
  }
  function grass(x: number, y: number, z: number, h: number, lean: number) {
    const phase = random() * 6
    const geo = new T.PlaneGeometry(1, 1, 4, 20)
    const p = geo.attributes.position
    for (let i = 0; i < p.count; i++) {
      const t = p.getY(i) + 0.5
      const across = p.getX(i)
      const width = 0.19 * Math.sin(Math.PI * (0.12 + t * 0.88)) ** 0.68
      p.setXYZ(
        i,
        lean * t * t + 0.21 * Math.sin(t * 5 + phase) * t + width * across,
        h * t,
        0.16 * t * t + width * 0.45 * Math.cos(across * Math.PI),
      )
    }
    geo.computeVertexNormals()
    blades.push(
      tint(
        geo,
        near ? 0x031f38 : 0x06456f,
        near ? 0x10b8aa : 0x59dbbb,
      ).translate(x, y, z),
    )
  }
  if (near && side < 0) {
    const profile = [
      [0.09, 0],
      [0.12, 0.48],
      [0.16, 0.91],
      [0.15, 0.98],
      [0.13, 1],
      [0.105, 0.99],
      [0.097, 0.93],
      [0.072, 0.63],
      [0, 0.61],
    ]
    for (let i = 0; i < 9; i++) {
      const tube = new T.LatheGeometry(
        profile.map(([x, y]) => new T.Vector2(x, y)),
        16,
      )
      const p = tube.attributes.position
      tint(tube, 0x361460, 0xa84fa5)
      for (let j = 0; j < p.count; j++) {
        const k = j % profile.length
        if (k >= 6) tube.attributes.color.setXYZ(j, 0.09, 0.01, 0.16)
        if (k === 4) tube.attributes.color.setXYZ(j, 0.93, 0.35, 0.64)
      }
      const tilt = i / 8 - 0.5
      tube
        .scale(1.28, 1.2 + random() * 1.14, 1.24)
        .rotateX(0.32 + random() * 0.19)
        .rotateZ(tilt)
        .translate(-tilt * 1.65 + 0.31, -0.19, 0.29 + random() * 0.29)
      parts.push(tube)
    }
  }
  for (let i = 0; i < 4; i++) {
    const x = i * 0.64
    stone(x, -0.04 - x * 0.22, 0.1, 0.93, 0.76)
    branch(
      new T.Vector3(x, 0.25 - x * 0.39, side < 0 ? -0.18 : 0.08),
      random() * 0.63 - 0.31,
      (side > 0 ? 0.63 : 0.42) + random() * 0.12,
      4,
    )
  }
  for (let j = 0; j < 3; j++) {
    const x = j * 1.16 - 0.63
    for (let i = -4; i <= 4; i++) {
      grass(
        x + random() * 0.26,
        -0.18 - x * 0.14,
        -0.68,
        1.85 + random() * 1.57 - x * 0.26,
        i * 0.26,
      )
    }
    for (let i = -5; i <= 5; i++) {
      grass(
        x + 0.4 + random() * 0.2,
        -0.42 - x * 0.17,
        1.05,
        0.68 + random() * 0.77,
        i * 0.14,
      )
    }
  }
  const group = new T.Group()
  const solid = new T.Mesh(
    mergeGeometries(parts),
    new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.74 }),
  )
  const current = { value: 0 }
  const seaweed = createSeaweed(
    { vertexColors: true, side: T.DoubleSide, roughness: 0.5 },
    current,
  )
  group.add(solid, new T.Mesh(mergeGeometries(blades), seaweed))
  group.scale.x = -side
  return { group, current, side, near }
}

const tslSeaweed: SeaweedMaterial = (parameters, current) => {
  const seaweed = new MeshStandardNodeMaterial(parameters)
  const uCurrent = reference('value', 'float', current)
  const h = uv().y
  const swayX = h
    .mul(h)
    .mul(
      uCurrent
        .add(positionLocal.x.mul(1.4))
        .add(h.mul(2))
        .sin()
        .mul(0.26)
        .add(uCurrent.mul(0.61).add(positionLocal.y).sin().mul(0.12)),
    )
  const swayZ = h
    .mul(0.18)
    .mul(uCurrent.mul(0.79).add(positionLocal.x.mul(2)).sin())
  seaweed.positionNode = positionLocal.add(vec3(swayX, 0, swayZ))
  return seaweed
}

export function gardens(scene: T.Object3D, createSeaweed = tslSeaweed) {
  const patches = [
    garden(-1, false, createSeaweed),
    garden(1, false, createSeaweed),
    garden(-1, true, createSeaweed),
    garden(1, true, createSeaweed),
  ]
  for (const patch of patches) scene.add(patch.group)
  return (time: number, width: number, x: number, y: number) => {
    const size = Math.min(1, width / 6.8)
    for (const { group, current, side, near } of patches) {
      const pace = near ? 1 : 0.61
      const elevation = near ? 0.09 : 1.28
      current.value = time * 1.15 + side * 1.6
      group.scale.set(-side * size * pace, size * pace, 1)
      group.position.set(
        side * (width - (near ? 0.38 : 0.28) * size) - x * pace * size,
        -5 + size * (elevation - (side > 0 ? 0.11 : 0) - y * pace),
        near ? -2.45 : -5,
      )
      group.rotation.y = 0.1 * side - x * 0.16
    }
  }
}
