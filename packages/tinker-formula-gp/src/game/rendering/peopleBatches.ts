import * as THREE from 'three'
import { attribute } from 'three/tsl'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { WorldChunk } from 'tinker-share/lib/models/worldChunk'
import type { SceneryLevels } from 'tinker-share/scenes/track/world/sceneryLod'

export const PEOPLE_CELL = 64
const GEOMETRY_BUDGET = 24 * 1024 * 1024

type PersonChunk = WorldChunk<SceneryLevels> & {
  mesh: THREE.InstancedMesh
  lod: SceneryLevels
}

interface PeopleBatch {
  sources: PersonChunk[]
  mesh: THREE.Mesh
  geometries: [THREE.BufferGeometry?, THREE.BufferGeometry?]
}

function isPersonChunk(chunk: WorldChunk<SceneryLevels>): chunk is PersonChunk {
  return (
    chunk.mesh instanceof THREE.InstancedMesh &&
    chunk.mesh.name.startsWith('People-') &&
    chunk.mesh.material instanceof MeshStandardNodeMaterial &&
    !!chunk.lod &&
    chunk.lod.geometries.length === 3
  )
}

function mergePeopleGeometry(
  sources: PersonChunk[],
  level: 1 | 2,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  const matrix = new THREE.Matrix4()
  for (const { mesh, lod } of sources) {
    const geometry = lod.geometries[level]
    const mask = geometry.getAttribute('aMask')
    const kit = mesh.geometry.getAttribute('aKit')
    const skin = mesh.geometry.getAttribute('aSkin')
    const fill = mesh.geometry.getAttribute('aFill')

    for (let person = 0; person < mesh.count; person++) {
      mesh.getMatrixAt(person, matrix)
      matrix.premultiply(mesh.matrix)
      const part = new THREE.BufferGeometry()
      part.setIndex(geometry.index)
      for (const name of ['position', 'normal', 'color'])
        part.setAttribute(name, geometry.getAttribute(name).clone())
      part.applyMatrix4(matrix)

      const color = part.getAttribute('color')
      for (let vertex = 0; vertex < color.count; vertex++) {
        const region = mask.getX(vertex)
        if (region < 0.5) continue
        const tint = region < 1.5 ? kit : skin
        color.setXYZ(
          vertex,
          color.getX(vertex) * tint.getX(person),
          color.getY(vertex) * tint.getY(person),
          color.getZ(vertex) * tint.getZ(person),
        )
      }
      part.setAttribute(
        'aFill',
        new THREE.BufferAttribute(
          new Float32Array(color.count).fill(fill.getX(person)),
          1,
        ),
      )
      parts.push(part)
    }
  }
  const merged = mergeGeometries(parts)
  if (!merged) throw new Error('Could not batch the people geometry')
  merged.computeBoundingSphere()
  return merged
}

function geometryBytes(sources: PersonChunk[], level: 1 | 2): number {
  let bytes = 0
  for (const { lod, mesh } of sources) {
    const geometry = lod.geometries[level]
    // Position, normal, color and fill, plus worst-case 32-bit merged indices.
    bytes +=
      mesh.count *
      (geometry.attributes.position.count * 40 +
        (geometry.index?.count ?? 0) * 4)
  }
  return bytes
}

/** Combine poses and outfits once their existing LODs agree. */
export class PeopleBatches {
  private readonly batches: PeopleBatch[] = []
  private readonly materials = new Map<
    THREE.Material,
    MeshStandardNodeMaterial
  >()

  constructor(chunks: readonly WorldChunk<SceneryLevels>[]) {
    const cells = new Map<string, PersonChunk[]>()
    const matrix = new THREE.Matrix4()
    const position = new THREE.Vector3()
    for (const chunk of chunks) {
      if (!isPersonChunk(chunk)) continue
      const { mesh } = chunk
      const parent = mesh.parent
      if (!parent) continue
      mesh.getMatrixAt(0, matrix)
      position.setFromMatrixPosition(matrix)
      const x = Math.floor(position.x / PEOPLE_CELL)
      const z = Math.floor(position.z / PEOPLE_CELL)
      const material = mesh.material as MeshStandardNodeMaterial
      const key = [parent.id, material.uuid, mesh.layers.mask, x, z].join('/')
      const cell = cells.get(key)
      if (cell) cell.push(chunk)
      else cells.set(key, [chunk])
    }

    const candidates = [...cells.values()]
      .filter((sources) => sources.length > 2)
      .flatMap((sources) =>
        ([1, 2] as const).map((level) => ({
          sources,
          level,
          bytes: geometryBytes(sources, level),
        })),
      )
      .sort(
        (a, b) =>
          (b.sources.length - 1) / b.bytes - (a.sources.length - 1) / a.bytes,
      )
    const byCell = new Map<PersonChunk[], PeopleBatch>()
    let remaining = GEOMETRY_BUDGET
    for (const { sources, level, bytes } of candidates) {
      if (bytes > remaining) continue
      const geometry = mergePeopleGeometry(sources, level)
      remaining -= bytes
      const existing = byCell.get(sources)
      if (existing) {
        existing.geometries[level - 1] = geometry
        continue
      }
      const source = sources[0].mesh
      const original = source.material as MeshStandardNodeMaterial
      let material = this.materials.get(original)
      if (!material) {
        material = new MeshStandardNodeMaterial().copy(original)
        material.colorNode = attribute<'vec3'>('color', 'vec3')
        this.materials.set(original, material)
      }
      const mesh = new THREE.Mesh(geometry, material)
      mesh.name = 'People batch'
      mesh.layers.mask = source.layers.mask
      mesh.receiveShadow = source.receiveShadow
      mesh.visible = false
      source.parent!.add(mesh)
      const batch: PeopleBatch = { sources, mesh, geometries: [] }
      batch.geometries[level - 1] = geometry
      byCell.set(sources, batch)
      this.batches.push(batch)
    }
  }

  restoreSources(): void {
    for (const { sources, mesh } of this.batches) {
      if (!mesh.visible) continue
      for (const source of sources) source.mesh.visible = true
      mesh.visible = false
    }
  }

  update(enabled: boolean): void {
    for (const { sources, mesh, geometries } of this.batches) {
      const level = sources[0].lod.level
      const geometry = geometries[level - 1]
      mesh.visible = false
      if (
        !enabled ||
        !geometry ||
        !sources.every(({ mesh, lod }) => mesh.visible && lod.level === level)
      )
        continue
      mesh.geometry = geometry
      mesh.visible = true
      for (const source of sources) source.mesh.visible = false
    }
  }

  dispose(): void {
    for (const { mesh, geometries } of this.batches) {
      mesh.removeFromParent()
      for (const geometry of geometries) geometry?.dispose()
    }
    for (const material of this.materials.values()) material.dispose()
  }
}
