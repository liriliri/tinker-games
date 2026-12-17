import { cornea } from './eyes'
import * as T from 'three'
import type { Species } from './profiles'
import { buildFish } from './anatomy'

export type { Species } from './profiles'

function rig(kind: Species) {
  const model = buildFish(kind)
  const lensMaterial = cornea(kind)
  model.traverse((part) => {
    if (part instanceof T.Mesh && part.name === 'cornea')
      part.material = lensMaterial
  })
  const fins = [
    [model.getObjectByName('port')!, 1],
    [model.getObjectByName('starboard')!, -1],
  ] as const
  for (const [fin] of fins) fin.rotation.order = 'YZX'
  return {
    gaze: lensMaterial.userData.gaze as T.Vector2,
    model,
    eyes: [
      model.getObjectByName('leftEye')!,
      model.getObjectByName('rightEye')!,
    ],
    spine: model.getObjectByName('spine') as T.Mesh,
    tail: model.getObjectByName('tail')!,
    fins,
  }
}

export function fish(
  species?: Record<Species, { speed: number }>,
  initial?: Species,
) {
  const body = new T.Group()
  const pivot = new T.Group()
  body.add(pivot)
  const cache = new Map<Species, ReturnType<typeof rig>>()
  let active: ReturnType<typeof rig>
  let speed = 1
  let heading = 1
  let turn = 0,
    bend = 0
  function change(kind: Species) {
    if (!cache.has(kind)) cache.set(kind, rig(kind))
    active = cache.get(kind)!
    pivot.clear()
    pivot.add(active.model)
    speed = species?.[kind].speed ?? 1
  }
  function face(dir: number) {
    bend = 0
    heading = dir
    turn = dir < 0 ? 1 : 0
    pivot.rotation.y = -Math.PI * turn
  }
  if (initial) change(initial)
  function swim(time: number, intro = false, dt = 0, dx = 0, dy = 0) {
    if (Math.abs(dx) > 0.002) heading = Math.sign(dx)
    const goal = heading < 0 ? 1 : 0
    turn += T.MathUtils.clamp(goal - turn, -dt / 0.41, dt / 0.41)
    const yaw = T.MathUtils.smoothstep(turn, 0, 1)
    bend = T.MathUtils.damp(bend, Math.sin(Math.PI * turn) * heading, 21, dt)
    const t = time * speed * (intro ? 4.6 : 8)
    const { spine, tail, fins, model } = active
    // Yaw through the camera-facing pose. Pitch stays local to the fish at both headings.
    pivot.rotation.y = intro
      ? -0.38 - 1.19 * Math.pow(0.5 - 0.5 * Math.cos(time * 0.94), 3)
      : -Math.PI * yaw
    model.rotation.z = T.MathUtils.damp(
      model.rotation.z,
      dy * 0.062 + 0.032 * Math.sin(t * 0.5),
      10,
      dt,
    )
    model.rotation.x = 0.045 * Math.sin(t * 0.46) + bend * 0.2
    const blink = Math.max(0, 1 - Math.abs((time % 4.8) - 3.6) / 0.13)
    for (const eye of active.eyes) {
      eye.scale.y = eye.scale.x * (1 - 0.88 * blink * blink)
    }
    const { gaze } = active
    const sideView = Math.abs(Math.cos(pivot.rotation.y))
    const targetX =
      0.37 - 0.205 * sideView + (intro ? 0.055 * Math.sin(time * 1.8) : 0)
    const targetY = intro ? 0.068 * Math.sin(time * 2.4) : dy * 0.019
    gaze.x = T.MathUtils.damp(gaze.x, targetX, 14, dt)
    gaze.y = T.MathUtils.damp(gaze.y, targetY, 14, dt)
    const sway = 0.087 * Math.sin(t) + 0.235 * bend
    spine.morphTargetInfluences![0] = sway
    tail.position.z = sway * 0.95
    tail.rotation.y = Math.sin(t - 0.85) * 0.53 + bend * 0.61
    for (const [fin, side] of fins) {
      const stroke = t * 0.77 + side * 0.18
      fin.rotation.y =
        side * (0.79 + 0.44 * Math.sin(stroke) + 0.18 * side * bend)
      fin.rotation.z = 0.08 + 0.31 * Math.cos(stroke)
      fin.rotation.x = side * (0.25 + 0.26 * Math.sin(stroke - 0.5))
    }
  }
  return { body, change, face, swim }
}
