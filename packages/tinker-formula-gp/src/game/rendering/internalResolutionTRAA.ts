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
    const updated = super.updateBefore(frame)
    const { x, y } = this.renderer.getDrawingBufferSize(this.outputSize)
    const history = this._historyRenderTarget
    const depth = this.depthNode.value
    if (
      (history.width !== x || history.height !== y) &&
      depth.width === history.width &&
      depth.height === history.height &&
      history.depthTexture
    ) {
      this.renderer.copyTextureToTexture(depth, history.depthTexture)
      this._previousDepthNode.value = history.depthTexture
    }
    return updated
  }
}
