import { createBodySplashesMaterial } from 'tinker-share/shaders/weather/bodySplashes.tsl'
import * as THREE from 'three'
import { makeRng } from 'tinker-share/lib/textures/noise'

const STRIKES = 280
const PARTICLES = 5

// Cast in chassis space once per car so the first exposed surface catches rain.
function contacts(car: THREE.Group) {
  const rng = makeRng(21983)
  const panels: THREE.Mesh[] = []
  car.traverse((node) => {
    if (
      node instanceof THREE.Mesh &&
      /^body:(paint|paintSecondary|carbon|carbonMatte|cockpitTrim)$/.test(
        node.name,
      )
    ) {
      panels.push(new THREE.Mesh(node.geometry, node.material))
    }
  })
  const ray = new THREE.Raycaster()
  ray.ray.direction.set(0, -1, 0)
  const sites: number[] = []
  for (let i = 0; i < STRIKES; i++) {
    const side = i % 2 ? 1 : -1
    ray.ray.origin.set(side * (0.29 + 0.34 * rng()), 1.3, -0.52 - 0.55 * rng())
    const hit = ray.intersectObjects(panels, false)[0]
    if (!hit || hit.point.y < 0.3 || hit.point.y > 0.75) continue
    for (let j = 0; j < PARTICLES; j++) sites.push(...hit.point.toArray())
  }
  return new THREE.Float32BufferAttribute(sites, 3)
}

export class BodySplashes {
  private readonly geometry: THREE.InstancedBufferGeometry
  private readonly material: THREE.Material
  private readonly points: THREE.Mesh
  private readonly uniforms = {
    time: { value: 0 },
    speed: { value: 0 },
    height: { value: 720 },
  }

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1)
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setIndex(quad.index)
    geometry.setAttribute('position', quad.attributes.position)
    geometry.setAttribute('uv', quad.attributes.uv)
    quad.dispose()
    this.geometry = geometry
    this.material = createBodySplashesMaterial(this.uniforms, PARTICLES)
    this.points = new THREE.Mesh(geometry, this.material)
  }

  update(car: THREE.Group, time: number, speed: number, height: number) {
    if (this.points.parent !== car) {
      this.geometry.dispose()
      const sites = contacts(car)
      this.geometry.setAttribute(
        'aOrigin',
        new THREE.InstancedBufferAttribute(sites.array, 3),
      )
      this.geometry.instanceCount = sites.count
      this.points.frustumCulled = false
      this.points.renderOrder = 29
      car.add(this.points)
    }
    this.uniforms.time.value = time
    this.uniforms.speed.value = speed
    this.uniforms.height.value = height
  }

  dispose() {
    this.points.removeFromParent()
    this.geometry.dispose()
    this.material.dispose()
  }
}
