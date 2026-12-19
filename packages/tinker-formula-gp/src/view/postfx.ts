/** Post stack: HDR target, bloom, DOF, motion blur, TAA and the grade. */
import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js'
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'
import { makeRng } from 'tinker-share/textures/share/noise'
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
  TILE_MAX_FRAG,
} from './postfxShaders'

interface LookLutOptions {
  contrast?: number
  pivot?: number
  shadowTint?: number[]
  highlightTint?: number[]
  saturation?: number
  lift?: number
  toe?: number
  shoulder?: number
  highlightDesat?: number
  highlightDesatPower?: number
}

function makeLookLUT(size = 32, o: LookLutOptions = {}): THREE.Data3DTexture {
  const {
    contrast = 1.22,
    pivot = 0.4,
    // THE SHADOW TINT USED TO CARRY 34 POINTS OF BLUE AGAINST -4 OF GREEN.
    // On the biggest surface in every frame that is what made dry asphalt
    // read violet: mid tarmac sat at G 3.3 below R and 6.6 below B. Some of
    // that is physical, but the grade was doubling it.
    shadowTint = [-0.016, 0.0, 0.02],
    highlightTint = [0.034, 0.011, -0.028],
    saturation = 1.24,
    // LIFT IS ZERO ON PURPOSE. A positive lift plus the aerial-perspective fog
    // put the 1st-percentile luminance at 0.065, so nothing in the frame was
    // darker than 10% grey and the image had no dark anchor. ACES owns the toe.
    lift = 0.0,
    toe = 0.2,
    shoulder = 0.1,
    // How hard saturation rolls off in the highlights. It exists so the sun disc stays white; at 0.45 it was also draining twenty liveries in full sunlight.
    highlightDesat = 0.3,
    highlightDesatPower = 6.0,
  } = o
  const data = new Uint8Array(size * size * size * 4)
  let i = 0
  // Filmic S: a soft toe and shoulder on top of the linear contrast stretch.
  const curve = (v: number): number => {
    let x = THREE.MathUtils.clamp(pivot + (v - pivot) * contrast, 0, 1)
    x = x - toe * x * (1 - x) * (1 - x) * 3.0 + shoulder * x * x * (1 - x) * 3.0
    return THREE.MathUtils.clamp(x, 0, 1)
  }
  for (let bz = 0; bz < size; bz++) {
    for (let gy = 0; gy < size; gy++) {
      for (let rx = 0; rx < size; rx++) {
        let r = curve(rx / (size - 1))
        let g = curve(gy / (size - 1))
        let bl = curve(bz / (size - 1))
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * bl
        const sw = Math.pow(1 - lum, 2.2)
        const hw = Math.pow(lum, 2.0)
        r += shadowTint[0] * sw + highlightTint[0] * hw + lift * sw
        g += shadowTint[1] * sw + highlightTint[1] * hw + lift * sw
        bl += shadowTint[2] * sw + highlightTint[2] * hw + lift * sw
        const l2 = 0.2126 * r + 0.7152 * g + 0.0722 * bl
        // Saturation rolls off in the far highlights so the sun stays white.
        const sat =
          saturation *
          (1 -
            highlightDesat *
              Math.pow(THREE.MathUtils.clamp(l2, 0, 1), highlightDesatPower))
        r = l2 + (r - l2) * sat
        g = l2 + (g - l2) * sat
        bl = l2 + (bl - l2) * sat
        data[i++] = THREE.MathUtils.clamp(r, 0, 1) * 255
        data[i++] = THREE.MathUtils.clamp(g, 0, 1) * 255
        data[i++] = THREE.MathUtils.clamp(bl, 0, 1) * 255
        data[i++] = 255
      }
    }
  }
  const tex = new THREE.Data3DTexture(data, size, size, size)
  tex.format = THREE.RGBAFormat
  tex.type = THREE.UnsignedByteType
  tex.minFilter = tex.magFilter = THREE.LinearFilter
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping
  tex.unpackAlignment = 1
  tex.needsUpdate = true
  return tex
}

interface LensBlob {
  x: number
  y: number
  rx: number
  ry: number
  a: number
  w: number
}

interface LensSpeck {
  x: number
  y: number
  r: number
  w: number
}

