import * as THREE from 'three'
import { block, drum, loft, oval, plate } from './geometry'
import { applyCamoMap, standardMaterial } from './camo'
import { mergeGroupByMaterial } from '../../../lib/merge'
import { TANK_PALETTES, type TankPalette } from './palette'
import { enableShadows } from '../../../lib/shadow'
import { TANK_KITS } from './tanks'
import type { TankKind } from './types'

/** Fit the longer hull edge inside one Battle City cell (margin so guns clear walls). */
export const TARGET_SPAN = 0.76
/** Beam scale vs gameplay tread spacing — keeps the mesh inside the cell. */
const TRACK_SPAN_SCALE = 0.88
const TRACK_HALF_WIDTH_REF = 0.3 * TRACK_SPAN_SCALE

/** World X of each tread centreline for this kit (matches running-gear mesh). */
export function tankTrackHalfWidth(kind: TankKind) {
  return TRACK_HALF_WIDTH_REF * (TANK_KITS[kind].widthScale ?? 1)
}

// Geometry is merged once per kit. Instances retain independent paint for hit flashes.
const tankPrototypes = new Map<TankKind, THREE.Group>()

/**
 * A tank instance for `kind`, painted in `palette`.
 * Geometry is shared with every other tank of the same kind.
 */
export function buildTank(
  kind: TankKind,
  palette: TankPalette = TANK_PALETTES[kind],
) {
  const group = getTankPrototype(kind).clone(true)
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh)) continue
    const material = child.material.clone()
    if (material.userData.tintRole) applyCamoMap(material, palette)
    child.material = material
  }
  return group
}

function getTankPrototype(kind: TankKind) {
  const cached = tankPrototypes.get(kind)
  if (cached) return cached
  const group = buildTankGeometry(kind)
  mergeGroupByMaterial(group, { shared: true })
  // Project the same camouflage field across adjacent panels and sloped faces.
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh) || !child.material.userData.tintRole)
      continue
    const { position, uv } = child.geometry.attributes
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i)
      uv.setXY(
        i,
        position.getX(i) + y * 0.65 + 0.5,
        position.getZ(i) - y * 0.73 + 0.5,
      )
    }
  }
  tankPrototypes.set(kind, group)
  return group
}

function paint(role: 'body' | 'light' | 'dark') {
  const mat = standardMaterial(0xffffff, { flatShading: true })
  mat.userData.tintRole = role
  return mat
}

