import { buildHalo } from './chassis/halo'
import { assets } from './assets'
import { mergeGeometries } from '../../../../lib/models/geometry'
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
  bodySpec,
  buildNose,
  buildNoseChamfer,
  buildPodRampLip,
  buildPodShroud,
  buildSidepod,
  buildSidepodInlet,
} from './chassis/body'
import { buildCockpit } from './chassis/cockpit'
import { createDriver } from './driver'
import { createSteering } from './steering/controller'
import {
  STEERING_WHEEL_SCALE,
  WHEEL_CENTER,
  WHEEL_TILT,
} from './steering/geometry'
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
} from './chassis/spec'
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
  | 'darkMetal'
  | 'glass'
  | 'exhaust'

interface ChassisGeometry {
  buckets: Map<ChassisBucketName, THREE.BufferGeometry>
  drsFlap: THREE.BufferGeometry
}

// Merge static parts by material. The DRS flap needs its own pivot.
function buildChassisGeometry(
  detail: DetailLevel,
  kit: FormulaKit,
): ChassisGeometry {
  const cacheKey = `car/chassis/${kit.id}/${detail}`
  const bake = () => {
    const D = bodySpec(DETAIL[detail], kit)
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
    const mirrors = buildMirrors(D)
    add('paint', mirrors.shells)
    add('carbon', mirrors.supports)

    add('carbonMatte', buildFloor(D))
    add('carbonMatte', buildUnderbodyCloseout(D))
    add('carbonMatte', buildDiffuser(D))
    add('carbonMatte', buildRearEnd(D))
    add('carbonMatte', buildFloorFences(D))
    add('carbonMatte', buildBargeboards(D))
    const halo = buildHalo(D)
    add('paint', halo.paint)
    add('cockpitTrim', halo.trim)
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
      add('carbonMatte', buildLouvres(D))
      add('carbonMatte', buildShutlines(D))
    }

    add('cockpitTrim', cockpit.trim)
    add('carbonMatte', cockpit.carbon)
    add('glass', buildMirrorGlass())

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

function mountChassis(
  root: THREE.Group,
  entry: CarEntry,
  detail: DetailLevel,
  kit: FormulaKit,
  materials: CarMaterials,
) {
  const { buckets, drsFlap } = buildChassisGeometry(detail, kit)
  const bodyMeshes = []
  for (const [name, geometry] of buckets) {
    const mesh = new THREE.Mesh(geometry, materials[name] ?? materials.carbon)
    mesh.castShadow = mesh.receiveShadow = name !== 'glass'
    mesh.name = `body:${name}`
    root.add(mesh)
    bodyMeshes.push(mesh)
  }
  root.add(materials.decorate(entry))

  const drsPivot = new THREE.Group()
  drsPivot.position.copy(DRS_HINGE)
  const flap = new THREE.Mesh(drsFlap, materials.carbon)
  flap.castShadow = flap.receiveShadow = true
  drsPivot.add(flap)
  root.add(drsPivot)
  return { bodyMeshes, drsPivot }
}

function mountWheels(
  root: THREE.Group,
  materials: CarMaterials,
  detail: DetailLevel,
) {
  return buildWheelSet(materials, {
    frontZ: AXLE_FRONT_Z,
    rearZ: AXLE_REAR_Z,
    frontTrack: TRACK_FRONT,
    rearTrack: TRACK_REAR,
    chassis: root,
    detail,
  })
}

const DRS_CLOSED_ANGLE = -0.62

/** A high-detail car with the race materials and an empty cockpit. */
export function createDisplayCar(
  kit: FormulaKit,
  entry: CarEntry,
  livery: THREE.Texture,
): THREE.Group {
  const root = new THREE.Group()
  const materials = createCarMaterials(entry.team, livery, {
    carbonWeave: false,
  })
  const { drsPivot } = mountChassis(root, entry, 'high', kit, materials)
  drsPivot.rotation.x = DRS_CLOSED_ANGLE

  const { root: steeringWheel } = createSteering('high')
  steeringWheel.position.copy(WHEEL_CENTER)
  steeringWheel.rotation.x = WHEEL_TILT
  steeringWheel.scale.setScalar(STEERING_WHEEL_SCALE)
  root.add(steeringWheel)

  mountWheels(root, materials, 'high')
  return root
}

interface CarModelOptions {
  liveryTexture?: THREE.Texture | null
  chassis: FormulaKit
  distant?: boolean
  detail?: string
}

export class CarModel {
  readonly chassis: FormulaKit
  entry: CarEntry
  detail: DetailLevel
  readonly near: THREE.Group
  readonly far?: CarModel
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
      opts.detail !== undefined && Object.hasOwn(DETAIL, opts.detail)
        ? (opts.detail as DetailLevel)
        : 'medium'
    this.group = new THREE.Group()
    this.group.name = `Car:${entry.team.id}:${entry.driver.code}`

    const liveryTex = opts.liveryTexture ?? null
    this.materials = createCarMaterials(entry.team, liveryTex)

    const { bodyMeshes, drsPivot } = mountChassis(
      this.group,
      entry,
      this.detail,
      this.chassis,
      this.materials,
    )
    this.bodyMeshes = bodyMeshes
    this.drsPivot = drsPivot
    this.drsClosedAngle = DRS_CLOSED_ANGLE
    this.drsOpenAngle = -0.04
    this.setDRS(0)

    const driverDetail = this.detail === 'high' ? 'medium' : 'low'
    const controlsDetail =
      this.detail === 'high' && !opts.distant ? 'high' : driverDetail
    this.driver = createDriver(entry, driverDetail, controlsDetail)
    this.group.add(this.driver.root)
    this.wheels = mountWheels(this.group, this.materials, this.detail)

    this.near = this.group
    if (opts.distant && this.detail !== 'low') {
      this.group = new THREE.Group()
      this.group.name = this.near.name
      this.near.name = 'nearCar'
      this.far = new CarModel(entry, {
        chassis: this.chassis,
        liveryTexture: liveryTex,
        detail: 'low',
      })
      this.far.group.name = 'lowCar'
      this.far.group.visible = false
      this.far.driver.root.visible = false
      this.group.add(this.near, this.far.group)
    }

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
    this.far?.dispose()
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
