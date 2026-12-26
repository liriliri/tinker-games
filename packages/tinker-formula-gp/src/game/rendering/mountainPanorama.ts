import * as THREE from 'three'
import type { Sky } from 'tinker-share/shaders/environment/atmosphericSky'
import { mountainRing } from 'tinker-share/shaders/environment/mountainRing'
import type { WeatherId } from './weather'

const PANO_WIDTH = 8192
const PANO_HEIGHT = 512
const MIN_Y = -0.02
const MAX_Y = 0.11
const DEFAULT_ELEVATION_SCALE = 0.24

const HAZE_BY_WEATHER: Record<WeatherId, number> = {
  clear: 0.42,
  overcast: 0.92,
  rain: 1.85,
}

const OVERCAST_BY_WEATHER: Record<WeatherId, number> = {
  clear: 0.0,
  overcast: 0.52,
  rain: 0.96,
}

/**
 * Bakes the raymarched IQ-style 3D `mountainRing` shader once on load /
 * weather change into a 360° horizon panorama band, then draws it over the
 * sky dome with a single texture lookup per pixel.
 */
export class MountainPanorama {
  readonly mesh: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>
  private readonly target: THREE.WebGLRenderTarget
  private readonly bakeScene = new THREE.Scene()
  private readonly bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly bakeMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  private readonly uniforms = {
    uSunDir: { value: new THREE.Vector3(0.55, 0.36, -0.75).normalize() },
    uHorizonColor: { value: new THREE.Color(0.6, 0.71, 0.84) },
    uHazeAmount: { value: 0.72 },
    uOvercast: { value: 0.0 },
    uSeed: { value: 7.0 },
    uElevationScale: { value: DEFAULT_ELEVATION_SCALE },
    uLinearOutput: { value: 1.0 },
  }

  constructor(private readonly sky: Sky, maxTextureSize = 4096) {
    const width = Math.min(PANO_WIDTH, Math.max(2048, maxTextureSize))
    this.target = new THREE.WebGLRenderTarget(width, PANO_HEIGHT, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      // The narrow elevation band has roughly three times the vertical texel density.
      anisotropy: 4,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    })

    const bakeGeo = new THREE.PlaneGeometry(2, 2, 128, 32)
    const bakeMat = new THREE.ShaderMaterial({
      name: 'MountainPanoramaBake',
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec2 uv = position.xy * 0.5 + 0.5;
          float az = (uv.x - 0.5) * 6.28318530718;
          float y = mix(${MIN_Y.toFixed(2)}, ${MAX_Y.toFixed(2)}, uv.y);
          float r = sqrt(max(0.0, 1.0 - y * y));
          // Keep interpolated azimuth independent of elevation.
          vDir = vec3(sin(az), y / r, -cos(az));
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: mountainRing.fragmentShader,
    })
    this.bakeMesh = new THREE.Mesh(bakeGeo, bakeMat)
    this.bakeMesh.frustumCulled = false
    this.bakeScene.add(this.bakeMesh)

    const displayGeo = new THREE.BoxGeometry(2, 2, 2)
    const displayMat = new THREE.ShaderMaterial({
      name: 'MountainPanoramaDisplay',
      uniforms: {
        uPano: { value: this.target.texture },
      },
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: true,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position = p.xyww;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        uniform sampler2D uPano;
        void main() {
          vec3 dir = normalize(vDir);
          float az = atan(dir.x, -dir.z);
          float u = fract(az / 6.28318530718 + 0.5);
          float v = (dir.y - (${MIN_Y.toFixed(2)})) / (${(MAX_Y - MIN_Y).toFixed(2)});
          // Compute derivatives in uniform control flow before any discard (GLSL requirement),
          // and wrap horizontal gradients so the 360° seam stays invisible.
          vec2 uv = vec2(u, v);
          vec2 dx = dFdx(uv);
          vec2 dy = dFdy(uv);
          dx.x = fract(dx.x + 0.5) - 0.5;
          dy.x = fract(dy.x + 0.5) - 0.5;
          if (dir.y > ${MAX_Y.toFixed(2)} || dir.y < ${MIN_Y.toFixed(2)}) discard;
          vec4 tex = textureGrad(uPano, uv, dx, dy);
          if (tex.a < 0.01) discard;
          float edge = smoothstep(0.08, 0.88, tex.a);
          gl_FragColor = vec4(tex.rgb / max(tex.a, 0.05), edge);
        }
      `,
    })
    this.mesh = new THREE.Mesh(displayGeo, displayMat)
    this.mesh.name = 'MountainPanorama'
    this.mesh.frustumCulled = false
    // Draw directly in front of SkyPanorama (1000), behind all 3D geometry.
    this.mesh.renderOrder = 1001
    this.mesh.userData.excludeFromGBuffer = true
  }

  bake(
    renderer: THREE.WebGLRenderer,
    weatherId: WeatherId,
    aerialBrightness = 1.0,
    seed?: number,
  ): void {
    this.uniforms.uSunDir.value.copy(this.sky.sunDirection)
    const k = this.sky.uniforms.uIntensity.value * aerialBrightness
    this.uniforms.uHorizonColor.value.copy(this.sky.horizonRadiance).multiplyScalar(k)
    this.uniforms.uHazeAmount.value = HAZE_BY_WEATHER[weatherId] ?? 0.72
    this.uniforms.uOvercast.value = OVERCAST_BY_WEATHER[weatherId] ?? 0.0
    if (seed !== undefined) this.uniforms.uSeed.value = seed

    const prevTarget = renderer.getRenderTarget()
    const prevClearAlpha = renderer.getClearAlpha()
    const prevClearColor = renderer.getClearColor(new THREE.Color())
    try {
      renderer.setRenderTarget(this.target)
      renderer.setClearColor(0x000000, 0)
      renderer.clear()
      renderer.render(this.bakeScene, this.bakeCamera)
    } finally {
      renderer.setClearColor(prevClearColor, prevClearAlpha)
      renderer.setRenderTarget(prevTarget)
    }
  }

  dispose(): void {
    this.target.dispose()
    this.bakeMesh.geometry.dispose()
    this.bakeMesh.material.dispose()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
