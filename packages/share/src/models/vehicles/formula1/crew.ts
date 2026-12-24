import { Group, type Object3D } from 'three'
import { createInstance, defineModel } from '../../defineModel'
import models from './models'
import { createRacer } from './share/driver'
import { createSteering } from './share/steering/controller'
import { STEERING_WHEEL_SCALE, steeringAngle } from './share/steering/geometry'
import {
  DEFAULT_DETAIL,
  DETAIL_PARAMETERS,
  type Formula1Options,
} from './share/types'

function preview(
  root: Object3D,
  anchors: Record<string, Object3D>,
  steer: (turn: number) => void,
) {
  return createInstance(root, {
    origin: 'center',
    anchors,
    animation: {
      name: 'steering',
      sample(time) {
        steer(Math.sin(time * 1.25) * 0.7)
      },
    },
    owned: (mesh) => [mesh.material],
  })
}

export const raceDriver = defineModel({
  ...models.raceDriver,
  parameters: DETAIL_PARAMETERS,
  create(options: Formula1Options = {}) {
    const team = options.team ?? {
      id: 'race',
      name: 'Race',
      short: 'RAC',
      style: 'flash',
      primary: '#203050',
      secondary: '#f0f2f7',
      accent: '#ff6725',
      metallic: 0,
      drivers: [],
    }
    const driver = createRacer(
      {
        team,
        driver: options.driver ??
          team.drivers[0] ?? { name: 'Driver', code: 'RAC', number: 27 },
      },
      options.detail ?? DEFAULT_DETAIL,
    )
    const instance = preview(
      driver.root,
      { helmet: driver.helmet, gloves: driver.hands },
      driver.steer,
    )
    return { ...instance, driver }
  },
})
export const steeringWheel = defineModel({
  ...models.steeringWheel,
  parameters: DETAIL_PARAMETERS,
  create(options: Pick<Formula1Options, 'detail'> = {}) {
    const { root: wheel, setGear } = createSteering(
      options.detail ?? DEFAULT_DETAIL,
    )
    wheel.scale.setScalar(STEERING_WHEEL_SCALE)
    const instance = preview(
      new Group().add(wheel),
      { steeringWheel: wheel },
      (turn) => {
        wheel.rotation.z = steeringAngle(turn)
      },
    )
    return { ...instance, setGear }
  },
})
