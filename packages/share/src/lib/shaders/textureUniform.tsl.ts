import { DataTexture, LinearFilter, MathUtils, type Texture } from 'three'
import { float, texture } from 'three/tsl'
import type { Node } from 'three/webgpu'

const emptyMask = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
emptyMask.needsUpdate = true
const emptyFilteredMask = emptyMask.clone()
emptyFilteredMask.minFilter = emptyFilteredMask.magFilter = LinearFilter
emptyFilteredMask.needsUpdate = true

/** Sample a mutable texture binding at shader-defined coordinates. */
export function textureUniform(
  source: { value: Texture | null },
  filtered = false,
) {
  const binding = MathUtils.generateUUID()
  const current = () =>
    source.value ?? (filtered ? emptyFilteredMask : emptyMask)
  return (uv: Node<'vec2'>, level?: number) => {
    const sample = texture(
      current(),
      uv,
      level === undefined ? null : float(level),
    )
    // Three reads value when it refreshes the binding. Use the source uniform
    // so changing stages or finishing a texture load updates all its samples.
    Object.defineProperty(sample, 'value', { get: current })
    sample.getUniformHash = () => binding
    return sample
  }
}
