import * as THREE from 'three'
import vergeCoverageGLSL from 'tinker-share/scenes/track/shaders/vergeCoverage.glsl?raw'
import staticShadowGLSL from 'tinker-share/scenes/track/shaders/staticShadow.glsl?raw'
import type { Environment } from 'tinker-share/scenes/track/world/environment'
import type { WeatherId } from './weather'
import { BORDER, ShadowAtlas } from './shadowAtlas'
import { cacheShadowMatrices } from './shadowMatrices'
import { VergeShadow } from './vergeShadow'
import { SceneryOcclusion } from './sceneryOcclusion'

export interface StaticShadowBakeContext {
  sunColor: THREE.Color
  weather: WeatherId
  night?: number
  onShadowProgress?: (completed: number, total: number) => void
  onGIProgress?: (completed: number, total: number) => void
  onStage?: (
    stage: 'bakingStaticShadows' | 'bakingGlobalIllumination',
  ) => Promise<void>
}

/** A light-space depth & area-sun penumbra cache + 48-dir GI light field for static circuit meshes. */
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
  private bakedConeScale = -1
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
    this.atlas = new ShadowAtlas(environment, renderer.capabilities.maxTextures)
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
          // Static world matrices are frozen, so share the GPU instance buffer directly.
          proxy.instanceMatrix = object.instanceMatrix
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
    this.sceneryOcclusion = new SceneryOcclusion(
      renderer,
      roots,
      environment,
      drySpectators,
      this.scene,
      this.bounds,
    )
  }

  setPrecision(mapSize: number): boolean {
    const size = Math.min(mapSize, this.renderer.capabilities.maxTextureSize)
    if (size === this.target.width) return false
    this.target.setSize(size, size)
    this.bakedDry = undefined
    return true
  }

  setWeatherProfile(weather: WeatherId, night = 0): void {
    this.verge.coneScale = weather === 'clear' ? 1.0 : 2.25
    this.sceneryOcclusion.setWeatherProfile(weather, night)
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

  async bake(
    direction: THREE.Vector3,
    context: StaticShadowBakeContext,
  ): Promise<void> {
    this.setWeatherProfile(context.weather, context.night ?? 0)
    const dry = this.drySpectators.visible
    for (const proxy of this.dryProxies) proxy.visible = dry
    const coneScale = this.verge.coneScale

    const needShadowBake =
      !this.bounds.isEmpty() &&
      direction.y >= 0.05 &&
      !(
        this.bakedDry === dry &&
        Math.abs(this.bakedConeScale - coneScale) < 1e-4 &&
        this.direction.dot(direction) > 0.99999
      )

    if (needShadowBake) {
      await context.onStage?.('bakingStaticShadows')
      const { camera, renderer, target } = this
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
      const lightSpace = new THREE.Matrix4()
      for (const object of this.scene.children as THREE.Mesh[]) {
        object.geometry.computeBoundingBox()
        const local = object.geometry.boundingBox!
        lightSpace.multiplyMatrices(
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
        } else {
          renderer.autoClear = false
          renderer.clear(false, true, false)
          const pitch = await this.atlas.bakeAsync(
            renderer,
            this.scene,
            camera,
            target,
            this.projection.value,
            this.verge,
            direction,
            center,
            radius,
            context.onShadowProgress,
          )
          this.bias.value =
            Math.max(0.012, pitch * 0.28) / (camera.far - camera.near)
          this.direction.copy(direction)
          this.bakedDry = dry
          this.bakedConeScale = coneScale
          console.info(
            `[formula] static area shadows: ${this.casters.size} meshes, ${target.width}×${target.height}, ${pitch.toFixed(2)} m/texel near track`,
          )
        }
      } finally {
        renderer.setRenderTarget(previous)
        renderer.autoClear = autoClear
      }
    }

    await context.onStage?.('bakingGlobalIllumination')
    await this.sceneryOcclusion.bake({
      sunDirection: direction,
      sunColor: context.sunColor,
      night: context.night,
      onProgress: context.onGIProgress,
    })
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
    if (this.restoreMaterials.has(material)) return
    if (
      material instanceof THREE.ShaderMaterial &&
      material.userData.spectators
    ) {
      this.restoreMaterials.set(material, this.patchSpectators(material))
      return
    }
    if (!(
      material instanceof THREE.MeshStandardMaterial ||
      material instanceof THREE.MeshLambertMaterial
    ))
      return
    this.restoreMaterials.set(material, this.patch(material, sceneryMaterial))
  }

  private atlasHeaderGLSL() {
    return `
      ${this.atlas.pages.shader('uStaticShadowPages')}
      uniform vec4 uStaticShadowLayout;
      uniform float uStaticLargeRow;
      uniform float uStaticShadowStrength;
      varying vec3 vStaticShadow;

      vec2 staticAtlasTexel(vec2 shadowXY, out bool detail, out bool largePage) {
        vec2 grid = shadowXY * uStaticShadowLayout.xy;
        uint page = readStaticShadowPages(ivec2(grid));
        vec2 origin = vec2(page & 15u, page >> 4u) * uStaticShadowLayout.z;
        detail = page != 0u;
        largePage = float(page >> 4u) >= uStaticLargeRow;
        float border = ${BORDER.toFixed(1)};
        float inner = uStaticShadowLayout.z * (largePage ? 2.0 : 1.0) - 2.0 * border;
        return detail
          ? origin + border + fract(grid) * inner
          : clamp(shadowXY * uStaticShadowLayout.w, vec2(border), vec2(uStaticShadowLayout.w - border));
      }
    `
  }

  private patchSpectators(material: THREE.ShaderMaterial) {
    const compile = material.onBeforeCompile
    const originalKey = material.customProgramCacheKey
    const cacheKey = originalKey.call(material)
    const depth = { value: this.target.depthTexture }
    const { projection, strength, bias, atlas } = this
    const header = this.atlasHeaderGLSL()
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer)
      shader.uniforms.uStaticShadowDepth = depth
      shader.uniforms.uStaticShadowBias = bias
      shader.uniforms.uStaticLargeRow = atlas.largeRow
      shader.uniforms.uStaticShadowPages = atlas.pages.uniform(
        renderer,
        this,
        'uStaticShadowPages',
      )
      shader.uniforms.uStaticShadowLayout = { value: atlas.layout }
      shader.uniforms.uStaticShadowProjection = projection
      shader.uniforms.uStaticShadowStrength = strength
      shader.vertexShader =
        'uniform mat4 uStaticShadowProjection;\nvarying vec3 vStaticShadow;\n' +
        shader.vertexShader.replace(
          'world.y += jump * 0.15;',
          'world.y += jump * 0.15;\n  vStaticShadow = (uStaticShadowProjection * (modelMatrix * world)).xyz * 0.5 + 0.5;',
        )
      shader.fragmentShader =
        `
        uniform highp sampler2DShadow uStaticShadowDepth;
        uniform float uStaticShadowBias;
        ${header}
      ` +
        shader.fragmentShader.replace(
          '#include <fog_fragment>',
          `if (uStaticShadowStrength > 0.0 &&
               all(greaterThan(vStaticShadow, vec3(0.0))) &&
               all(lessThan(vStaticShadow, vec3(1.0)))) {
             vec2 size = vec2(textureSize(uStaticShadowDepth, 0));
             bool detail;
             bool largePage;
             vec2 uv = staticAtlasTexel(vStaticShadow.xy, detail, largePage) / size;
             float z = vStaticShadow.z - uStaticShadowBias * (detail ? 2.2 : 5.0);
             float lit = texture(uStaticShadowDepth, vec3(uv, z));
             float shade = (1.0 - lit) * uStaticShadowStrength;
             gl_FragColor.rgb *= mix(vec3(1.08), vec3(0.30, 0.34, 0.42), shade);
           }
           #include <fog_fragment>`,
        )
    }
    material.customProgramCacheKey = () => cacheKey + '/static-shadow-crowd'
    material.needsUpdate = true
    return () => {
      material.onBeforeCompile = compile
      material.customProgramCacheKey = originalKey
      material.needsUpdate = true
    }
  }

  private patch(material: THREE.Material, sceneryMaterial: THREE.Material) {
    const compile = material.onBeforeCompile
    const originalKey = material.customProgramCacheKey
    const cacheKey = originalKey.call(material)
    const depth = { value: this.target.depthTexture }
    const { projection, strength, bias, debug, sceneryOcclusion, atlas } = this
    const header = this.atlasHeaderGLSL()
    const coverage = this.verge.appliesTo(sceneryMaterial)
      ? this.target.texture
      : null
    const enabled = this.verge.enabled
    const variant = sceneryOcclusion.variant(sceneryMaterial)
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer)
      cacheShadowMatrices(renderer, this, shader.uniforms)
      if (variant !== undefined)
        sceneryOcclusion.apply(shader, sceneryMaterial, this)
      if (coverage) {
        shader.uniforms.uVergeCoverage = { value: coverage }
        shader.uniforms.uVergeCoverageEnabled = enabled
      } else {
        shader.uniforms.uStaticShadowDepth = depth
        shader.uniforms.uStaticShadowBias = bias
      }
      shader.uniforms.uStaticLargeRow = atlas.largeRow
      shader.uniforms.uStaticShadowPages = atlas.pages.uniform(
        renderer,
        this,
        'uStaticShadowPages',
      )
      shader.uniforms.uStaticShadowLayout = { value: atlas.layout }
      shader.uniforms.uStaticShadowProjection = projection
      shader.uniforms.uStaticShadowStrength = strength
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
        ${coverage ? vergeCoverageGLSL : `uniform highp sampler2DShadow uStaticShadowDepth;\nuniform float uStaticShadowBias;\n${staticShadowGLSL}`}
        ${header}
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
            vec2 size = vec2(textureSize(${coverage ? 'uVergeCoverage' : 'uStaticShadowDepth'}, 0));
            bool detail;
            bool largePage;
            vec2 pixel = staticAtlasTexel(vStaticShadow.xy, detail, largePage) - 0.5;
            vec2 f = fract(pixel);
            vec2 center = floor(pixel) + 0.5;
            float lit;
            ${
              coverage
                ? `lit = uVergeCoverageEnabled ? vergeVisibility(center, f, size) : 1.0;`
                : `float z = vStaticShadow.z - uStaticShadowBias * (detail ? (largePage ? 0.5 : 1.0) : 4.0);
            float wide = detail ? 1.0 - smoothstep(15.0, 35.0, vViewPosition.z) : 0.0;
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
            }`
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
    this.cutoutMaterials.forEach((material) => material.dispose())
    this.cutoutMaterials.clear()
    this.depthMaterial.dispose()
    this.atlas.pages.dispose()
    this.target.dispose()
    this.verge.dispose()
    this.sceneryOcclusion.dispose()
  }
}
