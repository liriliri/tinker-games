import * as THREE from 'three'
import type { CarModel, WheelSet } from 'tinker-share/models/vehicles/formula1'
import type { OpponentCar } from '../../car/opponents'

// Screen-size tiers are measured in CSS pixels so they work across viewports.
const CAR_LOD_PX = [280, 160, 60]
// Keep the detailed silhouette after the secondary parts have dropped out.
const LOW_CAR_PX = 100
/** Deadband on the tier boundaries — a car sitting on one must not flicker. */
const CAR_LOD_HYST = 1.15
/** Half the car's diagonal; the sphere the pixel size is measured from. */
const CAR_LOD_RADIUS = 2.6
/** Slack on the off-frustum cull: a hidden car casts no shadow, so the margin must exceed the furthest a shadow travels from its caster (5.7 m at 10 deg). */
const CAR_LOD_MARGIN = 14

/** Coarsest tier at which each `body:*` bucket still CASTS. A shadow is a silhouette, so only the shells and the tyres carry it. */
export const BODY_SHADOW_LOD: Record<string, number> = {
  paint: 3,
  carbonMatte: 3,
  carbon: 3,
  cockpitTrim: 1,
  glass: 0,
  darkMetal: 1,
  exhaust: 0,
}

/** Metres past which nothing needs to cast. Must clear the CSM's last cascade box (~424 m reach plus headroom); the ladder is anchored to the CAMERA. */
export const SHADOW_CAST_RANGE = 620

interface LODEntry {
  obj: THREE.Object3D
  tier: number
}

interface LODTable {
  closeParts: THREE.Object3D[]
  marbles: THREE.InstancedMesh[]
  casters: LODEntry[]
  set: WheelSet | null
}

/** Screen-size LOD and off-frustum culling for the cars. Parts are resolved by IDENTITY or `body:<bucket>` names, never by child order; the marble gate is `wheels.js`'s. */
export class CarLOD {
  _tables: WeakMap<CarModel, LODTable>
  _frustum: THREE.Frustum
  _mat: THREE.Matrix4
  _sphere: THREE.Sphere
  tiers: number[]
  offscreen: number

  constructor() {
    this._tables = new WeakMap()
    this._frustum = new THREE.Frustum()
    this._mat = new THREE.Matrix4()
    this._sphere = new THREE.Sphere(
      new THREE.Vector3(),
      CAR_LOD_RADIUS + CAR_LOD_MARGIN,
    )
    this.tiers = [0, 0, 0, 0]
    this.offscreen = 0
  }

  _table(model: CarModel): LODTable {
    const cached = this._tables.get(model)
    if (cached) return cached
    const closeParts: THREE.Object3D[] = []
    const marbles: THREE.InstancedMesh[] = []
    const casters: LODEntry[] = []
    const addCaster = (
      o: THREE.Object3D | null | undefined,
      shadowTier: number,
    ): void => {
      if (o && o.castShadow) casters.push({ obj: o, tier: shadowTier })
    }
    const hideAtDistance = (obj: THREE.Object3D) => {
      closeParts.push(obj)
      addCaster(obj, 0)
    }

    for (const child of model.near.children) {
      const n = child.name || ''
      if (n.startsWith('body:')) {
        const bucket = n.slice(5)
        addCaster(child, BODY_SHADOW_LOD[bucket] ?? 3)
      } else if (n === 'distantCar') {
        addCaster(child, 3)
      }
    }

    const set = model.wheels
    if (set && set.wheels) {
      for (const w of set.wheels) {
        for (const o of w.spinGroup.children) {
          if (!(o instanceof THREE.Mesh)) continue
          if (o === w.marbles) {
            marbles.push(w.marbles)
            continue
          }
          if (o.material === w.tyreMat) {
            addCaster(o, 3)
            continue
          } // the tyre always draws
          if (o.material === w.discMat) {
            hideAtDistance(o)
            continue
          }
          // The visible sidewall band and rim stay inside the tyre shadow.
          addCaster(o, 1)
        }
        for (const o of w.steerPivot.children) {
          if (!(o instanceof THREE.Mesh) || o === w.blurPlane) continue
          hideAtDistance(o)
        }
      }
      // Suspension linkage: per-link aerofoils (high) or one merged mesh (low).
      for (const o of set.group.children)
        if (o instanceof THREE.Mesh) addCaster(o, 0)
    }

    const t: LODTable = { closeParts, marbles, casters, set }
    this._tables.set(model, t)
    return t
  }

