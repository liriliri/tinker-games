import { Vector2, type RenderTarget } from 'three'
import TRAANode from 'three/addons/tsl/display/TRAANode.js'
import type {
  NodeFrame,
  PassNode,
  TextureNode,
  WebGPURenderer,
} from 'three/webgpu'

// Three's TRAA currently uses the canvas size for jitter and skips the
// previous-depth copy when its history buffer is smaller than the canvas.
type TRAAHistory = {
  getTextureNode(): TextureNode
  setViewOffset(width: number, height: number): void
  setSize(width: number, height: number): void
  _historyRenderTarget: RenderTarget
  _previousDepthNode: TextureNode
}
const TemporalAA = TRAANode as new (
  ...args: ConstructorParameters<typeof TRAANode>
) => TRAANode & TRAAHistory

export class InternalResolutionTRAA extends TemporalAA {
  private readonly outputSize = new Vector2()

  constructor(
    image: TextureNode,
    depth: TextureNode,
    velocity: TextureNode,
    camera: ConstructorParameters<typeof TRAANode>[3],
    private readonly renderer: WebGPURenderer,
    private readonly scenePass: PassNode,
  ) {
    super(image, depth, velocity, camera)
  }

  override setViewOffset(): void {
    const { x, y } = this.renderer.getDrawingBufferSize(this.outputSize)
    const scale = this.scenePass.getResolutionScale()
    super.setViewOffset(Math.floor(x * scale), Math.floor(y * scale))
  }

  override updateBefore(frame: NodeFrame): boolean | undefined {
    const history = this._historyRenderTarget
    const beauty = this.beautyNode.value
    const depth = this.depthNode.value
    // Skip transitional frames where dynamic resolution updated color/depth on different ticks.
    if (
      beauty.width !== depth.width ||
      beauty.height !== depth.height
    ) {
      return undefined
    }
    const updated = super.updateBefore(frame)
    const { x, y } = this.renderer.getDrawingBufferSize(this.outputSize)
    const dstDepth = history.depthTexture
    if (
      (history.width !== x || history.height !== y) &&
      dstDepth &&
      depth.width === history.width &&
      depth.height === history.height &&
      dstDepth.width === depth.width &&
      dstDepth.height === depth.height
    ) {
      this.renderer.copyTextureToTexture(depth, dstDepth)
      this._previousDepthNode.value = dstDepth
    }
    return updated
  }
}
