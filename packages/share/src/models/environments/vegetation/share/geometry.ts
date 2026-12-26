import * as THREE from 'three'
import { mergeGeometries } from '../../../../lib/models/geometry'
import { makeRng } from '../../../../lib/textures/noise'

// Each mound has a skirt of drooping sprays and overlapping leaves over its top.
// Bake the lighting variation into one mesh so a whole patch can be instanced.
function patch(seed: number) {
  const random = makeRng(seed)
  const parts: THREE.BufferGeometry[] = []
  const colors: number[] = []
  function mound(
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    compact = false,
    base = 0,
  ) {
    const yaw = random() * Math.PI * 2
    const warm = random() * 0.24 - 0.12
    const tone = 0.74 + random() * 0.24
    const sides = compact ? 5 : 16
    for (let j = 0; j < sides + (compact ? 2 : 22); j++) {
      const fringe = j >= sides + 7
      const top = j >= sides && !fringe
      const a = yaw + j * 2.39996 + random() * 0.26
      const g = new THREE.PlaneGeometry(1, 1, 2, compact ? 1 : 2)
      const pos = g.attributes.position
      const radius = fringe ? 0.345 : top ? 0.08 : 0.29
      let lift = compact ? 0.45 : j < 8 ? 0.27 : 0.59
      if (top) lift = 0.76
      if (fringe) lift = 0.22 + random() * 0.42
      lift += (random() - 0.5) * 0.17
      const pitch = top
        ? 1.23 + random() * 0.36
        : (j < 8 ? -0.23 : 0.24) + random() * 0.36
      const span =
        (fringe ? 0.33 : compact ? 0.96 : 0.59) * (0.9 + random() * 0.2)
      for (let i = 0; i < pos.count; i++) {
        const u = pos.getX(i),
          v = pos.getY(i)
        const y = v * (fringe ? 0.35 : compact ? 1.09 : top ? 0.59 : 0.73)
        const bend = (0.48 * u * u + 0.24 * v * v - 0.12) * (fringe ? 0.55 : 1)
        const r = radius - y * Math.sin(pitch) - bend
        const t = u * span + v * 0.12 * Math.cos(a)
        const height = lift + y * Math.cos(pitch) - bend * 0.96
        pos.setXYZ(
          i,
          x + w * (Math.cos(a) * t + Math.sin(a) * r),
          base + h * height,
          z + d * (Math.cos(a) * r - Math.sin(a) * t),
        )
        const light = tone * (0.33 + 0.68 * Math.max(0, height))
        colors.push(light * (1 + warm), light, light * (1 - warm))
      }
      g.computeVertexNormals()
      parts.push(g)
    }
  }
  function build() {
    const geometry = mergeGeometries(parts)
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    for (const part of parts) part.dispose()
    return geometry
  }
  return { mound, build, random }
}

export function bushClumpGeometry(
  w: number,
  h: number,
  d: number,
  compact = false,
) {
  const { mound, build } = patch(351)
  mound(-w * 0.27, d * 0.08, w * 0.42, h * 0.72, d * 0.8, compact)
  mound(-w * 0.04, -d * 0.08, w * 0.51, h, d, compact)
  mound(w * 0.27, 0, w * 0.43, h * 0.82, d * 0.78, compact)
  mound(w * 0.11, d * 0.28, w * 0.29, h * 0.52, d * 0.54, compact)
  return build()
}

export function hedgerowGeometry(
  w: number,
  h: number,
  d: number,
  compact = false,
) {
  const { mound, build, random } = patch(874)
  for (let i = 0; i < 5; i++) {
    mound(
      w * (i - 2) * 0.18,
      d * (random() - 0.5) * 0.18,
      w * 0.31,
      h * (0.83 + random() * 0.17),
      d * 0.92,
      compact,
    )
  }
  return build()
}

export function woodlandMassGeometry(w: number, h: number, variant: number) {
  const { mound, build, random } = patch(1307 + variant)
  for (let row = -1; row <= 1; row++) {
    for (let i = 0; i < 6; i++) {
      const x = w * ((i - 2.5) * 0.15 + (random() - 0.5) * 0.09)
      const z = w * (row * 0.125 + (random() - 0.5) * 0.09)
      const size = 0.16 + random() * 0.11
      const rise = row === 0 ? 0.35 + random() * 0.21 : random() * 0.23
      mound(x, z, w * size, h * 0.44, w * size)
      mound(
        x + w * (random() - 0.5) * 0.09,
        z,
        w * size,
        h * (0.36 + random() * 0.19),
        w * size,
        false,
        h * rise,
      )
    }
  }
  return build()
}

export function crossedCardGeometry(
  width: number,
  height: number,
  sideWidth = width,
  sideHeight = height,
): THREE.BufferGeometry {
  const front = new THREE.PlaneGeometry(width, height).translate(
    0,
    height / 2,
    0,
  )
  const side = new THREE.PlaneGeometry(sideWidth, sideHeight)
    .translate(0, sideHeight / 2, 0)
    .rotateY(Math.PI / 2)
  return mergeGeometries([front, side])
}
