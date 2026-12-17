import { Group } from 'three'
import { FISH, SPECIES, type Species } from './species'

// Keep the actor and its effects in place while swapping the visible species.
export function swimmer(initial?: Species) {
  const root = new Group()
  type Fish = ReturnType<typeof FISH.tetra.create>
  const cache = new Map<Species, Fish>()
  let active: Fish
  let heading = 1
  function change(kind: Species) {
    let model = cache.get(kind)
    if (!model) {
      model = FISH[kind].create({ origin: 'native' })
      model.root.rotation.y = Math.PI / 2
      model.motion.strokeRate = SPECIES[kind].speed
      cache.set(kind, model)
    }
    if (active === model) return
    active?.root.removeFromParent()
    active = model
    active.face(heading)
    root.add(model.root)
  }
  if (initial) change(initial)
  return {
    root,
    change,
    face(direction: number) {
      heading = direction
      active.face(direction)
    },
    animate(time: number, intro: boolean, dt: number, dx = 0, dy = 0) {
      if (Math.abs(dx) > 0.002) heading = Math.sign(dx)
      active.animations.swim.time = time - dt
      active.motion.intro = intro
      active.motion.dx = dx
      active.motion.dy = dy
      active.update?.(dt)
    },
  }
}
