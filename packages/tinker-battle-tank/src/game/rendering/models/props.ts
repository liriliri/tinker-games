import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import type { PowerUpName } from '../../types'
import { standardMaterial } from 'tinker-share/models/vehicles/tank'
import { spawnTank } from './tanks'
import { mergeGroupByMaterial } from 'tinker-share/lib/models/geometry'
import { setShadows } from 'tinker-share/lib/models/shadow'

/** Meshopt-compressed HQ emblem (public/models/eagle.glb). */
const EAGLE_MODEL_URL = 'models/eagle.glb'
/** Fit the eagle inside the 1×1 HQ cell with a little margin. */
const EAGLE_TARGET_SPAN = 0.9
const EAGLE_GOLD = 0xe8b23f
/** Baseline emissive when the HQ is alive (pulsed slightly in the scene). */
export const EAGLE_GLOW_ALIVE = 0.22

let eagleTemplate: THREE.Group | null = null
let eagleSource: THREE.Object3D | null = null

/** White pickup tank (life / "tank" power-up). */
const POWER_UP_TANK_PALETTE = {
  body: 0xf2f2f2,
  light: 0xffffff,
  dark: 0x9a9a9a,
}

/** Accent colour per power-up kind — the single source for each emblem. */
const POWER_UP_COLORS = {
  star: 0xf5c542,
  grenade: 0x4a9a3a,
  timer: 0x3a9fd0,
  helmet: 0xd8eefc,
  shovel: 0xb3742c,
} as const

/** Re-centres a tilted sub-group on its own bounds, then lifts it clear. */
function centerOnBounds(group: THREE.Object3D, lift: number) {
  group.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(group)
  const center = box.getCenter(new THREE.Vector3())
  group.position.sub(center)
  group.position.y += lift
}

function box(
  width: number,
  height: number,
  depth: number,
  material: THREE.Material,
): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material)
}

/** Layered energy dome — scene pulses / spins it while helmet is active. */
export function createShieldModel() {
  const group = new THREE.Group()
  group.name = 'shield'
  group.position.y = 0.3
  group.visible = false

  const shellMat = new THREE.MeshStandardMaterial({
    color: 0xc8efff,
    emissive: 0x4ab0ff,
    emissiveIntensity: 0.22,
    transparent: true,
    opacity: 0.1,
    roughness: 0.25,
    metalness: 0.02,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  const shell = new THREE.Mesh(new THREE.SphereGeometry(0.54, 20, 14), shellMat)
  shell.name = 'shieldShell'
  group.add(shell)

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xf0faff,
    emissive: 0x6ec0ff,
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.14,
    roughness: 0.2,
    metalness: 0.08,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  // Slightly flattened so the rim reads from the top-down camera.
  const rim = new THREE.Mesh(new THREE.SphereGeometry(0.5, 18, 12), rimMat)
  rim.scale.set(1, 0.72, 1)
  rim.name = 'shieldRim'
  group.add(rim)

  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xc8ecff,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  })
  const ringA = new THREE.Mesh(
    new THREE.TorusGeometry(0.48, 0.014, 8, 28),
    ringMat,
  )
  ringA.rotation.x = Math.PI / 2
  ringA.name = 'shieldRingA'
  group.add(ringA)

  const ringB = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.01, 8, 24),
    ringMat,
  )
  ringB.rotation.x = Math.PI / 2.6
  ringB.rotation.z = 0.4
  ringB.name = 'shieldRingB'
  group.add(ringB)

  // Sparse meridian arcs for a tech / force-field feel.
  const arcMat = new THREE.MeshBasicMaterial({
    color: 0xe0f4ff,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
  })
  for (let i = 0; i < 3; i++) {
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(0.5, 0.006, 6, 32, Math.PI * 1.15),
      arcMat,
    )
    arc.rotation.y = (i / 3) * Math.PI * 2
    arc.rotation.z = Math.PI / 2
    arc.name = `shieldArc${i}`
    group.add(arc)
  }

  group.userData.shellMat = shellMat
  group.userData.rimMat = rimMat
  group.userData.ringMat = ringMat
  group.userData.arcMat = arcMat
  return group
}

