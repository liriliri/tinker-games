import { ChassisBatches } from './chassisBatches'
import type { OpponentCar } from '../car/opponents'
import { SHORT_GRASS_LOD_GLSL } from 'tinker-share/scenes/track/world/parts/vergeGrass'
import { TERRAIN_DETAIL_DISTANCE } from 'tinker-share/scenes/track/world/terrainLod'
import type { GpuProfile } from 'tinker-share/lib/debug'
import { createGradeLut } from './textures/lookOptions'
import { assets } from 'tinker-share/lib/models/assets'
import type { QualityTier } from './quality'
import { lensDirt } from 'tinker-share/textures/masks/lensDirt'
/** Post stack: HDR target, bloom, DOF, motion blur, TAA and the grade. */
import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { SpatialAA, taaJitter } from 'tinker-share/lib/antiAliasing'
import type { AntiAliasing } from './quality'
import { excludeFromMirror, RoadMirror } from './roadMirror'
import type { Circuit } from 'tinker-share/scenes/track/circuit'
import { clamp } from 'tinker-share/lib/math'
import {
  BLOOM_DOWN_FRAG,
  BLOOM_PREFILTER_FRAG,
  BLOOM_UP_FRAG,
  BOKEH_FRAG,
  COC_FRAG,
  COMPOSITE_FRAG,
  DOF_COMPOSITE_FRAG,
  FINISH_FRAG,
  GBUFFER_FRAG,
  GBUFFER_VERT,
  MOTION_BLUR_FRAG,
  NEIGHBOUR_MAX_FRAG,
  QUAD_VERT,
  RESOLVE_FRAG,
  ROAD_REFLECTION_COMPOSITE_FRAG as roadReflectionCompositeFrag,
  TILE_MAX_FRAG,
} from 'tinker-share/shaders/postprocessing/formulaPostfx'

const ROAD_MARKINGS = new Set(['TrackLines', 'StartLine', 'GridBoxes'])

interface QualityTierConfig {
  aoSamples: number
  bloomLevels: number
  taa: boolean
  smaa: boolean
  motionBlur: boolean
  farDof: boolean
  reducedEffects?: boolean
}

/** Each tier fully overrides every cost-bearing knob. */
const QUALITY_TIERS: Record<QualityTier, QualityTierConfig> = {
  ultra: {
    aoSamples: 0,
    bloomLevels: 4,
    taa: true,
    reducedEffects: true,
    smaa: false,
    motionBlur: false,
    farDof: false,
  },
  high: {
    aoSamples: 10,
    bloomLevels: 5,
    taa: true,
    smaa: true,
    motionBlur: true,
    farDof: true,
  },
  medium: {
    aoSamples: 4,
    bloomLevels: 5,
    taa: true,
    smaa: false,
    motionBlur: false,
    farDof: false,
  },
  low: {
    aoSamples: 0,
    bloomLevels: 4,
    taa: false,
    smaa: true,
    motionBlur: false,
    farDof: false,
  },
}

interface BloomSettings {
  enabled: boolean
  strength: number
  radius: number
  threshold: number
  knee: number
  clamp: number
  scatter: number
  dirt: number
}

interface ContactAoSettings {
  enabled: boolean
  radius: number
  strength: number
  far: number
  maxPx: number
}

interface AoSettings {
  enabled: boolean
  intensity: number
  radius: number
  samples: number
  thickness: number
  distanceFallOff: number
  contact: ContactAoSettings
  shadowGuard: number
}

interface FarFieldDofSettings {
  enabled: boolean
  coc: number
  start: number
  end: number
  heroCoc: number
  heroStart: number
}

interface DofSettings {
  enabled: boolean
  focus: number
  aperture: number
  maxblur: number
  bokehScale: number
  nearGuard: number
  farField: FarFieldDofSettings
}

interface MotionBlurSettings {
  enabled: boolean
  strength: number
  maxStrength: number
  shutter: number
  shutterTrim: number
  maxPixelsFrac: number
  nearFactor: number
  farFactor: number
  gradeNear: number
  gradeFar: number
  radialMaxFrac: number
  radialFarFactor: number
  egoVel: number
  egoNear: number
  depthGuard: number
  spinMaxPx: number
  preserve: number
}

interface TaaSettings {
  enabled: boolean
  blend: number
  jitter: number
  clampScale: number
}

interface CdlSettings {
  slope: number[]
  offset: number[]
  power: number[]
}

interface PostFXSettings {
  bloom: BloomSettings
  ao: AoSettings
  dof: DofSettings
  motionBlur: MotionBlurSettings
  taa: TaaSettings
  aberration: number
  distortion: number
  vignette: number
  grain: number
  sharpen: number
  flare: number
  lutMix: number
  saturation: number
  exposureTrim: number
  smaa: boolean
  cdl: CdlSettings
  highlightRolloff: number
}

interface PostFXOptions {
  renderRoadReflection: (camera: THREE.PerspectiveCamera, scale: number) => void
  circuit: Circuit
  quality?: QualityTier
}

type PostFXEnableKey =
  'ao' | 'dof' | 'bloom' | 'smaa' | 'look' | 'preGrade' | 'taa' | 'motionBlur'

interface AlphaMaskedMaterial extends THREE.Material {
  alphaMap?: THREE.Texture | null
  map?: THREE.Texture | null
}

interface RenderableObject extends THREE.Object3D {
  isMesh?: boolean
  isInstancedMesh?: boolean
  isPoints?: boolean
  isLine?: boolean
  isSprite?: boolean
}

const halfTargetSize = (n: number): number => Math.max(2, Math.floor(n / 2))
const tileTargetSize = (n: number, tile: number): number =>
  Math.max(1, Math.ceil(n / tile))
const bloomTargetSize = (n: number, level: number): number =>
  Math.max(2, Math.floor(n / 2 ** (level + 1)))

export class PostFX {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  time: number
  frameIndex: number
  width: number
  height: number
  settings: PostFXSettings

  readonly surfaceBounds: {
    mesh: THREE.Mesh
    box: THREE.Box3
    fine: THREE.BufferGeometry
    coarse?: THREE.BufferGeometry
  }[] = []
  private readonly surfaceFrustum = new THREE.Frustum()
  private readonly surfaceViewProjection = new THREE.Matrix4()
  private readonly hiddenSurfaces: THREE.Mesh[] = []
  private readonly coarseTerrain: {
    mesh: THREE.Mesh
    fine: THREE.BufferGeometry
  }[] = []

