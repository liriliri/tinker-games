/** The opponent field: roster, models, contact resolution and presentation for every car on the grid. */

import * as THREE from 'three'
import { clamp } from 'tinker-share/lib/math'
import type {
  CarModel,
  DetailLevel,
} from 'tinker-share/models/vehicles/formula1'
import { withLivery, type GridEntry } from './teams'
import { Vehicle } from './vehicle'
import type { VehicleGroundProbe } from './vehicle/types'
import { wrapDelta } from '../rules'

import {
  HULL,
  circleHit,
  type BarrierContacts,
} from 'tinker-share/scenes/track/world/contact'
import {
  racingLineFor,
  speedProfileFor,
  type AICircuit,
  type RacingLine,
  type SpeedProfile,
} from './racingLine'
import { AIDriver } from './aiDriver'

export interface OpponentCar {
  entry: GridEntry
  vehicle: Vehicle
  model: CarModel
  previousPosition: THREE.Vector3
  previousRotation: THREE.Quaternion
  previousWheelSpin: number[]
  previousYaw: number
  previousSpeed: number
  ai: AIDriver | null
  index: number
  distance: number
  lastS: number
}

interface OpponentFieldOptions {
  barriers?: BarrierContacts
  groundProbe?: VehicleGroundProbe
  circuit: AICircuit
  scene: THREE.Object3D
  entries: GridEntry[]
  playerIndex?: number
  playerLivery?: number
  detail?: DetailLevel
}

export class OpponentField {
  private readonly barriers?: BarrierContacts
  private readonly contacts = new Set<Vehicle>()
  playerImpactSpeed = 0
  circuit: AICircuit
  scene: THREE.Object3D
  cars: OpponentCar[]
  playerIndex: number
  detail: DetailLevel
  line: RacingLine
  profile: SpeedProfile

  constructor({
    circuit,
    scene,
    entries,
    playerIndex = 0,
    playerLivery = 0,
    detail = 'medium',
    barriers,
    groundProbe,
  }: OpponentFieldOptions) {
    this.circuit = circuit
    this.barriers = barriers
    this.scene = scene
    this.cars = []
    this.playerIndex = playerIndex
    this.detail = detail

    const probe = new Vehicle({ circuit })
    this.line = racingLineFor(circuit)
    this.profile = speedProfileFor(circuit, probe, { line: this.line })

    entries.forEach((entry, i) => {
      const vehicle = new Vehicle({
        circuit,
        groundProbe,
        player: i === playerIndex,
      })
      const slot = circuit.gridSlot(i)
      vehicle.reset({ s: slot.s, lateral: slot.lateral })

      const model = this.createModel(entry, i, playerLivery)
      scene.add(model.group)

      const ai = this.createAi(vehicle, entry, i, entries.length)
      this.cars.push({
        entry,
        vehicle,
        model,
        previousPosition: vehicle.position.clone(),
        previousRotation: vehicle.quaternion.clone(),
        previousWheelSpin: vehicle.wheelSpin.slice(),
        previousYaw: vehicle.yaw,
        previousSpeed: vehicle.speed,
        ai,
        index: i,
        distance: 0,
        lastS: vehicle.trackS,
      })
    })
    this.activeCars.push(...this.cars)
  }

  createModel(entry: GridEntry, index: number, livery = 0): CarModel {
    const isPlayer = index === this.playerIndex
    const paint = isPlayer ? withLivery(entry, livery) : entry
    const model = entry.team.model.createCar(
      paint,
      isPlayer ? 'high' : this.detail,
      entry.seat,
      !isPlayer,
      { highResolutionLivery: isPlayer },
    )
    if (isPlayer) {
      model.wheels?.setTyreSegments(72)
      for (const tyre of model.wheels?.tyreMaterials ?? []) {
        tyre.normalScale.multiplyScalar(1.12)
        tyre.sheenColor.setHex(0x24262a)
      }

      // Keep the livery's painted finish while broadening its sharpest glints.
      const { paint: body, paintSecondary: trim } = model.materials
      body.clearcoat = 0.88
      body.clearcoatNormalScale.multiplyScalar(0.72)
      body.specularIntensity = 0.88
      trim.clearcoat = 0.82
      trim.clearcoatRoughness = 0.085
    }
    return model
  }

  createAi(
    vehicle: Vehicle,
    entry: GridEntry,
    index: number,
    fieldSize: number,
  ): AIDriver | null {
    if (index === this.playerIndex) return null
    return new AIDriver({
      vehicle,
      circuit: this.circuit,
      profile: this.profile,
      line: this.line,
      seed: entry.index,
      name: entry.driver.code,
      gridIndex: index,
      driverRank: entry.index,
      fieldSize,
    })
  }

