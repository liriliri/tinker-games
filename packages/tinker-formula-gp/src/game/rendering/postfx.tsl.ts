import {
  NoToneMapping,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from 'three'
import { RenderPipeline, type Node, type WebGPURenderer } from 'three/webgpu'
import {
  agxToneMapping,
  float,
  mix,
  mrt,
  output,
  pass,
  renderOutput,
  rtt,
  screenUV,
  uniform,
  vec3,
  vec4,
  velocity,
} from 'three/tsl'
import GTAONode from 'three/addons/tsl/display/GTAONode.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { fxaa } from 'three/addons/tsl/display/FXAANode.js'
import { smaa } from 'three/addons/tsl/display/SMAANode.js'
import { InternalResolutionTRAA } from './internalResolutionTRAA'
import { QUALITY, type AntiAliasing, type QualityTier } from './quality'

export class NodePostFX {
  private rainGrade = false
  private overcastGrade = false
  private readonly scenePass
  private readonly pipeline
  private readonly bloomNode
  private readonly ambientOcclusion
  private renderScale = 1
  private readonly exposure = uniform(1)
  private readonly skyGlare = uniform(new Vector3(0.5, 0.5, 0))
  private readonly wet = uniform(0)
  private aa: AntiAliasing = 'auto'
  private quality: QualityTier
  private spatial?: ReturnType<typeof smaa> | ReturnType<typeof fxaa>
  private temporal?: InternalResolutionTRAA
  private readonly intermediateTargets: ReturnType<typeof rtt>[] = []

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
    // Bloom threshold is in exposed, scene-linear units.
    this.bloomNode = bloom(
      vec4(sceneColor.rgb.mul(this.exposure).clamp(0, 4), 1),
      0.14,
      0.5,
      1.35,
    )
    this.bloomNode.setResolutionScale(0.3)
    this.ambientOcclusion = new GTAONode(
      this.scenePass.getTextureNode('depth'),
      // GTAO reconstructs view-space normals from the scene depth when omitted.
      null!,
      camera,
    )
    this.ambientOcclusion.resolutionScale = 0.3
    this.ambientOcclusion.radius.value = 1.3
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
    const previousBloom = this.bloomEnabled
    this.rainGrade = rain
    this.overcastGrade = overcast
    if (this.bloomEnabled !== previousBloom) this.rebuild()
  }

  setQuality(quality: QualityTier): void {
    this.quality = quality
    this.ambientOcclusion.samples.value = quality === 'low' ? 4 : 8
    this.rebuild()
  }

  setAntiAliasing(mode: AntiAliasing): void {
    this.aa = mode
    this.rebuild()
  }

  setRenderScale(scale: number): void {
    this.renderScale = scale
    this.updateSceneResolution()
  }

  resetHistory(): void {
    this.temporal?.setSize(1, 1)
  }

  private configureVelocity(enabled: boolean): void {
    if (enabled === Boolean(this.scenePass.getMRT())) return

    const target = this.scenePass.renderTarget
    target.dispose()
    const motion = this.scenePass.getTexture('velocity')
    if (enabled) {
      // PassNode caches the texture even when its attachment is removed.
      if (!target.textures.includes(motion)) target.textures.push(motion)
      this.scenePass.setMRT(mrt({ output, velocity }))
    } else {
      target.textures.splice(target.textures.indexOf(motion), 1)
      this.scenePass.setMRT(null)
    }
  }

  private disposeIntermediateTargets(): void {
    for (const target of this.intermediateTargets)
      target.renderTarget?.dispose()
    this.intermediateTargets.length = 0
  }

  private rebuild(): void {
    this.disposeIntermediateTargets()
    this.spatial?.dispose()
    this.temporal?.dispose()
    this.spatial = this.temporal = undefined
    const color = this.scenePass.getTextureNode()
    const aa =
      this.aa === 'auto' ? (this.quality === 'low' ? 'fxaa' : 'smaa') : this.aa
    // TRAA requires matching color, depth and velocity buffer dimensions.
    this.configureVelocity(aa === 'taa')
    let result = color.mul(1)
    if (this.quality !== 'low') {
      // Screen-space AO also dims pixels already darkened by the car shadows.
      const ao = this.ambientOcclusion.getTextureNode().r
      result = vec4(result.rgb.mul(mix(1, ao, 0.35)), result.a)
    }
    result = vec4(result.rgb.mul(this.exposure), result.a)
    if (this.bloomEnabled) {
      const glare = this.bloomNode.rgb.clamp(0, 0.35)
      result = vec4(result.rgb.add(glare), result.a)
    }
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
    if (aa === 'smaa') {
      this.spatial = smaa(display)
    } else if (aa === 'fxaa') {
      this.spatial = fxaa(display)
    }
    if (aa === 'taa') {
      const image = rtt(display)
      this.intermediateTargets.push(image)
      this.temporal = new InternalResolutionTRAA(
        image,
        this.scenePass.getTextureNode('depth'),
        this.scenePass.getTextureNode('velocity'),
        this.camera,
        this.renderer,
        this.scenePass,
      )
    }
    this.updateSceneResolution()
    this.pipeline.outputNode = this.temporal ?? this.spatial ?? display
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
    this.intermediateTargets[0]?.setResolutionScale(scale)
  }

  render(): void {
    this.exposure.value = this.renderer.toneMappingExposure
    this.wet.value = Number(this.rainGrade)
    this.pipeline.render()
  }

  dispose(): void {
    this.disposeIntermediateTargets()
    this.spatial?.dispose()
    this.temporal?.dispose()
    this.bloomNode.dispose()
    this.ambientOcclusion.dispose()
    this.scenePass.dispose()
    this.pipeline.dispose()
  }
}
