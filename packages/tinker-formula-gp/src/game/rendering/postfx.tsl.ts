import {
  NoToneMapping,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from 'three'
import { RenderPipeline, type Node, type WebGPURenderer } from 'three/webgpu'
import {
  agxToneMapping,
  dot,
  float,
  fract,
  mix,
  pass,
  renderOutput,
  screenUV,
  sin,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { QUALITY, type QualityTier } from './quality'

export interface PostFXFlags {
  bloom: boolean
  grade: boolean
  vignette: boolean
  flare: boolean
  tonemap: boolean
  grain: boolean
}

/**
 * Streamlined post-processing without GTAONode, TRAANode, or velocity MRT:
 * scene pass, low-res Bloom (0.2× scaled with renderScale), subtle wet grade,
 * highlight desaturation, vignette, sun glare, AgX tone mapping and dither.
 */
export class NodePostFX {
  private rainGrade = false
  private overcastGrade = false
  private readonly scenePass
  private readonly pipeline
  private readonly bloomNode
  private renderScale = 1
  private readonly exposure = uniform(1)
  private readonly skyGlare = uniform(new Vector3(0.5, 0.5, 0))
  private readonly wet = uniform(0)
  private readonly bloomWeight = uniform(0.2)
  private readonly gradeOn = uniform(1)
  private readonly vignetteOn = uniform(1)
  private readonly flareOn = uniform(1)
  private readonly tonemapOn = uniform(1)
  private readonly grainOn = uniform(1)
  private readonly grainSeed = uniform(0)
  private readonly _flags: PostFXFlags = {
    bloom: true,
    grade: true,
    vignette: true,
    flare: true,
    tonemap: true,
    grain: true,
  }
  private frameCounter = 0
  private quality: QualityTier

  constructor(
    private readonly renderer: WebGPURenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    quality: QualityTier,
  ) {
    this.quality = quality
    this.scenePass = pass(scene, camera)
    this.pipeline = new RenderPipeline(renderer)
    this.pipeline.outputColorTransform = false
    const sceneColor = this.scenePass.getTextureNode()
    // Bloom threshold is in exposed, scene-linear units.
    this.bloomNode = bloom(
      vec4(sceneColor.rgb.mul(this.exposure).clamp(0, 4), 1),
      0.14,
      0.5,
      1.35,
    )
    this.bloomNode.setResolutionScale(0.2)
    this.setQuality(quality)
  }

  get internalResolution(): readonly [number, number] {
    const { width, height } = this.scenePass.renderTarget
    return [width, height]
  }

  private get bloomEnabled(): boolean {
    return this.rainGrade || this.overcastGrade
  }

  setWeatherGrade(rain: boolean, overcast: boolean): void {
    this.rainGrade = rain
    this.overcastGrade = overcast
    this.bloomWeight.value = this.bloomEnabled ? 0.85 : 0.2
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
    }
  }

  private rebuild(): void {
    const sceneColor = this.scenePass.getTextureNode()
    let result = vec4(sceneColor.rgb.mul(this.exposure), 1)
    if (this._flags.bloom) {
      const glare = this.bloomNode.rgb
        .clamp(0, 0.45)
        .mul(this.bloomWeight)
      result = vec4(result.rgb.add(glare), result.a)
    }

    // Subtle filmic highlight roll-off / desaturation + wet grade (matching apexline).
    const luma = result.rgb.dot(vec3(0.2126, 0.7152, 0.0722))
    const hiDesat = luma.smoothstep(0.31, 1.18).mul(0.14)
    result = vec4(
      mix(
        result.rgb,
        vec3(luma),
        this.wet.mul(0.08).add(hiDesat).clamp(0, 1).mul(this.gradeOn),
      ),
      result.a,
    )

    const vignetteRaw = float(1).sub(
      screenUV.sub(0.5).length().smoothstep(0.28, 0.72).mul(0.15),
    )
    const vignette = mix(float(1), vignetteRaw, this.vignetteOn)
    const sunDepth = this.scenePass
      .getTextureNode('depth')
      .sample(this.skyGlare.xy).r
    const skyVisible = sunDepth.smoothstep(0.9997, 1)
    const flare = float(1)
      .sub(screenUV.distance(this.skyGlare.xy).smoothstep(0, 0.42))
      .pow(3)
    result = vec4(
      result.rgb
        .mul(vignette)
        .add(
          vec3(1, 0.76, 0.52)
            .mul(flare)
            .mul(this.skyGlare.z)
            .mul(skyVisible)
            .mul(0.14)
            .mul(this.flareOn),
        ),
      result.a,
    )

    // AgX handles the highlight shoulder and gamut compression together.
    const mapped = agxToneMapping(result.rgb, float(1)) as Node<'vec3'>
    const toneOutput = mix(result.rgb, mapped, this.tonemapOn)
    const display = renderOutput(vec4(toneOutput, result.a), NoToneMapping)
    // Subtle dark-weighted film grain + anti-banding dither.
    const noise = fract(
      sin(
        dot(
          screenUV.add(vec2(this.grainSeed, this.grainSeed.mul(0.73))),
          vec2(12.9898, 78.233),
        ),
      ).mul(43758.5453),
    ).sub(0.5)
    const outLuma = display.rgb.dot(vec3(0.2126, 0.7152, 0.0722))
    const grainAmp = mix(float(0.012), float(0.003), outLuma.clamp(0, 1)).mul(
      this.grainOn,
    )
    const graded = display.rgb.add(noise.mul(grainAmp)).max(0)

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

  render(): void {
    this.frameCounter = (this.frameCounter + 1) % 512
    this.grainSeed.value = this.frameCounter * 0.013
    this.exposure.value = this.renderer.toneMappingExposure
    this.wet.value = Number(this.rainGrade)
    this.pipeline.render()
  }

  dispose(): void {
    this.bloomNode.dispose()
    this.scenePass.dispose()
    this.pipeline.dispose()
  }
}
