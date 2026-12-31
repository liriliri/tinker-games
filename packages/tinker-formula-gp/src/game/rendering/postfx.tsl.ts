import {
  NoToneMapping,
  Vector2,
  Vector3,
  type PerspectiveCamera,
  type Scene,
} from 'three'
import { RenderPipeline, type Node, type WebGPURenderer } from 'three/webgpu'
import {
  acesFilmicToneMapping,
  float,
  min,
  max,
  mix,
  mrt,
  output,
  pass,
  renderOutput,
  rtt,
  screenSize,
  screenUV,
  texture3D,
  textureSize,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
  velocity,
} from 'three/tsl'
import GTAONode from 'three/addons/tsl/display/GTAONode.js'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js'
import { fxaa } from 'three/addons/tsl/display/FXAANode.js'
import { smaa } from 'three/addons/tsl/display/SMAANode.js'
import { traa } from 'three/addons/tsl/display/TRAANode.js'
import { createGradeLut } from './textures/lookOptions'
import type { AntiAliasing, QualityTier } from './quality'

// Cap the extra samples independently of the selected framebuffer resolution.
const SUPERSAMPLE_PIXELS = 1920 * 1080

export class NodePostFX {
  readonly settings = { dof: { enabled: false, focus: 20 } }
  rainGrade = false
  overcastGrade = false
  bypass = false
  private readonly scenePass
  private readonly pipeline
  private readonly bloomNode
  private readonly ambientOcclusion
  private readonly gradeLut = createGradeLut()
  private readonly bufferSize = new Vector2()
  private supersample = false
  private readonly exposure = uniform(1)
  private readonly focus = uniform(20)
  private readonly shutter = uniform(0.1)
  private readonly blurLimitPixels = uniform(4)
  private readonly speedBlur = uniform(0)
  private readonly blurCenter = uniform(new Vector2(0.5, 0.5))
  private readonly skyGlare = uniform(new Vector3(0.5, 0.5, 0))
  private readonly wet = uniform(0)
  private readonly overcast = uniform(0)
  private readonly enabled = new Map<string, boolean>([
    ['ao', true],
    ['bloom', true],
    ['look', true],
    ['preGrade', true],
  ])
  private aa: AntiAliasing = 'auto'
  private quality: QualityTier
  private spatial?: ReturnType<typeof smaa> | ReturnType<typeof fxaa>
  private temporal?: ReturnType<typeof traa>
  private depthOfField?: ReturnType<typeof dof>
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
    // The WebGL bloom threshold is in exposed, scene-linear units.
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
    this.ambientOcclusion.resolutionScale = 0.4
    this.ambientOcclusion.radius.value = 1.3
    this.setQuality(quality)
  }

  enable(name: string, on: boolean): void {
    this.enabled.set(name, on)
    this.rebuild()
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

  resetHistory(): void {
    // TRAA reseeds its history from the current frame after a size change.
    // setSize exists in Three.js but is missing from its TRAANode declaration.
    const temporal = this.temporal as
      | (ReturnType<typeof traa> & {
          setSize(width: number, height: number): void
        })
      | undefined
    temporal?.setSize(1, 1)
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
    this.depthOfField?.dispose()
    this.temporal?.dispose()
    this.spatial = this.depthOfField = this.temporal = undefined
    const color = this.scenePass.getTextureNode()
    const aa =
      this.aa === 'auto' ? (this.quality === 'low' ? 'fxaa' : 'smaa') : this.aa
    // TRAA requires matching color, depth and velocity buffer dimensions.
    this.configureVelocity(aa === 'taa')
    this.supersample =
      aa === 'smaa' && (this.quality === 'high' || this.quality === 'ultra')
    this.updateSceneResolution()
    let result = color.mul(1)
    if (this.enabled.get('ao') && this.quality !== 'low') {
      result = vec4(
        result.rgb.mul(mix(1, this.ambientOcclusion.getTextureNode().r, 0.6)),
        result.a,
      )
    }
    if (this.enabled.get('motionBlur') === true) {
      const image = rtt(result)
      this.intermediateTargets.push(image)
      const coord = uv()
      const radial = coord
        .sub(this.blurCenter)
        .mul(this.speedBlur)
        .mul(this.shutter)
      const pixels = radial.mul(screenSize)
      const span = pixels
        .mul(
          this.blurLimitPixels.div(pixels.length().max(this.blurLimitPixels)),
        )
        .div(screenSize)
      // A normalized five-tap kernel bounded in output pixels, even on a fast camera cut.
      result = image
        .sample(coord)
        .mul(0.4)
        .add(image.sample(coord.add(span.mul(0.25))).mul(0.2))
        .add(image.sample(coord.sub(span.mul(0.25))).mul(0.2))
        .add(image.sample(coord.add(span.mul(0.5))).mul(0.1))
        .add(image.sample(coord.sub(span.mul(0.5))).mul(0.1))
    }
    this.settings.dof.enabled = this.enabled.get('dof') === true
    if (this.settings.dof.enabled) {
      this.depthOfField = dof(
        result,
        this.scenePass.getViewZNode(),
        this.focus,
        0.05,
        1.5,
      )
      result = vec4(this.depthOfField as unknown as Node<'vec4'>)
    }
    const exposed = result.rgb.mul(this.exposure)
    const peak = exposed.r.max(exposed.g.max(exposed.b))
    const redEmission = exposed.r
      .sub(exposed.g.max(exposed.b).mul(5))
      .smoothstep(0.55, 1.95)
    const rolloff = mix(mix(0.22, 0.45, this.overcast), 0.62, this.wet).mul(
      redEmission.oneMinus(),
    )
    const knee = mix(0.68, 0.55, this.wet.max(this.overcast))
    result = vec4(
      exposed.div(rolloff.mul(peak.sub(knee).max(0)).add(1)),
      result.a,
    )
    if (this.enabled.get('bloom')) {
      const glare = this.bloomNode.rgb.clamp(0, 0.35)
      result = vec4(result.rgb.add(glare), result.a)
    }
    if (this.enabled.get('preGrade')) {
      const luma = result.rgb.dot(vec3(0.2126, 0.7152, 0.0722))
      const tint = mix(
        vec3(1),
        vec3(0.88, 0.96, 1.07),
        this.wet.mul(0.6).add(this.overcast.mul(0.35)),
      )
      result = vec4(
        mix(result.rgb, vec3(luma), this.wet.mul(0.12)).mul(tint),
        result.a,
      )
    }
    if (this.enabled.get('look')) {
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
    }
    // Three's ACES function divides its exposure argument by 0.6.
    // Match the WebGL fitted ACES curve by passing neutral exposure here.
    const luminance = result.rgb.dot(vec3(0.2126, 0.7152, 0.0722))
    const highlights = mix(
      result.rgb,
      vec3(luminance),
      luminance.sub(1).mul(0.46).clamp(0, 0.6),
    )
    const mapped = acesFilmicToneMapping(highlights, float(0.6)) as Node<'vec3'>
    const srgb = renderOutput(vec4(mapped, result.a), NoToneMapping)
    let display = vec4(srgb.rgb, srgb.a)
    if (this.enabled.get('look')) {
      const size = this.gradeLut.image.width
      const coords = srgb.rgb
        .saturate()
        .mul((size - 1) / size)
        .add(0.5 / size)
      display = vec4(texture3D(this.gradeLut, coords, float(0)).rgb, srgb.a)
    }
    if (
      (aa === 'smaa' && this.enabled.get('smaa') !== false) ||
      this.enabled.get('smaa')
    ) {
      this.spatial = smaa(display)
    } else if (aa === 'fxaa') {
      this.spatial = fxaa(display)
    }
    if (aa === 'taa') {
      const image = rtt(display)
      this.intermediateTargets.push(image)
      this.temporal = traa(
        image,
        this.scenePass.getTextureNode('depth'),
        this.scenePass.getTextureNode('velocity'),
        this.camera,
      )
    }
    const antialiased = this.temporal ?? this.spatial ?? display
    if (aa !== 'off') {
      // Match the WebGL finish pass's contrast-adaptive sharpen at output
      // resolution. Limiting the gain in dark and bright areas avoids halos.
      const image = rtt(antialiased)
      this.intermediateTargets.push(image)
      const coord = uv()
      const texel = vec2(1).div(
        vec2(textureSize(image) as unknown as Node<'uvec2'>),
      )
      const dx = vec2(texel.x, 0)
      const dy = vec2(0, texel.y)
      const center = image.sample(coord)
      const west = image.sample(coord.sub(dx)).rgb
      const east = image.sample(coord.add(dx)).rgb
      const north = image.sample(coord.sub(dy)).rgb
      const south = image.sample(coord.add(dy)).rgb
      const darkest = min(min(west, east), min(north, south)).min(center.rgb)
      const lightest = max(max(west, east), max(north, south)).max(center.rgb)
      const gain = min(darkest, lightest.oneMinus())
        .div(lightest.max(0.0001))
        .saturate()
        .sqrt()
        .mul(-0.09)
      const sharp = center.rgb
        .add(west.add(east).add(north).add(south).mul(gain))
        .div(gain.mul(4).add(1))
        .saturate()
      this.pipeline.outputNode = vec4(sharp, center.a)
    } else {
      this.pipeline.outputNode = antialiased
    }
    this.pipeline.needsUpdate = true
  }

  setSunScreen(u: number, v: number, visibility: number): void {
    this.skyGlare.value.set(u, 1 - v, visibility)
  }

  setMotionBlur(strength: number): void {
    this.speedBlur.value = strength
  }

  setBlurCenter(u: number, v: number): void {
    this.blurCenter.value.set(u, 1 - v)
  }

  setShutter(shutter: number, maxPixels?: number): void {
    this.shutter.value = shutter
    if (maxPixels !== undefined)
      this.blurLimitPixels.value = Math.max(1, maxPixels)
  }

  async compileScene(): Promise<void> {
    if (this.bypass) {
      await this.renderer.compileAsync(this.scenePass.scene, this.camera)
      return
    }
    await this.scenePass.compileAsync(this.renderer)
  }

  private updateSceneResolution(): void {
    if (!this.supersample) {
      this.scenePass.setResolutionScale(1)
      return
    }
    const { x, y } = this.renderer.getDrawingBufferSize(this.bufferSize)
    const scale = Math.sqrt(SUPERSAMPLE_PIXELS / (x * y))
    this.scenePass.setResolutionScale(Math.max(1, Math.min(1.15, scale)))
  }

  render(): void {
    if (this.bypass) {
      this.renderer.render(this.scenePass.scene, this.camera)
      return
    }
    this.updateSceneResolution()
    this.exposure.value = this.renderer.toneMappingExposure
    this.focus.value = this.settings.dof.focus
    this.wet.value = Number(this.rainGrade)
    this.overcast.value = Number(this.overcastGrade)
    this.pipeline.render()
  }

  dispose(): void {
    this.disposeIntermediateTargets()
    this.spatial?.dispose()
    this.depthOfField?.dispose()
    this.temporal?.dispose()
    this.gradeLut.dispose()
    this.bloomNode.dispose()
    this.ambientOcclusion.dispose()
    this.scenePass.dispose()
    this.pipeline.dispose()
  }
}