  readonly activeCars: OpponentCar[] = []
  setActive(indices: number[]) {
    this.activeCars.length = 0
    for (const index of indices) this.activeCars.push(this.cars[index])
    for (const car of this.cars)
      car.model.group.visible = this.activeCars.includes(car)
  }

  get player(): OpponentCar {
    return this.cars[this.playerIndex]
  }

  setPlayerAutopilot(enabled: boolean): void {
    const c = this.cars[this.playerIndex]
    if (!c) return
    if (enabled && !c.ai) {
      c.ai = new AIDriver({
        vehicle: c.vehicle,
        circuit: this.circuit,
        profile: this.profile,
        line: this.line,
        seed: c.entry.index,
        name: c.entry.driver.code,
        gridIndex: this.playerIndex,
        driverRank: c.entry.index,
        fieldSize: this.cars.length,
      })
    } else if (!enabled && c.ai) {
      c.ai = null
    }
  }

  update(dt: number): void {
    const cars = this.activeCars

    for (let i = 0; i < cars.length; i++) {
      const c = cars[i]
      const ai = c.ai
      if (ai) {
        ai.distance = c.distance
        ai.stalledTime =
          ai.launched && c.vehicle.speed < 1 ? ai.stalledTime + dt : 0
        if (ai.stalledTime > 3 && this._recoverStalled(ai)) {
          c.previousPosition.copy(c.vehicle.position)
          c.previousYaw = c.vehicle.yaw
        }
        ai.update(dt, cars)
      }
      c.vehicle.step(dt)
    }

    this.contacts.clear()
    this.playerImpactSpeed = 0
    this._resolveBarriers()
    this._separate()
    this._resolveBarriers()
    for (const car of this.contacts) car.syncContact()
    this._trackProgress()
  }

  // A spun car can pin an entire queue against the barrier. Rejoin at the same
  // lap distance only when there is a clear lane and no fast approach.
  private _recoverStalled(ai: AIDriver): boolean {
    const v = ai.vehicle
    const edge = this.circuit.halfWidth - 1.5
    const side = Math.sign(v.trackLateral) || 1
    const length = this.circuit.length
    for (const lateral of [
      side * edge,
      side * edge * 0.5,
      0,
      -side * edge * 0.5,
      -side * edge,
    ]) {
      const clear = this.activeCars.every((car) => {
        const other = car.vehicle
        if (other === v) return true
        const ds = wrapDelta(v.trackS, other.trackS, length)
        if (ds > 11 || ds < -10 - other.speed * 1.5) return true
        return Math.abs(other.trackLateral - lateral) > 4.5
      })
      if (!clear) continue
      v.reset({ s: v.trackS, lateral, preserveHeat: true })
      ai.lateralBias = lateral
      ai.mode = 'race'
      ai.launched = false
      ai.launchTimer = ai.stalledTime = ai.tactical = 0
      ai.attackTimer = ai.defendTimer = ai._steer = ai._brake = ai._throttle = 0
      return true
    }
    return false
  }

  _trackProgress(): void {
    const L = this.circuit.length
    for (const c of this.activeCars) {
      const s = c.vehicle.trackS
      const ds = wrapDelta(c.lastS, s, L)
      c.distance += ds
      c.lastS = s
    }
  }

  // --- contact ---
  private _resolveBarriers(): void {
    if (!this.barriers) return
    for (const car of this.activeCars) {
      const { x, z } = car.previousPosition
      const speed = this.barriers.resolve(car.vehicle, x, z, car.previousYaw)
      if (speed === null) continue
      this.contacts.add(car.vehicle)
      if (car.index === this.playerIndex)
        this.playerImpactSpeed = Math.max(this.playerImpactSpeed, speed)
    }
  }