function buildTankGeometry(kind: TankKind) {
  const group = new THREE.Group()
  const spec = TANK_KITS[kind]
  const body = paint('body'),
    light = paint('light'),
    dark = paint('dark')
  const rubber = standardMaterial(0x17191b, { roughness: 0.96 })
  const steel = standardMaterial(0x484d50, {
    roughness: 0.52,
    metalness: 0.32,
    flatShading: true,
  })
  const track = standardMaterial(0x303338, {
    roughness: 0.8,
    flatShading: true,
  })
  const patton = spec.style === 'patton',
    heavy = spec.style === 'challenger',
    fast = kind === 'm46'
  const x = tankTrackHalfWidth(kind)
  const tread = heavy ? 0.106 : fast ? 0.076 : 0.09
  const w = x + tread / 2
  const l = TARGET_SPAN / 2
  const deck = 0.14 + spec.hull.h * 0.088
  const scale = TARGET_SPAN / spec.hull.l
  const offset = spec.turret.z * scale
  const sides = [-1, 1]

  // The belly stops inside the tracks. The sloping upper glacis spans both fenders.
  loft(
    group,
    dark,
    plate(0.047, x - tread * 0.56, -0.29, 0.27, 0.026),
    plate(0.148, x - tread * 0.38, -0.358, 0.376, 0.022),
    plate(0.194, x - tread * 0.38, -0.358, 0.355, 0.022),
  )
  loft(
    group,
    body,
    plate(0.159, w - 0.012, -0.366, l, 0.018, 0.034),
    plate(0.187, w, -l, l - 0.021, 0.015, 0.034),
    plate(deck, w - 0.018, -l + 0.01, 0.19, 0.02, 0.04),
  )
  block(group, track, w * 1.18, 0.008, 0.135, 0, deck + 0.002, -0.286)
  for (let i = 0; i < 9; i++) {
    block(
      group,
      i % 3 === 0 ? body : dark,
      w * 1.18 - 0.008,
      0.008,
      0.008,
      0,
      deck + 0.009,
      -0.342 + i * 0.014,
    )
  }
  // The tread path is symmetric front to back. A half-turn preserves face winding.
  const right = new THREE.Group()
  runningGear(right, x, tread, spec.wheels, {
    rubber,
    track,
    steel,
    dark,
    body,
  })
  const left = right.clone()
  left.rotation.y = Math.PI
  group.add(right, left)
  for (const side of sides) {
    const sx = side * x
    // Stowage bins follow the fender, leaving a narrow seam between lids.
    for (let i = 0; i < 3; i++) {
      const z = -0.301 + i * 0.135
      block(group, body, tread, 0.044, 0.131, sx, deck - 0.014, z)
      block(group, body, tread + 0.004, 0.008, 0.132, sx, deck + 0.011, z)
      block(
        group,
        steel,
        0.012,
        0.01,
        0.028,
        sx + side * tread * 0.44,
        deck + 0.012,
        z,
      )
    }
    const fender = block(
      group,
      body,
      tread + 0.006,
      0.018,
      0.183,
      sx,
      0.214,
      0.28,
    )
    fender.rotation.x = 0.31
    block(group, track, 0.05, 0.027, 0.024, sx, 0.203, 0.353)
    block(group, light, 0.034, 0.014, 0.006, sx, 0.205, 0.367)
    if (!patton) {
      const count = heavy ? 6 : 7
      const pitch = 0.7 / count
      for (let i = 0; i < count; i++) {
        const z = -0.35 + (i + 0.5) * pitch
        const bottom = heavy ? 0.073 : 0.093
        const skirt = loft(
          group,
          body,
          plate(
            bottom + (i === 0 || i === count - 1 ? 0.028 : 0),
            0.012,
            -pitch * 0.38,
            pitch * 0.38,
            0.003,
          ),
          plate(bottom + 0.036, 0.014, -pitch * 0.48, pitch * 0.48, 0.003),
          plate(0.192, 0.014, -pitch * 0.48, pitch * 0.48, 0.003),
        )
        skirt.position.set(side * (w + 0.01), 0, z)
        block(
          group,
          steel,
          0.019,
          0.01,
          0.02,
          side * (w + 0.012),
          0.196,
          z - 0.024,
        )
        if (heavy)
          block(
            group,
            body,
            0.016,
            0.063,
            pitch * 0.86,
            side * (w + 0.028),
            0.15,
            z,
          )
      }
    }
  }
  if (fast) {
    for (const side of sides)
      block(
        group,
        steel,
        0.018,
        0.054,
        0.026,
        side * 0.149,
        deck + 0.026,
        -0.333,
      )
    block(
      group,
      dark,
      w * 1.55,
      0.015,
      0.064,
      0,
      deck + 0.057,
      -0.333,
    ).rotation.x = 0.18
  }
  for (const side of sides) {
    const seam = block(
      group,
      dark,
      0.005,
      0.004,
      0.166,
      side * (x - tread * 0.62),
      deck - 0.025,
      0.27,
    )
    seam.rotation.x = Math.atan2(deck - 0.187, 0.169)
    block(group, body, 0.042, 0.012, 0.026, side * 0.105, deck + 0.005, 0.172)
  }
  const turret = new THREE.Group()
  turret.position.set(0, deck + 0.021, offset)
  group.add(turret)
  const a = (w * spec.turret.w) / spec.hull.w,
    b = (spec.turret.l * scale) / 2,
    h = spec.turret.h * scale * 1.55
  drum(turret, track, 'y', Math.min(a, b) * 0.83, 0.028, 0, -0.009, 0, 16)
  if (patton) {
    loft(
      turret,
      body,
      oval(0, a * 0.74, b * 0.78, 0),
      oval(h * 0.3, a, b, 0),
      oval(h * 0.66, a * 0.92, b * 0.91, -0.007),
      oval(h * 0.9, a * 0.67, b * 0.68, -0.014),
      oval(h, a * 0.46, b * 0.47, -0.017),
    )
    block(turret, dark, a * 1.15, h * 0.35, 0.065, 0, h * 0.53, -b * 0.9)
    for (const side of sides) {
      block(
        turret,
        steel,
        0.008,
        0.021,
        0.12,
        side * a * 0.97,
        h * 0.44,
        -0.012,
      )
    }
  } else if (heavy) {
    loft(
      turret,
      body,
      plate(0, a * 0.81, -b * 0.86, b * 0.87, 0.018, 0.06),
      plate(h * 0.28, a, -b, b, 0.023, 0.072),
      plate(h * 0.81, a, -b, b * 0.94, 0.023, 0.068),
      plate(h, a * 0.94, -b * 0.94, b * 0.76, 0.015, 0.034),
    )
    // Thermal sight above the mantlet.
    block(turret, dark, 0.112, 0.058, 0.086, 0, h, b * 0.66)
    block(turret, track, 0.082, 0.034, 0.014, 0, h + 0.004, b * 0.91)
    block(turret, light, 0.118, 0.012, 0.09, 0, h + 0.034, b * 0.66)
    // Raised, segmented armour shoulders frame the Challenger's roof.
    for (let i = 0; i < 3; i++) {
      const panel = loft(
        turret,
        i === 1 ? dark : body,
        plate(h * 0.22, 0.046, -0.043, 0.043, 0.006),
        plate(h * 0.92, 0.046, -0.043, 0.043, 0.006),
        plate(h * 1.08, 0.035, -0.038, 0.038, 0.005),
      )
      panel.position.set(-a, 0, -b + 0.056 + i * 0.091)
      const opposite = panel.clone()
      opposite.position.x = a
      turret.add(opposite)
    }
    for (const side of sides) {
      for (let i = 0; i < 2; i++) {
        const cheek = block(
          turret,
          body,
          0.075,
          h * 0.64,
          0.048,
          side * (0.092 + i * 0.075),
          h * 0.54,
          b - 0.012 - i * 0.027,
        )
        cheek.rotation.set(-0.22, side * 0.34, 0, 'YXZ')
      }
    }
  } else {
    // Broad bustle and swept cheeks meet at the sharp central ridge.
    loft(
      turret,
      body,
      plate(0, a * 0.7, -b * 0.78, b * 0.8, 0.028, 0.08),
      plate(h * 0.39, a, -b * 1.14, b * 1.19, 0.025, a * 0.78),
      plate(h * 0.83, a * 0.98, -b * 1.14, b * 0.9, 0.025, a * 0.69),
      plate(h, a * 0.83, -b * 1.09, b * 0.64, 0.029, a * 0.51),
    )
    // Abrams ammunition blow-off panels across the rear bustle.
    block(turret, track, a * 1.48, 0.008, b * 0.49, 0, h, -b * 0.77)
    for (const side of sides) {
      block(
        turret,
        light,
        a * 0.68,
        0.012,
        b * 0.41,
        side * a * 0.36,
        h + 0.009,
        -b * 0.77,
      )
      for (let i = 0; i < 3; i++) {
        block(
          turret,
          body,
          0.014,
          h * 0.51,
          0.064,
          side * a * 0.99,
          h * 0.65,
          -b * 0.91 + i * 0.068,
        )
      }
    }
  }
  const gunY = h * 0.48
  const r = ((spec.gun.radius * TARGET_SPAN) / 5.6) * 1.72
  const reach = (spec.gun.length * TARGET_SPAN) / 5.6
  const tip = b * 0.84 + reach * 0.955
  const start = b * 0.83
  const mantlet = block(
    turret,
    dark,
    r * 4.7,
    h * 0.67,
    0.095,
    0,
    gunY,
    b * 0.86,
  )
  mantlet.rotation.x = -0.15
  drum(turret, track, 'z', r * 1.53, 0.099, 0, gunY, start + 0.043)
  drum(
    turret,
    steel,
    'z',
    r,
    tip - start - 0.016,
    0,
    gunY,
    (tip + start - 0.016) / 2,
  )
  drum(turret, body, 'z', r * 1.36, reach * 0.22, 0, gunY, start + reach * 0.47)
  for (const z of [start + reach * 0.36, start + reach * 0.58, tip - 0.043]) {
    drum(turret, track, 'z', r * 1.16, 0.009, 0, gunY, z)
  }
  // Recess the bore inside an open muzzle rather than painting the end cap.
  const brake = patton && !fast
  const radius = r * (brake ? 1.55 : 1.17)
  const muzzle = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, 0.031, 12, 1, true),
    steel,
  )
  muzzle.rotation.x = Math.PI / 2
  muzzle.position.set(0, gunY, tip - 0.0155)
  turret.add(muzzle)
  const lip = new THREE.Mesh(
    new THREE.RingGeometry(r * 0.72, radius, 12),
    steel,
  )
  lip.position.set(0, gunY, tip)
  turret.add(lip)
  const bore = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.72, r * 0.72, 0.014, 12, 1, true),
    rubber,
  )
  bore.rotation.x = Math.PI / 2
  // Reverse both winding and normals for the inner wall.
  const index = bore.geometry.index!
  for (let i = 0; i < index.count; i += 3) {
    const first = index.getX(i)
    index.setX(i, index.getX(i + 1))
    index.setX(i + 1, first)
  }
  bore.geometry.computeVertexNormals()
  bore.position.set(0, gunY, tip - 0.007)
  turret.add(bore)
  drum(turret, rubber, 'z', r * 0.78, 0.003, 0, gunY, tip - 0.014)
  const muzzleAnchor = new THREE.Object3D()
  muzzleAnchor.name = 'muzzle'
  muzzleAnchor.position.set(0, turret.position.y + gunY, offset + tip)
  group.add(muzzleAnchor)

  const hatchX = -a * 0.32
  drum(turret, dark, 'y', 0.055, 0.028, hatchX, h, -0.028, 10, 0.045)
  drum(turret, body, 'y', 0.042, 0.009, hatchX, h + 0.018, -0.028, 10)
  drum(turret, light, 'y', 0.033, 0.014, a * 0.36, h - 0.002, 0.009, 10)
  block(turret, track, 0.042, 0.011, 0.012, a * 0.36, h + 0.007, 0.027)
  if (!patton) {
    for (const side of sides) {
      for (let i = 0; i < 3; i++) {
        const tube = drum(
          turret,
          track,
          'z',
          0.009,
          0.048,
          side * (a * (heavy ? 0.78 : 0.64) - i * 0.019),
          h * 0.69,
          b * (heavy ? 0.79 : 0.45) + i * 0.014,
          7,
        )
        tube.rotation.set(1.02, side * 0.58, 0, 'YXZ')
      }
    }
  }
  if (!fast) {
    drum(turret, track, 'y', 0.017, 0.025, hatchX, h + 0.033, -0.028, 8)
    block(turret, steel, 0.034, 0.026, 0.075, hatchX, h + 0.057, -0.029)
    block(turret, dark, 0.03, 0.032, 0.042, hatchX - 0.028, h + 0.054, -0.034)
    drum(
      turret,
      track,
      'z',
      0.006,
      heavy ? 0.165 : 0.113,
      hatchX,
      h + 0.061,
      heavy ? 0.08 : 0.055,
      7,
    )
  }
  if (patton) {
    drum(turret, steel, 'y', 0.007, 0.029, a * 0.53, h * 0.81, -b * 0.5, 7)
    drum(
      turret,
      track,
      'y',
      0.002,
      0.143,
      a * 0.53,
      h * 0.81 + 0.076,
      -b * 0.5,
      5,
    )
  }
  enableShadows(group, true)
  return group
}

