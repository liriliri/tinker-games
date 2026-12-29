import * as THREE from 'three'
import vergeCoverageGLSL from 'tinker-share/scenes/track/shaders/vergeCoverage.glsl?raw'
import staticShadowGLSL from 'tinker-share/scenes/track/shaders/staticShadow.glsl?raw'
import type { Environment } from 'tinker-share/scenes/track/world/environment'
import { BORDER, GRID, ShadowAtlas } from './shadowAtlas'
import { VergeShadow } from './vergeShadow'
import { SceneryOcclusion } from './sceneryOcclusion'

/** A light-space depth cache rendered from the static circuit and scenery meshes. */
export class StaticShadows {
  private readonly verge: VergeShadow
  private readonly atlas: ShadowAtlas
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

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    roots: readonly THREE.Object3D[],
    environment: Environment,
    private readonly drySpectators: THREE.Object3D,
    private readonly debug: boolean,
    mapSize: number,
  ) {
    this.verge = new VergeShadow(roots)
    this.atlas = new ShadowAtlas(environment)
    this.sceneryOcclusion = new SceneryOcclusion(
      renderer,
      roots,
      drySpectators,
      (material) => this.depthFor(material),
    )
    const size = Math.min(mapSize, renderer.capabilities.maxTextureSize)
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

  setPrecision(mapSize: number): boolean {
    const size = Math.min(mapSize, this.renderer.capabilities.maxTextureSize)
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
        const fallback = 4096
        target.setSize(fallback, fallback)
        renderer.setRenderTarget(target)
      }
      if (
        gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
      ) {
        this.bakedDry = undefined
        return
      }
      renderer.autoClear = false
      renderer.clear(false, true, false)
      const pitch = this.atlas.bake(
        renderer,
        this.scene,
        camera,
        target,
        this.projection.value,
        this.verge,
      )
      this.bias.value =
        Math.max(0.012, pitch * 0.28) / (camera.far - camera.near)
      this.direction.copy(direction)
      this.bakedDry = dry
      console.info(
        `[formula] static shadows: ${this.casters.size} meshes, ${target.width}×${target.height}, ${pitch.toFixed(2)} m/texel near track`,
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
    const { projection, strength, bias, debug, sceneryOcclusion, atlas } = this
    const coverage = this.verge.appliesTo(sceneryMaterial)
      ? this.target.texture
      : null
    const enabled = this.verge.enabled
    const variant = sceneryOcclusion.variant(sceneryMaterial)
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer)
      if (variant !== undefined) sceneryOcclusion.apply(shader, sceneryMaterial)
      if (coverage) {
        shader.uniforms.uVergeCoverage = { value: coverage }
        shader.uniforms.uVergeCoverageEnabled = enabled
      }
      shader.uniforms.uStaticLargeRow = atlas.largeRow
      shader.uniforms.uStaticShadowPages = { value: atlas.pages }
      shader.uniforms.uStaticShadowLayout = { value: atlas.layout }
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
        ${coverage ? vergeCoverageGLSL : ''}
        uniform highp sampler2DShadow uStaticShadowDepth;
        uniform highp uvec4 uStaticShadowPages[${atlas.pages.length / 4}];
        uniform vec4 uStaticShadowLayout;
        uniform float uStaticLargeRow;
        uniform float uStaticShadowStrength;
        uniform float uStaticShadowBias;
        varying vec3 vStaticShadow;
        ${staticShadowGLSL}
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
            vec2 size = vec2(textureSize(uStaticShadowDepth, 0));
            vec2 grid = vStaticShadow.xy * uStaticShadowLayout.xy;
            int cell = int(grid.y) * ${GRID} + int(grid.x);
            uint word = uStaticShadowPages[cell >> 4][(cell >> 2) & 3];
            uint page = (word >> uint((cell & 3) * 8)) & 255u;
            vec2 origin = vec2(page & 15u, page >> 4u) * uStaticShadowLayout.z;
            bool detail = page != 0u;
            bool largePage = float(page >> 4u) >= uStaticLargeRow;
            float border = ${BORDER.toFixed(1)};
            float inner = uStaticShadowLayout.z * (largePage ? 2.0 : 1.0) - 2.0 * border;
            vec2 pixel = (detail ? origin + border + fract(grid) * inner
                                 : clamp(vStaticShadow.xy * uStaticShadowLayout.w, vec2(border), vec2(uStaticShadowLayout.w - border))) - 0.5;
            vec2 f = fract(pixel);
            vec2 center = floor(pixel) + 0.5;
            float z = vStaticShadow.z - uStaticShadowBias * (detail ? (largePage ? 0.5 : 1.0) : 4.0);
            float wide = detail ? 1.0 - smoothstep(15.0, 35.0, vViewPosition.z) : 0.0;
            float lit;
            ${
              coverage
                ? `if (detail && uVergeCoverageEnabled) {
              lit = vergeVisibility(center, f, size);
            } else`
                : ''
            }
            if (wide > 0.0) {
              lit = nearShadow(center, f, size, z, wide);
            } else {
              // Separable 5x5 PCF with weights [1, 3, 4, 3, 1]. Pair adjacent
              // comparisons using hardware interpolation, including subtexel motion.
              vec2 w0 = 4.0 - 3.0 * f;
              vec2 w2 = 1.0 + 3.0 * f;
              vec2 lo = (center - 2.0 + (3.0 - 2.0 * f) / w0) / size;
              vec2 mid = (center + (3.0 + f) / 7.0) / size;
              vec2 hi = (center + 2.0 + f / w2) / size;
              vec3 wx = vec3(w0.x, 7.0, w2.x) / 12.0;
              vec3 wy = vec3(w0.y, 7.0, w2.y) / 12.0;
              vec3 rows = vec3(
                dot(wx, vec3(texture(uStaticShadowDepth, vec3(lo, z)),
                             texture(uStaticShadowDepth, vec3(mid.x, lo.y, z)),
                             texture(uStaticShadowDepth, vec3(hi.x, lo.y, z)))),
                dot(wx, vec3(texture(uStaticShadowDepth, vec3(lo.x, mid.y, z)),
                             texture(uStaticShadowDepth, vec3(mid, z)),
                             texture(uStaticShadowDepth, vec3(hi.x, mid.y, z)))),
                dot(wx, vec3(texture(uStaticShadowDepth, vec3(lo.x, hi.y, z)),
                             texture(uStaticShadowDepth, vec3(mid.x, hi.y, z)),
                             texture(uStaticShadowDepth, vec3(hi, z))))
              );
              lit = dot(rows, wy);
            }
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
      (coverage ? '/vergeCoverage' : '') +
      (variant !== undefined ? '/sceneryOcclusion/' + variant : '')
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
    this.verge.dispose()
    this.sceneryOcclusion.dispose()
  }
}
