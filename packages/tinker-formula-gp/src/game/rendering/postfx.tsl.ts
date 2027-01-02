import {
  MathUtils,
  NoToneMapping,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from 'three'
import { RenderPipeline, type Node, type WebGPURenderer } from 'three/webgpu'
import {
  float,
  floor,
  Fn,
  fract,
  mix,
  mrt,
  normalView,
  output,
  pass,
  renderOutput,
  screenUV,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { smaa, type SMAANode } from 'three/addons/tsl/display/SMAANode.js'
import SSRNode, { ssr } from 'three/addons/tsl/display/SSRNode.js'
import { QUALITY, type QualityTier } from './quality'

export interface PostFXFlags {
  roadMirror: boolean
  antialias: boolean
  bloom: boolean
  grade: boolean
  vignette: boolean
  flare: boolean
  tonemap: boolean
  grain: boolean
  lens: boolean
  sharpen: boolean
  drops: boolean
}

const LUMA = vec3(0.2126, 0.7152, 0.0722)

// spa camera/curve.wgsl constants (SDR: top = displayPeak / PAPER = 2.5 / 2.5 = 1.0).
const CURVE_GAIN = 0.469
const CURVE_TURN = 0.42
const CURVE_STEEP = 1.588
const CURVE_KNEE = 0.75
const CURVE_KEEP = 0.4
const CURVE_RICH = 1.032

const spaCurveScalar = (x: Node<'float'>): Node<'float'> => {
  const safe = x.max(0)
  const y = float(CURVE_GAIN)
    .mul(safe)
    .mul(
      float(1)
        .add(safe.div(CURVE_TURN).pow(3))
        .pow((CURVE_STEEP - 1) / 3),
    )
  const shoulder = float(CURVE_KNEE).add(
    float(1 - CURVE_KNEE).mul(
      float(1).sub(
        float(CURVE_KNEE)
          .sub(y)
          .div(1 - CURVE_KNEE)
          .exp(),
      ),
    ),
  )
  return y.lessThan(CURVE_KNEE).select(y, shoulder)
}

const spaHash33 = Fn(([p]: [Node<'vec3'>]) => {
  const q0 = fract(p.mul(vec3(0.1031, 0.103, 0.0973)))
  const q1 = q0.add(q0.dot(q0.yxz.add(33.33)))
  return fract(q1.xxy.add(q1.yxx).mul(q1.zyx))
})

const spaGhost = (
  p: Node<'vec2'>,
  sun: Node<'vec2'>,
  along: number,
  size: number,
  tint: Node<'vec3'>,
): Node<'vec3'> => {
  const r = p.sub(sun.mul(along)).length().div(size)
  return tint
    .mul(float(1).sub(r.smoothstep(0.82, 1)))
    .mul(float(0.35).add(r.mul(r).mul(0.65)))
}

// spa camera/drops.wgsl lightweight single-layer procedural lens droplet cover.
const spaLensDropCover = Fn(([uv, time, seed]: [Node<'vec2'>, Node<'float'>, Node<'float'>]) => {
  const cell = floor(uv)
  const f = fract(uv)
  const q0 = fract(vec2(cell.x, cell.y).mul(vec2(0.1031, 0.103)).add(seed))
  const q1 = q0.add(q0.dot(vec2(q0.y, q0.x).add(33.33)))
  const h = fract(vec2(q1.x.add(q1.y).mul(q1.x), q1.x.add(q1.y).mul(q1.y)))
  const clock = time.mul(float(0.08).add(h.y.mul(0.1))).add(h.x.mul(7))
  const age = fract(clock)
  const life = age.smoothstep(0, 0.04).mul(float(1).sub(age.smoothstep(0.75, 1)))
  const size = float(0.11).add(h.x.mul(h.x).mul(0.2)).mul(h.y.greaterThan(0.78).select(float(1), float(0))).mul(life)
  const offset = f.sub(0.5).sub(h.sub(0.5).mul(0.4))
  const r = offset.length().div(size.max(1e-4))
  const q = float(1).sub(r.mul(r)).clamp(0, 1)
  return q.mul(q).mul(0.55)
})

// Subtle onboard camera barrel distortion amount (spa lens.shape.y).
const LENS_DISTORTION = 0.025

/**
 * Post-processing aligned with references/spa's camera pipeline while keeping
 * Three.js native BloomNode and renderOutput sRGB encoding:
 * - thresholdless low-res Bloom blended via energy-conserving mix()
 * - 3x3 luminance sun-visibility flare + 4 lens ghosts
 * - aspect/FOV-aware cos^4 vignette approximation
 * - analytic curve.wgsl filmic tone curve (KEEP=0.4, RICH=1.032)
 * - triangular chromatic film grain + 0.5/255 anti-banding dither
 */
export class NodePostFX {
  private rainGrade = false
  private overcastGrade = false
  private readonly scenePass
  private readonly pipeline
  private readonly bloomNode
  private smaaNode: SMAANode | null = null
  private ssrNode: SSRNode | null = null
  private renderScale = 1
  private readonly exposure = uniform(1)
  private readonly skyGlare = uniform(new Vector3(0.5, 0.5, 0))
  private readonly bloomMix = uniform(0.04)
  private readonly aspect = uniform(16 / 9)
  private readonly tanHalfFov = uniform(Math.tan(MathUtils.degToRad(55) * 0.5))
  private readonly gradeOn = uniform(1)
  private readonly vignetteOn = uniform(1)
  private readonly flareOn = uniform(1)
  private readonly tonemapOn = uniform(1)
  private readonly grainOn = uniform(1)
  private readonly lensOn = uniform(1)
  private readonly sharpenOn = uniform(1)
  private readonly dropsOn = uniform(1)
  private readonly grainFrame = uniform(0)
  private readonly elapsed = uniform(0)
  private readonly _flags: PostFXFlags = {
    roadMirror: true,
    antialias: true,
    bloom: true,
    grade: true,
    vignette: true,
    flare: true,
    tonemap: true,
    grain: true,
    lens: true,
    sharpen: true,
    drops: true,
  }
  private frameCounter = 0
  private quality: QualityTier

  constructor(
    private readonly renderer: WebGPURenderer,
    scene: Scene,
    private readonly camera: PerspectiveCamera,
    quality: QualityTier,
  ) {
    this.quality = quality
    this.scenePass = pass(scene, camera)
    this.pipeline = new RenderPipeline(renderer)
    this.pipeline.outputColorTransform = false
    const sceneColor = this.scenePass.getTextureNode()
    // spa bloom.wgsl: no threshold, clamp to [0, 600] to prevent fireflies, 0.62 upsample mix.
    this.bloomNode = bloom(
      vec4(sceneColor.rgb.mul(this.exposure).clamp(0, 600), 1),
      1,
      0.62,
      0,
    )
    this.bloomNode.setResolutionScale(0.2)
    this.setQuality(quality)
  }

  get internalResolution(): readonly [number, number] {
    const { width, height } = this.scenePass.renderTarget
    return [width, height]
  }

  setWeatherGrade(rain: boolean, overcast: boolean): void {
    const rainChanged = this.rainGrade !== rain
    this.rainGrade = rain
    this.overcastGrade = overcast
    // spa develop.wgsl: mix(c, bloom, 0.04 + 0.05 * lensWater + 0.05 * dust).
    const water = rain ? 1 : overcast ? 0.35 : 0
    this.bloomMix.value = 0.04 + 0.05 * water
    if (rainChanged) this.rebuild()
  }

  setQuality(quality: QualityTier): void {
    this.quality = quality
    this.rebuild()
  }

  setRenderScale(scale: number): void {
    this.renderScale = scale
    this.updateSceneResolution()
    this.bloomNode.setResolutionScale(0.2 * this.renderScale)
  }

  resetHistory(): void {
    // No temporal history buffer in the streamlined pipeline.
  }

  get flags(): Readonly<PostFXFlags> {
    return this._flags
  }

  setFlag<K extends keyof PostFXFlags>(key: K, value: boolean): void {
    const changed = this._flags[key] !== value
    this._flags[key] = value
    const v = Number(value)
    switch (key) {
      case 'roadMirror':
      case 'antialias':
      case 'bloom':
        if (changed) this.rebuild()
        break
      case 'grade':
        this.gradeOn.value = v
        break
      case 'vignette':
        this.vignetteOn.value = v
        break
      case 'flare':
        this.flareOn.value = v
        break
      case 'tonemap':
        this.tonemapOn.value = v
        break
      case 'grain':
        this.grainOn.value = v
        break
      case 'lens':
        this.lensOn.value = v
        break
      case 'sharpen':
        this.sharpenOn.value = v
        if (changed) this.rebuild()
        break
      case 'drops':
        this.dropsOn.value = v
        if (changed && this.rainGrade) this.rebuild()
        break
    }
  }

  private rebuild(): void {
    const sceneColor = this.scenePass.getTextureNode()
    const wide = vec2(this.aspect, 1)
    const pRaw = screenUV.sub(0.5).mul(wide)
    const r2 = pRaw.dot(pRaw).div(wide.dot(wide).mul(0.25))
    // spa develop.wgsl barrel distortion + lateral chromatic aberration.
    const distScale = float(1)
      .add(r2.mul(LENS_DISTORTION))
      .div(1 + LENS_DISTORTION)
    const warpedUV = vec2(0.5).add(
      screenUV.sub(0.5).mul(mix(float(1), distScale, this.lensOn)),
    )
    const edge = float(0.0005)
    const at = warpedUV.clamp(edge, float(1).sub(edge))
    const split = screenUV.sub(0.5).mul(r2).mul(0.0011).mul(this.lensOn)
    const sampledRGB = vec3(
      sceneColor.sample(at.add(split).clamp(edge, float(1).sub(edge))).r,
      sceneColor.sample(at).g,
      sceneColor.sample(at.sub(split).clamp(edge, float(1).sub(edge))).b,
    )
    let color: Node<'vec3'> = sampledRGB.mul(this.exposure)

    // Enable normal MRT only when rain SSR is actually active (avoids extra full-res write in dry weather).
    const useSSR = this._flags.roadMirror && this.rainGrade
    this.scenePass.setMRT(useSSR ? mrt({ output, normal: normalView }) : null)

    // Screen-space reflections (replaces expensive full-scene planar RoadMirror).
    // Runs only in wet weather when `roadMirror` is enabled; half resolution, zero extra draw calls.
    this.ssrNode?.dispose()
    this.ssrNode = null
    if (useSSR) {
      const sceneDepth = this.scenePass.getTextureNode('depth')
      const sceneNormal = this.scenePass.getTextureNode('normal')
      const node = ssr(sceneColor, sceneDepth, sceneNormal.rgb, {
        reflectNonMetals: true,
        binaryRefine: true,
        camera: this.camera,
      })
      node.resolutionScale = 0.5
      node.quality.value = 0.35
      node.maxDistance.value = 60
      node.thickness.value = 0.35
      this.ssrNode = node
      const refl = node
      color = mix(
        color,
        refl.rgb.mul(this.exposure).clamp(0, 4),
        refl.a.mul(0.38).clamp(0, 0.55),
      )
    }

    // Evaluate bloom only when bloom, sharpen, or rain drops actually need it.
    const needsBloom =
      this._flags.bloom ||
      this._flags.sharpen ||
      (this.rainGrade && this._flags.drops)
    const bloomRGB = needsBloom ? this.bloomNode.rgb.clamp(0, 600) : null

    if (bloomRGB && this._flags.sharpen) {
      // spa develop.wgsl in-camera unsharp mask (reuses low-res bloom buffer, clamped to avoid halos).
      const crisp = color
        .add(color.sub(bloomRGB).mul(0.22))
        .clamp(color.mul(0.8), color.mul(1.25))
      color = crisp
    }

    // Rain-only out-of-focus lens droplets (spa drops.wgsl, reuses blurred bloom buffer).
    if (bloomRGB && this.rainGrade && this._flags.drops) {
      const dropUV = screenUV.sub(0.5).mul(wide)
      const c0 = spaLensDropCover(dropUV.mul(10).add(0.5), this.elapsed, float(1.7))
      const c1 = spaLensDropCover(dropUV.mul(22).add(0.5), this.elapsed, float(4.3)).mul(0.65)
      const cover = c0.max(c1).clamp(0, 0.75)
      color = mix(color, bloomRGB.mul(1.25).max(color.mul(0.92)), cover)
    }

    // Energy-conserving lens bloom mix (spa develop.wgsl).
    if (bloomRGB && this._flags.bloom) {
      color = mix(color, bloomRGB, this.bloomMix)
    }

    // 3x3 luminance sun visibility + inverse-square glare + 4 lens ghosts (spa develop.wgsl).
    const p = pRaw
    const sunUV = this.skyGlare.xy
    const s = sunUV.sub(0.5).mul(wide)
    let seen: Node<'float'> = float(0)
    const tapStep = vec2(float(1).div(this.aspect), 1).mul(0.003)
    for (let k = 0; k < 9; k++) {
      const ox = (k % 3) - 1
      const oy = Math.floor(k / 3) - 1
      const sampleLum = sceneColor
        .sample(sunUV.add(vec2(ox, oy).mul(tapStep)))
        .rgb.mul(this.exposure)
        .dot(LUMA)
      seen = seen.add(sampleLum.smoothstep(0.35, 0.9).mul(1 / 9))
    }
    const sunEnergy = seen.mul(this.skyGlare.z).mul(this.flareOn)
    const angle = p.sub(s).length().mul(2).mul(this.tanHalfFov).mul(57.3)
    const glare = float(1.4).div(angle.mul(angle).add(1.2)).mul(0.12)
    const ghosts = spaGhost(p, s, -0.45, 0.075, vec3(0.5, 0.9, 0.65))
      .add(spaGhost(p, s, -0.82, 0.16, vec3(0.7, 0.55, 0.9)))
      .add(spaGhost(p, s, 0.42, 0.035, vec3(1.0, 0.7, 0.4)))
      .add(spaGhost(p, s, -1.35, 0.27, vec3(0.45, 0.6, 0.9)))
      .mul(0.08)
    color = color.add(sunEnergy.mul(glare.add(ghosts)))

    // Aspect/FOV-aware cos^4 vignette (spa develop.wgsl).
    const tan2 = this.tanHalfFov.mul(this.tanHalfFov)
    const vignetteRaw = float(1)
      .add(p.dot(p).mul(4).mul(tan2))
      .pow(float(-0.6))
    color = color.mul(mix(float(1), vignetteRaw, this.vignetteOn))

    // spa develop.wgsl onboard small-camera colour matrix + gentle highlight knee (gated by gradeOn).
    const smallCam = vec3(
      color.r.mul(0.992).add(color.g.mul(-0.059)).add(color.b.mul(0.004)),
      color.r.mul(0.093).add(color.g.mul(0.999)).add(color.b.mul(-0.099)),
      color.r.mul(-0.004).add(color.g.mul(0.067)).add(color.b.mul(0.95)),
    ).max(0)
    color = mix(color, smallCam, this.gradeOn.mul(0.45))

    // Analytic curve.wgsl tone mapping (with RICH saturation & KEEP=0.4 highlight preservation).
    const rawLuma = color.dot(LUMA)
    const rich = mix(float(1), float(CURVE_RICH), this.gradeOn)
    const c = mix(vec3(rawLuma), color, rich).max(0)
    const l = c.dot(LUMA).max(1e-6)
    const perChannel = vec3(
      spaCurveScalar(c.r),
      spaCurveScalar(c.g),
      spaCurveScalar(c.b),
    )
    const byLuma = c.mul(spaCurveScalar(l).div(l)).clamp(0, 1)
    const mapped = mix(perChannel, byLuma, CURVE_KEEP)
    const toneOutput = mix(color, mapped, this.tonemapOn)
    // SMAA runs on linear input before sRGB conversion (no MRT required, sharper than FXAA).
    this.smaaNode?.dispose()
    this.smaaNode = null
    const aaInput = vec4(toneOutput, 1)
    let aaOutput: Node<'vec4'> = aaInput
    if (this._flags.antialias) {
      this.smaaNode = smaa(aaInput)
      aaOutput = this.smaaNode as unknown as Node<'vec4'>
    }
    const display = renderOutput(aaOutput, NoToneMapping)

    // Triangular chromatic film grain + 0.5/255 anti-banding dither (spa develop.wgsl).
    const cell = vec3(
      screenUV.mul(vec2(this.aspect.mul(1080), 1080)).floor(),
      this.grainFrame,
    )
    const n = spaHash33(cell).add(spaHash33(cell.yxz.add(71))).sub(1)
    const outLuma = display.rgb.dot(LUMA).max(0)
    const rough = mix(
      float(0.028),
      float(0.007),
      outLuma.sqrt().mul(1.15).clamp(0, 1),
    ).mul(this.grainOn)
    const grain = mix(vec3(n.g), n, 0.35).mul(rough)
    const dither = n.b.mul(0.5 / 255)
    const graded = display.rgb.add(grain).add(dither).max(0)

    this.updateSceneResolution()
    this.pipeline.outputNode = vec4(graded, 1)
    this.pipeline.needsUpdate = true
  }

  setSunScreen(u: number, v: number, visibility: number): void {
    this.skyGlare.value.set(u, 1 - v, visibility)
  }

  async compileScene(): Promise<void> {
    await this.scenePass.compileAsync(this.renderer)
  }

  private updateSceneResolution(): void {
    const scale = QUALITY[this.quality].internalScale * this.renderScale
    this.scenePass.setResolutionScale(scale)
  }

  render(dt = 1 / 60): void {
    this.frameCounter = (this.frameCounter + 1) % 512
    this.grainFrame.value = this.frameCounter
    this.elapsed.value += dt
    this.exposure.value = this.renderer.toneMappingExposure
    this.aspect.value = this.camera.aspect || 16 / 9
    this.tanHalfFov.value = Math.tan(MathUtils.degToRad(this.camera.fov) * 0.5)
    this.pipeline.render()
  }

  dispose(): void {
    this.ssrNode?.dispose()
    this.ssrNode = null
    this.smaaNode?.dispose()
    this.smaaNode = null
    this.bloomNode.dispose()
    this.scenePass.dispose()
    this.pipeline.dispose()
  }
}
