/**
 * The car model: the geometry buckets, the assembly and the public class.
 */

import { assets } from './assets'
import { mergeGeometries } from '../../../../lib/three/geometry'
import {
  buildBargeboards,
  buildDiffuser,
  buildDrsFlap,
  buildFloor,
  buildFloorFences,
  buildFrontWing,
  buildHalo,
  buildRearEnd,
  buildRearWing,
  buildUnderbodyCloseout,
} from './chassisAero'
import {
  buildAirboxInlet,
  buildEngineCover,
  buildHoopInlets,
  buildNose,
  buildNoseChamfer,
  buildPodRampLip,
  buildPodShroud,
  buildSidepod,
  buildSidepodInlet,
  buildTub,
} from './chassisBody'
import {
  buildCockpit,
  buildDriverBody,
  buildHelmetShell,
  buildSteeringWheel,
  buildVisor,
  buildVisorBezel,
} from './chassisCockpit'
import {
  buildLouvres,
  buildMirrorGlass,
  buildMirrors,
  buildShutlines,
  buildSuspensionFairings,
} from './chassisDetails'
import {
  AXLE_FRONT_Z,
  AXLE_REAR_Z,
  DETAIL,
  TRACK_FRONT,
  TRACK_REAR,
  detailOf,
} from './chassisSpec'
import { createHelmetMaterial } from './liveryHelmet'
import { createCarMaterials } from './materialBundle'
import type { CarMaterials } from './materialTypes'
import type { CarEntry, DetailLevel } from './types'
import { WheelSet, buildWheelSet } from './wheelSet'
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

// All static body geometry, merged into one BufferGeometry per material name
// (~11 draw calls per car). Attach per-frame-animated detail as a separate child.
function buildChassisGeometry(detail: string = 'high'): ChassisGeometry {
  const level = DETAIL[detail] ? detail : 'low'
  return assets.geometry(`car/chassis/${level}`, () => {
    const D = detailOf(level)
    const buckets = new Map<ChassisBucketName, THREE.BufferGeometry[]>()
    const add = (mat: ChassisBucketName, geo: THREE.BufferGeometry): void => {
      if (!buckets.has(mat)) buckets.set(mat, [])
      buckets.get(mat)!.push(geo)
    }

    add('paint', buildNose(D))
    add('paint', buildNoseChamfer(D))
    add('paint', buildTub(D))
    add('paint', buildEngineCover(D))
    add('paint', buildSidepod(-1, D))
    add('paint', buildSidepod(1, D))

    // Which bucket a panel lands in is a LOOK decision: `carbon` is a full
    // clearcoat lobe, so a large near-flat sky-facing panel there mirrors the sky.
    add('carbonMatte', buildFrontWing(D))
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
    add('carbonMatte', buildHalo(D))
    const susp = buildSuspensionFairings(D)
    add('carbonMatte', susp.carbon)

    add('darkMetal', susp.metal)
    for (const side of [-1, 1]) {
      add('carbonMatte', buildSidepodInlet(side, D))

      add('carbonMatte', buildPodShroud(side, D))
      add('carbonMatte', buildPodRampLip(side, D))
    }
    add('carbonMatte', buildAirboxInlet(D))
    if (D.extras) {
      add('carbonMatte', buildHoopInlets(D))
      add('carbonMatte', buildLouvres())
      add('carbonMatte', buildShutlines(D))
    }

    const cockpit = buildCockpit(D)
    add('cockpitTrim', cockpit.trim)
    add('carbonMatte', cockpit.carbon) // the coaming rim is exposed carbon
    const driver = buildDriverBody(D)
    add('cockpitTrim', driver.trim)

    if (driver.suit) add('paintSecondary', driver.suit)
    // `helmet` is not part of the materials.ts bundle: CarModel attaches a
    // per-driver material under that key, so the geometry stays shared.
    add('helmet', buildHelmetShell(D))
    const wheel = buildSteeringWheel(D)
    add('cockpitTrim', wheel.trim)
    add('darkMetal', wheel.metal)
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
  detail?: string
}

export class CarModel {
  entry: CarEntry
  detail: DetailLevel
  group: THREE.Group
  materials: CarMaterials
  bodyMeshes: THREE.Mesh[]
  drsPivot: THREE.Group
  drsClosedAngle: number
  drsOpenAngle: number
  drsOpen: number = 0
  wheels: WheelSet
  anchors: CarAnchors

  constructor(entry: CarEntry, opts: CarModelOptions = {}) {
    this.entry = entry
    this.detail =
      opts.detail !== undefined && DETAIL[opts.detail] !== undefined
        ? (opts.detail as DetailLevel)
        : 'low'
    this.group = new THREE.Group()
    this.group.name = `Car:${entry.team.id}:${entry.driver.code}`

    const liveryTex = opts.liveryTexture ?? null
    this.materials = createCarMaterials(entry.team, liveryTex)
    // Helmets are per DRIVER, not per team, so the bundle cannot bake one.
    this.materials.helmet = createHelmetMaterial(entry.team, entry.driver)

    const { buckets, drsFlap } = buildChassisGeometry(this.detail)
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

    // Per-car decals that cannot live in the shared merged buckets.
    if (this.materials.decorate) this.group.add(this.materials.decorate(entry))

    // DRS flap on its own pivot. Closed = trailing edge up (an inverted wing);
    // open = the flap rotates down to near-horizontal and the slot stalls.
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
      detail: opts.detail ?? 'high',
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

  setSteer(rad: number): void {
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
  }
}

export function createCarModel(
  entry: CarEntry,
  opts: CarModelOptions = {},
): CarModel {
  return new CarModel(entry, opts)
}
