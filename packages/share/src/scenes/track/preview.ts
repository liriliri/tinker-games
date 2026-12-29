import * as THREE from 'three'
import type { TrackDefinition } from 'tinker-share/scenes/track'
import { Circuit } from './circuit'
import { Environment } from './world/environment'
import { useLowDetailScenery } from './world/sceneryLod'

export async function createTrackPreview(track: TrackDefinition) {
  const circuit = new Circuit({ track, detail: 'low' })
  circuit.prepareLayout()
  const environment = new Environment(circuit, {
    detail: 'low',
    showPeople: false,
    vegetationFraction: 0.5,
  })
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
    // Keep placement and foundations shared with the race map.
    environment.group.traverse((object) => {
      if (
        object.name === 'FarShrubs' ||
        object.name === 'MarshalPosts' ||
        object.name === 'TracksideFurniture' ||
        object.name === 'Towers-camera' ||
        /^City\d+-6$/.test(object.name)
      )
        object.visible = false
    })
    useLowDetailScenery(environment.group)
    const { minX, maxX, minZ, maxZ } = environment.bounds
    const roadBounds = new THREE.Box3().setFromPoints(
      circuit.samples.map(({ position }) => position),
    )
    // Frame the playable area while leaving the full surround in the scene.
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
