import * as THREE from 'three'
import { SceneryOcclusion } from './sceneryOcclusion'

/** A light-space depth cache rendered from the static circuit and scenery meshes. */
export class StaticShadows {
  private readonly sceneryOcclusion: SceneryOcclusion
  private readonly scene = new THREE.Scene()
  private readonly camera = new THREE.OrthographicCamera()
  private readonly depthMaterial = new THREE.MeshBasicMaterial({
    colorWrite: false,
    side: THREE.DoubleSide,
  })
  private readonly cutoutMaterials = new Map<
    THREE.Material,
    THREE.MeshBasicMaterial
  >()
  private readonly dryProxies = new Set<THREE.Mesh>()
  private bakedDry: boolean | undefined
  private readonly target: THREE.WebGLRenderTarget
  private readonly bounds = new THREE.Box3()
  private readonly casters = new Set<THREE.Mesh>()
  private active = false
  private readonly projection = { value: new THREE.Matrix4() }
  private readonly strength = { value: 0 }
  private readonly bias = { value: 0 }
  private readonly direction = new THREE.Vector3()
  private readonly restoreMaterials = new Map<THREE.Material, () => void>()
  private highPrecision = false

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    roots: readonly THREE.Object3D[],
    private readonly drySpectators: THREE.Object3D,
    private readonly debug: boolean,
    highPrecision = false,
  ) {
    this.sceneryOcclusion = new SceneryOcclusion(
      renderer,
      roots,
      drySpectators,
      (material) => this.depthFor(material),
    )
    this.highPrecision = highPrecision
    const size = this.mapSize(highPrecision)
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType)
    depth.compareFunction = THREE.LessEqualCompare
    depth.minFilter = depth.magFilter = THREE.LinearFilter
    this.target = new THREE.WebGLRenderTarget(size, size, {
      format: THREE.RedFormat,
      depthTexture: depth,
    })
    for (const root of roots) {
      root.updateMatrixWorld(true)
      root.traverseVisible((object) => {
        if (!(object instanceof THREE.Mesh) || !object.castShadow) return
        if (object instanceof THREE.InstancedMesh && object.count === 0) return
        const material = Array.isArray(object.material)
          ? object.material.map((surface) =>
              this.depthFor(object.customDepthMaterial ?? surface),
            )
          : this.depthFor(object.customDepthMaterial ?? object.material)
        const proxy =
          object instanceof THREE.InstancedMesh
            ? new THREE.InstancedMesh(object.geometry, material, object.count)
            : new THREE.Mesh(object.geometry, material)
        if (
          proxy instanceof THREE.InstancedMesh &&
          object instanceof THREE.InstancedMesh
        ) {
          proxy.instanceMatrix.array.set(object.instanceMatrix.array)
        }
        proxy.matrix.copy(object.matrixWorld)
        proxy.matrixAutoUpdate = false
        for (let parent = object.parent; parent; parent = parent.parent) {
          if (parent !== this.drySpectators) continue
          this.dryProxies.add(proxy)
          break
        }
        this.casters.add(object)
        this.scene.add(proxy)
        this.bounds.expandByObject(proxy)
      })
    }
  }

  private mapSize(highPrecision: boolean) {
    return Math.min(
      highPrecision ? 6144 : 4096,
      this.renderer.capabilities.maxTextureSize,
    )
  }

  setPrecision(highPrecision: boolean): boolean {
    if (highPrecision === this.highPrecision) return false
    this.highPrecision = highPrecision
    const size = this.mapSize(highPrecision)
    if (size === this.target.width) return false
    this.target.setSize(size, size)
    this.bakedDry = undefined
    return true
  }

  private depthFor(surface: THREE.Material) {
    if (surface.alphaTest <= 0) return this.depthMaterial
    const cached = this.cutoutMaterials.get(surface)
    if (cached) return cached
    const cutout = surface as THREE.MeshStandardMaterial
    const material = new THREE.MeshBasicMaterial({
      colorWrite: false,
      side: THREE.DoubleSide,
      alphaTest: cutout.alphaTest,
      opacity: cutout.opacity,
      map: cutout.map ?? null,
      alphaMap: cutout.alphaMap ?? null,
    })
    this.cutoutMaterials.set(surface, material)
    return material
  }

  bake(direction: THREE.Vector3) {
    this.sceneryOcclusion.bake()
    const dry = this.drySpectators.visible
    if (
      this.bounds.isEmpty() ||
      direction.y < 0.05 ||
      (this.bakedDry === dry && this.direction.dot(direction) > 0.99999)
    )
      return
    const { camera, renderer, target } = this
    for (const proxy of this.dryProxies) proxy.visible = dry
    const center = this.bounds.getCenter(new THREE.Vector3())
    const radius = this.bounds.getSize(new THREE.Vector3()).length()
    camera.position.copy(center).addScaledVector(direction, radius + 20)
    camera.lookAt(center)
    camera.updateMatrixWorld(true)
    // Fit individual meshes in light space to avoid wasting texels on world AABB corners.
    const fit = new THREE.Box3()
    const box = new THREE.Box3()
    const transform = new THREE.Matrix4()
    const instance = new THREE.Matrix4()
    for (const object of this.scene.children as THREE.Mesh[]) {
      object.geometry.computeBoundingBox()
      const local = object.geometry.boundingBox!
      const lightSpace = new THREE.Matrix4().multiplyMatrices(
        camera.matrixWorldInverse,
        object.matrixWorld,
      )
      if (object instanceof THREE.InstancedMesh) {
        for (let i = 0; i < object.count; i++) {
          object.getMatrixAt(i, instance)
          transform.multiplyMatrices(lightSpace, instance)
          fit.union(box.copy(local).applyMatrix4(transform))
        }
      } else {
        fit.union(box.copy(local).applyMatrix4(lightSpace))
      }
    }
    camera.left = fit.min.x - 2
    camera.right = fit.max.x + 2
    camera.bottom = fit.min.y - 2
    camera.top = fit.max.y + 2
    camera.near = Math.max(0.1, -fit.max.z - 2)
    camera.far = -fit.min.z + 150
    camera.updateProjectionMatrix()
    this.projection.value.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    )

    const previous = renderer.getRenderTarget()
    const autoClear = renderer.autoClear
    try {
      renderer.setRenderTarget(target)
      const gl = renderer.getContext()
      if (
        target.width > 4096 &&
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
      ) {
        renderer.setRenderTarget(previous)
        const fallback = this.mapSize(false)
        target.setSize(fallback, fallback)
        renderer.setRenderTarget(target)
      }
      if (
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
      ) {
        this.bakedDry = undefined
        return
      }
      const worldBias = target.width > 4096 ? 0.075 : 0.12
      this.bias.value = worldBias / (camera.far - camera.near)
      renderer.autoClear = false
      renderer.clear(false, true, false)
      renderer.render(this.scene, camera)
      this.direction.copy(direction)
      this.bakedDry = dry
      console.info(
        `[formula] static shadows: ${this.casters.size} meshes, ${target.width}×${target.height}, ${((camera.right - camera.left) / target.width).toFixed(2)} m/texel across`,
      )
    } finally {
      renderer.setRenderTarget(previous)
      renderer.autoClear = autoClear
    }
  }

  setLighting(direction: THREE.Vector3, strength: number): boolean {
    // If the light moves beyond the cache tolerance, restore live casters.
    const active =
      strength > 0 &&
      this.bakedDry === this.drySpectators.visible &&
      this.direction.dot(direction) > 0.9999
    this.strength.value = active ? Math.min(1, strength * 1.1) : 0
    if (active === this.active) return false
    this.active = active
    for (const mesh of this.casters) mesh.castShadow = !active
    return true
  }

  replacesCaster(mesh: THREE.Mesh): boolean {
    return this.active && this.casters.has(mesh)
  }

  attach(root: THREE.Object3D) {
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || !object.receiveShadow) return
      for (const material of [object.material].flat()) {
        this.attachMaterial(material)
      }
    })
  }

  attachMaterial(material: THREE.Material, sceneryMaterial = material) {
    if (
      !(
        material instanceof THREE.MeshStandardMaterial ||
        material instanceof THREE.MeshLambertMaterial
      ) ||
      this.restoreMaterials.has(material)
    )
      return
    this.restoreMaterials.set(material, this.patch(material, sceneryMaterial))
  }

  private patch(material: THREE.Material, sceneryMaterial: THREE.Material) {
    const compile = material.onBeforeCompile
    const originalKey = material.customProgramCacheKey
    const cacheKey = originalKey.call(material)
    const depth = { value: this.target.depthTexture }
    const { projection, strength, bias, debug, sceneryOcclusion } = this
    const useSceneryOcclusion = sceneryOcclusion.appliesTo(sceneryMaterial)
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer)
      if (useSceneryOcclusion) sceneryOcclusion.apply(shader, sceneryMaterial)
      shader.uniforms.uStaticShadowDepth = depth
      shader.uniforms.uStaticShadowProjection = projection
      shader.uniforms.uStaticShadowStrength = strength
      shader.uniforms.uStaticShadowBias = bias
      shader.vertexShader =
        'uniform mat4 uStaticShadowProjection;\nvarying vec3 vStaticShadow;\n' +
        shader.vertexShader
      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        #ifdef USE_SHADOWMAP
          vStaticShadow = (uStaticShadowProjection * worldPosition).xyz * 0.5 + 0.5;
        #endif`,
      )
      shader.fragmentShader =
        `
        uniform highp sampler2DShadow uStaticShadowDepth;
        uniform float uStaticShadowStrength;
        uniform float uStaticShadowBias;
        varying vec3 vStaticShadow;
      ` + shader.fragmentShader
      const lighting = THREE.ShaderChunk.lights_fragment_begin.replace(
        'ReflectedLight prevLight = reflectedLight;',
        `directLight.color = min(directLight.color, prevColor * staticVisibility);
        ReflectedLight prevLight = reflectedLight;`,
      )
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <lights_fragment_begin>',
        `float staticVisibility = 1.0;
        #ifdef USE_SHADOWMAP
          if (uStaticShadowStrength > 0.0 && receiveShadow &&
              all(greaterThan(vStaticShadow, vec3(0.0))) &&
              all(lessThan(vStaticShadow, vec3(1.0)))) {
            float lit = texture(uStaticShadowDepth,
              vec3(vStaticShadow.xy, vStaticShadow.z - uStaticShadowBias));
            staticVisibility -= (1.0 - lit) * uStaticShadowStrength;
          }
        #endif
        ${lighting}
        ${debug ? 'totalEmissiveRadiance += vec3(1.5, 0.05, 0.8) * (1.0 - staticVisibility);' : ''}`,
      )
    }
    material.customProgramCacheKey = () =>
      cacheKey +
      (debug ? '/static-shadow-debug' : '/static-shadow') +
      (useSceneryOcclusion ? '/sceneryOcclusion' : '')
    material.needsUpdate = true
    return () => {
      material.onBeforeCompile = compile
      material.customProgramCacheKey = originalKey
      material.needsUpdate = true
    }
  }

  dispose() {
    if (this.active) {
      for (const mesh of this.casters) mesh.castShadow = true
    }
    this.casters.clear()
    this.restoreMaterials.forEach((restore) => restore())
    this.restoreMaterials.clear()
    for (const object of this.scene.children) {
      if (object instanceof THREE.InstancedMesh) object.dispose()
    }
    this.cutoutMaterials.forEach((material) => material.dispose())
    this.cutoutMaterials.clear()
    this.depthMaterial.dispose()
    this.target.dispose()
    this.sceneryOcclusion.dispose()
  }
}
