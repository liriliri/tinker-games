import * as T from 'three'
import { profiles, type Species } from './profiles'
import { buildFish } from './anatomy'

function rig(kind: Species) {
  const model = buildFish(kind)
  const fins = [
    [model.getObjectByName('port')!, 1],
    [model.getObjectByName('starboard')!, -1],
  ] as const
  for (const [fin] of fins) fin.rotation.order = 'YZX'
  return {
    model,
    spine: model.children.filter(
      (part): part is T.Mesh =>
        part instanceof T.Mesh &&
        (part.name === 'spine' || part.name === 'sail'),
    ),
    tail: model.getObjectByName('tail')!,
    fins,
  }
}

export function buildFishRig(kind: Species) {
  const strokeFin = profiles[kind].stroke
  const body = new T.Group()
  const pivot = new T.Group()
  const active = rig(kind)
  body.add(pivot)
  pivot.add(active.model)
  let heading = 1
  let turn = 0,
    bend = 0
  function face(dir: number) {
    bend = 0
    heading = dir
    turn = dir < 0 ? 1 : 0
    pivot.rotation.y = -Math.PI * turn
  }
  function swim(
    time: number,
    dt: number,
    {
      intro,
      dx,
      dy,
      strokeRate,
    }: { intro: boolean; dx: number; dy: number; strokeRate: number },
  ) {
    if (Math.abs(dx) > 0.002) heading = Math.sign(dx)
    const goal = heading < 0 ? 1 : 0
    turn += T.MathUtils.clamp(goal - turn, -dt / 0.41, dt / 0.41)
    const yaw = T.MathUtils.smoothstep(turn, 0, 1)
    bend = T.MathUtils.damp(bend, Math.sin(Math.PI * turn) * heading, 21, dt)
    const t = time * strokeRate * (intro ? 4.6 : 8)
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
    const sway = 0.087 * Math.sin(t) + 0.235 * bend
    for (const part of spine) part.morphTargetInfluences![0] = sway
    tail.position.z = sway * 0.95
    tail.rotation.y = Math.sin(t - 0.85) * 0.53 + bend * 0.61
    for (const [fin, side] of fins) {
      const stroke = t * 0.77 + side * 0.18
      if (strokeFin) {
        strokeFin(fin, side, stroke, bend)
        continue
      }
      fin.rotation.y =
        side * (0.79 + 0.44 * Math.sin(stroke) + 0.18 * side * bend)
      fin.rotation.z = 0.08 + 0.31 * Math.cos(stroke)
      fin.rotation.x = side * (0.25 + 0.26 * Math.sin(stroke - 0.5))
    }
  }
  return { body, face, swim }
}