  private cullSurfaces(): void {
    if (this.surfaceBounds.length === 0) return
    this.surfaceViewProjection.multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    )
    this.surfaceFrustum.setFromProjectionMatrix(
      this.surfaceViewProjection,
      this.camera.coordinateSystem,
    )
    for (const tile of this.surfaceBounds) {
      const { mesh, box, coarse } = tile
      // An off-screen dynamic caster can still shade the visible road.
      if (!mesh.visible || mesh.castShadow) continue
      if (!this.surfaceFrustum.intersectsBox(box)) {
        mesh.visible = false
        this.hiddenSurfaces.push(mesh)
      } else if (
        coarse &&
        box.distanceToPoint(this.camera.position) > TERRAIN_DETAIL_DISTANCE
      ) {
        mesh.geometry = coarse
        this.coarseTerrain.push(tile)
      }
    }
  }

  private restoreSurfaces(): void {
    for (const mesh of this.hiddenSurfaces) mesh.visible = true
    this.hiddenSurfaces.length = 0
    for (const { mesh, fine } of this.coarseTerrain) mesh.geometry = fine
    this.coarseTerrain.length = 0
  }

  depthTexture!: THREE.DepthTexture
  gbuffer!: THREE.WebGLRenderTarget
  normalTexture!: THREE.Texture
  velocityTexture!: THREE.Texture
  sceneRT!: THREE.WebGLRenderTarget
  hdrA!: THREE.WebGLRenderTarget
  hdrB!: THREE.WebGLRenderTarget
  history!: THREE.WebGLRenderTarget[]
  historyIndex!: number
  historyValid!: boolean
  cocRT!: THREE.WebGLRenderTarget
  bokehRT!: THREE.WebGLRenderTarget
  tile!: number
  tileRTx!: THREE.WebGLRenderTarget
  tileRT!: THREE.WebGLRenderTarget
  neighbourRT!: THREE.WebGLRenderTarget
  bloomLevels!: number
  bloomRT!: THREE.WebGLRenderTarget[]
  ldrA!: THREE.WebGLRenderTarget
  ldrB!: THREE.WebGLRenderTarget

  quad!: FullScreenQuad
  _sharedGB!: {
    uCurrViewProj: { value: THREE.Matrix4 }
    uPrevViewProj: { value: THREE.Matrix4 }
  }
  _gbMaterials!: Map<string, THREE.ShaderMaterial>
  _swapped!: (THREE.Mesh | THREE.Material)[]
  _hidden!: THREE.Object3D[]
  aoPass!: GTAOPass
  private readonly spatialAA = new SpatialAA()
  resolveMat!: THREE.ShaderMaterial
  cocMat!: THREE.ShaderMaterial
  bokehMat!: THREE.ShaderMaterial
  dofCompMat!: THREE.ShaderMaterial
  tileMat!: THREE.ShaderMaterial
  neighbourMat!: THREE.ShaderMaterial
  motionMat!: THREE.ShaderMaterial
  bloomPreMat!: THREE.ShaderMaterial
  bloomDownMat!: THREE.ShaderMaterial
  bloomUpMat!: THREE.ShaderMaterial
  lut!: THREE.Data3DTexture
  dirt!: THREE.DataTexture
  compositeMat!: THREE.ShaderMaterial
  finishMat!: THREE.ShaderMaterial
  private aaMode: AntiAliasing = 'auto'
  private tier: QualityTierConfig = QUALITY_TIERS.medium
  private readonly mirrorExclusions: THREE.Object3D[] = []
  private readonly chassis = new ChassisBatches()
  private readonly roadMirror: RoadMirror
  private roadReflectionCompositeMat!: THREE.ShaderMaterial
  private contactOnly = false
  private reducedEffects = false
  private readonly wetRoadMask = { value: false }
  rainGrade = false
  overcastGrade = false
  _enabled!: Record<PostFXEnableKey, boolean>
  _aoSamples?: number
  _aoRadius?: number
  _dofActive?: boolean
  _prevViewProj!: THREE.Matrix4
  _currViewProj!: THREE.Matrix4
  _unjitteredProj!: THREE.Matrix4
  _prevCamPos!: THREE.Vector3

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    opts: PostFXOptions,
  ) {
    this.roadMirror = new RoadMirror(opts.circuit, opts.renderRoadReflection)
    this.renderer = renderer
    this.scene = scene
    this.camera = camera
    this.time = 0
    this.frameIndex = 0

    const size = renderer.getSize(new THREE.Vector2())
    const dpr = renderer.getPixelRatio()
    this.width = Math.max(2, Math.floor(size.x * dpr))
    this.height = Math.max(2, Math.floor(size.y * dpr))

    /** Live tunables. Mutate freely; `applySettings()` pushes them to the GPU. */
    this.settings = {
      // Bloom is authored in exposed units: the prefilter shares the composite's exposure, so 1.0 is diffuse white after exposure and the threshold must sit above the tone-map shoulder. `scatter` is the per-mip upsample energy weight, and `clamp` a soft firefly ceiling.
      bloom: {
        enabled: true,
        strength: 0.8,
        radius: 0.85,
        threshold: 1.25,
        knee: 0.55,
        clamp: 6.0,
        scatter: 0.7,
        dirt: 0.1,
      },
      // `contact` is a tighter AO alongside GTAO: `radius` is in world metres (the 50-70 mm floor gap must read as contact, not ambient), `maxPx` caps the screen-space search, and `far` skips it once sub-pixel. `shadowGuard` limits AO in already-dark pixels, where 1.0 would turn a shadowed diffuser into a slab.
      ao: {
        enabled: true,
        intensity: 0.68,
        radius: 0.9,
        samples: 11,
        thickness: 0.55,
        distanceFallOff: 0.9,
        contact: {
          enabled: true,
          radius: 0.4,
          strength: 1.35,
          far: 40,
          maxPx: 56,
        },
        shadowGuard: 0.26,
      },
      // `farField` runs even with the thin lens off: `coc` is the full-res defocus in pixels at/after `end` metres, and `nearGuard` protects the cockpit halo closer than that many metres. The thin lens selects the stronger hero pair for photographic shots; onboard/chase cameras use the shallower gameplay pair.
      dof: {
        enabled: false,
        focus: 12,
        aperture: 0.0006,
        maxblur: 0.006,
        bokehScale: 1,
        nearGuard: 0.65,
        farField: {
          enabled: true,
          coc: 1.5,
          start: 120,
          end: 460,
          heroCoc: 2.6,
          heroStart: 55,
        },
      },
      // Smear limits are fractions of frame height graded by depth: `maxPixelsFrac` is the near-field ceiling, `radialMaxFrac` separately caps vanishing-point zoom, and near/far factors grade the ceiling from `gradeNear` to `gradeFar` metres. `shutterTrim` calibrates `engine.js`'s per-mode shutter angle, and `egoVel`/`egoNear` exempt pixels within `egoNear` metres whose own screen velocity is below `egoVel` px/frame.
      motionBlur: {
        enabled: true,
        strength: 0,
        maxStrength: 0.05,
        // Exposed shutter angle: the per-mode shutter from engine.js multiplied by this post-side trim.
        shutter: 0.5,
        shutterTrim: 1.0,
        // The far field must read fast, not soft: at racing speed distant motion is sub-pixel per 1/60 s frame, so the depth grade leaves only ~1.5 px past 60 m.
        maxPixelsFrac: 0.033,
        nearFactor: 1.0,
        farFactor: 0.05,
        gradeNear: 4.0,
        gradeFar: 60.0,
        radialMaxFrac: 0.012,
        radialFarFactor: 0.1,
        egoVel: 4.0,
        egoNear: 14.0,
        // `depthGuard` rejects taps whose depth differs from the local plane fit by more than this fraction of centre depth (0.055 is ~0.39 m at 7 m, scaling with distance). `spinMaxPx` caps rotation-only smear so tyre tread spins without losing its outline, and `preserve` folds along-streak samples back in to keep asphalt's low frequencies.
        depthGuard: 0.055,
        spinMaxPx: 24.0,
        preserve: 0.18,
      },
      taa: { enabled: true, blend: 0.9, jitter: 0.75, clampScale: 1.25 },
      aberration: 0.005,
      distortion: 0.022,
      vignette: 0.16,
      grain: 0.012,
      sharpen: 0.55,
      flare: 0.23,
      lutMix: 1.0,
      saturation: 1.0,
      exposureTrim: 1.0,
      smaa: true,
      // Neutral ASC CDL before ACES so low-albedo tyres, trees, and shaded car panels are never clipped before tone mapping.
      cdl: {
        slope: [1.0, 1.0, 1.0],
        offset: [0.0, 0.0, 0.0],
        power: [1.0, 1.0, 1.0],
      },
      highlightRolloff: 0.46,
    }

    this._buildTargets()
    this._buildPasses(opts)
    this.applySettings()
  }

  // -- resources -----------------------------------------------------------

  _hdrTarget(
    w: number,
    h: number,
    filter: THREE.MagnificationTextureFilter = THREE.LinearFilter,
  ): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      colorSpace: THREE.LinearSRGBColorSpace,
      minFilter: filter,
      magFilter: filter,
      depthBuffer: false,
      stencilBuffer: false,
    })
  }

  _ldrTarget(w: number, h: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(w, h, {
      type: THREE.UnsignedByteType,
      colorSpace: THREE.NoColorSpace,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      stencilBuffer: false,
    })
  }

  _gbufferDepth(w: number, h: number): THREE.DepthTexture {
    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType)
    depth.minFilter = THREE.NearestFilter
    depth.magFilter = THREE.NearestFilter
    return depth
  }

  _buildTargets(): void {
    const w = this.width,
      h = this.height

    this.depthTexture = this._gbufferDepth(w, h)

    // MRT: 0 = packed view normal, 1 = screen-space velocity (uv units).
    this.gbuffer = new THREE.WebGLRenderTarget(w, h, {
      count: 2,
      type: THREE.HalfFloatType,
      colorSpace: THREE.NoColorSpace,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture: this.depthTexture,
    })
    // Packed normals are bounded; velocity still needs signed half-float precision.
    this.normalTexture = this.gbuffer.textures[0]
    this.normalTexture.type = THREE.UnsignedByteType
    this.velocityTexture = this.gbuffer.textures[1]
    this.velocityTexture.format = THREE.RGFormat

    this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      colorSpace: THREE.LinearSRGBColorSpace,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    })

    this.hdrA = this._hdrTarget(w, h)
    this.hdrB = this._hdrTarget(w, h)
    this.history = [this._hdrTarget(w, h), this._hdrTarget(w, h)]
    this.historyIndex = 0
    this.historyValid = false

    const hw = halfTargetSize(w),
      hh = halfTargetSize(h)
    this.cocRT = this._hdrTarget(hw, hh)
    this.bokehRT = this._hdrTarget(hw, hh)

    // Tile size must cover half the longest smear the reconstruction filter can walk: the near-field ceiling plus radial zoom.
    this.tile = 32
    const tw = tileTargetSize(w, this.tile),
      th = tileTargetSize(h, this.tile)
    this.tileRTx = this._hdrTarget(tw, h, THREE.NearestFilter)
    this.tileRT = this._hdrTarget(tw, th, THREE.NearestFilter)
    this.neighbourRT = this._hdrTarget(tw, th, THREE.NearestFilter)

    this.bloomLevels = 6
    this.bloomRT = []
    for (let i = 0; i < this.bloomLevels; i++) {
      this.bloomRT.push(
        this._hdrTarget(bloomTargetSize(w, i), bloomTargetSize(h, i)),
      )
    }

    this.ldrA = this._ldrTarget(w, h)
    this.ldrB = this._ldrTarget(w, h)
  }

  _buildPasses(opts: PostFXOptions): void {
    const w = this.width,
      h = this.height
    this.quad = new FullScreenQuad(null as unknown as THREE.Material)

    this._sharedGB = {
      uCurrViewProj: { value: new THREE.Matrix4() },
      uPrevViewProj: { value: new THREE.Matrix4() },
    }
    this._gbMaterials = new Map()
    this._swapped = []
    this._hidden = []

    // Keep depth and normals at scene resolution for contact AO and TAA.
    this.aoPass = new GTAOPass(
      this.scene,
      this.camera,
      halfTargetSize(w),
      halfTargetSize(h),
    )
    this.aoPass.output = GTAOPass.OUTPUT.Off
    this.aoPass.setGBuffer(this.depthTexture, this.normalTexture)
    this.aoPass.updateGtaoMaterial({
      radius: 0.9,
      distanceExponent: 1.2,
      thickness: 0.55,
      scale: 1.0,
      samples: 11,
      distanceFallOff: 0.9,
      screenSpaceRadius: false,
    })
    // GTAO only darkens wheel arches and panel gaps, so 11 horizon samples and an 8-tap denoise suffice.
    this.aoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 3,
      samples: 8,
    })

    const mat = (
      fragmentShader: string,
      uniforms: Record<string, THREE.IUniform>,
      extra: THREE.ShaderMaterialParameters = {},
    ): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: QUAD_VERT,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
        ...extra,
      })

    this.roadReflectionCompositeMat = mat(roadReflectionCompositeFrag, {
      tScene: { value: this.sceneRT.texture },
      tDepth: { value: this.depthTexture },
      tNormal: { value: this.normalTexture },
      tReflection: { value: this.roadMirror.target.texture },
      uMirrorInverseDepth: { value: this.roadMirror.inverseDepth },
      tMirrorDepth: { value: this.roadMirror.target.depthTexture },
      uMirror: { value: this.roadMirror.projection },
      uPlane: { value: this.roadMirror.viewPlane },
      uInverseProjection: { value: this.camera.projectionMatrixInverse },
    })

    this.resolveMat = mat(
      RESOLVE_FRAG,
      {
        tCurrent: { value: null },
        tHistory: { value: null },
        tVelocity: { value: this.velocityTexture },
        tAO: { value: null },
        tNormal: { value: this.normalTexture },
        tDepth: { value: this.depthTexture },
        uNear: { value: 0.25 },
        uFar: { value: 6000 },
        uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
        uBlend: { value: 0.9 },
        uAO: { value: 0.85 },
        uClampScale: { value: 1.25 },
        uProjXY: { value: new THREE.Vector2(1, 1) },
        uContactRadius: { value: 0.3 },
        uContactStrength: { value: 1.0 },
        uContactMaxPx: { value: 48 },
        uContactFar: { value: 30 },
        uShadowGuard: { value: 0.45 },
        uInvViewProj: { value: new THREE.Matrix4() },
        uPrevVP: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() },
      },
      { defines: { USE_AO: '', USE_CONTACT: '' } },
    )

    this.cocMat = mat(COC_FRAG, {
      tDiffuse: { value: null },
      tDepth: { value: this.depthTexture },
      uNear: { value: 0.25 },
      uFar: { value: 6000 },
      uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
      uFocus: { value: 12 },
      uFocal: { value: 0.045 },
      uFStop: { value: 2.8 },
      uMaxCoC: { value: 16 },
      uThinLens: { value: 0 },
      uFarCoC: { value: 2.6 },
      uFarStart: { value: 55 },
      uFarEnd: { value: 420 },
      uNearGuard: { value: 0.65 },
    })
    this.bokehMat = mat(BOKEH_FRAG, {
      tDiffuse: { value: this.cocRT.texture },
      uTexel: { value: new THREE.Vector2(2 / w, 2 / h) },
      uMaxCoC: { value: 8 },
    })
    this.dofCompMat = mat(DOF_COMPOSITE_FRAG, {
      tDiffuse: { value: null },
      tBokeh: { value: this.bokehRT.texture },
      tDepth: { value: this.depthTexture },
      uNear: { value: 0.25 },
      uFar: { value: 6000 },
      uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
      uMaxCoC: { value: 16 },
      uFocus: { value: 12 },
      uFocal: { value: 0.045 },
      uFStop: { value: 2.8 },
      uThinLens: { value: 0 },
      uFarCoC: { value: 1.5 },
      uFarStart: { value: 120 },
      uFarEnd: { value: 460 },
      uNearGuard: { value: 0.65 },
    })

    this.tileMat = mat(TILE_MAX_FRAG, {
      tVelocity: { value: this.velocityTexture },
      uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
      uDir: { value: new THREE.Vector2(1, 0) },
      uSteps: { value: this.tile },
    })
    this.neighbourMat = mat(NEIGHBOUR_MAX_FRAG, {
      tTile: { value: this.tileRT.texture },
      uTexel: {
        value: new THREE.Vector2(1 / this.tileRT.width, 1 / this.tileRT.height),
      },
    })
    this.motionMat = mat(MOTION_BLUR_FRAG, {
      tDiffuse: { value: null },
      tVelocity: { value: this.velocityTexture },
      tNeighbour: { value: this.neighbourRT.texture },
      tDepth: { value: this.depthTexture },
      uNear: { value: 0.25 },
      uFar: { value: 6000 },
      uResolution: { value: new THREE.Vector2(w, h) },
      uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
      uScale: { value: 0.6 },
      uMaxPixelsFrac: { value: 0.055 },
      uNearFactor: { value: 1.0 },
      uFarFactor: { value: 0.18 },
      uGradeNear: { value: 4.0 },
      uGradeFar: { value: 40.0 },
      uRadialMaxFrac: { value: 0.02 },
      uRadialFarFactor: { value: 0.32 },
      uRadial: { value: 0 },
      uRadialCentre: { value: new THREE.Vector2(0.5, 0.5) },
      uJitter: { value: 0 },
      // Missing uniforms fail silently in three.js; without these the ego-subject branch always returned zero.
      uEgoVel: { value: 4.0 },
      uEgoNear: { value: 14.0 },
      uDepthGuard: { value: 0.055 },
      uSpinMaxPx: { value: 24.0 },
      uPreserve: { value: 0.18 },
    })

    this.bloomPreMat = mat(BLOOM_PREFILTER_FRAG, {
      tDiffuse: { value: null },
      uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
      uExposure: { value: 1 },
      uThreshold: { value: 1.25 },
      uKnee: { value: 0.55 },
      uClamp: { value: 6 },
    })
    this.bloomDownMat = mat(BLOOM_DOWN_FRAG, {
      tDiffuse: { value: null },
      uTexel: { value: new THREE.Vector2() },
    })
    this.bloomUpMat = mat(
      BLOOM_UP_FRAG,
      {
        tDiffuse: { value: null },
        uTexel: { value: new THREE.Vector2() },
        uRadius: { value: 1.0 },
        uScatter: { value: 0.7 },
      },
      { blending: THREE.AdditiveBlending, transparent: true },
    )

    this.lut = assets.texture('effects/grade', createGradeLut).clone()
    this.dirt = assets.texture('effects/lensDirt', lensDirt.create).clone()
    this.compositeMat = mat(COMPOSITE_FRAG, {
      tDiffuse: { value: null },
      tBloom: { value: this.bloomRT[0].texture },
      tDirt: { value: this.dirt },
      // Sample depth from the same pass as the color being graded.
      tDepth: { value: this.sceneRT.depthTexture },
      uLut: { value: this.lut },
      uNear: { value: 0.25 },
      uFar: { value: 6000 },
      uExposure: { value: 1 },
      uBloom: { value: 0.19 },
      uDirt: { value: 0.1 },
      uAberration: { value: 0.0016 },
      uDistortion: { value: 0.02 },
      uSunScreen: { value: new THREE.Vector3(0.5, 0.5, 0) },
      uFlare: { value: this.settings.flare },
      uAspect: { value: w / h },
      uLutSize: { value: 32 },
      uLutMix: { value: 1 },
      uSaturation: { value: 1 },
      uRainGrade: { value: false },
      uRainSoftFocus: { value: true },
      uOvercastGrade: { value: false },
      uSlope: { value: new THREE.Vector3(1, 1, 1) },
      uOffset: { value: new THREE.Vector3(0, 0, 0) },
      uPower: { value: new THREE.Vector3(1, 1, 1) },
      uHighlightRolloff: { value: 0.35 },
    })

    const lensUniforms = {
      uTime: { value: 0 },
      uAspect: { value: w / h },
      uLensRain: { value: 0 },
      uWetVisor: { value: false },
      uLensAirflow: { value: 0 },
    }
    this.finishMat = mat(FINISH_FRAG, {
      tDiffuse: { value: null },
      uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
      uSharpen: { value: 0.55 },
      uVignette: { value: 0.3 },
      uGrain: { value: 0.03 },
      uGrainScale: { value: 1 },
      ...lensUniforms,
    })

    // Gate for `enable()` and engine debug flags: both this toggle and the matching `settings.*.enabled` must be on.
    this._enabled = {
      ao: true,
      dof: true,
      bloom: true,
      smaa: true,
      look: true,
      preGrade: true,
      taa: true,
      motionBlur: true,
    }
    if (opts.quality) this.setQuality(opts.quality)

    this._prevViewProj = new THREE.Matrix4()
    this._currViewProj = new THREE.Matrix4()
    this._unjitteredProj = new THREE.Matrix4()
    this._prevCamPos = new THREE.Vector3(1e9, 1e9, 1e9)
  }

  // -- public API ----------------------------------------------------------

  /** Enable/disable a pass: 'ao' | 'dof' | 'bloom' | 'smaa' | 'look' | 'preGrade' | 'taa' | 'motionBlur'. */
  enable(name: string, on: boolean): this {
    if (name in this._enabled) this._enabled[name as PostFXEnableKey] = !!on
    if (name === 'ao') this.settings.ao.enabled = !!on
    else if (name === 'dof') this.settings.dof.enabled = !!on
    else if (name === 'bloom') this.settings.bloom.enabled = !!on
    else if (name === 'taa') this.settings.taa.enabled = !!on
    else if (name === 'motionBlur') this.settings.motionBlur.enabled = !!on
    else if (name === 'smaa') this.settings.smaa = !!on
    if (name === 'taa') this.historyValid = false
    this.applySettings()
    return this
  }

  setAntiAliasing(mode: AntiAliasing): void {
    this.aaMode = mode
    const taa = mode === 'auto' ? this.tier.taa : mode === 'taa'
    const smaa = mode === 'auto' ? this.tier.smaa : mode === 'smaa'
    this.settings.taa.enabled = this._enabled.taa = taa
    this.settings.smaa = this._enabled.smaa = smaa
    if (!smaa) this.spatialAA.dispose()
    const fxaa = mode === 'fxaa'
    if (fxaa !== (this.finishMat.defines.USE_FXAA !== undefined)) {
      if (fxaa) this.finishMat.defines.USE_FXAA = ''
      else delete this.finishMat.defines.USE_FXAA
      this.finishMat.needsUpdate = true
    }
    this.resetHistory()
    this.applySettings()
  }

  setQuality(name: string): this {
    const t = (QUALITY_TIERS as Record<string, QualityTierConfig | undefined>)[
      name
    ]
    if (!t) return this
    this.roadMirror.scale = name === 'low' ? 0.35 : 0.5
    this.settings.ao.enabled = t.aoSamples > 0
    this.settings.ao.samples = Math.max(4, t.aoSamples)
    this.tier = t
    this.settings.motionBlur.enabled = t.motionBlur
    if (this.settings.dof.farField)
      this.settings.dof.farField.enabled = t.farDof !== false
    this.bloomLevels = Math.min(this.bloomRT.length, t.bloomLevels)
    this.reducedEffects = !!t.reducedEffects
    this._enabled.dof = !this.reducedEffects
    this._enabled.motionBlur = t.motionBlur
    this._enabled.ao = t.aoSamples > 0
    this.contactOnly = name === 'ultra'
    this.setAntiAliasing(this.aaMode)
    return this
  }

  /** Per-level weight of the additive upsample chain, clamped to stay stable. */
  _bloomScatter(): number {
    return THREE.MathUtils.clamp(this.settings.bloom.scatter ?? 0.7, 0.0, 0.92)
  }

  /** The additive upsample chain would otherwise amplify energy with its level count; weighting each level by `k` and multiplying by `1 - k` cancels the geometric sum `1 / (1 - k)`, keeping the chain energy-preserving so `bloom.strength` is the fraction of thresholded energy scattered back. */
  _bloomGain(): number {
    const k = this._bloomScatter()
    return (this.settings.bloom.strength ?? 0.6) * (1 - k)
  }

  applySettings(): this {
    const s = this.settings
    const w = this.width,
      h = this.height

    this.bloomPreMat.uniforms.uThreshold.value = s.bloom.threshold
    this.bloomPreMat.uniforms.uKnee.value = Math.max(0.05, s.bloom.knee ?? 0.55)
    this.bloomPreMat.uniforms.uClamp.value = Math.max(1.0, s.bloom.clamp ?? 6)
    this.bloomUpMat.uniforms.uRadius.value =
      0.55 + (s.bloom.radius ?? 0.85) * 1.1
    this.bloomUpMat.uniforms.uScatter.value = this._bloomScatter()
    this.compositeMat.uniforms.uBloom.value = s.bloom.enabled
      ? this._bloomGain()
      : 0
    this.compositeMat.uniforms.uDirt.value = s.bloom.dirt ?? 0.1

    this.aoPass.enabled = s.ao.enabled && this._enabled.ao
    this.resolveMat.uniforms.uAO.value = s.ao.intensity
    if (this._aoSamples !== s.ao.samples || this._aoRadius !== s.ao.radius) {
      this._aoSamples = s.ao.samples
      this._aoRadius = s.ao.radius
      this.aoPass.updateGtaoMaterial({
        radius: s.ao.radius,
        samples: s.ao.samples,
        thickness: s.ao.thickness ?? 0.55,
        distanceFallOff: s.ao.distanceFallOff ?? 0.9,
        distanceExponent: 1.2,
        scale: 1.0,
        screenSpaceRadius: false,
      })
    }
    const hasAO = this.resolveMat.defines.USE_AO !== undefined
    if (hasAO !== this.aoPass.enabled) {
      if (this.aoPass.enabled) this.resolveMat.defines.USE_AO = ''
      else delete this.resolveMat.defines.USE_AO
      this.resolveMat.needsUpdate = true
    }

    const ct = s.ao.contact ?? {}
    const ctOn = ct.enabled !== false && (this._enabled.ao || this.contactOnly)
    const ru = this.resolveMat.uniforms
    ru.uContactRadius.value = Math.max(0.05, ct.radius ?? 0.3)
    ru.uContactStrength.value = Math.max(0, ct.strength ?? 1.15)
    ru.uContactFar.value = Math.max(1, ct.far ?? 30)
    ru.uContactMaxPx.value = Math.max(4, ct.maxPx ?? 48)
    ru.uShadowGuard.value = clamp(s.ao.shadowGuard ?? 0.45, 0, 1)
    const hasCT = this.resolveMat.defines.USE_CONTACT !== undefined
    if (hasCT !== ctOn) {
      if (ctOn) this.resolveMat.defines.USE_CONTACT = ''
      else delete this.resolveMat.defines.USE_CONTACT
      this.resolveMat.needsUpdate = true
    }
    this._updateDof()

    const mb = s.motionBlur
    const m = this.motionMat.uniforms
    m.uScale.value = mb.shutter * (mb.shutterTrim ?? 1)
    m.uMaxPixelsFrac.value = mb.maxPixelsFrac ?? 0.055
    m.uNearFactor.value = mb.nearFactor ?? 1.0
    m.uFarFactor.value = mb.farFactor ?? 0.18
    m.uGradeNear.value = mb.gradeNear ?? 4.0
    m.uGradeFar.value = mb.gradeFar ?? 40.0
    m.uRadialMaxFrac.value = mb.radialMaxFrac ?? 0.02
    m.uRadialFarFactor.value = mb.radialFarFactor ?? 0.32
    m.uRadial.value = mb.enabled ? mb.strength : 0
    m.uEgoVel.value = Math.max(0.5, mb.egoVel ?? 4.0)
    m.uEgoNear.value = Math.max(1.0, mb.egoNear ?? 14.0)
    m.uDepthGuard.value = Math.max(0.005, mb.depthGuard ?? 0.055)
    m.uSpinMaxPx.value = Math.max(2.0, mb.spinMaxPx ?? 24.0)
    m.uPreserve.value = clamp(mb.preserve ?? 0.18, 0, 0.6)

    this.resolveMat.uniforms.uBlend.value =
      s.taa.enabled && this._enabled.taa ? s.taa.blend : 0
    this.resolveMat.uniforms.uClampScale.value = s.taa.clampScale

    const c = this.compositeMat.uniforms
    const lensDistortion = this._enabled.preGrade && !this.reducedEffects
    c.uAberration.value = lensDistortion ? s.aberration : 0
    c.uDistortion.value = lensDistortion ? s.distortion : 0
    c.uFlare.value = this._enabled.look && !this.reducedEffects ? s.flare : 0
    c.uLutMix.value = this._enabled.look ? s.lutMix : 0
    c.uRainSoftFocus.value = !this.reducedEffects
    c.uHighlightRolloff.value = s.highlightRolloff
    c.uSlope.value.fromArray(s.cdl.slope)
    c.uOffset.value.fromArray(s.cdl.offset)
    c.uPower.value.fromArray(s.cdl.power)
    c.uAspect.value = w / h

    const f = this.finishMat.uniforms
    f.uSharpen.value = s.sharpen
    f.uGrain.value = this._enabled.look ? s.grain : 0
    f.uAspect.value = w / h

    return this
  }

  /** Thin-lens DOF from legacy BokehPass-style knobs; it depends on live camera FOV, so it refreshes every frame. */
  _updateDof(): void {
    const s = this.settings.dof
    const u = this.cocMat.uniforms
    const fov = THREE.MathUtils.degToRad(this.camera.fov ?? 50)
    const ff = s.farField ?? {}
    const thin = !!(s.enabled && this._enabled.dof)
    const farOn = ff.enabled !== false && this._enabled.dof
    const farCoC = farOn
      ? Math.max(0, (thin ? (ff.heroCoc ?? ff.coc) : ff.coc) ?? 1.5)
      : 0
    const farStart = (thin ? (ff.heroStart ?? ff.start) : ff.start) ?? 120

    u.uFocus.value = Math.max(0.2, s.focus)
    u.uFocal.value = 0.012 / Math.tan(fov * 0.5)
    u.uFStop.value = THREE.MathUtils.clamp(
      0.0038 / Math.max(s.aperture, 1e-5),
      1.0,
      22,
    )
    u.uThinLens.value = thin ? 1 : 0
    u.uFarCoC.value = farCoC
    u.uFarStart.value = farStart
    u.uFarEnd.value = Math.max(farStart + 1, ff.end ?? 460)
    u.uNearGuard.value = Math.max(0, s.nearGuard ?? 0.65)

    // The composite recomputes the CoC at full res, so it needs the same lens.
    const d = this.dofCompMat.uniforms
    d.uFocus.value = u.uFocus.value
    d.uFocal.value = u.uFocal.value
    d.uFStop.value = u.uFStop.value
    d.uThinLens.value = u.uThinLens.value
    d.uFarCoC.value = farCoC
    d.uFarStart.value = farStart
    d.uFarEnd.value = u.uFarEnd.value
    d.uNearGuard.value = u.uNearGuard.value

    // With the aperture shut the only thing in the buffer is the far-field term, so the CoC range must shrink to it.
    let maxCoC = THREE.MathUtils.clamp(
      (s.maxblur ?? 0.008) * this.height * 2.4 * (s.bokehScale ?? 1),
      4,
      this.height * 0.06,
    )
    if (!thin) maxCoC = Math.max(4, farCoC * 1.35)
    u.uMaxCoC.value = maxCoC
    this.bokehMat.uniforms.uMaxCoC.value = maxCoC * 0.5
    this.dofCompMat.uniforms.uMaxCoC.value = maxCoC
    // The stage runs if EITHER lens is contributing.
    this._dofActive = thin || (farOn && farCoC > 0.05)
  }

  /** Speed-driven radial blur on top of the velocity buffer. `t` is 0..1. */
  setMotionBlur(t: number): void {
    this.settings.motionBlur.strength =
      clamp(t, 0, 1) * this.settings.motionBlur.maxStrength
    this.motionMat.uniforms.uRadial.value = this.settings.motionBlur.enabled
      ? this.settings.motionBlur.strength
      : 0
  }

  /** Vanishing point for the radial blur, in UV space. */
  setBlurCenter(u: number, v: number): void {
    this.motionMat.uniforms.uRadialCentre.value.set(u, v)
  }

  /** Sets live shutter angle and per-pixel smear ceiling, independent of `strength`/`setMotionBlur` (radial vanishing-point blur only); geometry velocity blur always applies. `maxPixels` is a legacy pixel hint converted to a frame-height fraction: below 1 passes through, otherwise divide by 240 and clamp to 0.004..0.1. */
  setShutter(shutter: number, maxPixels?: number): void {
    const s = this.settings.motionBlur
    s.shutter = shutter
    this.motionMat.uniforms.uScale.value = shutter * (s.shutterTrim ?? 1)
    if (maxPixels !== undefined) {
      const LEGACY_PX_REF = 240
      s.maxPixelsFrac = THREE.MathUtils.clamp(
        maxPixels < 1 ? maxPixels : maxPixels / LEGACY_PX_REF,
        0.004,
        0.1,
      )
      this.motionMat.uniforms.uMaxPixelsFrac.value = s.maxPixelsFrac
    }
  }

  /** Sun position for the flare: uv in [0,1], visibility 0..1. */
  setSunScreen(u: number, v: number, visibility: number): void {
    this.compositeMat.uniforms.uSunScreen.value.set(u, v, visibility)
  }

  /** Drop the temporal history (camera cuts, teleports, shot changes). */
  resetHistory(): void {
    this.historyValid = false
  }

  setSize(width: number, height: number): void {
    const dpr = this.renderer.getPixelRatio()
    const w = Math.max(2, Math.floor(width * dpr))
    const h = Math.max(2, Math.floor(height * dpr))
    if (w === this.width && h === this.height) return
    this.width = w
    this.height = h

    // Fresh depth attachments keep resized framebuffers complete in WebGL.
    this.gbuffer.setSize(w, h)
    this.depthTexture = this._gbufferDepth(w, h)
    this.gbuffer.depthTexture = this.depthTexture
    this.aoPass.setGBuffer(this.depthTexture, this.normalTexture)
    for (const material of [
      this.resolveMat,
      this.roadReflectionCompositeMat,
      this.cocMat,
      this.dofCompMat,
      this.motionMat,
    ]) {
      material.uniforms.tDepth.value = this.depthTexture
    }
    this.sceneRT.setSize(w, h)
    this.sceneRT.depthTexture = new THREE.DepthTexture(
      w,
      h,
      THREE.UnsignedIntType,
    )
    this.compositeMat.uniforms.tDepth.value = this.sceneRT.depthTexture
    this.hdrA.setSize(w, h)
    this.hdrB.setSize(w, h)
    this.history[0].setSize(w, h)
    this.history[1].setSize(w, h)
    this.cocRT.setSize(halfTargetSize(w), halfTargetSize(h))
    this.bokehRT.setSize(halfTargetSize(w), halfTargetSize(h))
    const tw = tileTargetSize(w, this.tile),
      th = tileTargetSize(h, this.tile)
    this.tileRTx.setSize(tw, h)
    this.tileRT.setSize(tw, th)
    this.neighbourRT.setSize(tw, th)
    for (let i = 0; i < this.bloomRT.length; i++) {
      this.bloomRT[i].setSize(bloomTargetSize(w, i), bloomTargetSize(h, i))
    }
    this.ldrA.setSize(w, h)
    this.ldrB.setSize(w, h)
    this.aoPass.setSize(halfTargetSize(w), halfTargetSize(h))
    this.spatialAA.setSize(w, h)

    const texel = new THREE.Vector2(1 / w, 1 / h)
    this.resolveMat.uniforms.uTexel.value.copy(texel)
    this.cocMat.uniforms.uTexel.value.copy(texel)
    this.bokehMat.uniforms.uTexel.value.set(2 / w, 2 / h)
    this.dofCompMat.uniforms.uTexel.value.copy(texel)
    this.tileMat.uniforms.uTexel.value.copy(texel)
    this.neighbourMat.uniforms.uTexel.value.set(1 / tw, 1 / th)
    this.motionMat.uniforms.uResolution.value.set(w, h)
    this.motionMat.uniforms.uTexel.value.copy(texel)
    this.bloomPreMat.uniforms.uTexel.value.copy(texel)
    this.finishMat.uniforms.uTexel.value.copy(texel)
    this.historyValid = false
    this.applySettings()
  }

  // -- G-buffer ------------------------------------------------------------

  /** Cached prepass material: dynamic meshes carry their own previous world matrix; static meshes share materials by side/mask. */
  _gbMaterialFor(
    mesh: THREE.Mesh,
    source: THREE.Material,
  ): THREE.ShaderMaterial {
    const isStatic = !mesh.matrixWorldAutoUpdate
    const maskable = source as AlphaMaskedMaterial
    const maskTex = maskable.alphaMap || maskable.map
    const masked = source.alphaTest > 0 && !!maskTex
    const shortGrass = mesh.userData.shortGrass === true
    const ground = source.userData.wetGround
    const road = !!source.userData.rainUniforms || !!ground
    const key = isStatic
      ? `static:${source.side}:${masked ? `${maskTex!.uuid}:${source.alphaTest}` : 'solid'}:${ground ?? (shortGrass ? 'short-grass' : road ? 'road' : 'other')}`
      : mesh.uuid
    let m = this._gbMaterials.get(key)
    if (m) return m
    m = new THREE.ShaderMaterial({
      uniforms: {
        ...(isStatic
          ? {}
          : {
              uPrevModelMatrix: {
                value: new THREE.Matrix4().copy(mesh.matrixWorld),
              },
            }),
        uCurrViewProj: this._sharedGB.uCurrViewProj,
        ...(road
          ? {
              uWetRoad: this.wetRoadMask,
              uRainTime:
                source.userData.rainUniforms?.uRainTime ??
                this.finishMat.uniforms.uTime,
            }
          : {}),
        uPrevViewProj: this._sharedGB.uPrevViewProj,
        ...(masked
          ? {
              tMask: { value: maskTex },
              uAlphaTest: { value: source.alphaTest },
            }
          : {}),
      },
      defines: {
        ...(isStatic ? { STATIC_WORLD: '' } : {}),
        ...(shortGrass ? { SHORT_GRASS: '' } : {}),
        ...(mesh.geometry.hasAttribute('previousLinkMatrix')
          ? { MOVING_LINKS: '' }
          : {}),
        ...(masked ? { USE_MASK: '' } : {}),
        ...(road ? { REFLECTIVE_ROAD: '' } : {}),
        ...(ground === 'runoff' ? { WET_RUNOFF: '' } : {}),
        ...(ground === 'grass' ? { WET_GRASS: '' } : {}),
      },
      vertexShader: shortGrass
        ? SHORT_GRASS_LOD_GLSL + GBUFFER_VERT
        : GBUFFER_VERT,
      fragmentShader: GBUFFER_FRAG,
      glslVersion: THREE.GLSL3,
      side: source.side,
      fog: false,
      lights: false,
    })
    this._gbMaterials.set(key, m)
    return m
  }

  releaseObject(root: THREE.Object3D) {
    root.traverse((node) => {
      this._gbMaterials.get(node.uuid)?.dispose()
      this._gbMaterials.delete(node.uuid)
    })
  }

  _renderGBuffer(): void {
    const swapped = this._swapped,
      hidden = this._hidden
    swapped.length = 0
    hidden.length = 0

    // A single 8-bit normal step can move a grazing reflection several pixels.
    // Keep the smaller attachment in dry weather.
    if (this.wetRoadMask.value !== this.rainGrade) {
      this.gbuffer.dispose()
      this.normalTexture.type = this.rainGrade
        ? THREE.HalfFloatType
        : THREE.UnsignedByteType
      this.wetRoadMask.value = this.rainGrade
    }
    // Rain always runs this prepass. Collect mirror exclusions before swapping
    // materials, including surfaces that will be restored for the mirror.
    const exclusions = this.mirrorExclusions
    exclusions.length = 0
    if (this.rainGrade) {
      for (const mesh of this.hiddenSurfaces) {
        if (excludeFromMirror(mesh)) exclusions.push(mesh)
      }
    }
    this.scene.traverseVisible((o) => {
      if (this.rainGrade && excludeFromMirror(o)) exclusions.push(o)
      const ro = o as RenderableObject
      if (!ro.isMesh && !ro.isInstancedMesh) {
        if (ro.isPoints || ro.isLine || ro.isSprite) {
          o.visible = false
          hidden.push(o)
        }
        return
      }
      const mesh = o as THREE.Mesh
      const src = mesh.material
      if (
        !src ||
        Array.isArray(src) ||
        !src.visible ||
        src.transparent === true ||
        // Markings sit on the same plane as the asphalt. In rain the puddle
        // mask should continue under the paint instead of ending at its edge.
        (this.rainGrade && ROAD_MARKINGS.has(o.name)) ||
        o.renderOrder < -100 ||
        o.userData.excludeFromGBuffer
      ) {
        o.visible = false
        hidden.push(o)
        return
      }
      const gb = this._gbMaterialFor(mesh, src)
      swapped.push(mesh, src)
      mesh.material = gb
    })

    const r = this.renderer
    const prevAuto = r.shadowMap.autoUpdate
    r.shadowMap.autoUpdate = false // the colour pass owns the shadow update
    const prevClear = r.getClearColor(new THREE.Color())
    const prevAlpha = r.getClearAlpha()
    r.setClearColor(0x000000, 0)
    r.setRenderTarget(this.gbuffer)
    r.clear(true, true, false)
    r.render(this.scene, this.camera)
    r.shadowMap.autoUpdate = prevAuto
    r.setClearColor(prevClear, prevAlpha)

    for (let i = 0; i < swapped.length; i += 2) {
      const mesh = swapped[i] as THREE.Mesh
      // The bound prepass material already owns the velocity history.
      const gb = mesh.material as THREE.ShaderMaterial
      gb.uniforms.uPrevModelMatrix?.value.copy(mesh.matrixWorld)
      if (
        gb.defines.MOVING_LINKS !== undefined &&
        mesh instanceof THREE.InstancedMesh
      ) {
        const previous = mesh.geometry.getAttribute('previousLinkMatrix')
        previous.array.set(mesh.instanceMatrix.array)
        previous.needsUpdate = true
      }
      mesh.material = swapped[i + 1] as THREE.Material
    }
    for (const o of hidden) o.visible = true
    swapped.length = 0
    hidden.length = 0
  }

  // -- frame ---------------------------------------------------------------

  setLensRain(cockpit: boolean, speed: number): void {
    this.finishMat.uniforms.uWetVisor.value = this.rainGrade && cockpit
    this.finishMat.uniforms.uLensRain.value = this.rainGrade
      ? cockpit
        ? 1
        : 0.68
      : 0
    this.finishMat.uniforms.uLensAirflow.value = THREE.MathUtils.clamp(
      speed / 75,
      0,
      1,
    )
  }

  render(
    dt: number,
    profile?: GpuProfile,
    cars: readonly OpponentCar[] = [],
  ): void {
    this.time += dt
    this.frameIndex++

    const r = this.renderer
    const cam = this.camera
    const s = this.settings
    const w = this.width,
      h = this.height

    const prevAutoClear = r.autoClear
    const prevTarget = r.getRenderTarget()
    r.autoClear = false

    const taaOn = s.taa.enabled && this._enabled.taa

    // The renderer normally refreshes these inside render(); velocity and AO need them a pass earlier.
    cam.updateMatrixWorld()
    cam.matrixWorldInverse.copy(cam.matrixWorld).invert()
    this._updateDof()
    const mbOn = s.motionBlur.enabled && this._enabled.motionBlur
    const resolveOn =
      taaOn ||
      this.aoPass.enabled ||
      this.resolveMat.defines.USE_CONTACT !== undefined
    const needsGBuffer =
      resolveOn || !!this._dofActive || mbOn || this.rainGrade

    // Camera cuts must not drag a stale history across the frame.
    if (this._prevCamPos.distanceToSquared(cam.position) > 36)
      this.resetHistory()
    this._prevCamPos.copy(cam.position)

    // --- projection jitter (TAA) -------------------------------------------
    this._unjitteredProj.copy(cam.projectionMatrix)
    this._currViewProj.multiplyMatrices(
      this._unjitteredProj,
      cam.matrixWorldInverse,
    )
    if (!this.historyValid) this._prevViewProj.copy(this._currViewProj)
    this._sharedGB.uCurrViewProj.value.copy(this._currViewProj)
    this._sharedGB.uPrevViewProj.value.copy(this._prevViewProj)
    // Infinite-distance reprojection for the sky (see skyVelocity()).
    this.resolveMat.uniforms.uInvViewProj.value
      .copy(this._currViewProj)
      .invert()
    this.resolveMat.uniforms.uPrevVP.value.copy(this._prevViewProj)
    this.resolveMat.uniforms.uCamPos.value.setFromMatrixPosition(
      cam.matrixWorld,
    )

    if (taaOn) {
      const j = taaJitter[this.frameIndex % taaJitter.length]
      const amount = s.taa.jitter
      cam.projectionMatrix.elements[8] += (j[0] * 2 * amount) / w
      cam.projectionMatrix.elements[9] += (j[1] * 2 * amount) / h
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert()
    }

    const nearFar = (m: THREE.ShaderMaterial): void => {
      m.uniforms.uNear.value = cam.near
      m.uniforms.uFar.value = cam.far
    }
    nearFar(this.resolveMat)
    nearFar(this.cocMat)
    nearFar(this.motionMat)
    nearFar(this.compositeMat)
    nearFar(this.dofCompMat)

    // View-ray scale for contact AO reconstruction comes from the unjittered lens; TAA jitter here would wobble the occlusion field.
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov ?? 50) * 0.5)
    this.resolveMat.uniforms.uProjXY.value.set(
      tanHalf * (cam.aspect ?? w / h),
      tanHalf,
    )
    // Both scene passes use the same transforms. Three otherwise walks the
    // full hierarchy again even for objects with frozen world matrices.
    let mirrorReady = false
    const autoUpdateWorld = this.scene.matrixWorldAutoUpdate
    if (autoUpdateWorld) this.scene.updateMatrixWorld()
    this.scene.matrixWorldAutoUpdate = false
    try {
      this.cullSurfaces()
      // Geometry prepass.
      if (needsGBuffer) {
        profile?.stage('G-buffer')
        try {
          this.chassis.apply(cars, false)
          this._renderGBuffer()
        } finally {
          this.chassis.restore()
        }
      }

      // HDR scene colour.
      profile?.stage('Scene setup')
      r.setRenderTarget(this.sceneRT)
      r.clear(true, true, false)
      if (profile || cars.length) {
        const shadows = r.shadowMap
        const renderShadows = shadows.render
        shadows.render = (...args) => {
          shadows.render = renderShadows
          profile?.stage('Shadows')
          try {
            this.chassis.apply(cars, true)
            renderShadows.apply(shadows, args)
          } finally {
            this.chassis.restore()
          }
          profile?.stage('Scene colour')
        }
        try {
          r.render(this.scene, cam)
        } finally {
          shadows.render = renderShadows
        }
      } else {
        r.render(this.scene, cam)
      }
      if (this.rainGrade) {
        this.restoreSurfaces()
        profile?.stage('Wet-road reflections')
        mirrorReady = this.roadMirror.render(
          r,
          cam,
          this._unjitteredProj,
          w,
          h,
          this.mirrorExclusions,
          this.surfaceBounds,
        )
      }
    } finally {
      this.restoreSurfaces()
      this.mirrorExclusions.length = 0
      this.scene.matrixWorldAutoUpdate = autoUpdateWorld
    }

    // --- 3. ambient occlusion ----------------------------------------------
    if (this.aoPass.enabled) {
      profile?.stage('GTAO')
      const aoRender = this.aoPass.render as unknown as (
        this: GTAOPass,
        renderer: THREE.WebGLRenderer,
        writeBuffer: THREE.WebGLRenderTarget | null,
        readBuffer: THREE.WebGLRenderTarget | null,
      ) => void
      aoRender.call(this.aoPass, r, null, null)
      this.resolveMat.uniforms.tAO.value = this.aoPass.pdRenderTarget.texture
    }

    // --- 4. resolve (AO modulation + TAA) ----------------------------------
    let src = this.sceneRT
    if (mirrorReady) {
      this._blit(this.roadReflectionCompositeMat, this.hdrA)
      src = this.hdrA
    }
    if (resolveOn) {
      profile?.stage('Resolve (TAA & contact AO)')
      const histWrite = this.history[this.historyIndex ^ 1]
      this.resolveMat.uniforms.tCurrent.value = src.texture
      this.resolveMat.uniforms.tHistory.value =
        this.history[this.historyIndex].texture
      this.resolveMat.uniforms.uBlend.value =
        taaOn && this.historyValid ? s.taa.blend : 0
      this._blit(this.resolveMat, histWrite)
      this.historyIndex ^= 1
      src = histWrite
    }
    this.historyValid = needsGBuffer

    // --- 5. depth of field --------------------------------------------------
    if (this._dofActive) {
      profile?.stage('Depth of field')
      this.cocMat.uniforms.tDiffuse.value = src.texture
      this._blit(this.cocMat, this.cocRT)
      this._blit(this.bokehMat, this.bokehRT)
      this.dofCompMat.uniforms.tDiffuse.value = src.texture
      const dst = src === this.hdrA ? this.hdrB : this.hdrA
      this._blit(this.dofCompMat, dst)
      src = dst
    }

    // --- 6. motion blur -----------------------------------------------------
    if (mbOn) {
      profile?.stage('Motion blur')
      this.tileMat.uniforms.uDir.value.set(1, 0)
      this.tileMat.uniforms.uSteps.value = this.tile
      this.tileMat.uniforms.tVelocity.value = this.velocityTexture
      this.tileMat.uniforms.uTexel.value.set(1 / w, 1 / h)
      this._blit(this.tileMat, this.tileRTx)
      this.tileMat.uniforms.uDir.value.set(0, 1)
      this.tileMat.uniforms.tVelocity.value = this.tileRTx.texture
      this._blit(this.tileMat, this.tileRT)
      this._blit(this.neighbourMat, this.neighbourRT)

      this.motionMat.uniforms.tDiffuse.value = src.texture
      this.motionMat.uniforms.uJitter.value = (this.frameIndex % 8) * 0.7853
      const dst = src === this.hdrA ? this.hdrB : this.hdrA
      this._blit(this.motionMat, dst)
      src = dst
    }

    // --- 7. bloom -----------------------------------------------------------
    // One exposure value for the whole frame feeds both bloom prefilter and composite; with `renderer.toneMapping` set to NoToneMapping, nothing else scales radiance.
    const exposure = r.toneMappingExposure * s.exposureTrim

    if (s.bloom.enabled && this._enabled.bloom) {
      profile?.stage('Bloom')
      this.bloomPreMat.uniforms.tDiffuse.value = src.texture
      this.bloomPreMat.uniforms.uExposure.value = exposure
      this.bloomPreMat.uniforms.uTexel.value.set(1 / w, 1 / h)
      this._blit(this.bloomPreMat, this.bloomRT[0])
      const n = this.bloomLevels
      for (let i = 1; i < n; i++) {
        const from = this.bloomRT[i - 1]
        this.bloomDownMat.uniforms.tDiffuse.value = from.texture
        this.bloomDownMat.uniforms.uTexel.value.set(
          1 / from.width,
          1 / from.height,
        )
        this._blit(this.bloomDownMat, this.bloomRT[i])
      }
      this.bloomUpMat.uniforms.uScatter.value = this._bloomScatter()
      for (let i = n - 1; i > 0; i--) {
        const from = this.bloomRT[i]
        this.bloomUpMat.uniforms.tDiffuse.value = from.texture
        this.bloomUpMat.uniforms.uTexel.value.set(
          1 / from.width,
          1 / from.height,
        )
        this._blit(this.bloomUpMat, this.bloomRT[i - 1])
      }
    }

    // --- 8. composite -------------------------------------------------------
    profile?.stage('Composite')
    this.compositeMat.uniforms.tDiffuse.value = src.texture
    this.compositeMat.uniforms.uExposure.value = exposure
    this.compositeMat.uniforms.uSaturation.value = s.saturation
    this.compositeMat.uniforms.uRainGrade.value = this.rainGrade
    this.compositeMat.uniforms.uOvercastGrade.value = this.overcastGrade
    this.compositeMat.uniforms.uBloom.value =
      s.bloom.enabled && this._enabled.bloom ? this._bloomGain() : 0
    this._blit(this.compositeMat, this.ldrA)

    // --- 9/10. SMAA + finish ------------------------------------------------
    let ldr = this.ldrA
    if (s.smaa && this._enabled.smaa) {
      profile?.stage('SMAA')
      this.spatialAA.renderSMAA(r, this.ldrA, this.ldrB)
      ldr = this.ldrB
    }
    this.finishMat.uniforms.uTime.value = this.time
    profile?.stage(this.aaMode === 'fxaa' ? 'FXAA' : 'Finish')
    this.finishMat.uniforms.tDiffuse.value = ldr.texture
    this.finishMat.uniforms.uVignette.value = this._enabled.look
      ? s.vignette * (this.rainGrade ? 0.45 : 1)
      : 0
    this.finishMat.uniforms.uGrainScale.value = THREE.MathUtils.clamp(
      0.85 / Math.max(r.toneMappingExposure * s.exposureTrim, 0.05),
      0.5,
      2.0,
    )
    this._blit(this.finishMat, prevTarget ?? null)

    // --- restore ------------------------------------------------------------
    if (taaOn) {
      cam.projectionMatrix.copy(this._unjitteredProj)
      cam.projectionMatrixInverse.copy(this._unjitteredProj).invert()
    }
    this._prevViewProj.copy(this._currViewProj)
    r.setRenderTarget(prevTarget)
    r.autoClear = prevAutoClear
  }

  _blit(
    material: THREE.ShaderMaterial,
    target: THREE.WebGLRenderTarget | null,
  ): void {
    const r = this.renderer
    r.setRenderTarget(target)
    this.quad.material = material
    this.quad.render(r)
  }

  dispose(): void {
    for (const { coarse } of this.surfaceBounds) coarse?.dispose()
    this.quad.dispose()
    this.resolveMat.dispose()
    this.cocMat.dispose()
    this.bokehMat.dispose()
    this.dofCompMat.dispose()
    this.tileMat.dispose()
    this.neighbourMat.dispose()
    this.motionMat.dispose()
    this.bloomPreMat.dispose()
    this.bloomDownMat.dispose()
    this.bloomUpMat.dispose()
    this.compositeMat.dispose()
    this.finishMat.dispose()
    this.roadReflectionCompositeMat.dispose()

    for (const m of this._gbMaterials.values()) m.dispose()
    this._gbMaterials.clear()
    const targets: THREE.WebGLRenderTarget[] = [
      this.gbuffer,
      this.sceneRT,
      this.roadMirror.target,
      this.hdrA,
      this.hdrB,
      ...this.history,
      this.cocRT,
      this.bokehRT,
      this.tileRTx,
      this.tileRT,
      this.neighbourRT,
      ...this.bloomRT,
      this.ldrA,
      this.ldrB,
    ]
    for (const t of targets) t.dispose()
    this.aoPass.dispose()
    this.spatialAA.dispose()
    this.lut.dispose()
    this.dirt.dispose()
  }
}
