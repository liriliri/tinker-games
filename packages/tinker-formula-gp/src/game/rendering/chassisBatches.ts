import * as THREE from 'three'
import { assets } from 'tinker-share/lib/models/assets'
import { mergeGeometries } from 'tinker-share/lib/models/geometry'
import type { CarModel } from 'tinker-share/models/vehicles/formula1'
import type { OpponentCar } from '../car/opponents'
import { BODY_SHADOW_LOD } from './lod/carLod'

interface Batch {
  parts: THREE.Mesh[]
  original: THREE.BufferGeometry
  merged: THREE.BufferGeometry
}

// The chassis buckets use the same local frame. The colour pass still needs
// their individual materials, but depth and velocity only need matching sides.
function build(model: CarModel): Batch[] {
  const groups = new Map<string, THREE.Mesh[]>()
  function collect(mesh: THREE.Mesh, frame: string, tier = 0) {
    const m = mesh.material
    if (
      !(m instanceof THREE.MeshStandardMaterial) ||
      m.transparent ||
      m.alphaTest ||
      m.alphaHash ||
      m.alphaToCoverage ||
      m.wireframe ||
      m.displacementMap ||
      m.clippingPlanes ||
      mesh.customDepthMaterial ||
      mesh.userData.excludeFromGBuffer ||
      mesh.name === 'body:rainLight' ||
      mesh.name === 'body:glass'
    )
      return
    const key = [frame, tier, m.side, m.shadowSide, mesh.layers.mask].join('/')
    let parts = groups.get(key)
    if (!parts) groups.set(key, (parts = []))
    parts.push(mesh)
  }
  for (const mesh of model.bodyMeshes)
    collect(mesh, 'body', BODY_SHADOW_LOD[mesh.name.slice(5)] ?? 3)
  // Each wheel has its own motion history. Only combine rigid parts with the
  // same local transform, keeping close-only brake discs and debris separate.
  for (const [i, wheel] of (model.wheels?.wheels ?? []).entries()) {
    wheel.tyre.updateMatrix()
    for (const part of wheel.spinGroup.children) {
      if (
        !(part instanceof THREE.Mesh) ||
        part instanceof THREE.InstancedMesh ||
        part.material === wheel.discMat ||
        part.children.length
      )
        continue
      if (part.matrixAutoUpdate) part.updateMatrix()
      if (part.matrix.equals(wheel.tyre.matrix)) collect(part, 'wheel/' + i)
    }
  }
  const batches: Batch[] = []
  for (const parts of groups.values()) {
    if (parts.length < 2) continue
    const geometry = parts.map((part) => part.geometry)
    const key = 'formula/chassis-depth/' + geometry.map((g) => g.uuid).join('/')
    const merged = assets.geometry(key, () => {
      const g = mergeGeometries(geometry)
      g.computeBoundingSphere()
      return g
    })
    batches.push({ parts, original: geometry[0], merged })
  }
  return batches
}

export class ChassisBatches {
  private readonly cache = new WeakMap<CarModel, Batch[]>()
  private readonly active: Batch[] = []

  apply(cars: readonly OpponentCar[], shadow: boolean) {
    for (const { model } of cars) {
      if (!model.group.visible) continue
      const car = model.near.visible ? model : model.far
      if (!car || !car.near.visible) continue
      let batches = this.cache.get(car)
      if (!batches) {
        batches = build(car)
        this.cache.set(car, batches)
      }
      for (const batch of batches) {
        const parts = batch.parts
        if (
          parts.some(
            (part) =>
              !part.visible ||
              Array.isArray(part.material) ||
              !part.material.visible ||
              (shadow && !part.castShadow),
          )
        )
          continue
        this.active.push(batch)
        parts[0].geometry = batch.merged
        for (let i = 1; i < parts.length; i++) parts[i].visible = false
      }
    }
  }

  restore() {
    for (const { parts, original } of this.active) {
      parts[0].geometry = original
      for (let i = 1; i < parts.length; i++) parts[i].visible = true
    }
    this.active.length = 0
  }
}
