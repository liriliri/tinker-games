import { NodeMaterial, type WebGPURenderer } from 'three/webgpu'
import { positionLocal, varying, vec4 } from 'three/tsl'
import {
  farPlaneClip,
  mountainRingColor,
} from '../../shaders/environment/mountainRing.tsl'
import {
  bakeDirection,
  displayColor,
} from '../../shaders/environment/panorama/mountainPanorama.tsl'
import * as THREE from 'three'
import type { Sky } from './atmosphericSky'
import { mountainRing } from '../../shaders/environment/mountainRing'
import mountainPanoramaBakeVert from '../../shaders/environment/panorama/mountainPanoramaBake.vert?raw'
import panoramaDisplayVert from '../../shaders/environment/panorama/panoramaDisplay.vert?raw'
import mountainPanoramaDisplayFrag from '../../shaders/environment/panorama/mountainPanoramaDisplay.frag?raw'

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
const DEFAULT_ELEVATION_SCALE = 0.24

/**
 * Bakes the raymarched IQ-style 3D `mountainRing` shader once on load /
 * weather change into a 360° horizon panorama band, then draws it over the
 * sky dome with a single texture lookup per pixel.
 */
export class MountainPanorama {
  readonly mesh: THREE.Mesh<THREE.BoxGeometry, THREE.Material>
  private readonly target: THREE.WebGLRenderTarget
  private readonly bakeScene = new THREE.Scene()
  private readonly bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly bakeMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.Material>
  private readonly uniforms = {
    uSunDir: { value: new THREE.Vector3(0.55, 0.36, -0.75).normalize() },
    uHorizonColor: { value: new THREE.Color(0.6, 0.71, 0.84) },
    uHazeAmount: { value: 0.72 },
    uOvercast: { value: 0.0 },
    uSeed: { value: 7.0 },
    uSnowLineOffset: { value: 0 },
    uElevationScale: { value: DEFAULT_ELEVATION_SCALE },
    uLinearOutput: { value: 1.0 },
  }

  constructor(
    private readonly sky: Sky,
    maxTextureSize = 4096,
    nodeMaterials = false,
  ) {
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
      defines: {
        MIN_Y: MIN_Y.toFixed(2),
        MAX_Y: MAX_Y.toFixed(2),
      },
      depthTest: false,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
      vertexShader: mountainPanoramaBakeVert,
      fragmentShader: mountainRing.fragmentShader,
    })
    const bake = nodeMaterials ? new NodeMaterial() : bakeMat
    if (bake instanceof NodeMaterial) {
      bakeMat.dispose()
      bake.depthTest = false
      bake.depthWrite = false
      bake.transparent = true
      bake.toneMapped = false
      bake.vertexNode = vec4(positionLocal.xy, 0, 1)
      bake.fragmentNode = mountainRingColor(
        varying(bakeDirection()),
        this.uniforms,
      )
    }
    this.bakeMesh = new THREE.Mesh(bakeGeo, bake)
    this.bakeMesh.frustumCulled = false
    this.bakeScene.add(this.bakeMesh)

    const displayGeo = new THREE.BoxGeometry(2, 2, 2)
    const displayMat = new THREE.ShaderMaterial({
      name: 'MountainPanoramaDisplay',
      uniforms: {
        uPano: { value: this.target.texture },
      },
      defines: {
        MIN_Y: MIN_Y.toFixed(2),
        MAX_Y: MAX_Y.toFixed(2),
        RANGE_Y: (MAX_Y - MIN_Y).toFixed(2),
      },
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: true,
      vertexShader: panoramaDisplayVert,
      fragmentShader: mountainPanoramaDisplayFrag,
    })
    const display = nodeMaterials ? new NodeMaterial() : displayMat
    if (display instanceof NodeMaterial) {
      displayMat.dispose()
      display.side = THREE.BackSide
      display.transparent = true
      display.depthWrite = false
      display.fog = false
      display.vertexNode = farPlaneClip(positionLocal)
      display.fragmentNode = displayColor(this.target.texture)
    }
    this.mesh = new THREE.Mesh(displayGeo, display)
    this.mesh.name = 'MountainPanorama'
    this.mesh.frustumCulled = false
    // Draw directly in front of SkyPanorama (1000), behind all 3D geometry.
    this.mesh.renderOrder = 1001
    this.mesh.userData.excludeFromGBuffer = true
  }

  bake(
    renderer: THREE.WebGLRenderer | WebGPURenderer,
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
      renderer.render(this.bakeScene, this.bakeCamera)
    } finally {
      renderer.setClearColor(prevClearColor, prevClearAlpha)
      if (renderer instanceof THREE.WebGLRenderer) {
        renderer.setRenderTarget(prevTarget as THREE.WebGLRenderTarget | null)
      } else {
        renderer.setRenderTarget(prevTarget)
      }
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
