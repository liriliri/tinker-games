import { buildHalo } from './chassis/halo'
import { assets } from './assets'
import { mergeGeometries } from '../../../../lib/three/geometry'
import {
  buildBargeboards,
  buildDiffuser,
  buildDrsFlap,
  buildFloor,
  buildFloorFences,
  buildFrontWing,
  buildRearEnd,
  buildRearWing,
  buildUnderbodyCloseout,
} from './chassis/aero'
import {
  buildEngineCover,
  buildFin,
  buildScoop,
  buildHoopInlets,
  bodySpec,
  buildNose,
  buildNoseChamfer,
  buildPodRampLip,
  buildPodShroud,
  buildSidepod,
  buildSidepodInlet,
} from './chassis/body'
import { buildHelmetShell, buildVisor, buildVisorBezel } from './chassis/helmet'
import { buildCockpit } from './chassis/cockpit'
import { createDriver } from './driver'
import {
  buildLouvres,
  buildMirrorGlass,
  buildMirrors,
  buildShutlines,
  buildSuspensionFairings,
} from './chassis/details'
import {
  AXLE_FRONT_Z,
  AXLE_REAR_Z,
  DETAIL,
  TRACK_FRONT,
  TRACK_REAR,
  detailOf,
} from './chassis/spec'
import { createHelmetMaterial } from './livery/helmet'
import { createCarMaterials } from './materials/createMaterials'
import type { CarMaterials } from './materials/types'
import type { CarEntry, FormulaKit, DetailLevel } from './types'
import { WheelSet, buildWheelSet } from './wheels/wheelSet'
import * as THREE from 'three'

type ChassisBucketName =
  | 'paint'
  | 'paintSecondary'
  | 'carbon'
  | 'carbonMatte'
  | 'cockpitTrim'
  | 'helmet'
  | 'darkMetal'
  | 'glass'
  | 'exhaust'
  | 'rainLight'

interface ChassisGeometry {
  buckets: Map<ChassisBucketName, THREE.BufferGeometry>
  drsFlap: THREE.BufferGeometry
}

// Merge static parts by material. The DRS flap needs its own pivot.
function buildChassisGeometry(
  detail: DetailLevel,
  kit: FormulaKit,
): ChassisGeometry {
  const level = DETAIL[detail] ? detail : 'low'
  const cacheKey = `car/chassis/${kit.id}/${level}`
  const bake = () => {
    const D = bodySpec(detailOf(level), kit)
    const buckets = new Map<ChassisBucketName, THREE.BufferGeometry[]>()
    const add = (mat: ChassisBucketName, geo: THREE.BufferGeometry): void => {
      if (!buckets.has(mat)) buckets.set(mat, [])
      buckets.get(mat)!.push(geo)
    }

    add('paint', buildNose(D))
    add('paint', buildNoseChamfer(D))
    const cockpit = buildCockpit(D)
    add('paint', cockpit.shell)
    add('paint', buildEngineCover(D))
    add('paint', buildSidepod(-1, D))
    add('paint', buildSidepod(1, D))

    add('paint', buildFin(kit))
    add(
      kit.wing.painted ? 'paintSecondary' : 'carbonMatte',
      buildFrontWing(D, kit.wing),
    )
    const rw = buildRearWing(D)
    add('carbon', rw.gloss)
    add('carbonMatte', rw.matte)
    add('carbon', buildMirrors(D))

    add('carbonMatte', buildFloor(D))
    add('carbonMatte', buildUnderbodyCloseout(D))
    add('carbonMatte', buildDiffuser(D))
    add('carbonMatte', buildRearEnd(D))
    add('carbonMatte', buildFloorFences(D))
    add('carbonMatte', buildBargeboards(D))
    add(
      kit.inlet === 'vertical' ? 'paintSecondary' : 'carbonMatte',
      buildHalo(D),
    )
    const susp = buildSuspensionFairings(D)
    add('carbonMatte', susp.carbon)

    add('darkMetal', susp.metal)
    for (const side of [-1, 1]) {
      add('carbonMatte', buildSidepodInlet(side, D))

      add('carbonMatte', buildPodShroud(side, D))
      add('carbonMatte', buildPodRampLip(side, D))
    }
    const scoop = buildScoop(kit, D.ring)
    add('paint', scoop.shell)
    add('carbonMatte', scoop.trim)
    if (D.extras) {
      add('carbonMatte', buildHoopInlets(D))
      add('carbonMatte', buildLouvres(D))
      add('carbonMatte', buildShutlines(D))
    }

    add('cockpitTrim', cockpit.trim)
    add('carbonMatte', cockpit.carbon)
    add('helmet', buildHelmetShell(D))
    if (D.extras) {
      add('cockpitTrim', buildVisorBezel(D))
      add('glass', buildVisor(D))
      add('glass', buildMirrorGlass())
    }

    const pipe = new THREE.CylinderGeometry(
      0.052,
      0.058,
      0.2,
      D.extras ? 16 : 8,
      1,
      true,
    )
    pipe.rotateX(Math.PI / 2)
    pipe.translate(0, 0.436, 2.4)
    add('exhaust', pipe)
    for (const side of [-1, 1]) {
      const wg = new THREE.CylinderGeometry(
        0.022,
        0.024,
        0.13,
        D.extras ? 10 : 6,
        1,
        true,
      )
      wg.rotateX(Math.PI / 2)
      wg.translate(side * 0.086, 0.47, 2.36)
      add('exhaust', wg)
    }

    const light = new THREE.BoxGeometry(0.1, 0.134, 0.03)
    light.translate(0, 0.318, 2.482)
    add('rainLight', light)
    for (const side of [-1, 1]) {
      const l = new THREE.BoxGeometry(0.052, 0.052, 0.022)
      l.translate(side * 0.452, 0.176, 2.442)
      add('rainLight', l)
    }

    const merged = new Map<ChassisBucketName, THREE.BufferGeometry>()
    for (const [mat, list] of buckets) merged.set(mat, mergeGeometries(list))
    for (const g of merged.values()) g.computeBoundingSphere()
    return { buckets: merged, drsFlap: buildDrsFlap(D) }
  }
  return assets.geometry(cacheKey, bake, ({ buckets, drsFlap }) => {
    for (const g of buckets.values()) g.dispose()
    drsFlap.dispose()
  })
}

