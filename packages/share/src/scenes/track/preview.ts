import * as THREE from 'three'
import { MeshoptSimplifier } from 'meshoptimizer/simplifier'
import type { TrackDefinition } from 'tinker-share/scenes/track'
import { Circuit } from './circuit'
import { Environment } from './world/environment'
import { useCompactScenery } from './world/sceneryLod'

async function simplifyTerrain(environment: Environment): Promise<void> {
  const mesh = environment.terrain?.mesh
  if (!mesh || !MeshoptSimplifier.supported) return
  await MeshoptSimplifier.ready

  const geometry = mesh.geometry
  const index = geometry.getIndex()!
  const position = geometry.getAttribute('position')
  const color = geometry.getAttribute('color')
  const locked = new Uint8Array(position.count)
  // Preserve the road bed where the terrain meets the paved ribbons.
  for (let i = 0; i < position.count; i++) {
    const { d } = environment._sampleField(position.getX(i), position.getZ(i))
    if (d < environment.circuit.halfWidth + 14) locked[i] = 1
  }
  // Aim for a quarter of the faces, stopping earlier where shape error is high.
  const [indices] = MeshoptSimplifier.simplifyWithAttributes(
    Uint32Array.from(index.array),
    position.array as Float32Array,
    3,
    color.array as Float32Array,
    3,
    [0.01, 0.01, 0.01],
    locked,
    Math.floor(index.count / 12) * 3,
    1.2,
    ['ErrorAbsolute', 'LockBorder'],
  )
  if (indices.length >= index.count) return

  const [remap, count] = MeshoptSimplifier.compactMesh(indices)
  const compact = new THREE.BufferGeometry()
  for (const name of ['position', 'uv', 'color']) {
    const attribute = geometry.getAttribute(name)
    const { itemSize, array } = attribute
    const values = new Float32Array(count * itemSize)
    for (let source = 0; source < remap.length; source++) {
      const destination = remap[source]
      if (destination >= count) continue
      for (let component = 0; component < itemSize; component++) {
        values[destination * itemSize + component] =
          array[source * itemSize + component]
      }
    }
    compact.setAttribute(name, new THREE.BufferAttribute(values, itemSize))
  }
  const indexArray = count <= 65536 ? Uint16Array.from(indices) : indices
  compact.setIndex(new THREE.BufferAttribute(indexArray, 1))
  compact.computeVertexNormals()
  mesh.geometry = compact
  geometry.dispose()
}

export async function createTrackPreview(track: TrackDefinition) {
  const circuit = new Circuit({ track, compactMesh: true })
  circuit.prepareLayout()
  const environment = new Environment(circuit, { detail: 'low' })
  const root = new THREE.Group()
  root.add(circuit.group, environment.group)

  function dispose() {
    environment.dispose()
    const geometries = new Set<THREE.BufferGeometry>()
    const materials = new Set<THREE.Material>()
    const textures = new Set<THREE.Texture>()
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      if (object instanceof THREE.InstancedMesh) object.dispose()
      geometries.add(object.geometry)
      const meshMaterials = Array.isArray(object.material)
        ? object.material
        : [object.material]
      for (const material of meshMaterials) {
        materials.add(material)
        for (const value of Object.values(material)) {
          if (value instanceof THREE.Texture) textures.add(value)
        }
      }
    })
    for (const geometry of geometries) geometry.dispose()
    for (const material of materials) material.dispose()
    for (const texture of textures) texture.dispose()
  }

  const nextFrame = () =>
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => setTimeout(resolve, 0))
    })
  try {
    await nextFrame()
    circuit.build()
    await environment.build(nextFrame)
    // Keep the regular grid until buildings and vegetation are placed.
    await simplifyTerrain(environment)
    useCompactScenery(environment.group)
    const { minX, maxX, minZ, maxZ } = environment.bounds
    const roadBounds = new THREE.Box3().setFromPoints(
      circuit.samples.map(({ position }) => position),
    )
    // Frame the circuit precinct while keeping the surrounding terrain in view.
    const bounds = new THREE.Box3(
      new THREE.Vector3(minX, roadBounds.min.y, minZ),
      new THREE.Vector3(maxX, roadBounds.max.y + 60, maxZ),
    )
    const lights = new THREE.Group()
    lights.add(new THREE.HemisphereLight(0xe5efff, 0x9b896f, 2.0))
    const sun = new THREE.DirectionalLight(0xfff2dc, 2.3)
    sun.position.set(-1, 2, 1)
    lights.add(sun, sun.target)
    root.add(lights)
    return { root, bounds, anchors: {}, animations: {}, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
