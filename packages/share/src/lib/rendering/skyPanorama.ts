import * as THREE from 'three'
import {
  atmosphericSkyFragment,
  detailedSkyDefines,
} from '../../shaders/environment/atmosphericSky'
import type { Sky } from './atmosphericSky'
import skyPanoramaBakeVert from '../../shaders/environment/panorama/skyPanoramaBake.vert?raw'
import panoramaDisplayVert from '../../shaders/environment/panorama/panoramaDisplay.vert?raw'
import skyPanoramaDisplayFrag from '../../shaders/environment/panorama/skyPanoramaDisplay.frag?raw'

const PANO_WIDTH = 6144
const PANO_HEIGHT = 1536
// Rational horizon warp (matching f1-rain-race's sky.js): concentrates pixels
// near the horizon with finite slope everywhere (no singularity at y = 0).
const HORIZON_WARP = 0.42

// The detailed shader uses stable midpoint samples, so bake straight to the mipmapped texture.
export class SkyPanorama {
  readonly mesh: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>
  private readonly target: THREE.WebGLRenderTarget
  private readonly bakeScene = new THREE.Scene()
  private readonly bakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly bakeMesh: THREE.Mesh<
    THREE.PlaneGeometry,
    THREE.ShaderMaterial
  >

  constructor(sky: Sky, maxTextureSize = 4096) {
    const width = Math.min(PANO_WIDTH, Math.max(2048, maxTextureSize))
    const height = Math.min(PANO_HEIGHT, Math.max(1024, Math.floor(width / 4)))
    this.target = new THREE.WebGLRenderTarget(width, height, {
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
    const bakeMat = new THREE.ShaderMaterial({
      name: 'SkyPanoramaBake',
      uniforms: sky.uniforms,
      defines: { ...detailedSkyDefines, HORIZON_WARP: HORIZON_WARP.toFixed(2) },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader: skyPanoramaBakeVert,
      fragmentShader: atmosphericSkyFragment,
    })
    this.bakeMesh = new THREE.Mesh(bakeGeo, bakeMat)
    this.bakeMesh.frustumCulled = false
    this.bakeScene.add(this.bakeMesh)

    const displayGeo = new THREE.BoxGeometry(2, 2, 2)
    const displayMat = new THREE.ShaderMaterial({
      name: 'SkyPanoramaDisplay',
      uniforms: {
        uPano: { value: this.target.texture },
      },
      defines: { HORIZON_WARP: HORIZON_WARP.toFixed(2) },
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: true,
      vertexShader: panoramaDisplayVert,
      fragmentShader: skyPanoramaDisplayFrag,
    })
    this.mesh = new THREE.Mesh(displayGeo, displayMat)
    this.mesh.name = 'SkyPanorama'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 1000
    this.mesh.userData.excludeFromGBuffer = true
  }

  bake(renderer: THREE.WebGLRenderer): void {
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