const DRS_HINGE = new THREE.Vector3(0, 0.911, 2.398)

interface CarAnchors {
  cockpitEye: THREE.Vector3
  chaseTarget: THREE.Vector3
  nose: THREE.Vector3
  tail: THREE.Vector3
  exhaust: THREE.Vector3
  roll: THREE.Vector3
  frontWing: THREE.Vector3
}

interface CarModelOptions {
  liveryTexture?: THREE.Texture | null
  chassis: FormulaKit
  detail?: string
}

export class CarModel {
  readonly chassis: FormulaKit
  entry: CarEntry
  detail: DetailLevel
  group: THREE.Group
  materials: CarMaterials
  bodyMeshes: THREE.Mesh[]
  drsPivot: THREE.Group
  drsClosedAngle: number
  drsOpenAngle: number
  drsOpen: number = 0
  readonly driver: ReturnType<typeof createDriver>
  wheels: WheelSet
  anchors: CarAnchors

  constructor(entry: CarEntry, opts: CarModelOptions) {
    this.entry = entry
    this.chassis = opts.chassis
    this.detail =
      opts.detail !== undefined && DETAIL[opts.detail] !== undefined
        ? (opts.detail as DetailLevel)
        : 'low'
    this.group = new THREE.Group()
    this.group.name = `Car:${entry.team.id}:${entry.driver.code}`

    const liveryTex = opts.liveryTexture ?? null
    this.materials = createCarMaterials(entry.team, liveryTex)
    this.materials.helmet = createHelmetMaterial(entry.team, entry.driver)

    const { buckets, drsFlap } = buildChassisGeometry(this.detail, this.chassis)
    this.bodyMeshes = []
    for (const [matName, geo] of buckets) {
      const mat =
        (this.materials[matName] as THREE.Material | undefined) ??
        this.materials.carbon
      const m = new THREE.Mesh(geo, mat)

      m.castShadow = matName !== 'glass' && matName !== 'rainLight'
      m.receiveShadow = matName !== 'glass'
      m.name = `body:${matName}`
      this.group.add(m)
      this.bodyMeshes.push(m)
    }

    if (this.materials.decorate) this.group.add(this.materials.decorate(entry))

    this.driver = createDriver(entry.team, this.detail)
    this.group.add(this.driver.root)
    this.drsPivot = new THREE.Group()
    this.drsPivot.position.copy(DRS_HINGE)
    const flap = new THREE.Mesh(drsFlap, this.materials.carbon)
    flap.castShadow = true
    flap.receiveShadow = true
    this.drsPivot.add(flap)
    this.group.add(this.drsPivot)
    this.drsClosedAngle = -0.62
    this.drsOpenAngle = -0.04
    this.setDRS(0)

    this.wheels = buildWheelSet(this.materials, {
      frontZ: AXLE_FRONT_Z,
      rearZ: AXLE_REAR_Z,
      frontTrack: TRACK_FRONT,
      rearTrack: TRACK_REAR,
      chassis: this.group,
      detail: this.detail,
    })

    this.anchors = {
      cockpitEye: new THREE.Vector3(0, 0.685, -0.245),
      chaseTarget: new THREE.Vector3(0, 0.58, 0.2),
      nose: new THREE.Vector3(0, 0.22, -2.95),
      tail: new THREE.Vector3(0, 0.45, 2.45),
      exhaust: new THREE.Vector3(0, 0.44, 2.52),
      roll: new THREE.Vector3(0, 0.99, 0.2),
      frontWing: new THREE.Vector3(0, 0.1, -2.95),
    }
  }

  setDRS(t: number): void {
    this.drsOpen = t
    this.drsPivot.rotation.x = THREE.MathUtils.lerp(
      this.drsClosedAngle,
      this.drsOpenAngle,
      t,
    )
  }

  setSteer(rad: number, input = rad / 0.32): void {
    this.driver.steer(input)
    this.wheels.setSteer(rad)
  }

  setWheelSpin(radArray: number[]): void {
    this.wheels.setSpin(radArray)
  }

  setSuspension(travel: number[]): void {
    this.wheels.setSuspension(travel)
  }

  setBrakeHeat(t: number): void {
    this.materials.setBrakeHeat(t)
  }

  update(dt: number, state?: unknown): void {
    void dt
    void state
    this.wheels.update()
  }

  dispose(): void {
    this.materials.dispose()
    this.wheels.dispose()
    this.driver.dispose()
  }
}

export function createCarModel(
  entry: CarEntry,
  opts: CarModelOptions,
): CarModel {
  return new CarModel(entry, opts)
}
