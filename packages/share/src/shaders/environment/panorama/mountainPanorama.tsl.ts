import * as THREE from 'three'
import { NodeMaterial, type WebGPURenderer } from 'three/webgpu'
import {
  Discard,
  Fn,
  If,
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
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { Sky } from '../atmosphericSky'
import { farPlaneClip, mountainRingColor } from '../mountainRing.tsl'

export interface MountainPanoramaBakeOptions {
  haze?: number
  overcast?: number
  aerialBrightness?: number
  seed?: number
}

const PANO_WIDTH = 8192
const PANO_HEIGHT = 512
const MIN_Y = -0.02
const MAX_Y = 0.11
const TAU = 6.28318530718
const DEFAULT_ELEVATION_SCALE = 0.24

/** The bake quad's direction: azimuth across, elevation up a narrow band. */
function bakeDirection() {
  const uv = positionLocal.xy.mul(0.5).add(0.5)
  const az = uv.x.sub(0.5).mul(TAU)
  const y = mix(MIN_Y, MAX_Y, uv.y)
  const r = sqrt(max(0.0, float(1.0).sub(y.mul(y))))
  // Keep interpolated azimuth independent of elevation.
  return vec3(sin(az), y.div(r), cos(az).negate())
}

/**
 * Bakes the raymarched IQ-style 3D `mountainRing` shader once on load /
 * weather change into a 360° horizon panorama band, then draws it over the
 * sky dome with a single texture lookup per pixel.
 */
export class MountainPanorama {
  readonly mesh: THREE.Mesh<THREE.BoxGeometry, NodeMaterial>
  private readonly target: THREE.RenderTarget
  private readonly bakeScene = new THREE.Scene()
  private readonly bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly bakeMesh: THREE.Mesh<THREE.PlaneGeometry, NodeMaterial>
  private readonly uniforms = {
    uSunDir: { value: new THREE.Vector3(0.55, 0.36, -0.75).normalize() },
    uHorizonColor: { value: new THREE.Color(0.6, 0.71, 0.84) },
    uHazeAmount: { value: 0.72 },
    uOvercast: { value: 0.0 },
    uSeed: { value: 7.0 },
    uSnowLineOffset: { value: 0.0 },
    uElevationScale: { value: DEFAULT_ELEVATION_SCALE },
    uLinearOutput: { value: 1.0 },
  }

  constructor(
    private readonly sky: Sky,
    maxTextureSize = 4096,
  ) {
    const width = Math.min(PANO_WIDTH, Math.max(2048, maxTextureSize))
    this.target = new THREE.RenderTarget(width, PANO_HEIGHT, {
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
    const bakeMat = new NodeMaterial()
    bakeMat.name = 'MountainPanoramaBake'
    // The quad covers the whole target, whatever the camera is.
    bakeMat.vertexNode = vec4(positionLocal.xy, 0.0, 1.0)
    bakeMat.fragmentNode = mountainRingColor(
      varying(bakeDirection(), 'vDir'),
      this.uniforms,
    )
    bakeMat.depthTest = false
    bakeMat.depthWrite = false
    bakeMat.transparent = true
    this.bakeMesh = new THREE.Mesh(bakeGeo, bakeMat)
    this.bakeMesh.frustumCulled = false
    this.bakeScene.add(this.bakeMesh)

    const displayMat = new NodeMaterial()
    displayMat.name = 'MountainPanoramaDisplay'
    displayMat.vertexNode = farPlaneClip(positionLocal)
    displayMat.fragmentNode = displayColor(this.target.texture)
    displayMat.side = THREE.BackSide
    displayMat.transparent = true
    displayMat.depthWrite = false
    displayMat.depthTest = true
    displayMat.fog = false
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), displayMat)
    this.mesh.name = 'MountainPanorama'
    this.mesh.frustumCulled = false
    // Draw directly in front of SkyPanorama (1000), behind all 3D geometry.
    this.mesh.renderOrder = 1001
    this.mesh.userData.excludeFromGBuffer = true
  }

  bake(
    renderer: WebGPURenderer,
    {
      haze = 0.72,
      overcast = 0.0,
      aerialBrightness = 1.0,
      seed,
    }: MountainPanoramaBakeOptions = {},
  ): void {
    this.uniforms.uSunDir.value.copy(this.sky.sunDirection)
    const k = this.sky.uniforms.uIntensity.value * aerialBrightness
    this.uniforms.uHorizonColor.value
      .copy(this.sky.horizonRadiance)
      .multiplyScalar(k)
    this.uniforms.uHazeAmount.value = haze
    this.uniforms.uOvercast.value = overcast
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

/** One panorama lookup per pixel, with wrap-safe gradients across the 360° seam. */
function displayColor(pano: THREE.Texture) {
  // `If` needs an open stack, so the lookup is a function node of its own.
  return Fn(() => {
    const dir = normalize(varying(positionLocal, 'vDir')).toVar()
    const az = atan(dir.x, dir.z.negate())
    const u = fract(az.div(TAU).add(0.5))
    // A WebGPURenderer target keeps the top of the image in row 0 on both
    // backends, so the lookup flips v against the bake's elevation ramp.
    const v = float(1.0).sub(dir.y.sub(MIN_Y).div(MAX_Y - MIN_Y))
    // Compute derivatives in uniform control flow before any discard, and wrap
    // horizontal gradients so the 360° seam stays invisible.
    const uv = vec2(u, v).toVar()
    const dx = dFdx(uv).toVar()
    const dy = dFdy(uv).toVar()
    const gradX = vec2(fract(dx.x.add(0.5)).sub(0.5), dx.y)
    const gradY = vec2(fract(dy.x.add(0.5)).sub(0.5), dy.y)
    If(dir.y.greaterThan(MAX_Y).or(dir.y.lessThan(MIN_Y)), () => {
      Discard()
    })
    const tex = texture(pano, uv).grad(gradX, gradY).toVar()
    If(tex.a.lessThan(0.01), () => {
      Discard()
    })
    const edge = smoothstep(0.08, 0.88, tex.a)
    return vec4(tex.rgb.div(max(tex.a, 0.05)), edge)
  })()
}