export function createBulletModel() {
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x6a7278,
    roughness: 0.48,
    metalness: 0.55,
  })
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0x3e464c,
    roughness: 0.55,
    metalness: 0.4,
  })
  const noseMat = new THREE.MeshStandardMaterial({
    color: 0x9a8a68,
    roughness: 0.4,
    metalness: 0.45,
  })
  const flameCore = new THREE.MeshStandardMaterial({
    color: 0xfff0a0,
    emissive: 0xffcc44,
    emissiveIntensity: 1.8,
    roughness: 1,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  })
  const flameOuter = new THREE.MeshStandardMaterial({
    color: 0xff6a20,
    emissive: 0xff3a00,
    emissiveIntensity: 1.4,
    roughness: 1,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  })

  const group = new THREE.Group()
  // Solid missile facing +Z (matches bullet flight / rotation).
  // The static shell is merged into one mesh per material — a bullet is on
  // screen for a fraction of a second, but there can be a dozen of them.
  const hull = new THREE.Group()
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.05, 0.2, 8),
    bodyMat,
  )
  body.rotation.x = Math.PI / 2
  hull.add(body)
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 8), noseMat)
  nose.rotation.x = Math.PI / 2
  nose.position.z = 0.14
  hull.add(nose)
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.03, 8),
    bandMat,
  )
  band.rotation.x = Math.PI / 2
  band.position.z = -0.02
  hull.add(band)
  for (const angle of [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2]) {
    const fin = box(0.01, 0.07, 0.06, bandMat)
    fin.position.set(Math.cos(angle) * 0.055, Math.sin(angle) * 0.055, -0.08)
    hull.add(fin)
  }
  mergeGroupByMaterial(hull)
  group.add(hull)

  // Exhaust plume — scene animates scale each frame.
  const flame = new THREE.Group()
  flame.name = 'flame'
  const outer = new THREE.Mesh(
    new THREE.ConeGeometry(0.055, 0.16, 6),
    flameOuter,
  )
  outer.rotation.x = -Math.PI / 2
  outer.position.z = -0.18
  flame.add(outer)
  const core = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.12, 6), flameCore)
  core.rotation.x = -Math.PI / 2
  core.position.z = -0.16
  flame.add(core)
  group.add(flame)
  group.userData.flame = flame

  setShadows(group, true, false)
  // Flame shouldn't cast heavy shadows.
  outer.castShadow = false
  core.castShadow = false

  return group
}

export async function preloadEagleModel() {
  try {
    if (!eagleSource) {
      await MeshoptDecoder.ready
      const loader = new GLTFLoader()
      loader.setMeshoptDecoder(MeshoptDecoder)
      const gltf = await loader.loadAsync(EAGLE_MODEL_URL)
      eagleSource = gltf.scene
    }
    // Re-normalize every preload so orientation tweaks apply after HMR.
    eagleTemplate = normalizeEagleModel(eagleSource.clone(true))
  } catch (error) {
    console.warn('Unable to load eagle model', error)
  }
}

function normalizeEagleModel(root: THREE.Object3D) {
  root.position.set(0, 0, 0)
  root.rotation.set(0, 0, 0)
  root.scale.set(1, 1, 1)

  // Nested groups avoid Euler gimbal lock at ±90° (yaw on the same node is
  // ignored when pitch is ±90, which left the head stuck pointing down-screen).
  const lay = new THREE.Group()
  lay.add(root)
  // Chest toward +Y (camera).
  lay.rotation.x = Math.PI / 2

  const turn = new THREE.Group()
  turn.add(lay)
  // Head toward −Z (up the field / top of screen).
  turn.rotation.y = Math.PI

  const group = new THREE.Group()
  group.add(turn)

  const bounds = new THREE.Box3().setFromObject(group)
  const size = bounds.getSize(new THREE.Vector3())
  const span = Math.max(size.x, size.z, 0.001)
  const scale = EAGLE_TARGET_SPAN / span
  turn.scale.setScalar(scale)

  const scaled = new THREE.Box3().setFromObject(group)
  const center = scaled.getCenter(new THREE.Vector3())
  turn.position.set(-center.x, -scaled.min.y, -center.z)

  // Keep emissive modest so sun form-shadows still read on the facets; the
  // soft PointLight handles the warm halo without grazing the mesh.
  const goldMat = new THREE.MeshStandardMaterial({
    color: EAGLE_GOLD,
    emissive: new THREE.Color(0xffb84a),
    emissiveIntensity: EAGLE_GLOW_ALIVE,
    roughness: 0.55,
    metalness: 0.08,
    side: THREE.DoubleSide,
    flatShading: true,
  })
  group.userData.glowMaterial = goldMat
  group.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return
    child.castShadow = true
    child.receiveShadow = true
    child.geometry.computeVertexNormals()
    child.material = goldMat
  })

  return group
}

