import * as THREE from 'three'
import {
  DEFAULT_PEDESTRIAN_BRIDGE_SPAN,
  MAX_PEDESTRIAN_BRIDGE_SPAN,
  pedestrianBridge,
  pedestrianBridgeFooting,
} from 'tinker-share/models/environments/trackside/pedestrianBridge'
import { UP } from '../../circuit/layout'
import type { Environment } from '../environment'
import { Foundations, surveyPlot } from './foundations'
import { pitDepth, pitLayout } from './pitlane'

export function buildPedestrianCrossing(env: Environment): THREE.Group {
  const group = new THREE.Group()
  group.name = 'PedestrianCrossing'
  const c = env.circuit
  const rng = env.rngFor('pedestrian-crossing')
  const pit = pitLayout(c)
  const afterPit = pit.start + pit.length + pit.taper
  const candidates = [
    ...Array.from({ length: 10 }, (_, i) =>
      c.wrapS(afterPit + 28 + i * 22 + rng() * 16),
    ),
    ...Array.from({ length: 56 }, (_, i) => ((i + rng()) / 56) * c.length),
  ]
  const basis = new THREE.Matrix4()
  const rotation = new THREE.Quaternion()
  const direction = new THREE.Vector3()
  const ground = { height: 0, grass: 0, gravel: 0 }
  const targetCount = Math.max(1, Math.min(4, Math.floor(c.length / 1300)))
  const minSpacing = Math.max(550, c.length / (targetCount + 1.2))
  const foundations = new Foundations()

  for (const s of candidates) {
    if (env.pedestrianBridgeS.length >= targetCount) break
    if (Math.min(s, c.length - s) < 95 || pitDepth(c, s) > -pit.taper - 15)
      continue
    if (
      env.pedestrianBridgeS.some((otherS) => {
        const d = c.wrapS(s - otherS)
        return Math.min(d, c.length - d) < minSpacing
      })
    )
      continue
    const sample = c.sampleAt(s)
    if (Math.abs(sample.curvature) > 0.004) continue
    // Keep the stair exits beyond the service road beside the outer barrier.
    let halfSpan = DEFAULT_PEDESTRIAN_BRIDGE_SPAN / 2
    let roadTop = sample.position.y
    for (const offset of [-9, 0, 3]) {
      const section = c.sampleAt(s + offset)
      const index = c.sampleIndex(section.s)
      halfSpan = Math.max(
        halfSpan,
        env._outerBarrierWidth(index, -1) + 9,
        env._outerBarrierWidth(index, 1) + 9,
      )
      for (const lateral of [-section.width, 0, section.width]) {
        env.sampleDrivingGround(section.s, lateral, ground)
        roadTop = Math.max(roadTop, ground.height)
      }
    }
    const span = Math.ceil(halfSpan * 2)
    if (span > MAX_PEDESTRIAN_BRIDGE_SPAN) continue

    const origin = sample.position.clone()
    basis.makeBasis(sample.right, UP, direction.crossVectors(sample.right, UP))
    rotation.setFromRotationMatrix(basis)
    const pads = [-1, 1].map((side) => pedestrianBridgeFooting(span, side))
    const [left, right] = pads.map((pad) =>
      surveyPlot(env, origin, rotation, pad, 1, 1.05),
    )
    if (!left || !right) continue
    origin.y = Math.max(left.top, right.top, roadTop + 0.04)
    if (origin.y - Math.min(left.surface, right.surface) > 1.3) continue

    const footing = [left.top, right.top].map(
      (height) => Math.ceil((height - origin.y) * 20) / 20,
    ) as [number, number]
    const bridge = pedestrianBridge.create({
      span,
      detail: env.detail,
      footing,
    }).root
    bridge.name = 'PedestrianBridge'
    bridge.position.copy(origin)
    bridge.quaternion.copy(rotation)
    const bottoms = [left.bottom, right.bottom]
    pads.forEach(({ width, depth, x, z }, i) => {
      const platform = origin.clone()
      platform.y += footing[i]
      foundations.add(platform, rotation, pads[i], bottoms[i])
      // Reserve both stair approaches without blocking the driveable span.
      const center = new THREE.Vector3(x, 0, z)
        .applyQuaternion(rotation)
        .add(origin)
      const bounds = new THREE.Box3().setFromCenterAndSize(
        new THREE.Vector3(),
        new THREE.Vector3(width + 4, 1, depth + 4),
      )
      bounds.applyMatrix4(basis).translate(center)
      env.accessBounds.push(bounds)
    })
    env.pedestrianBridgeS.push(s)
    group.add(bridge)
  }
  foundations.attach(group)
  return group
}
