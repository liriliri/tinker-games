import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

/** Resolve a 3x3 light-space footprint into the atlas's spare red channel.
 * Depth stays at the centre sample for cars and other movable receivers. */
export class VergeShadow {
  readonly enabled = { value: false }
  private readonly ground = new THREE.Scene()
  private readonly materials = new Set<THREE.Material>()
  private readonly blocked = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
    toneMapped: false,
  })

  constructor(roots: readonly THREE.Object3D[]) {
    for (const root of roots) {
      root.updateMatrixWorld(true)
      root.traverseVisible((mesh) => {
        if (!(mesh instanceof THREE.Mesh) || mesh.name !== 'Verge') return
        for (const material of [mesh.material].flat())
          this.materials.add(material)
        const proxy = new THREE.Mesh(mesh.geometry, this.blocked)
        proxy.matrix.copy(mesh.matrixWorld)
        proxy.matrixAutoUpdate = false
        this.ground.add(proxy)
      })
    }
  }

  appliesTo(material: THREE.Material) {
    return this.materials.has(material)
  }

  createPass(renderer: THREE.WebGLRenderer, tile: number) {
    if (!this.materials.size || tile * 6 > renderer.capabilities.maxTextureSize)
      return
    const size = tile * 6
    const scratch = new THREE.WebGLRenderTarget(size, size, {
      format: THREE.RedFormat,
      depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType),
    })
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(scratch)
    const gl = renderer.getContext()
    const ready =
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    renderer.setRenderTarget(previous)
    if (!ready) {
      scratch.dispose()
      return
    }
    const offset = new THREE.Vector2()
    const resolve = new THREE.ShaderMaterial({
      uniforms: {
        coverage: { value: scratch.texture },
        depths: { value: scratch.depthTexture },
        origin: { value: offset },
      },
      depthFunc: THREE.AlwaysDepth,
      vertexShader:
        'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform highp sampler2D coverage;
        uniform highp sampler2D depths;
        uniform vec2 origin;
        void main() {
          ivec2 base = ivec2(gl_FragCoord.xy - origin) * 3;
          float sum = 0.0;
          for (int y = 0; y < 3; ++y)
            for (int x = 0; x < 3; ++x)
              sum += texelFetch(coverage, base + ivec2(x, y), 0).r;
          gl_FragColor = vec4(sum / 9.0, 0.0, 0.0, 1.0);
          gl_FragDepth = texelFetch(depths, base + ivec2(1), 0).r;
        }`,
    })
    const quad = new FullScreenQuad(resolve)
    const clear = renderer.getClearColor(new THREE.Color())
    const alpha = renderer.getClearAlpha()
    renderer.setClearColor(0, 0)
    return {
      draw: (
        scene: THREE.Scene,
        camera: THREE.Camera,
        target: THREE.WebGLRenderTarget,
      ) => {
        const { x, y, z } = target.viewport
        scratch.viewport.set(0, 0, z * 3, z * 3)
        scratch.scissor.copy(scratch.viewport)
        scratch.scissorTest = true
        renderer.setRenderTarget(scratch)
        renderer.clear(true, true, false)
        renderer.render(scene, camera)
        // Only grass fragments behind a caster pass the reversed depth test.
        renderer.render(this.ground, camera)
        offset.set(x, y)
        renderer.setRenderTarget(target)
        quad.render(renderer)
      },
      dispose() {
        renderer.setClearColor(clear, alpha)
        scratch.dispose()
        resolve.dispose()
        quad.dispose()
      },
    }
  }

  dispose() {
    this.blocked.dispose()
  }
}
