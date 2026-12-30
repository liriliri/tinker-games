import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { isGroundCorridorMesh } from './shadowAtlas'

const AREA_SUN_SAMPLES = 16

/** Dual-lobe solar disc + circumsolar corona offsets (radians at unit cone scale). */
function buildSolarConeSamples(
  count: number,
): { dx: number; dy: number; weight: number }[] {
  const out: { dx: number; dy: number; weight: number }[] = []
  const goldenAngle = Math.PI * (3 - Math.sqrt(5))
  const innerCount = Math.round(count * 0.625)
  for (let i = 0; i < count; i++) {
    const theta = i * goldenAngle
    if (i < innerCount) {
      // Core solar disc + tight penumbra (0.18° .. 1.05°): keeps barrier contact crisp.
      const t = (i + 0.5) / innerCount
      const r = THREE.MathUtils.degToRad(0.18 + 0.87 * Math.sqrt(t))
      out.push({
        dx: Math.cos(theta) * Math.tan(r),
        dy: Math.sin(theta) * Math.tan(r),
        weight: 1.0,
      })
    } else {
      // Outer atmospheric aureole (1.15° .. 2.25°): softens high gantries, stands & foliage.
      const t = (i - innerCount + 0.5) / Math.max(1, count - innerCount)
      const r = THREE.MathUtils.degToRad(1.15 + 1.1 * Math.sqrt(t))
      out.push({
        dx: Math.cos(theta) * Math.tan(r),
        dy: Math.sin(theta) * Math.tan(r),
        weight: 0.42,
      })
    }
  }
  return out
}

const SOLAR_SAMPLES = buildSolarConeSamples(AREA_SUN_SAMPLES)

