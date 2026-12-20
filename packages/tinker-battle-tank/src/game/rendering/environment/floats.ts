import * as THREE from 'three'
import contain from 'licia/contain'
import isArr from 'licia/isArr'
import random from 'licia/random'

/** Mean water height — matches sea.ts WATER_Y. */
const WATER_Y = 0

interface FloatItem {
  root: THREE.Object3D
  x: number
  z: number
  phase: number
  bobAmp: number
  spin: number
}

function mat(color: number, rough = 0.65) {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: rough,
    metalness: 0.05,
    fog: false,
  })
}

/** Classic red / white swim ring. */
function createSwimRing() {
  const group = new THREE.Group()
  const tube = 0.032
  const radius = 0.18
  const segs = 8
  for (let i = 0; i < segs; i++) {
    const color = i % 2 === 0 ? 0xe84848 : 0xf5f0e8
    const arc = new THREE.Mesh(
      new THREE.TorusGeometry(radius, tube, 8, 10, (Math.PI * 2) / segs),
      mat(color),
    )
    arc.rotation.x = Math.PI / 2
    arc.rotation.z = (i / segs) * Math.PI * 2
    group.add(arc)
  }
  return group
}

/**
 * One or two small swim rings just past the waterline.
 */
export function createSeaFloats(options: {
  quayHalf: number
  beachWidth: number
  seaSize: number
  shore: number
  islandDist: (x: number, z: number) => number
}) {
  const { shore, beachWidth, quayHalf, islandDist } = options

  const group = new THREE.Group()
  group.name = 'sea-floats'
  group.renderOrder = 3

  const materials: THREE.Material[] = []
  const items: FloatItem[] = []

  const count = random(0, 1, true) < 0.55 ? 2 : 1
  const inner = shore + 0.5
  const outer = Math.min(shore + 5.5, quayHalf + beachWidth + 3.2)
  const placed: { x: number; z: number }[] = []
  let attempts = 0

  while (items.length < count && attempts < 80) {
    attempts += 1
    const ang = random(0, Math.PI * 2, true)
    const rad = random(inner, outer, true)
    const x = Math.cos(ang) * rad + random(-0.6, 0.6, true)
    const z = Math.sin(ang) * rad + random(-0.6, 0.6, true)
    const d = islandDist(x, z)
    if (d < inner || d > outer) continue
    if (placed.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 4)) {
      continue
    }

    const root = createSwimRing()
    root.scale.setScalar(random(0.75, 0.95, true))
    root.rotation.y = random(0, Math.PI * 2, true)
    root.position.set(x, WATER_Y + 0.1, z)
    root.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.renderOrder = 3
        const m = mesh.material
        if (m && !isArr(m) && !contain(materials, m)) materials.push(m)
      }
    })
    group.add(root)
    items.push({
      root,
      x,
      z,
      phase: random(0, Math.PI * 2, true),
      bobAmp: random(0.035, 0.06, true),
      spin: random(-0.1, 0.1, true),
    })
    placed.push({ x, z })
  }

  let elapsed = 0

  return {
    group,
    update() {
      elapsed += 1 / 60
      const t = elapsed
      for (const item of items) {
        const { x, z, phase, bobAmp, spin, root } = item
        root.position.y =
          WATER_Y +
          0.1 +
          bobAmp *
            (Math.sin(x * 0.42 + t * 1.15 + phase) * 0.55 +
              Math.sin(z * 0.35 - t * 0.95 + phase * 1.3) * 0.45)
        root.rotation.y += spin * (1 / 60)
        root.rotation.x = Math.sin(t * 1.1 + phase) * 0.08
        root.rotation.z = Math.cos(t * 0.9 + phase * 0.7) * 0.08
      }
    },
    dispose() {
      group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          ;(child as THREE.Mesh).geometry.dispose()
        }
      })
      for (const m of materials) m.dispose()
    },
  }
}