  /** Requires current camera matrices; `heightPx` is viewport height in CSS pixels and `enabled` is false for `?lod=0`. */
  update(
    cars: readonly OpponentCar[],
    camera: THREE.PerspectiveCamera,
    heightPx: number,
    enabled = true,
    detailScale = 1,
  ): void {
    this.tiers[0] = this.tiers[1] = this.tiers[2] = this.tiers[3] = 0
    this.offscreen = 0
    // Pixels a 1 m object subtends at 1 m distance.
    const pxPerM = heightPx / (2 * Math.tan((camera.fov * Math.PI) / 360))
    this._frustum.setFromProjectionMatrix(
      this._mat.multiplyMatrices(
        camera.projectionMatrix,
        camera.matrixWorldInverse,
      ),
    )

    for (const car of cars) {
      const model = car.model
      const group = model.group
      const modelScale = model.far ? detailScale : 1
      this._sphere.center.copy(group.position)
      if (enabled && !this._frustum.intersectsSphere(this._sphere)) {
        group.visible = false
        this.offscreen++
        continue
      }
      group.visible = true

      let tier = 0
      let showLow = false
      const far = model.far
      if (enabled) {
        const dist = Math.max(1e-3, group.position.distanceTo(camera.position))
        const px = (2 * CAR_LOD_RADIUS * pxPerM * modelScale) / dist
        tier = (model as CarModel & { __lodTier?: number }).__lodTier ?? 0
        // Walk the thresholds so large screen-size changes can skip tiers.
        while (tier < CAR_LOD_PX.length && px < CAR_LOD_PX[tier] / CAR_LOD_HYST)
          tier++
        while (tier > 0 && px >= CAR_LOD_PX[tier - 1] * CAR_LOD_HYST) tier--
        if (far) {
          const threshold = model.near.visible
            ? LOW_CAR_PX / CAR_LOD_HYST
            : LOW_CAR_PX * CAR_LOD_HYST
          showLow = px < threshold
        }
      }
      ;(model as CarModel & { __lodTier?: number }).__lodTier = tier
      this.tiers[tier]++
      model.near.visible = !showLow
      if (far) far.group.visible = showLow
      const table = this._table(showLow && far ? far : model)
      const showCloseParts =
        tier === 0 || (model.detail === 'high' && modelScale === 1)
      for (const part of table.closeParts) part.visible = showCloseParts
      const pickup = table.set ? table.set.pickup > 0.02 : false
      for (const m of table.marbles) m.visible = tier === 0 && pickup

      // SHADOW LOD: a shadow only needs the silhouette, so casters use a coarser ladder than the parts that are drawn.
      const inRange =
        !enabled ||
        group.position.distanceTo(camera.position) < SHADOW_CAST_RANGE
      const casters = table.casters
      for (const c of casters) c.obj.castShadow = inRange && tier <= c.tier
    }
  }

  /** Restore the near models before the warm-up render passes. */
  forceFull(cars: readonly OpponentCar[]): void {
    for (const car of cars) {
      const table = this._table(car.model)
      car.model.group.visible = true
      car.model.near.visible = true
      if (car.model.far) car.model.far.group.visible = false
      ;(car.model as CarModel & { __lodTier?: number }).__lodTier = 0
      for (const part of table.closeParts) part.visible = true
      const pickup = table.set ? table.set.pickup > 0.02 : false
      for (const m of table.marbles) m.visible = pickup
      const casters = table.casters
      for (const c of casters) c.obj.castShadow = true
    }
  }
}