/** Pre-bakes 16-sample solar-disc contact-hardening penumbra coverage into the shadow atlas color channel while keeping center-ray depth for 3D receivers. */
export class VergeShadow {
  readonly enabled = { value: false }
  /** Angular cone multiplier: 1.0 for clear sun, wider for overcast/rain sky diffusion. */
  coneScale = 1.0
  private readonly ground = new THREE.Scene()
  private readonly groundReceiver = new THREE.Scene()
  private readonly materials = new Set<THREE.Material>()
  private readonly blocked = new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide,
    depthFunc: THREE.GreaterDepth,
    depthWrite: false,
    toneMapped: false,
  })
  private readonly groundDepthMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    side: THREE.DoubleSide,
  })

  constructor(roots: readonly THREE.Object3D[]) {
    const casterMaterials = new Set<THREE.Material>()
    for (const root of roots) {
      root.updateMatrixWorld(true)
      root.traverseVisible((mesh) => {
        if (!(mesh instanceof THREE.Mesh)) return
        if (mesh.castShadow) {
          for (const material of [mesh.material].flat()) {
            casterMaterials.add(material)
          }
          return
        }
        if (!isGroundCorridorMesh(mesh)) return
        if (mesh instanceof THREE.InstancedMesh && mesh.count === 0) return
        for (const material of [mesh.material].flat()) {
          this.materials.add(material)
        }
        const makeProxy = (mat: THREE.Material) => {
          const proxy =
            mesh instanceof THREE.InstancedMesh
              ? new THREE.InstancedMesh(mesh.geometry, mat, mesh.count)
              : new THREE.Mesh(mesh.geometry, mat)
          if (
            proxy instanceof THREE.InstancedMesh &&
            mesh instanceof THREE.InstancedMesh
          ) {
            proxy.instanceMatrix = mesh.instanceMatrix
          }
          proxy.matrix.copy(mesh.matrixWorld)
          proxy.matrixAutoUpdate = false
          return proxy
        }
        this.ground.add(makeProxy(this.blocked))
        this.groundReceiver.add(makeProxy(this.groundDepthMat))
      })
    }
    for (const material of casterMaterials) this.materials.delete(material)
  }

  appliesTo(material: THREE.Material) {
    return this.materials.has(material)
  }

  createPass(
    renderer: THREE.WebGLRenderer,
    tile: number,
    overviewSize: number,
    sunDirection: THREE.Vector3,
    sceneCenter: THREE.Vector3,
    sceneRadius: number,
  ) {
    const detailMax = tile * 2
    const superScale =
      detailMax * 2 <= renderer.capabilities.maxTextureSize ? 2 : 1
    const maxSide = Math.max(detailMax, overviewSize)
    if (
      !this.materials.size ||
      maxSide > renderer.capabilities.maxTextureSize
    ) {
      return
    }

    const centerScratchSize = Math.max(detailMax * superScale, overviewSize)
    const centerScratch = new THREE.WebGLRenderTarget(
      centerScratchSize,
      centerScratchSize,
      {
        format: THREE.RedFormat,
        depthTexture: new THREE.DepthTexture(
          centerScratchSize,
          centerScratchSize,
          THREE.UnsignedIntType,
        ),
      },
    )

    const groundDepthTex = new THREE.DepthTexture(
      maxSide,
      maxSide,
      THREE.UnsignedIntType,
    )
    groundDepthTex.minFilter = groundDepthTex.magFilter = THREE.NearestFilter
    const groundRT = new THREE.WebGLRenderTarget(maxSide, maxSide, {
      format: THREE.RedFormat,
      depthTexture: groundDepthTex,
    })

    const tiltedDepthTex = new THREE.DepthTexture(
      maxSide,
      maxSide,
      THREE.UnsignedIntType,
    )
    tiltedDepthTex.compareFunction = THREE.LessEqualCompare
    tiltedDepthTex.minFilter = tiltedDepthTex.magFilter = THREE.LinearFilter
    const tiltedRT = new THREE.WebGLRenderTarget(maxSide, maxSide, {
      format: THREE.RedFormat,
      depthTexture: tiltedDepthTex,
    })

    const accumRT = new THREE.WebGLRenderTarget(maxSide, maxSide, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    })

    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(centerScratch)
    const gl = renderer.getContext()
    const okCenter =
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    renderer.setRenderTarget(tiltedRT)
    const okTilted =
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    renderer.setRenderTarget(accumRT)
    const okAccum =
      gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
    renderer.setRenderTarget(previous)

    if (!okCenter || !okTilted || !okAccum) {
      centerScratch.dispose()
      groundRT.dispose()
      groundDepthTex.dispose()
      tiltedRT.dispose()
      tiltedDepthTex.dispose()
      accumRT.dispose()
      return
    }

    const reprojMatrix = new THREE.Matrix4()
    const accumViewportSize = new THREE.Vector2(tile, tile)
    const tiltedAtlasRatio = new THREE.Vector2(1, 1)
    const sampleWeight = { value: 1 }
    const sampleBias = { value: 0.0005 }

    const accumMat = new THREE.ShaderMaterial({
      uniforms: {
        uGroundDepth: { value: groundDepthTex },
        uTiltedDepth: { value: tiltedDepthTex },
        uReproj: { value: reprojMatrix },
        uTilePixels: { value: accumViewportSize },
        uTiltedRatio: { value: tiltedAtlasRatio },
        uWeight: sampleWeight,
        uBias: sampleBias,
      },
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader:
        'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform highp sampler2D uGroundDepth;
        uniform highp sampler2DShadow uTiltedDepth;
        uniform mat4 uReproj;
        uniform vec2 uTilePixels;
        uniform vec2 uTiltedRatio;
        uniform float uWeight;
        uniform float uBias;
        void main() {
          ivec2 px = ivec2(gl_FragCoord.xy);
          float zG = texelFetch(uGroundDepth, px, 0).r;
          if (zG >= 0.99999) {
            gl_FragColor = vec4(0.0);
            return;
          }
          vec2 uv = (vec2(px) + 0.5) / uTilePixels;
          vec4 clip = uReproj * vec4(uv * 2.0 - 1.0, zG * 2.0 - 1.0, 1.0);
          vec3 ndc = clip.xyz / max(clip.w, 1e-5);
          vec3 p = ndc * 0.5 + 0.5;
          float blocked = 0.0;
          if (all(greaterThan(p, vec3(0.001))) && all(lessThan(p, vec3(0.999)))) {
            vec2 atlasUv = p.xy * uTiltedRatio;
            float lit = texture(uTiltedDepth, vec3(atlasUv, p.z - uBias));
            blocked = 1.0 - lit;
          }
          gl_FragColor = vec4(blocked * uWeight, 0.0, 0.0, 1.0);
        }`,
    })

    const targetOrigin = new THREE.Vector2()
    const totalWeightUniform = { value: 1 }
    const activeSuperScale = { value: superScale }
    const resolveMat = new THREE.ShaderMaterial({
      uniforms: {
        uCenterCoverage: { value: centerScratch.texture },
        uCenterDepths: { value: centerScratch.depthTexture },
        uAreaAccum: { value: accumRT.texture },
        uOrigin: { value: targetOrigin },
        uNorm: totalWeightUniform,
        uSuper: activeSuperScale,
      },
      depthFunc: THREE.AlwaysDepth,
      toneMapped: false,
      vertexShader:
        'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform highp sampler2D uCenterCoverage;
        uniform highp sampler2D uCenterDepths;
        uniform highp sampler2D uAreaAccum;
        uniform vec2 uOrigin;
        uniform float uNorm;
        uniform int uSuper;
        void main() {
          ivec2 localPx = ivec2(gl_FragCoord.xy - uOrigin);
          ivec2 base = localPx * uSuper;
          float centerBlocked = 0.0;
          if (uSuper == 2) {
            for (int y = 0; y < 2; ++y) {
              for (int x = 0; x < 2; ++x) {
                centerBlocked += texelFetch(uCenterCoverage, base + ivec2(x, y), 0).r;
              }
            }
            centerBlocked *= 0.25;
          } else {
            centerBlocked = texelFetch(uCenterCoverage, base, 0).r;
          }
          float areaBlocked = texelFetch(uAreaAccum, localPx, 0).r;
          float combined = clamp((centerBlocked * 1.15 + areaBlocked) * uNorm, 0.0, 1.0);
          gl_FragColor = vec4(combined, 0.0, 0.0, 1.0);
          gl_FragDepth = texelFetch(uCenterDepths, base + ivec2(uSuper / 2), 0).r;
        }`,
    })

    const quad = new FullScreenQuad(resolveMat)
    const prevClear = new THREE.Color()

    const sunDir = sunDirection.clone().normalize()
    const upRef =
      Math.abs(sunDir.y) > 0.92
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(0, 1, 0)
    const sunRight = new THREE.Vector3().crossVectors(upRef, sunDir).normalize()
    const sunUp = new THREE.Vector3().crossVectors(sunDir, sunRight).normalize()
    const tiltedCam = new THREE.OrthographicCamera()
    const centerVP = new THREE.Matrix4()
    const invCenterVP = new THREE.Matrix4()
    const tiltedVP = new THREE.Matrix4()
    const tiltedDir = new THREE.Vector3()
    const slabCorner = new THREE.Vector3()
    const fitTilted = new THREE.Box3()

    let totalW = 1.15
    for (const s of SOLAR_SAMPLES) totalW += s.weight
    totalWeightUniform.value = 1 / totalW

    const coneScale = this.coneScale

    return {
      draw: (
        scene: THREE.Scene,
        camera: THREE.OrthographicCamera,
        target: THREE.WebGLRenderTarget,
      ) => {
        const { x, y, z: side } = target.viewport
        const curSuper = side <= detailMax ? superScale : 1
        activeSuperScale.value = curSuper
        const superSide = side * curSuper
        const prevAlpha = renderer.getClearAlpha()
        renderer.getClearColor(prevClear)
        renderer.setClearColor(0, 0)

        // 1. Center sun pass (exact center depth for cars/walls + supersampled contact).
        centerScratch.viewport.set(0, 0, superSide, superSide)
        centerScratch.scissor.copy(centerScratch.viewport)
        centerScratch.scissorTest = true
        renderer.setRenderTarget(centerScratch)
        renderer.clear(true, true, false)
        renderer.render(scene, camera)
        renderer.render(this.ground, camera)

        // 2. Ground receiver depth pass in center light-space.
        groundRT.viewport.set(0, 0, side, side)
        groundRT.scissor.copy(groundRT.viewport)
        groundRT.scissorTest = true
        renderer.setRenderTarget(groundRT)
        renderer.clear(false, true, false)
        renderer.render(this.groundReceiver, camera)

        // 3. Accumulate 16 solar-disc & corona cone samples in 3D light space.
        accumRT.viewport.set(0, 0, side, side)
        accumRT.scissor.copy(accumRT.viewport)
        accumRT.scissorTest = true
        renderer.setRenderTarget(accumRT)
        renderer.clear(true, false, false)

        centerVP.multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        )
        invCenterVP.copy(centerVP).invert()
        accumViewportSize.set(side, side)
        tiltedAtlasRatio.set(side / maxSide, side / maxSide)

        const pitch = (camera.right - camera.left) / Math.max(1, side)
        const depthRange = Math.max(1, camera.far - camera.near)
        sampleBias.value = Math.max(0.025, pitch * 0.42) / depthRange

        // Active world slab of this tile (excludes the 150 m upper caster headroom).
        const zFrontView = -camera.near
        const zBackView = -Math.max(camera.near + 20, camera.far - 135)

        for (const s of SOLAR_SAMPLES) {
          tiltedDir
            .copy(sunDir)
            .addScaledVector(sunRight, s.dx * coneScale)
            .addScaledVector(sunUp, s.dy * coneScale)
            .normalize()

          tiltedCam.position
            .copy(sceneCenter)
            .addScaledVector(tiltedDir, sceneRadius + 20)
          tiltedCam.lookAt(sceneCenter)
          tiltedCam.updateMatrixWorld(true)

          fitTilted.makeEmpty()
          for (const cx of [camera.left, camera.right]) {
            for (const cy of [camera.bottom, camera.top]) {
              for (const cz of [zFrontView, zBackView]) {
                slabCorner
                  .set(cx, cy, cz)
                  .applyMatrix4(camera.matrixWorld)
                  .applyMatrix4(tiltedCam.matrixWorldInverse)
                fitTilted.expandByPoint(slabCorner)
              }
            }
          }

          const margin = 1.8 * coneScale
          tiltedCam.left = fitTilted.min.x - margin
          tiltedCam.right = fitTilted.max.x + margin
          tiltedCam.bottom = fitTilted.min.y - margin
          tiltedCam.top = fitTilted.max.y + margin
          tiltedCam.near = camera.near
          tiltedCam.far = camera.far
          tiltedCam.updateProjectionMatrix()

          tiltedRT.viewport.set(0, 0, side, side)
          tiltedRT.scissor.copy(tiltedRT.viewport)
          tiltedRT.scissorTest = true
          renderer.setRenderTarget(tiltedRT)
          renderer.clear(false, true, false)
          renderer.render(scene, tiltedCam)

          tiltedVP.multiplyMatrices(
            tiltedCam.projectionMatrix,
            tiltedCam.matrixWorldInverse,
          )
          reprojMatrix.multiplyMatrices(tiltedVP, invCenterVP)
          sampleWeight.value = s.weight

          renderer.setRenderTarget(accumRT)
          quad.material = accumMat
          quad.render(renderer)
        }

        // 4. Write normalized soft-penumbra coverage + exact center depth into atlas tile.
        targetOrigin.set(x, y)
        renderer.setRenderTarget(target)
        quad.material = resolveMat
        quad.render(renderer)
        renderer.setClearColor(prevClear, prevAlpha)
      },
      dispose() {
        centerScratch.dispose()
        groundRT.dispose()
        groundDepthTex.dispose()
        tiltedRT.dispose()
        tiltedDepthTex.dispose()
        accumRT.dispose()
        accumMat.dispose()
        resolveMat.dispose()
        quad.dispose()
      },
    }
  }

  dispose() {
    this.blocked.dispose()
    this.groundDepthMat.dispose()
  }
}
