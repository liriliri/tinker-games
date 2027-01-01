import * as THREE from 'three'
import { materialAO, positionWorld, texture, vec2 } from 'three/tsl'
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu'

const SURFACES = new Set(['TrackSurface', 'PitSurface', 'RunOff', 'Verge'])

/** Bake a soft approximation of the skylight blocked by porous tree crowns. */
export class TrackSkyOcclusion {
  private readonly map: THREE.DataTexture
  private readonly visibility
  private readonly applied = new WeakSet<MeshStandardNodeMaterial>()

  constructor(track: THREE.Group, scenery: THREE.Group, strength: number) {
    track.updateWorldMatrix(true, true)
    scenery.updateWorldMatrix(true, true)
    const bounds = new THREE.Box3().setFromObject(track).expandByScalar(64)
    const span = bounds.getSize(new THREE.Vector3())
    const cell = Math.max(3, span.x / 1024, span.z / 1024)
    const width = Math.ceil(span.x / cell)
    const height = Math.ceil(span.z / cell)
    const density = new Float32Array(width * height)
    const matrix = new THREE.Matrix4()
    const crown = new THREE.Box3()
    const size = new THREE.Vector3()
    const center = new THREE.Vector3()

    scenery.traverse((object) => {
      if (
        !(object instanceof THREE.InstancedMesh) ||
        !object.name.startsWith('Canopy-')
      )
        return
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, matrix)
        matrix.premultiply(object.matrixWorld)
        crown.copy(object.geometry.boundingBox!).applyMatrix4(matrix)
        crown.getCenter(center)
        crown.getSize(size)
        // Sky around the crown is partly blocked even outside its footprint.
        const radiusX = Math.max(cell, size.x * 0.65 + size.y * 2.5)
        const radiusZ = Math.max(cell, size.z * 0.65 + size.y * 2.5)
        const x = (center.x - bounds.min.x) / cell
        const z = (center.z - bounds.min.z) / cell
        const left = Math.max(0, Math.floor(x - radiusX / cell))
        const right = Math.min(width - 1, Math.floor(x + radiusX / cell))
        const top = Math.max(0, Math.floor(z - radiusZ / cell))
        const bottom = Math.min(height - 1, Math.floor(z + radiusZ / cell))
        const opacity = Math.min(0.22, size.y * 0.022)
        for (let row = top; row <= bottom; row++) {
          for (let col = left; col <= right; col++) {
            const dx = ((col + 0.5 - x) * cell) / radiusX
            const dz = ((row + 0.5 - z) * cell) / radiusZ
            const weight = Math.max(0, 1 - dx * dx - dz * dz)
            density[row * width + col] += opacity * weight ** 3
          }
        }
      }
    })

    const data = Uint8Array.from(density, (depth) =>
      Math.round(255 * Math.exp(-depth)),
    )
    this.map = new THREE.DataTexture(data, width, height, THREE.RedFormat)
    this.map.minFilter = this.map.magFilter = THREE.LinearFilter
    this.map.needsUpdate = true
    const coords = positionWorld.xz
      .sub(vec2(bounds.min.x, bounds.min.z))
      .div(vec2(width * cell, height * cell))
    const inside = coords.x
      .greaterThanEqual(0)
      .and(coords.x.lessThanEqual(1))
      .and(coords.y.greaterThanEqual(0))
      .and(coords.y.lessThanEqual(1))
    const sky = inside.select(texture(this.map, coords).r, 1)
    this.visibility = sky.oneMinus().mul(-strength).add(1)

    applyGroundOcclusion([track, scenery], this.visibility)
  }

  apply(material: MeshStandardNodeMaterial): void {
    if (this.applied.has(material)) return
    this.applied.add(material)
    applyOcclusion(material, this.visibility)
  }

  dispose(): void {
    this.map.dispose()
  }
}

export function applyGroundOcclusion(
  roots: readonly THREE.Object3D[],
  visibility: Node<'float'>,
): void {
  const applied = new Set<MeshStandardNodeMaterial>()
  for (const root of roots) {
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !SURFACES.has(object.name)) return
      for (const material of [object.material].flat()) {
        if (
          !(material instanceof MeshStandardNodeMaterial) ||
          applied.has(material)
        )
          continue
        applied.add(material)
        applyOcclusion(material, visibility)
      }
    })
  }
}

function applyOcclusion(
  material: MeshStandardNodeMaterial,
  visibility: Node<'float'>,
) {
  const base = material.aoNode ?? (material.aoMap ? materialAO : null)
  material.aoNode = base ? visibility.mul(base as Node<'float'>) : visibility
  material.needsUpdate = true
}