  _separate(): void {
    const cars = this.activeCars
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i]
      const A = a.vehicle
      const ca = Math.cos(A.yaw)
      const sa = Math.sin(A.yaw)
      for (let j = i + 1; j < cars.length; j++) {
        const b = cars[j]
        const B = b.vehicle
        if (Math.abs(B.position.y - A.position.y) > 2) continue
        const dx = B.position.x - A.position.x
        const dz = B.position.z - A.position.z
        const px = b.previousPosition.x - a.previousPosition.x
        const pz = b.previousPosition.z - a.previousPosition.z
        if (
          Math.min(dx, px) > 7 ||
          Math.max(dx, px) < -7 ||
          Math.min(dz, pz) > 7 ||
          Math.max(dz, pz) < -7
        )
          continue
        const cb = Math.cos(B.yaw)
        const sb = Math.sin(B.yaw)

        let contact: ReturnType<typeof circleHit>
        let armA = 0
        let armB = 0
        for (const hm of HULL) {
          for (const hk of HULL) {
            const ox = sb * hk.z - sa * hm.z
            const oz = cb * hk.z - ca * hm.z
            const hit = circleHit(
              px + ox,
              pz + oz,
              dx + ox,
              dz + oz,
              hm.r + hk.r,
              ca,
              -sa,
            )
            if (
              !hit ||
              (contact &&
                (hit.time > contact.time ||
                  (hit.time === contact.time && hit.depth <= contact.depth)))
            )
              continue
            contact = hit
            armA = hm.z
            armB = hk.z
          }
        }
        if (!contact) continue

        const { nx, nz, depth } = contact
        const push = (depth + 0.01) * 0.5
        A.displace(-nx * push, -nz * push)
        B.displace(nx * push, nz * push)
        this.contacts.add(A)
        this.contacts.add(B)

        const avx = -sa * A.u + ca * A.v
        const avz = -ca * A.u - sa * A.v
        const bvx = -sb * B.u + cb * B.v
        const bvz = -cb * B.u - sb * B.v
        const vn = (bvx - avx) * nx + (bvz - avz) * nz
        if (vn >= 0) continue
        if (a.index === this.playerIndex || b.index === this.playerIndex)
          this.playerImpactSpeed = Math.max(this.playerImpactSpeed, -vn)
        const impulse = -1.08 * vn * 0.5
        const drag = clamp(0.1 + -vn * 0.015, 0.1, 0.45)
        A.u += (sa * nx + ca * nz) * impulse
        A.v -= (ca * nx - sa * nz) * impulse
        B.u -= (sb * nx + cb * nz) * impulse
        B.v += (cb * nx - sb * nz) * impulse
        A.u *= 1 - drag
        A.v *= 1 - drag
        B.u *= 1 - drag
        B.v *= 1 - drag
        A.yawRate = clamp(
          A.yawRate - armA * impulse * (nx * ca - nz * sa) * 0.06,
          -2.2,
          2.2,
        )
        B.yawRate = clamp(
          B.yawRate + armB * impulse * (nx * cb - nz * sb) * 0.06,
          -2.2,
          2.2,
        )
      }
    }
  }

  // --- presentation ---
  savePoses(): void {
    for (const c of this.activeCars) {
      c.previousPosition.copy(c.vehicle.position)
      c.previousRotation.copy(c.vehicle.quaternion)
      for (let i = 0; i < 4; i++)
        c.previousWheelSpin[i] = c.vehicle.wheelSpin[i]
      c.previousYaw = c.vehicle.yaw
      c.previousSpeed = c.vehicle.speed
    }
  }

  syncModels(alpha = 1): void {
    this.syncModelTransforms(alpha)
    this.syncModelParts(alpha)
  }

  private poseBlend(c: OpponentCar, alpha: number): number {
    // Never interpolate across a teleport or a grid reset.
    return alpha < 1 &&
      c.previousPosition.distanceToSquared(c.vehicle.position) < 16
      ? alpha
      : 1
  }

  syncModelTransforms(alpha = 1): void {
    for (const c of this.activeCars) {
      const v = c.vehicle
      const m = c.model
      const blend = this.poseBlend(c, alpha)
      m.group.position.lerpVectors(c.previousPosition, v.position, blend)
      m.group.quaternion.slerpQuaternions(
        c.previousRotation,
        v.quaternion,
        blend,
      )
    }
  }

  syncModelParts(alpha = 1): void {
    const wheelSpin = [0, 0, 0, 0]
    for (const c of this.activeCars) {
      if (!c.model.group.visible) continue
      const v = c.vehicle
      const far = c.model.far
      const m = far?.group.visible ? far : c.model
      const steer = v.steerAngle()
      if (m === far) {
        m.wheels.setSteer(steer)
      } else {
        m.setSteer(steer, v.controls.steer)
        m.driver.setGear(v.gear)
      }
      const blend = this.poseBlend(c, alpha)
      for (let i = 0; i < 4; i++) {
        wheelSpin[i] = THREE.MathUtils.lerp(
          c.previousWheelSpin[i],
          v.wheelSpin[i],
          blend,
        )
      }
      m.setWheelSpin(wheelSpin)
      m.setSuspension(v.suspension)
      m.setDRS(v.drsBlend)
      const heat = clamp(
        (Math.max(
          v.brakeTemp[0],
          v.brakeTemp[1],
          v.brakeTemp[2],
          v.brakeTemp[3],
        ) -
          430) /
          600,
        0,
        1,
      )
      m.setBrakeHeat(heat)
    }
  }

  dispose(): void {
    for (const c of this.cars) {
      this.scene.remove(c.model.group)
      c.model.dispose()
    }
  }
}
