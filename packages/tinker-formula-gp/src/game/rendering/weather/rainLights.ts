import { createRainLightsMaterial } from 'tinker-share/shaders/weather/rainLights.tsl'
import * as THREE from 'three'
import type { OpponentCar } from '../../car/opponents'

// The lamp centres follow the three LED arrays on the rear crash structure and wing.
const LAMPS = [
  new THREE.Vector3(0, 0.306, 2.509),
  new THREE.Vector3(-0.52, 0.72, 2.579),
  new THREE.Vector3(0.52, 0.72, 2.579),
]

export class RainLights {
  private readonly transform = new THREE.Matrix4()
  private readonly params = new THREE.Color()
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.Material>

  constructor(readonly capacity: number) {
    this.mesh = new THREE.InstancedMesh<THREE.PlaneGeometry, THREE.Material>(
      new THREE.PlaneGeometry(),
      undefined,
      capacity * LAMPS.length,
    )
    this.mesh.setColorAt(0, this.params)
    this.mesh.count = 0
    this.mesh.material.dispose()
    this.mesh.material = createRainLightsMaterial({
      instanceMatrix: this.mesh.instanceMatrix,
      instanceColor: this.mesh.instanceColor!,
    })
    this.mesh.material.blending = THREE.AdditiveBlending
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 28
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  }

  update(cars: readonly OpponentCar[]) {
    let index = 0
    for (const { model, vehicle } of cars) {
      if (!model.group.visible || !model.materials.rainLight.visible) continue
      model.group.updateWorldMatrix(true, false)
      for (const lamp of LAMPS) {
        this.transform
          .makeTranslation(lamp)
          .premultiply(model.group.matrixWorld)
        this.mesh.setMatrixAt(index, this.transform)
        this.params.setRGB(Math.max(0, vehicle.speed), lamp.x === 0 ? 0 : 1, 0)
        this.mesh.setColorAt(index++, this.params)
      }
    }
    this.mesh.count = index
    this.mesh.instanceMatrix.needsUpdate = true
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