export function createEagleModel() {
  if (eagleTemplate) return eagleTemplate.clone(true)
  return createProceduralEagleFallback()
}

function createProceduralEagleFallback() {
  const group = new THREE.Group()
  const gold = standardMaterial(EAGLE_GOLD, {
    roughness: 0.42,
    metalness: 0.15,
  })
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 0), gold)
  body.scale.set(0.9, 0.85, 1.2)
  body.position.y = 0.28
  group.add(body)
  setShadows(group, true, true)
  return group
}

/** Flat 5-point star extruded into a chunky pickup emblem. */
function createStarGeometry(
  outer = 0.3,
  inner = 0.13,
  points = 5,
  depth = 0.14,
) {
  const shape = new THREE.Shape()
  for (let i = 0; i < points * 2; i += 1) {
    const radius = i % 2 === 0 ? outer : inner
    const angle = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2
    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 1,
  })
  // Extrude along Z → lay flat on the deck so the silhouette reads top-down.
  geometry.rotateX(-Math.PI / 2)
  geometry.translate(0, depth / 2, 0)
  return geometry
}

function createGrenadeModel() {
  const group = new THREE.Group()
  const bodyMat = standardMaterial(POWER_UP_COLORS.grenade, {
    roughness: 0.45,
    metalness: 0.25,
    emissive: 0x1a4010,
    emissiveIntensity: 0.12,
  })
  const metal = standardMaterial(0x8a9098, { roughness: 0.35, metalness: 0.65 })

  // Build upright, then tip so top-down cam reads the classic oval + fuse.
  const core = new THREE.Group()

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), bodyMat)
  body.scale.set(0.9, 1.2, 0.9)
  body.position.y = 0.14
  core.add(body)

  // Segment grooves around the pineapple body.
  for (const y of [0.08, 0.14, 0.2]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.125, 0.008, 6, 16),
      metal,
    )
    ring.rotation.x = Math.PI / 2
    ring.position.y = y
    core.add(ring)
  }

  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.055, 0.05, 8),
    metal,
  )
  cap.position.y = 0.31
  core.add(cap)

  const pin = box(0.08, 0.02, 0.02, metal)
  pin.position.set(0.05, 0.34, 0)
  core.add(pin)

  const lever = box(0.02, 0.09, 0.04, metal)
  lever.position.set(-0.07, 0.28, 0)
  lever.rotation.z = 0.35
  core.add(lever)

  // ~55° lean — silhouette shows body + pin clearly from above.
  core.rotation.z = -0.95
  core.rotation.x = 0.35
  // Re-center after tilt so it sits in the wireframe frame.
  centerOnBounds(core, 0.14)
  group.add(core)

  return group
}

function createTimerModel() {
  const group = new THREE.Group()
  const caseMat = standardMaterial(POWER_UP_COLORS.timer, {
    roughness: 0.4,
    metalness: 0.35,
    emissive: 0x1a5070,
    emissiveIntensity: 0.2,
  })
  const faceMat = standardMaterial(0xe8f4fc, {
    roughness: 0.55,
    metalness: 0.1,
  })
  const handMat = standardMaterial(0x1a3040, { roughness: 0.4, metalness: 0.2 })

  const caseMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 0.08, 20),
    caseMat,
  )
  caseMesh.position.y = 0.1
  group.add(caseMesh)

  const bezel = new THREE.Mesh(
    new THREE.TorusGeometry(0.155, 0.018, 8, 24),
    caseMat,
  )
  bezel.rotation.x = Math.PI / 2
  bezel.position.y = 0.14
  group.add(bezel)

  const face = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.13, 0.02, 20),
    faceMat,
  )
  face.position.y = 0.145
  group.add(face)

  const hour = box(0.02, 0.01, 0.07, handMat)
  hour.position.set(0.02, 0.16, 0.02)
  hour.rotation.y = 0.5
  group.add(hour)

  const minute = box(0.015, 0.01, 0.1, handMat)
  minute.position.set(-0.03, 0.162, 0.02)
  minute.rotation.y = -0.7
  group.add(minute)

  const crown = box(0.04, 0.035, 0.04, caseMat)
  crown.position.set(0, 0.1, 0.17)
  group.add(crown)

  return group
}

