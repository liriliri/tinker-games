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
  mrt,
  output,
  pass,
  renderOutput,
  screenUV,
  sin,
  uniform,
  vec2,
  vec3,
  vec4,
  velocity,
} from 'three/tsl'
import GTAONode from 'three/addons/tsl/display/GTAONode.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { InternalResolutionTRAA } from './internalResolutionTRAA'
import { QUALITY, type QualityTier } from './quality'

export class NodePostFX {
  private rainGrade = false
  private overcastGrade = false
  private readonly scenePass
  private readonly pipeline
  private readonly bloomNode
  private readonly ambientOcclusion
  private readonly temporal: InternalResolutionTRAA
  private renderScale = 1
  private readonly exposure = uniform(1)
  private readonly skyGlare = uniform(new Vector3(0.5, 0.5, 0))
  private readonly wet = uniform(0)
  private readonly bloomWeight = uniform(0.2)
  private readonly grainSeed = uniform(0)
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
    this.scenePass.setMRT(mrt({ output, velocity }))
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
    this.ambientOcclusion = new GTAONode(
      this.scenePass.getTextureNode('depth'),
      // GTAO reconstructs view-space normals from the scene depth when omitted.
      null!,
      camera,
    )
    this.ambientOcclusion.resolutionScale = 0.25
    this.ambientOcclusion.radius.value = 1.3
    this.temporal = new InternalResolutionTRAA(
      sceneColor,
      this.scenePass.getTextureNode('depth'),
      this.scenePass.getTextureNode('velocity'),
      camera,
      renderer,
      this.scenePass,
    )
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
    this.bloomWeight.value = this.bloomEnabled ? 1 : 0.2
  }

  setQuality(quality: QualityTier): void {
    this.quality = quality
    this.ambientOcclusion.samples.value = 4
    this.rebuild()
  }

  setRenderScale(scale: number): void {
    this.renderScale = scale
    this.updateSceneResolution()
  }

  resetHistory(): void {
    this.temporal.setSize(1, 1)
  }

  private rebuild(): void {
    let result = vec4(this.temporal.getTextureNode().rgb, 1)
    if (this.quality !== 'low') {
      // Screen-space AO also dims pixels already darkened by the car shadows.
      const ao = this.ambientOcclusion.getTextureNode().r
      result = vec4(result.rgb.mul(mix(1, ao, 0.35)), result.a)
    }
    result = vec4(result.rgb.mul(this.exposure), result.a)
    // Always keep a subtle bloom halo on clear days so specular edges feel less harsh.
    const glare = this.bloomNode.rgb.clamp(0, 0.35).mul(this.bloomWeight)
    result = vec4(result.rgb.add(glare), result.a)
    const luma = result.rgb.dot(vec3(0.2126, 0.7152, 0.0722))
    result = vec4(mix(result.rgb, vec3(luma), this.wet.mul(0.08)), result.a)
    const vignette = float(1).sub(
      screenUV.sub(0.5).length().smoothstep(0.28, 0.72).mul(0.15),
    )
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
            .mul(0.14),
        ),
      result.a,
    )
    // AgX handles the highlight shoulder and gamut compression together.
    const mapped = agxToneMapping(result.rgb, float(1)) as Node<'vec3'>
    const display = renderOutput(vec4(mapped, result.a), NoToneMapping)
    // Subtle dark-weighted film grain + anti-banding dither (inspired by spa's develop.wgsl).
    const noise = fract(
      sin(
        dot(
          screenUV.add(vec2(this.grainSeed, this.grainSeed.mul(0.73))),
          vec2(12.9898, 78.233),
        ),
      ).mul(43758.5453),
    ).sub(0.5)
    const outLuma = display.rgb.dot(vec3(0.2126, 0.7152, 0.0722))
    const grainAmp = mix(float(0.012), float(0.003), outLuma.clamp(0, 1))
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
    this.temporal.dispose()
    this.bloomNode.dispose()
    this.ambientOcclusion.dispose()
    this.scenePass.dispose()
    this.pipeline.dispose()
  }
}
