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
  RW_HALF_SPAN,
  TRACK_FRONT,
  TRACK_REAR,
} from './chassis/spec'
import { createCarMaterials } from './materials/createMaterials'
import type { CarMaterials } from './materials/types'
import type { CarEntry, FormulaKit, DetailLevel } from './types'
import { WheelSet, buildWheelSet } from './wheels/wheelSet'
import * as THREE from 'three'

const EXHAUST_Y = 0.458

type ChassisBucketName =
  | 'paint'
  | 'paintSecondary'
  | 'accent'
  | 'carbon'
  | 'carbonMatte'
  | 'cockpitTrim'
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
  const cacheKey = `car/chassis/${kit.id}/${detail}`
  const bake = () => {
    const D = bodySpec(DETAIL[detail], kit)
    const buckets = new Map<ChassisBucketName, THREE.BufferGeometry[]>()
    const add = (mat: ChassisBucketName, geo: THREE.BufferGeometry): void => {
      if (!buckets.has(mat)) buckets.set(mat, [])
      buckets.get(mat)!.push(geo)
    }

    add('paint', buildNose(D))
    if (!D.low) add('paint', buildNoseChamfer(D))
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
    const rw = buildRearWing(D, kit.rearWing)
    add('carbon', rw.gloss)
    add('carbonMatte', rw.matte)
    const mirrors = buildMirrors(D)
    add('paint', mirrors.shells)
    add('carbon', mirrors.supports)

    add('carbonMatte', buildFloor(D))
    if (!D.low) {
      add('carbonMatte', buildUnderbodyCloseout(D))
      add('carbonMatte', buildDiffuser(D))
    }
    add('carbonMatte', buildRearEnd(D))
    if (!D.low) {
      add('carbonMatte', buildFloorFences(D))
      add('carbonMatte', buildBargeboards(D))
    }
    const halo = buildHalo(D)
    add('paint', halo.paint)
    add('cockpitTrim', halo.trim)
    if (!D.low) {
      const susp = buildSuspensionFairings(D)
      add('carbonMatte', susp.carbon)
      add('darkMetal', susp.metal)
    }
    for (const side of [-1, 1]) {
      add('carbonMatte', buildSidepodInlet(side, D))
    }
    const scoop = buildScoop(kit, D.ring)
    add('paint', scoop.shell)
    add('carbonMatte', scoop.trim)
    if (cockpit.fittings) {
      const fittings = cockpit.fittings
      add('carbonMatte', fittings.panels)
      add('darkMetal', fittings.metal)
      add('accent', fittings.caps)
      add('cockpitTrim', fittings.trim)
    }
    if (D.extras) {
      add('carbonMatte', buildLouvres(D))
      add('carbonMatte', buildShutlines(D))
    }

    add('cockpitTrim', cockpit.trim)
    add('carbonMatte', cockpit.carbon)
    if (!D.low) add('glass', buildMirrorGlass())

    // Keep the three rain lights in one draw call. At distance each
    // array becomes a solid lens so individual LEDs don't shimmer.
    function rainLight(
      x: number,
      y: number,
      z: number,
      cols: number,
      rows: number,
    ) {
      const pitch = 0.022
      const w = cols * pitch
      const h = rows * pitch
      const bezel = new THREE.BoxGeometry(w + 0.012, h + 0.012, 0.03)
      add('darkMetal', bezel.translate(x, y, z - 0.015))
      if (!D.extras) {
        add(
          'rainLight',
          new THREE.PlaneGeometry(w, h).translate(x, y, z + 0.002),
        )
        return
      }
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const led = new THREE.CircleGeometry(0.0095, 8)
          add(
            'rainLight',
            led.translate(
              x + (i + 0.5) * pitch - w / 2,
              y + (j + 0.5) * pitch - h / 2,
              z + 0.002,
            ),
          )
        }
      }
    }
    rainLight(0, 0.306, 2.505, 5, 6)
    for (const side of [-1, 1])
      rainLight(side * RW_HALF_SPAN, 0.72, 2.575, 1, 10)

    function tailpipe(
      x: number,
      y: number,
      z: number,
      radius: number,
      length: number,
      segments: number,
    ) {
      const pipe = new THREE.CylinderGeometry(
        radius,
        radius * 1.1,
        length,
        segments,
        1,
        true,
      )
      add('exhaust', pipe.rotateX(Math.PI / 2).translate(x, y, z - length / 2))
      // Stop before the painted engine cover. Distant cars only need a
      // dark face at the opening.
      const depth = D.extras ? radius * 0.9 : 0
      const bore = D.extras ? radius * 0.9 : radius
      const back = new THREE.CircleGeometry(bore, segments)
      add('cockpitTrim', back.translate(x, y, z - depth))
      if (!D.extras) return

      const lip = new THREE.RingGeometry(
        bore,
        radius,
        segments,
        1,
        -Math.PI / 2,
      )
      add('exhaust', lip.translate(x, y, z))
      // Reverse the winding to face the inside of the pipe.
      const liner = new THREE.CylinderGeometry(
        bore,
        bore,
        depth,
        segments,
        1,
        true,
        0,
        -2 * Math.PI,
      )
      liner.computeVertexNormals()
      add(
        'darkMetal',
        liner.rotateX(Math.PI / 2).translate(x, y, z - depth / 2),
      )
    }
    tailpipe(0, EXHAUST_Y, 2.5, 0.052, 0.2, D.extras ? 24 : 8)
    for (const side of [-1, 1]) {
      tailpipe(side * 0.086, 0.47, 2.45, 0.022, 0.155, D.extras ? 12 : 8)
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
    const mesh = new THREE.Mesh(geometry, materials[name])
    mesh.castShadow = mesh.receiveShadow =
      name !== 'glass' && name !== 'rainLight'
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
  deferDriver?: boolean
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
  private driverInstance?: ReturnType<typeof createDriver>

  // A race LOD normally never needs its own driver. Keep explicit access available.
  get driver() {
    if (!this.driverInstance) {
      this.driverInstance = createDriver(this.entry, 'low')
      this.driverInstance.root.visible = false
      this.near.add(this.driverInstance.root)
    }
    return this.driverInstance
  }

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

    if (!opts.deferDriver) {
      const driverDetail = this.detail === 'high' ? 'medium' : 'low'
      const controlsDetail =
        this.detail === 'high' && !opts.distant ? 'high' : driverDetail
      this.driverInstance = createDriver(entry, driverDetail, controlsDetail)
      this.group.add(this.driverInstance.root)
    }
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
        deferDriver: true,
      })
      this.far.group.name = 'lowCar'
      this.far.group.visible = false
      this.group.add(this.near, this.far.group)
    }

    this.anchors = {
      cockpitEye: new THREE.Vector3(0, 0.685, -0.245),
      chaseTarget: new THREE.Vector3(0, 0.58, 0.2),
      nose: new THREE.Vector3(0, 0.22, -2.95),
      tail: new THREE.Vector3(0, 0.45, 2.45),
      exhaust: new THREE.Vector3(0, EXHAUST_Y, 2.52),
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
    this.driverInstance?.steer(input)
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
    this.driverInstance?.dispose()
  }
}

export function createCarModel(
  entry: CarEntry,
  opts: CarModelOptions,
): CarModel {
  return new CarModel(entry, opts)
}
