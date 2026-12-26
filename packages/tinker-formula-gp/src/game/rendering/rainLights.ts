import * as THREE from 'three'
import type { OpponentCar } from '../car/opponents'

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
    vertexShader: /* glsl */ `
      varying vec2 offset;
      varying vec2 travel;
      varying float intensity;
      void main() {
        mat4 car = modelViewMatrix * instanceMatrix;
        vec3 source = car[3].xyz;
        vec3 rear = car[2].xyz;
        float facing = dot(normalize(-source), rear);
        float speed = instanceColor.r;
        float wing = instanceColor.g;
        intensity = smoothstep(0.01, 0.42, facing) * mix(1.0, 0.64, wing);
        // Project a short exposure along the car's wake, including perspective
        // spread in a straight chase shot. Limit it near the camera.
        float lengthM = min(speed * smoothstep(22.0, 65.0, speed) * 0.013, -source.z * 0.28);
        float radius = mix(0.26, 0.21, wing) + max(0.0, -source.z) * 0.002;
        vec3 end = source + rear * lengthM;
        travel = (end.xy * source.z / min(-0.05, end.z) - source.xy) / radius;
        offset = position.xy * (2.0 + abs(travel)) + travel * 0.5;
        source.xy += offset * radius;
        gl_Position = projectionMatrix * vec4(source, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 offset;
      varying vec2 travel;
      varying float intensity;
      void main() {
        float len2 = dot(travel, travel);
        float t = clamp(dot(offset, travel) / max(len2, 0.0001), 0.0, 1.0);
        vec2 delta = offset - t * travel;
        float halo = exp(-5.5 * dot(offset, offset));
        float streak = exp(-29.0 * dot(delta, delta)) * (1.0 - t) * smoothstep(0.0, 0.4, len2);
        float power = (0.85 * halo + 1.1 * streak) * intensity;
        gl_FragColor = vec4(vec3(1.0, 0.012, 0.005) * power, 1.0);
      }
    `,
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
