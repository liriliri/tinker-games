import * as THREE from 'three'
import { makeRng } from 'tinker-share/lib/textures/noise'
import bodySplashesVert from '../shaders/rain/bodySplashes.vert?raw'
import bodySplashesFrag from '../shaders/rain/bodySplashes.frag?raw'

const strikes = 280
const particles = 5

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
  for (let i = 0; i < strikes; i++) {
    const side = i % 2 ? 1 : -1
    ray.ray.origin.set(side * (0.29 + 0.34 * rng()), 1.3, -0.52 - 0.55 * rng())
    const hit = ray.intersectObjects(panels, false)[0]
    if (!hit || hit.point.y < 0.3 || hit.point.y > 0.75) continue
    for (let j = 0; j < particles; j++) sites.push(...hit.point.toArray())
  }
  return new THREE.Float32BufferAttribute(sites, 3)
}

export class BodySplashes {
  private readonly geometry = new THREE.BufferGeometry()
  private readonly material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    defines: {
      PARTICLES: particles,
    },
    uniforms: {
      time: { value: 0 },
      speed: { value: 0 },
      height: { value: 720 },
    },
    vertexShader: bodySplashesVert,
    fragmentShader: bodySplashesFrag,
  })
  private readonly points = new THREE.Points(this.geometry, this.material)

  update(car: THREE.Group, time: number, speed: number, height: number) {
    if (this.points.parent !== car) {
      this.geometry.dispose()
      this.geometry.setAttribute('position', contacts(car))
      this.points.frustumCulled = false
      this.points.renderOrder = 29
      car.add(this.points)
    }
    this.material.uniforms.time.value = time
    this.material.uniforms.speed.value = speed
    this.material.uniforms.height.value = height
  }

  dispose() {
    this.points.removeFromParent()
    this.geometry.dispose()
    this.material.dispose()
  }
}
