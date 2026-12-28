import * as THREE from 'three'

const DIRECTIONS = [
  new THREE.Vector3(0.65, 1, 0.25),
  new THREE.Vector3(-0.25, 1, 0.65),
  new THREE.Vector3(-0.65, 1, -0.25),
  new THREE.Vector3(0.25, 1, -0.65),
]

/** Cache visibility to four regions of the sky for the track and nearby scenery. */
export class SceneryOcclusion {
  private readonly scene = new THREE.Scene()
  private readonly bounds = new THREE.Box3()
  private readonly dryCasters: THREE.Mesh[] = []
  private bakedDry: boolean | undefined
  private readonly materials = new Map<THREE.Material, string>()
  private readonly transforms = {
    value: DIRECTIONS.map(() => new THREE.Matrix4()),
  }
  private readonly bias = { value: new Float32Array(DIRECTIONS.length) }
  private readonly enabled = { value: false }
  private readonly target: THREE.WebGLRenderTarget

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    roots: readonly THREE.Object3D[],
    private readonly drySpectators: THREE.Object3D,
    depthFor: (material: THREE.Material) => THREE.Material,
  ) {
    const size =
      2 * Math.floor(Math.min(4096, renderer.capabilities.maxTextureSize) / 2)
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
        if (!(object instanceof THREE.Mesh)) return
        const fill =
          object.name === 'GarageInteriors'
            ? 'interior'
            : object.name === 'GarageFitout'
              ? 'fitout'
              : ''
        const surfaces = [object.material].flat()
        // The sky atlas cannot distinguish the two sides of a thin barrier.
        // Keep it as an occluder for the ground, without self-occluding its skin.
        const barrier =
          object.name === 'Barrier' || object.name === 'ConcreteBarrier'
        if (object.receiveShadow && !barrier) {
          for (const material of surfaces) this.materials.set(material, fill)
        }
        if (!object.castShadow && !fill) return
        if (object instanceof THREE.InstancedMesh && object.count === 0) return
        const depthMaterials = surfaces.map((surface) =>
          depthFor(object.customDepthMaterial ?? surface),
        )
        const depth = Array.isArray(object.material)
          ? depthMaterials
          : depthMaterials[0]
        const mesh =
          object instanceof THREE.InstancedMesh
            ? new THREE.InstancedMesh(object.geometry, depth, object.count)
            : new THREE.Mesh(object.geometry, depth)
        if (
          mesh instanceof THREE.InstancedMesh &&
          object instanceof THREE.InstancedMesh
        )
          mesh.instanceMatrix.array.set(object.instanceMatrix.array)
        mesh.matrix.copy(object.matrixWorld)
        mesh.matrixAutoUpdate = false
        for (let parent = object.parent; parent; parent = parent.parent) {
          if (parent !== this.drySpectators) continue
          this.dryCasters.push(mesh)
          break
        }
        this.scene.add(mesh)
        this.bounds.expandByObject(mesh)
      })
    }
  }

  bake() {
    const dry = this.drySpectators.visible
    if ((this.enabled.value && dry === this.bakedDry) || this.bounds.isEmpty())
      return
    this.enabled.value = false
    for (const caster of this.dryCasters) caster.visible = dry
    const { renderer, target } = this
    const tile = target.width / 2
    const previous = renderer.getRenderTarget()
    const autoClear = renderer.autoClear
    const camera = new THREE.OrthographicCamera()
    const center = this.bounds.getCenter(new THREE.Vector3())
    const radius = this.bounds.getSize(new THREE.Vector3()).length()
    const viewBounds = new THREE.Box3()
    const meshBounds = new THREE.Box3()
    const worldBounds = this.scene.children.map((object) =>
      new THREE.Box3().setFromObject(object),
    )
    try {
      renderer.autoClear = false
      renderer.setRenderTarget(target)
      const gl = renderer.getContext()
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
        return
      renderer.clear(false, true, false)
      for (const [i, direction] of DIRECTIONS.entries()) {
        camera.position.copy(center).addScaledVector(direction, radius + 20)
        camera.lookAt(center)
        camera.updateMatrixWorld(true)
        viewBounds.makeEmpty()
        for (const bounds of worldBounds) {
          if (!bounds.isEmpty())
            viewBounds.union(
              meshBounds.copy(bounds).applyMatrix4(camera.matrixWorldInverse),
            )
        }
        camera.left = viewBounds.min.x - 1
        camera.right = viewBounds.max.x + 1
        camera.bottom = viewBounds.min.y - 1
        camera.top = viewBounds.max.y + 1
        camera.near = Math.max(0.1, -viewBounds.max.z - 1)
        camera.far = -viewBounds.min.z + 1
        camera.updateProjectionMatrix()
        this.transforms.value[i].multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        )
        this.bias.value[i] = 0.1 / (camera.far - camera.near)

        target.viewport.set(
          (i % 2) * tile,
          Math.floor(i / 2) * tile,
          tile,
          tile,
        )
        renderer.setRenderTarget(target)
        renderer.render(this.scene, camera)
      }
      this.bakedDry = dry
      this.enabled.value = true
    } finally {
      target.viewport.set(0, 0, target.width, target.height)
      renderer.setRenderTarget(previous)
      renderer.autoClear = autoClear
    }
  }

  appliesTo(material: THREE.Material) {
    return this.materials.has(material)
  }

  apply(
    shader: Parameters<THREE.Material['onBeforeCompile']>[0],
    material: THREE.Material,
  ) {
    const fill = this.materials.get(material)
    shader.uniforms.uSceneryOcclusionDepth = { value: this.target.depthTexture }
    shader.uniforms.uSceneryOcclusionProjection = this.transforms
    shader.uniforms.uSceneryOcclusionBias = this.bias
    shader.uniforms.uSceneryOcclusionEnabled = this.enabled

    shader.vertexShader = 'varying vec3 vSceneryWorld;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      #ifdef USE_SHADOWMAP
        vSceneryWorld = worldPosition.xyz;
      #endif`,
    )
    shader.fragmentShader =
      `
      varying vec3 vSceneryWorld;
      uniform highp sampler2DShadow uSceneryOcclusionDepth;
      uniform mat4 uSceneryOcclusionProjection[4];
      uniform float uSceneryOcclusionBias[4];
      uniform bool uSceneryOcclusionEnabled;
    ` + shader.fragmentShader
    // Asphalt replaces the stock AO chunk with its own material shader.
    const beforeOutput =
      material instanceof THREE.MeshLambertMaterial
        ? 'vec3 outgoingLight'
        : 'vec3 totalDiffuse'
    shader.fragmentShader = shader.fragmentShader.replace(
      beforeOutput,
      `#ifdef USE_SHADOWMAP
      if (uSceneryOcclusionEnabled && receiveShadow && vViewPosition.z < 90.0) {
        float skyVisibility = 0.0;
        vec2 margin = 2.0 / vec2(textureSize(uSceneryOcclusionDepth, 0));
        vec3 position = vSceneryWorld +
          inverseTransformDirection(geometryNormal, viewMatrix) * 0.08;
        for (int i = 0; i < 4; i++) {
          vec3 p = (uSceneryOcclusionProjection[i] * vec4(position, 1.0)).xyz * 0.5 + 0.5;
          float lit = 1.0;
          if (all(greaterThan(p, vec3(0.0))) && all(lessThan(p, vec3(1.0)))) {
            vec2 tile = vec2(float(i % 2), float(i / 2));
            vec2 uv = (clamp(p.xy, margin, 1.0 - margin) + tile) * 0.5;
            lit = texture(uSceneryOcclusionDepth, vec3(uv, p.z - uSceneryOcclusionBias[i]));
          }
          skyVisibility += lit * 0.25;
        }
        skyVisibility = mix(skyVisibility, 1.0, smoothstep(55.0, 90.0, vViewPosition.z));
        reflectedLight.indirectDiffuse *= mix(0.30, 1.0, skyVisibility);
        reflectedLight.indirectSpecular *= mix(0.48, 1.0, skyVisibility);
        ${fill === 'interior' ? 'totalEmissiveRadiance *= mix(0.45, 1.0, skyVisibility);' : ''}
        ${fill === 'fitout' ? 'totalEmissiveRadiance *= mix(0.50, 1.0, max(skyVisibility, clamp(vApexLamp, 0.0, 1.0)));' : ''}
      }
      #endif
      ${beforeOutput}`,
    )
  }

  dispose() {
    for (const mesh of this.scene.children) {
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose()
    }
    this.target.dispose()
  }
}
