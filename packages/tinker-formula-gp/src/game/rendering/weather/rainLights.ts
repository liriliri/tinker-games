import * as THREE from 'three'
import type { OpponentCar } from '../../car/opponents'
import rainLightsVert from '../shaders/rain/rainLights.vert?raw'
import rainLightsFrag from '../shaders/rain/rainLights.frag?raw'

// The lamp centres follow the three LED arrays on the rear crash structure and wing.
const lamps = [
  new THREE.Vector3(0, 0.306, 2.509),
  new THREE.Vector3(-0.52, 0.72, 2.579),
  new THREE.Vector3(0.52, 0.72, 2.579),
]

export class RainLights {
  private readonly transform = new THREE.Matrix4()
  private readonly params = new THREE.Color()
  private readonly material = new THREE.ShaderMaterial({
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    vertexShader: rainLightsVert,
    fragmentShader: rainLightsFrag,
  })
  readonly mesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.ShaderMaterial>

  constructor(readonly capacity: number) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(),
      this.material,
      capacity * lamps.length,
    )
    this.mesh.setColorAt(0, this.params)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 28
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  }

  update(cars: readonly OpponentCar[]) {
    let index = 0
    for (const { model, vehicle } of cars) {
      if (!model.group.visible || !model.materials.rainLight.visible) continue
      model.group.updateWorldMatrix(true, false)
      for (const lamp of lamps) {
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
    this.material.dispose()
  }
}