/**
 * Solid protective crystal — same toy weight as star / grenade, reads as
 * "shield pickup" without floaty transparent shells.
 */
function createHelmetModel() {
  const group = new THREE.Group()
  const gemMat = standardMaterial(POWER_UP_COLORS.helmet, {
    roughness: 0.28,
    metalness: 0.35,
    emissive: 0x5aa8e0,
    emissiveIntensity: 0.28,
  })
  const baseMat = standardMaterial(0x6a8498, {
    roughness: 0.45,
    metalness: 0.4,
  })

  // Faceted crystal (octahedron) — clear silhouette from above.
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), gemMat)
  gem.rotation.y = Math.PI / 4
  gem.position.y = 0.17
  gem.scale.set(1, 1.15, 1)
  group.add(gem)

  // Small pedestal so it doesn't float like a loose orb.
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.11, 0.04, 8),
    baseMat,
  )
  base.position.y = 0.04
  group.add(base)

  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 0.02, 8),
    baseMat,
  )
  cap.position.y = 0.07
  group.add(cap)

  return group
}

function createShovelModel() {
  const group = new THREE.Group()
  const wood = standardMaterial(POWER_UP_COLORS.shovel, {
    roughness: 0.7,
    metalness: 0.05,
  })
  const bladeMat = standardMaterial(0xc8d0d8, {
    roughness: 0.35,
    metalness: 0.7,
  })

  const core = new THREE.Group()

  // Wood shaft along +Y; blade hangs off the bottom on the same axis.
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.026, 0.28, 8),
    wood,
  )
  handle.position.y = 0.22
  core.add(handle)

  const grip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), wood)
  grip.position.y = 0.37
  core.add(grip)

  // Metal socket clamping blade to shaft.
  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.038, 0.05, 8),
    bladeMat,
  )
  collar.position.y = 0.06
  core.add(collar)

  // Spade plate in the X–Y plane (thin in Z), continuing down from the collar.
  const blade = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.14, 0.018),
    bladeMat,
  )
  blade.position.y = -0.03
  core.add(blade)

  // Rounded digging tip — same thickness as the plate, on the shaft axis.
  const tip = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    bladeMat,
  )
  tip.scale.set(1, 0.55, 0.12)
  tip.position.y = -0.1
  core.add(tip)

  // Mild tilt so the full shovel silhouette reads from above.
  core.rotation.x = 0.4
  core.rotation.z = -0.55
  centerOnBounds(core, 0.12)
  group.add(core)

  return group
}

/** Distinct pickup emblem for each power-up kind. */
export function createPowerUpModel(name: PowerUpName) {
  const group = new THREE.Group()

  if (name === 'tank') {
    const mini = spawnTank('basic', POWER_UP_TANK_PALETTE).root
    mini.scale.setScalar(0.52)
    mini.position.y = 0.02
    group.add(mini)
  } else if (name === 'star') {
    const color = POWER_UP_COLORS.star
    const starMat = standardMaterial(color, {
      roughness: 0.35,
      metalness: 0.35,
      emissive: color,
      emissiveIntensity: 0.22,
    })
    group.add(new THREE.Mesh(createStarGeometry(0.17, 0.075, 5, 0.09), starMat))
  } else if (name === 'shovel') {
    group.add(createShovelModel())
  } else if (name === 'grenade') {
    group.add(createGrenadeModel())
  } else if (name === 'timer') {
    group.add(createTimerModel())
  } else if (name === 'helmet') {
    group.add(createHelmetModel())
  }

  const frame = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.56, 0.56, 0.56)),
    new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.75,
    }),
  )
  group.add(frame)

  setShadows(group, true, false)

  return group
}