function runningGear(
  group: THREE.Group,
  x: number,
  width: number,
  count: number,
  mats: Record<'rubber' | 'track' | 'steel' | 'dark' | 'body', THREE.Material>,
) {
  const { rubber, track, steel, dark, body } = mats
  const pitch = 0.51 / count
  const r = pitch * 0.49
  const face = x + width * 0.421
  // The back cap of each hub sits inside the wheel.
  function hub(
    parent: THREE.Group,
    mat: THREE.Material,
    radius: number,
    depth: number,
    offset: number,
    segments: number,
  ) {
    const { geometry } = drum(
      parent,
      mat,
      'x',
      radius,
      depth,
      face + offset,
      0,
      0,
      segments,
    )
    const bottom = geometry.groups[2]
    geometry.setIndex(
      new THREE.BufferAttribute(
        geometry.index!.array.subarray(0, bottom.start),
        1,
      ),
    )
    geometry.clearGroups()
  }
  const wheel = new THREE.Group()
  drum(wheel, rubber, 'x', r, width * 0.82, x, 0, 0, 14)
  hub(wheel, body, r * 0.85, 0.009, 0, 14)
  hub(wheel, dark, r * 0.69, 0.009, 0.002, 14)
  hub(wheel, steel, r * 0.26, 0.013, 0.006, 8)
  hub(wheel, dark, r * 0.18, 0.007, 0.012, 8)
  for (let i = 0; i < count; i++) {
    const part = i === 0 ? wheel : wheel.clone()
    part.position.set(0, r + 0.015, (i - (count - 1) / 2) * pitch)
    group.add(part)
  }
  const sprocket = new THREE.Group()
  drum(sprocket, track, 'x', 0.043, width * 0.78, x, 0, 0)
  hub(sprocket, dark, 0.034, 0.014, 0, 12)
  hub(sprocket, steel, 0.018, 0.017, 0.004, 8)
  for (let j = 0; j < 10; j++) {
    const theta = (j * Math.PI) / 5
    block(
      sprocket,
      steel,
      width * 0.84,
      0.009,
      0.013,
      x,
      0.043 * Math.cos(theta),
      0.043 * Math.sin(theta),
    ).rotation.x = theta
  }
  sprocket.position.set(0, 0.106, 0.314)
  const rear = sprocket.clone()
  rear.position.z = -0.314
  group.add(sprocket, rear)
  // Each segment follows the return run, drive sprockets and the inclined ends.
  const path = [
    [-0.24, 0.008],
    [0.24, 0.008],
    [0.342, 0.063],
    [0.36, 0.083],
    [0.366, 0.109],
    [0.357, 0.136],
    [0.33, 0.155],
    [-0.33, 0.155],
    [-0.357, 0.136],
    [-0.366, 0.109],
    [-0.36, 0.083],
    [-0.342, 0.063],
  ]
  const ribGeometry = new THREE.PlaneGeometry(width * 0.96, 0.004)
  for (let i = 0; i < path.length; i++) {
    const [z, y] = path[i],
      [nz, ny] = path[(i + 1) % path.length]
    const length = Math.hypot(nz - z, ny - y)
    const angle = Math.atan2(y - ny, nz - z)
    block(
      group,
      rubber,
      width * 0.94,
      0.009,
      length + 0.003,
      x,
      (y + ny) / 2,
      (z + nz) / 2,
    ).rotation.x = angle
    const steps = Math.max(1, Math.round(length / 0.029))
    for (let j = 0; j < steps; j++) {
      const u = (j + 0.5) / steps
      const cy = y + (ny - y) * u,
        cz = z + (nz - z) * u
      block(
        group,
        track,
        width,
        0.014,
        length / steps - 0.002,
        x,
        cy,
        cz,
      ).rotation.x = angle
      // Only the outer face of each tread rib is visible.
      const rib = new THREE.Mesh(ribGeometry, steel)
      rib.rotation.x = angle + Math.PI / 2
      rib.position.set(
        x,
        cy - 0.008 * Math.cos(angle),
        cz - 0.008 * Math.sin(angle),
      )
      group.add(rib)
    }
  }
}