/** Procedural lens-dirt: a few greasy smudges plus dust specks. */
function makeLensDirt(size = 256): THREE.DataTexture {
  const rng = makeRng(0x0d1a7)
  const data = new Uint8Array(size * size * 4)
  const blobs: LensBlob[] = []
  for (let i = 0; i < 26; i++) {
    blobs.push({
      x: rng(),
      y: rng(),
      rx: 0.02 + rng() * 0.13,
      ry: 0.02 + rng() * 0.09,
      a: rng() * Math.PI,
      w: 0.25 + rng() * 0.75,
    })
  }
  const specks: LensSpeck[] = []
  for (let i = 0; i < 300; i++) {
    specks.push({
      x: rng(),
      y: rng(),
      r: 0.0015 + rng() * 0.006,
      w: 0.3 + rng() * 0.7,
    })
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size
      let acc = 0
      for (const b of blobs) {
        const dx = u - b.x,
          dy = v - b.y
        const c = Math.cos(b.a),
          s = Math.sin(b.a)
        const px = (dx * c + dy * s) / b.rx,
          py = (-dx * s + dy * c) / b.ry
        const d = px * px + py * py
        if (d < 1) acc += (1 - d) * (1 - d) * b.w * 0.5
      }
      for (const p of specks) {
        const dx = u - p.x,
          dy = v - p.y
        const d = Math.sqrt(dx * dx + dy * dy) / p.r
        if (d < 1) acc += (1 - d) * p.w
      }
      // Edges of a lens are always dirtier than the middle.
      const r2 = (u - 0.5) ** 2 + (v - 0.5) ** 2
      acc *= 0.45 + r2 * 2.6
      const c = Math.min(1, acc) * 255
      const i4 = (y * size + x) * 4
      data[i4] = c
      data[i4 + 1] = c * 0.94
      data[i4 + 2] = c * 0.86
      data[i4 + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

// Halton(2,3), the standard TAA jitter sequence.
function halton(index: number, base: number): number {
  let f = 1,
    r = 0,
    i = index
  while (i > 0) {
    f /= base
    r += f * (i % base)
    i = Math.floor(i / base)
  }
  return r
}
const JITTER: [number, number][] = []
for (let i = 1; i <= 8; i++)
  JITTER.push([halton(i, 2) - 0.5, halton(i, 3) - 0.5])

type QualityTier = 'ultra' | 'high' | 'medium' | 'low'

interface QualityTierConfig {
  aoSamples: number
  bloomLevels: number
  taa: boolean
  smaa: boolean
  motionBlur: boolean
  farDof: boolean
}

/** Quality tiers. Each one is a full override of the cost-bearing knobs. */
const QUALITY_TIERS: Record<QualityTier, QualityTierConfig> = {
  ultra: {
    aoSamples: 11,
    bloomLevels: 6,
    taa: true,
    smaa: true,
    motionBlur: true,
    farDof: true,
  },
  high: {
    aoSamples: 12,
    bloomLevels: 5,
    taa: true,
    smaa: true,
    motionBlur: true,
    farDof: true,
  },
  medium: {
    aoSamples: 8,
    bloomLevels: 5,
    taa: true,
    smaa: false,
    motionBlur: true,
    farDof: true,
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
  maxPixels: number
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
  quality?: QualityTier
  msaa?: number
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

export class PostFX {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  time: number
  frameIndex: number
  dpr: number
  width: number
  height: number
  settings: PostFXSettings
  quality: string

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
  smaaPass!: SMAAPass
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
    opts: PostFXOptions = {},
  ) {
    this.renderer = renderer
    this.scene = scene
    this.camera = camera
    this.time = 0
    this.frameIndex = 0

    const size = renderer.getSize(new THREE.Vector2())
    this.dpr = renderer.getPixelRatio()
    this.width = Math.max(2, Math.floor(size.x * this.dpr))
    this.height = Math.max(2, Math.floor(size.y * this.dpr))

    /** Live tunables. Mutate freely; `applySettings()` pushes them to the GPU. */
    this.settings = {
      // BLOOM IS AUTHORED IN *EXPOSED* UNITS. The prefilter multiplies the scene
      // by the same single exposure the composite uses, so 1.0 here means
      // "diffuse white after exposure" — the tone map's shoulder starts around
      // there. Threshold must sit ABOVE it or ordinary sunlit paint blooms.
      //   threshold  where the soft knee starts (1.0 = diffuse white)
      //   knee       width of the quadratic shoulder below the threshold
      //   clamp      firefly ceiling, soft; a 40x sun disc contributes like a 6x one
      //   scatter    per-mip energy weight of the upsample chain (see render())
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
      // `contact` is a SECOND, much tighter AO that runs alongside GTAO in the
      // resolve — see contactAO(). `radius` is world metres (the floor-to-road
      // gap is 50-70 mm, so 0.30 m is the scale that reads as contact rather
      // than as ambient), `far` is where the gap goes sub-pixel and the term is
      // skipped, `maxPx` caps the screen-space search so a wing 40 cm from the
      // lens cannot cost a 900 px spiral. `shadowGuard` is how much of the AO
      // survives in a pixel that is already almost black: 1.0 = full AO
      // everywhere (which is what turns a shadowed diffuser into a slab).
      ao: {
        enabled: true,
        intensity: 0.85,
        radius: 0.9,
        samples: 11,
        thickness: 0.55,
        distanceFallOff: 0.9,
        contact: {
          enabled: true,
          radius: 0.4,
          strength: 2.2,
          far: 40,
          maxPx: 56,
        },
        shadowGuard: 0.45,
      },
      // `farField` runs even when the thin lens is off — see COC_FRAG. `coc` is
      // in full-res pixels at/after `end` metres; `nearGuard` forces anything
      // closer than that many metres to be in focus (the cockpit halo).
      // THE FAR FIELD HAS TWO SETTINGS, AND WHICH ONE RUNS IS DECIDED BY THE
      // THIN LENS. `dof.enabled` is true only for the photographic shots — the
      // broadcast tower, the hero orbit, the wheel and front-wing details — and
      // there a 2.6 px deep defocus starting at 55 m is exactly right: it is
      // what turns a foreground catch fence into a grey veil.
      //
      // On the onboard cameras the same numbers were the "whole deep field is
      // mush" finding: 2.6 px from 55 m left a 150 m grandstand crowd as colour
      // noise with no individual figures. A chase cam is a short lens at a
      // working f-stop and F1 24's background is essentially sharp, so the
      // gameplay far field is 1.5 px and does not start until 120 m — enough to
      // separate the skyline from the barriers, not enough to erase either.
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
      // THE SMEAR CEILING IS A FRACTION OF FRAME HEIGHT, GRADED BY DEPTH.
      // A 1/60 s frame at 95 m/s puts several hundred pixels of ground velocity
      // on screen; the old global 14 px ceiling threw away ~95% of it.
      //   maxPixelsFrac  near-field ceiling, x frame height (0.055 -> 50 px @900)
      //   nearFactor/farFactor + gradeNear/gradeFar  the depth grade: full
      //     ceiling inside 4 m, 18% past 40 m, so the horizon stays under 10 px
      //     and readable while the tarmac under the wing dissolves.
      //   radialMaxFrac  the vanishing-point zoom's OWN ceiling (clamped
      //     separately; see radialAt()).
      //   shutterTrim    postfx-side calibration on the shutter angle `engine.js`
      //     authors per camera mode (0.42 onboard -> 0.50 exposed).
      //   egoVel/egoNear  the ego-subject test (see egoAt()): a pixel inside
      //     egoNear metres whose OWN screen velocity is under egoVel px/frame is
      //     exempted. Measured on 'chase': bodywork 0.5-1.0 px, tyre 64 px,
      //     kerb 56, near tarmac 173. 4 px sits clear of both sides.
      motionBlur: {
        enabled: true,
        strength: 0,
        maxStrength: 0.05,
        // 0.30 (engine.js, onboard) x 1.00 = a 108-degree shutter. The trim was
        // 1.19, i.e. 128 degrees, and every extra degree of it landed on the
        // MID field: the near ground is pinned at its ceiling either way
        // (173 px of raw velocity against a 30 px cap), so trimming the shutter
        // hands back the barriers and the grandstand and costs nothing where
        // the speed cue actually lives.
        shutter: 0.5,
        shutterTrim: 1.0,
        // farFactor 0.18 still put ~9 px on a barrier 100 m away and ~6 px of
        // radial zoom on a cumulus at 40 km. The deep field is where a frame
        // gets read as "soft" rather than "fast": at 333 km/h a 200 m object
        // subtends sub-pixel motion over a 1/60 s shutter, so anything the
        // grade leaves out there is pure loss. 0.05 past 60 m is 1.5 px.
        maxPixelsFrac: 0.033,
        nearFactor: 1.0,
        farFactor: 0.05,
        gradeNear: 4.0,
        gradeFar: 60.0,
        radialMaxFrac: 0.012,
        radialFarFactor: 0.1,
        egoVel: 4.0,
        egoNear: 14.0,
        // depthGuard  the silhouette test, as a FRACTION of the centre pixel's
        //   depth: a tap whose depth differs from the LOCAL PLANE FIT by more
        //   than this much of the distance to it belongs to another object.
        //   0.055 is ~0.39 m at the 7 m the hero's rear tyre sits at, which is
        //   the ~0.4 m the review asked for, expressed so it also holds at 60 m.
        // spinMaxPx   the ceiling a rotation-dominated pixel (a tyre) gathers
        //   at. The tread has to spin; the outline has to stay.
        // preserve    how much of an along-streak-only sample is folded back in
        //   so the asphalt keeps its low frequencies ACROSS the smear.
        depthGuard: 0.055,
        spinMaxPx: 24.0,
        preserve: 0.18,
        maxPixels: 8, // legacy absolute hint; see setShutter()
      },
      taa: { enabled: true, blend: 0.9, jitter: 1.0, clampScale: 1.25 },
      aberration: 0.005,
      distortion: 0.022,
      vignette: 0.3,
      grain: 0.03,
      sharpen: 0.55,
      flare: 0.32,
      lutMix: 1.0,
      saturation: 1.1,
      exposureTrim: 1.0,
      smaa: true,
      // ASC CDL on scene-referred linear, pre tone map. The negative offset is
      // THE black anchor: it is the only lever in this file that can put the
      // bottom of the histogram back on zero once the fog has lifted the toe.
      // Slope stays within a couple of percent of unity — this is a contrast
      // move, not an exposure move, and exposure has exactly one owner.
      // Slope had green LOWEST of the three and power had blue LOWEST, i.e. the
      // CDL was itself a magenta/violet push on the midtones. Both are now
      // within 0.5% of each other; the contrast move survives, the cast does not.
      cdl: {
        slope: [1.02, 1.019, 1.02],
        offset: [-0.0085, -0.0075, -0.0035],
        power: [1.035, 1.02, 1.005],
      },
      highlightRolloff: 0.35,
    }
    this.quality = 'ultra'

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

  _buildTargets(): void {
    const w = this.width,
      h = this.height

    const depth = new THREE.DepthTexture(w, h)
    depth.format = THREE.DepthStencilFormat
    depth.type = THREE.UnsignedInt248Type
    depth.minFilter = THREE.NearestFilter
    depth.magFilter = THREE.NearestFilter
    this.depthTexture = depth

    // MRT: 0 = packed view normal, 1 = screen-space velocity (uv units).
    this.gbuffer = new THREE.WebGLRenderTarget(w, h, {
      count: 2,
      type: THREE.HalfFloatType,
      colorSpace: THREE.NoColorSpace,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture: depth,
      stencilBuffer: true,
    })
    this.normalTexture = this.gbuffer.textures[0]
    this.velocityTexture = this.gbuffer.textures[1]

    this.sceneRT = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      colorSpace: THREE.LinearSRGBColorSpace,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    })

    this.hdrA = this._hdrTarget(w, h)
    this.hdrB = this._hdrTarget(w, h)
    this.history = [this._hdrTarget(w, h), this._hdrTarget(w, h)]
    this.historyIndex = 0
    this.historyValid = false

    const hw = Math.max(2, Math.floor(w / 2)),
      hh = Math.max(2, Math.floor(h / 2))
    this.cocRT = this._hdrTarget(hw, hh)
    this.bokehRT = this._hdrTarget(hw, hh)

    // Tile size must cover the longest smear the reconstruction filter can
    // walk: the near-field ceiling is 0.055 * height (59 px at 1080p) plus
    // 0.022 * height of radial zoom, and the filter samples half of that.
    this.tile = 32
    const tw = Math.max(1, Math.ceil(w / this.tile)),
      th = Math.max(1, Math.ceil(h / this.tile))
    this.tileRTx = this._hdrTarget(tw, h, THREE.NearestFilter)
    this.tileRT = this._hdrTarget(tw, th, THREE.NearestFilter)
    this.neighbourRT = this._hdrTarget(tw, th, THREE.NearestFilter)

    this.bloomLevels = 6
    this.bloomRT = []
    for (let i = 0; i < this.bloomLevels; i++) {
      const s = 2 ** (i + 1)
      this.bloomRT.push(
        this._hdrTarget(
          Math.max(2, Math.floor(w / s)),
          Math.max(2, Math.floor(h / s)),
        ),
      )
    }

    this.ldrA = this._ldrTarget(w, h)
    this.ldrB = this._ldrTarget(w, h)
  }

  _buildPasses(opts: PostFXOptions): void {
    const w = this.width,
      h = this.height
    this.quad = new FullScreenQuad(null as unknown as THREE.Material)

    // Prepass material archetypes; per-mesh instances carry their own previous world matrix.
    this._sharedGB = {
      uCurrViewProj: { value: new THREE.Matrix4() },
      uPrevViewProj: { value: new THREE.Matrix4() },
    }
    this._gbMaterials = new Map() // mesh.uuid -> ShaderMaterial
    this._swapped = []
    this._hidden = []

    this.aoPass = new GTAOPass(this.scene, this.camera, w, h)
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
    // GTAO at 16 horizon samples plus a 16-tap poisson denoise, both at full
    // 1080p, measured 2.9 ms of the frame — the most expensive pass, for a
    // term that only darkens wheel arches and panel gaps. 11 + 8 costs
    // 1.7 ms and is visually indistinguishable at 4x zoom.
    this.aoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 6,
      samples: 8,
    })

    this.smaaPass = new SMAAPass()
    this.smaaPass.setSize(w, h)
    this.smaaPass.enabled = true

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
        uDither: { value: 0 },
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
      // THESE TWO WERE DECLARED IN THE SHADER AND NEVER DECLARED HERE, so the
      // ego-subject branch ran with uEgoVel = uEgoNear = 0 and egoAt returned
      // a hard zero for every pixel. A missing uniform is silent in three.js,
      // which is why the code read as correct and the frame did not.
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

    this.lut = makeLookLUT(32)
    this.dirt = makeLensDirt(256)
    this.compositeMat = mat(COMPOSITE_FRAG, {
      tDiffuse: { value: null },
      tBloom: { value: this.bloomRT[0].texture },
      tDirt: { value: this.dirt },
      tDepth: { value: this.depthTexture },
      uLut: { value: this.lut },
      uNear: { value: 0.25 },
      uFar: { value: 6000 },
      uExposure: { value: 1 },
      uBloom: { value: 0.19 },
      uDirt: { value: 0.1 },
      uAberration: { value: 0.0016 },
      uDistortion: { value: 0.02 },
      uSunScreen: { value: new THREE.Vector3(0.5, 0.5, 0) },
      uFlare: { value: 0.32 },
      uAspect: { value: w / h },
      uLutSize: { value: 32 },
      uLutMix: { value: 1 },
      uSaturation: { value: 1 },
      uSlope: { value: new THREE.Vector3(1, 1, 1) },
      uOffset: { value: new THREE.Vector3(0, 0, 0) },
      uPower: { value: new THREE.Vector3(1, 1, 1) },
      uHighlightRolloff: { value: 0.35 },
    })

    this.finishMat = mat(FINISH_FRAG, {
      tDiffuse: { value: null },
      uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
      uSharpen: { value: 0.55 },
      uVignette: { value: 0.3 },
      uGrain: { value: 0.03 },
      uGrainScale: { value: 1 },
      uTime: { value: 0 },
      uAspect: { value: w / h },
    })

    // Toggle map kept for `enable()` / the engine's debug query flags. These
    // gate the corresponding `settings.*.enabled` flag; both must be on.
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
    if (name === 'taa' && !on) this.historyValid = false
    this.applySettings()
    return this
  }

  /** Coarse cost tier: 'ultra' | 'high' | 'medium' | 'low'. */
  setQuality(name: string): this {
    const t = (QUALITY_TIERS as Record<string, QualityTierConfig | undefined>)[
      name
    ]
    if (!t) return this
    this.quality = name
    this.settings.ao.enabled = t.aoSamples > 0
    this.settings.ao.samples = Math.max(4, t.aoSamples)
    this.settings.taa.enabled = t.taa
    this.settings.smaa = t.smaa
    this.settings.motionBlur.enabled = t.motionBlur
    if (this.settings.dof.farField)
      this.settings.dof.farField.enabled = t.farDof !== false
    this.bloomLevels = Math.min(this.bloomRT.length, t.bloomLevels)
    this._enabled.taa = t.taa
    this._enabled.smaa = t.smaa
    this._enabled.motionBlur = t.motionBlur
    this._enabled.ao = t.aoSamples > 0
    this.applySettings()
    return this
  }

  /** Per-level weight of the additive upsample chain, clamped to stay stable. */
  _bloomScatter(): number {
    return THREE.MathUtils.clamp(this.settings.bloom.scatter ?? 0.7, 0.0, 0.92)
  }

  /**
   * ENERGY NORMALISATION — the single most important number in this file.
   * The up chain is additive, so an unweighted chain (k = 1) hands the
   * composite `levels` times the energy that was thresholded out; with six
   * levels that is a 6x gain nothing downstream accounts for, and the result
   * is fog, not a glow. Weighting by k and dividing by the geometric sum
   * 1/(1-k) makes the chain energy-preserving, so bloom.strength genuinely
   * means the fraction of over-threshold energy scattered back into the frame.
   */
  _bloomGain(): number {
    const k = this._bloomScatter()
    return (this.settings.bloom.strength ?? 0.6) * (1 - k)
  }

  applySettings(): this {
    const s = this.settings
    const w = this.width,
      h = this.height

    // Bloom.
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

    // AO.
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

    // Contact AO.
    const ct = s.ao.contact ?? {}
    const ctOn = ct.enabled !== false && this._enabled.ao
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
    // `uAO` scales both terms, so with GTAO off the contact term still needs it.
    if (!this.aoPass.enabled && ctOn) ru.uAO.value = s.ao.intensity

    this._updateDof()

    // Motion blur.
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

    // TAA.
    this.resolveMat.uniforms.uBlend.value =
      s.taa.enabled && this._enabled.taa ? s.taa.blend : 0
    this.resolveMat.uniforms.uClampScale.value = s.taa.clampScale

    // Composite / grade.
    const c = this.compositeMat.uniforms
    c.uAberration.value = this._enabled.preGrade ? s.aberration : 0
    c.uDistortion.value = this._enabled.preGrade ? s.distortion : 0
    c.uFlare.value = this._enabled.look ? s.flare : 0
    c.uLutMix.value = this._enabled.look ? s.lutMix : 0
    c.uSaturation.value = s.saturation
    c.uHighlightRolloff.value = s.highlightRolloff
    c.uSlope.value.fromArray(s.cdl.slope)
    c.uOffset.value.fromArray(s.cdl.offset)
    c.uPower.value.fromArray(s.cdl.power)
    c.uAspect.value = w / h

    // Finish.
    const f = this.finishMat.uniforms
    f.uSharpen.value = s.sharpen
    f.uVignette.value = this._enabled.look ? s.vignette : 0
    f.uGrain.value = this._enabled.look ? s.grain : 0
    f.uAspect.value = w / h

    this.smaaPass.enabled = s.smaa && this._enabled.smaa
    return this
  }

  /**
   * Thin-lens DOF from the legacy BokehPass-style knobs. Depends on the live
   * camera FOV, so it is refreshed every frame rather than only on change.
   */
  _updateDof(): void {
    const s = this.settings.dof
    const u = this.cocMat.uniforms
    const fov = THREE.MathUtils.degToRad(this.camera.fov ?? 50)
    const ff = s.farField ?? {}
    const thin = !!(s.enabled && this._enabled.dof)
    const farOn = ff.enabled !== false && this._enabled.dof
    // The thin lens is engaged only by the photographic shots, so it doubles as
    // the long-lens-wide-open flag the far field needs; the onboard cameras
    // get the shallower gameplay pair.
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

  /**
   * Shutter angle and the per-pixel smear ceiling — i.e. the LENS, live.
   * `strength`/`setMotionBlur` only control the radial vanishing-point term;
   * the geometry velocity buffer blurs regardless. They are separate
   * quantities: how fast the camera is moving, and how long the shutter is open.
   * THE CEILING IS NOT IN ABSOLUTE PIXELS. `maxPixels` is a legacy hint divided
   * by `LEGACY_PX_REF` into a fraction of frame height, which is what the
   * shader clamps against; a value below 1 is taken as that fraction directly.
   * The reference maps the two hints engine.js sends — 13 px onboard, 5 px
   * broadcast — onto 0.054 and 0.021 of frame height, i.e. ~49 px and ~19 px of
   * NEAR-field ceiling at 900p, with maxPxAt() taking the far field to 18%.
   */
  setShutter(shutter: number, maxPixels?: number): void {
    const s = this.settings.motionBlur
    s.shutter = shutter
    this.motionMat.uniforms.uScale.value = shutter * (s.shutterTrim ?? 1)
    if (maxPixels !== undefined) {
      const LEGACY_PX_REF = 240
      s.maxPixels = maxPixels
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

  /** Replace the grade LUT (Data3DTexture, cube of any size). */
  setLUT(tex: THREE.Data3DTexture): void {
    this.compositeMat.uniforms.uLut.value = tex
    this.compositeMat.uniforms.uLutSize.value = tex.image.width
  }

  /** Drop the temporal history (camera cuts, teleports, shot changes). */
  resetHistory(): void {
    this.historyValid = false
  }

  setCamera(camera: THREE.PerspectiveCamera): void {
    if (camera !== this.camera) this.resetHistory()
    this.camera = camera
    this.aoPass.camera = camera
  }

  setSize(width: number, height: number): void {
    const dpr = this.renderer.getPixelRatio()
    const w = Math.max(2, Math.floor(width * dpr))
    const h = Math.max(2, Math.floor(height * dpr))
    if (w === this.width && h === this.height) return
    this.dpr = dpr
    this.width = w
    this.height = h

    this.gbuffer.setSize(w, h)
    this.sceneRT.setSize(w, h)
    this.hdrA.setSize(w, h)
    this.hdrB.setSize(w, h)
    this.history[0].setSize(w, h)
    this.history[1].setSize(w, h)
    this.cocRT.setSize(Math.floor(w / 2), Math.floor(h / 2))
    this.bokehRT.setSize(Math.floor(w / 2), Math.floor(h / 2))
    const tw = Math.max(1, Math.ceil(w / this.tile)),
      th = Math.max(1, Math.ceil(h / this.tile))
    this.tileRTx.setSize(tw, h)
    this.tileRT.setSize(tw, th)
    this.neighbourRT.setSize(tw, th)
    for (let i = 0; i < this.bloomRT.length; i++) {
      const s = 2 ** (i + 1)
      this.bloomRT[i].setSize(
        Math.max(2, Math.floor(w / s)),
        Math.max(2, Math.floor(h / s)),
      )
    }
    this.ldrA.setSize(w, h)
    this.ldrB.setSize(w, h)
    this.aoPass.setSize(w, h)
    this.smaaPass.setSize(w, h)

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

  /** Cached prepass material for a mesh (one instance per mesh: it carries the previous world matrix). */
  _gbMaterialFor(
    mesh: THREE.Mesh,
    source: THREE.Material,
  ): THREE.ShaderMaterial {
    let m = this._gbMaterials.get(mesh.uuid)
    if (m) return m
    const maskable = source as AlphaMaskedMaterial
    const masked = source.alphaTest > 0 && !!(maskable.alphaMap || maskable.map)
    m = new THREE.ShaderMaterial({
      uniforms: {
        uPrevModelMatrix: { value: new THREE.Matrix4().copy(mesh.matrixWorld) },
        uCurrViewProj: this._sharedGB.uCurrViewProj,
        uPrevViewProj: this._sharedGB.uPrevViewProj,
        ...(masked
          ? {
              tMask: { value: maskable.alphaMap || maskable.map },
              uAlphaTest: { value: source.alphaTest },
            }
          : {}),
      },
      defines: masked ? { USE_MASK: '' } : {},
      vertexShader: GBUFFER_VERT,
      fragmentShader: GBUFFER_FRAG,
      glslVersion: THREE.GLSL3,
      side: source.side,
      fog: false,
      lights: false,
    })
    this._gbMaterials.set(mesh.uuid, m)
    return m
  }

  _renderGBuffer(): void {
    const swapped = this._swapped,
      hidden = this._hidden
    swapped.length = 0
    hidden.length = 0

    this.scene.traverse((o) => {
      if (!o.visible) return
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
        src.transparent === true ||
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
    r.clear(true, true, true)
    r.render(this.scene, this.camera)
    r.shadowMap.autoUpdate = prevAuto
    r.setClearColor(prevClear, prevAlpha)

    for (let i = 0; i < swapped.length; i += 2) {
      const mesh = swapped[i] as THREE.Mesh
      mesh.material = swapped[i + 1] as THREE.Material
      // Stash this frame's world matrix for next frame's velocity.
      this._gbMaterials
        .get(mesh.uuid)!
        .uniforms.uPrevModelMatrix.value.copy(mesh.matrixWorld)
    }
    for (const o of hidden) o.visible = true
    swapped.length = 0
    hidden.length = 0
  }

  // -- frame ---------------------------------------------------------------

  render(dt: number): void {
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

    // Camera cuts must not drag a stale history across the frame.
    if (this._prevCamPos.distanceToSquared(cam.position) > 36)
      this.historyValid = false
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
      const j = JITTER[this.frameIndex % JITTER.length]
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

    // View-ray scale for the contact AO position reconstruction, read from the UNJITTERED lens: a TAA jitter here would wobble the occlusion field.
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov ?? 50) * 0.5)
    this.resolveMat.uniforms.uProjXY.value.set(
      tanHalf * (cam.aspect ?? w / h),
      tanHalf,
    )
    // Rotate the 8-tap spiral every frame so TAA integrates it into a smooth term.
    this.resolveMat.uniforms.uDither.value = (this.frameIndex % 6) * 0.61803399

    // --- 1. geometry prepass ------------------------------------------------
    this._renderGBuffer()

    // --- 2. scene colour ----------------------------------------------------
    r.setRenderTarget(this.sceneRT)
    r.clear(true, true, true)
    r.render(this.scene, cam)

    // --- 3. ambient occlusion ----------------------------------------------
    if (this.aoPass.enabled) {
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
    const histRead = this.history[this.historyIndex]
    const histWrite = this.history[this.historyIndex ^ 1]
    this.resolveMat.uniforms.tCurrent.value = this.sceneRT.texture
    this.resolveMat.uniforms.tHistory.value = histRead.texture
    this.resolveMat.uniforms.uBlend.value =
      taaOn && this.historyValid ? s.taa.blend : 0
    this._blit(this.resolveMat, histWrite)
    this.historyIndex ^= 1
    this.historyValid = true
    let src = histWrite

    // --- 5. depth of field --------------------------------------------------
    if (this._dofActive) {
      this.cocMat.uniforms.tDiffuse.value = src.texture
      this._blit(this.cocMat, this.cocRT)
      this._blit(this.bokehMat, this.bokehRT)
      this.dofCompMat.uniforms.tDiffuse.value = src.texture
      const dst = src === this.hdrA ? this.hdrB : this.hdrA
      this._blit(this.dofCompMat, dst)
      src = dst
    }

    // --- 6. motion blur -----------------------------------------------------
    const mbOn = s.motionBlur.enabled && this._enabled.motionBlur
    if (mbOn) {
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
    // ONE exposure value for the whole frame, resolved here and handed to both
    // the bloom prefilter and the composite. Nothing else in the stack scales
    // radiance: `renderer.toneMapping` is NoToneMapping, so this is it.
    const exposure = r.toneMappingExposure * s.exposureTrim

    if (s.bloom.enabled && this._enabled.bloom) {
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
        this._blit(this.bloomUpMat, this.bloomRT[i - 1], false)
      }
    }

    // --- 8. composite -------------------------------------------------------
    this.compositeMat.uniforms.tDiffuse.value = src.texture
    this.compositeMat.uniforms.uExposure.value = exposure
    this.compositeMat.uniforms.uBloom.value =
      s.bloom.enabled && this._enabled.bloom ? this._bloomGain() : 0
    this._blit(this.compositeMat, this.ldrA)

    // --- 9/10. SMAA + finish ------------------------------------------------
    let ldr = this.ldrA
    if (this.smaaPass.enabled) {
      this.smaaPass.renderToScreen = false
      const smaaRender = this.smaaPass.render as unknown as (
        this: SMAAPass,
        renderer: THREE.WebGLRenderer,
        writeBuffer: THREE.WebGLRenderTarget,
        readBuffer: THREE.WebGLRenderTarget,
      ) => void
      smaaRender.call(this.smaaPass, r, this.ldrB, this.ldrA)
      ldr = this.ldrB
    }
    this.finishMat.uniforms.tDiffuse.value = ldr.texture
    this.finishMat.uniforms.uTime.value = this.time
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
    clear = true,
  ): void {
    const r = this.renderer
    r.setRenderTarget(target)
    if (clear) r.clear(true, false, false)
    this.quad.material = material
    this.quad.render(r)
  }

  dispose(): void {
    this.quad.dispose()
    for (const m of this._gbMaterials.values()) m.dispose()
    this._gbMaterials.clear()
    const targets: THREE.WebGLRenderTarget[] = [
      this.gbuffer,
      this.sceneRT,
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
    this.smaaPass.dispose()
    this.lut.dispose()
    this.dirt.dispose()
  }
}
