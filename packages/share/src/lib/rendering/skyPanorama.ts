import { NodeMaterial, type WebGPURenderer } from 'three/webgpu'
import {
  atan,
  cos,
  dFdx,
  dFdy,
  float,
  fract,
  max,
  mix,
  normalize,
  positionLocal,
  sin,
  smoothstep,
  sqrt,
  texture,
  uniform,
  varying,
  vec2,
  vec3,
  vec4,
  Fn,
} from 'three/tsl'
import { farPlaneClip } from '../../shaders/environment/mountainRing.tsl'
import {
  atmosphericSkyColor,
  detailedSkyConfig,
} from '../../shaders/environment/atmosphericSky.tsl'
import * as THREE from 'three'
import type { Sky } from './atmosphericSky'

const PANO_WIDTH = 6144
const PANO_HEIGHT = 1536
// Rational horizon warp (matching f1-rain-race's sky.js): concentrates pixels
// near the horizon with finite slope everywhere (no singularity at y = 0).
const HORIZON_WARP = 0.42

// The detailed shader uses stable midpoint samples, so bake straight to the mipmapped texture.
export class SkyPanorama {
  readonly mesh: THREE.Mesh<THREE.BoxGeometry, NodeMaterial>
  private readonly cloudHaze = uniform(0)
  private readonly target: THREE.RenderTarget
  private readonly bakeScene = new THREE.Scene()
  private readonly bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly bakeMesh: THREE.Mesh<THREE.PlaneGeometry, NodeMaterial>

  constructor(sky: Sky, maxTextureSize = 4096, useCloudMips = false) {
    const width = Math.min(PANO_WIDTH, Math.max(2048, maxTextureSize))
    const height = Math.min(PANO_HEIGHT, Math.max(1024, Math.floor(width / 4)))
    this.target = new THREE.RenderTarget(width, height, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    })

    // Subdivided plane so interpolated `vDir` closely follows spherical coords.
    const bakeGeo = new THREE.PlaneGeometry(2, 2, 128, 48)
    const bake = new NodeMaterial()
    bake.name = 'SkyPanoramaBake'
    bake.depthTest = false
    bake.depthWrite = false
    bake.toneMapped = false
    bake.vertexNode = vec4(positionLocal.xy, 0, 1)
    const bakeUv = positionLocal.xy.mul(0.5).add(0.5)
    const az = bakeUv.x.sub(0.5).mul(2 * Math.PI)
    const y = bakeUv.y
      .mul(HORIZON_WARP)
      .div(float(1).sub(bakeUv.y.mul(1 - HORIZON_WARP)))
    const r = sqrt(max(0, float(1).sub(y.mul(y))))
    bake.fragmentNode = atmosphericSkyColor(
      varying(vec3(sin(az).mul(r), y, cos(az).negate().mul(r))),
      sky.uniforms,
      detailedSkyConfig,
    )
    this.bakeMesh = new THREE.Mesh(bakeGeo, bake)
    this.bakeMesh.frustumCulled = false
    this.bakeScene.add(this.bakeMesh)

    const displayGeo = new THREE.BoxGeometry(2, 2, 2)
    const display = new NodeMaterial()
    display.name = 'SkyPanoramaDisplay'
    display.side = THREE.BackSide
    display.depthWrite = false
    display.fog = false
    display.vertexNode = farPlaneClip(positionLocal)
    const sun = uniform(sky.sunDirection)
    display.fragmentNode = Fn(() => {
      const dir = normalize(varying(positionLocal))
      const u = fract(
        atan(dir.x, dir.z.negate())
          .div(2 * Math.PI)
          .add(0.5),
      )
      const dirY = dir.y.clamp(0, 1)
      const v = float(1).sub(
        dirY.div(dirY.mul(1 - HORIZON_WARP).add(HORIZON_WARP)),
      )
      const uv = vec2(u, v)
      const dx = dFdx(uv)
      const dy = dFdy(uv)
      const gradX = vec2(fract(dx.x.add(0.5)).sub(0.5), dx.y)
      const gradY = vec2(fract(dy.x.add(0.5)).sub(0.5), dy.y)
      const sample = (coords: typeof uv) =>
        texture(this.target.texture, coords).grad(gradX, gradY).rgb
      const hazeAtHorizon = float(1).sub(smoothstep(0, 0.25, dirY))
      // Softer cloud detail near the horizon without offsetting its silhouette
      // across the screen. Keep the solar disc on its original mip.
      const hazeMip = texture(this.target.texture, uv).level(float(4)).rgb
      const sunMask = float(1).sub(smoothstep(0.996, 0.9995, dir.dot(sun)))
      const color = useCloudMips
        ? mix(sample(uv), hazeMip, hazeAtHorizon.mul(this.cloudHaze, sunMask))
        : mix(
            sample(uv),
            sample(vec2(u.sub(0.012), v))
              .add(sample(vec2(u.add(0.012), v)))
              .add(sample(vec2(u, v.min(0.99))))
              .div(3),
            float(1)
              .sub(smoothstep(0, 0.09, dirY))
              .mul(0.85),
          )
      return vec4(
        color.mul(float(1).sub(smoothstep(0, 0.18, dir.y.negate()).mul(0.58))),
        1,
      )
    })()
    this.mesh = new THREE.Mesh(displayGeo, display)
    this.mesh.name = 'SkyPanorama'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1000
    this.mesh.userData.excludeFromGBuffer = true
  }

  setCloudHaze(amount: number): void {
    this.cloudHaze.value = amount
  }

  bake(renderer: WebGPURenderer): void {
    const prevTarget = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(this.target)
      renderer.render(this.bakeScene, this.bakeCamera)
    } finally {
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
