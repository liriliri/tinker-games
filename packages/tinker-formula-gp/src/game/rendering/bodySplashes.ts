import * as THREE from 'three'
import { makeRng } from 'tinker-share/lib/textures/noise'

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
    uniforms: {
      time: { value: 0 },
      speed: { value: 0 },
      height: { value: 720 },
    },
    vertexShader: /* glsl */ `
      uniform float time, speed, height;
      varying float opacity;
      varying float ring;
      void main() {
        float site = float(gl_VertexID / ${particles});
        int part = gl_VertexID % ${particles};
        float seed = fract(sin(site * 43.71 + 1.0) * 3421.47);
        float period = mix(0.53, 1.7, seed);
        float clock = time + period * fract(site * 0.618);
        float t = mod(clock, period) - 0.045;
        float angle = seed * 6.28 + float(part) * 2.09 + floor(clock / period);
        vec3 p = position;
        float radius = 0.0022;
        ring = 0.0;
        opacity = 0.0;
        if (part == 0 && t < 0.0) {
          p += vec3(0.0, -7.5, speed * 0.48) * t;
          opacity = 0.32 * smoothstep(-0.045, -0.01, t);
        } else if (part == 1 && t >= 0.0 && t < 0.045) {
          float age = t / 0.045;
          radius = 0.003 + 0.007 * age;
          p.y += 0.001;
          ring = 1.0;
          opacity = 0.55 * (1.0 - age);
        } else if (part >= 2 && t >= 0.0 && t < 0.12) {
          float lift = 0.58 + 0.43 * fract(angle * 4.8);
          p.y += t * (lift - 4.905 * t);
          p.xz += t * vec2(0.19 * cos(angle), 0.2 * sin(angle) + speed * t * 0.12);
          opacity = 0.82 * (1.0 - smoothstep(0.034, 0.12, t)) * step(position.y, p.y);
          radius *= 0.82;
        }
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = clamp(radius * height * projectionMatrix[1][1] / max(clip.w, 0.1), 3.5, 21.0);
        gl_Position = opacity > 0.0 ? clip : vec4(2.0, 2.0, 2.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float opacity;
      varying float ring;
      void main() {
        vec2 uv = gl_PointCoord * 2.0 - 1.0;
        uv.y *= 1.0 + ring * 1.7;
        float d = length(uv);
        float alpha = (1.0 - smoothstep(0.38, 1.0, d)) * mix(1.0, smoothstep(0.2, 0.6, d), ring);
        gl_FragColor = vec4(1.25, 1.42, 1.58, alpha * opacity);
      }
    `,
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
