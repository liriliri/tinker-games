import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'
import { float, Fn, mix, uv, vec3, vec4 } from 'three/tsl'
import type { Node } from 'three/webgpu'

/** Grade a linear scene pass before RenderPipeline applies the output transform. */
export function gradeColor(
  input: Node<'vec4'>,
  vignette: Node<'float'> = float(0.28),
) {
  return Fn(() => {
    const color = input.rgb.toVar()
    const luma = color.dot(vec3(0.2126, 0.7152, 0.0722))
    color.mulAssign(
      mix(
        vec3(0.8, 1.01, 1.13),
        vec3(1.07, 1, 0.9),
        luma.smoothstep(0.03, 0.55),
      ),
    )
    color.assign(mix(color, color.pow2().mul(vec3(3).sub(color.mul(2))), 0.2))
    color.assign(color.mul(0.988).add(vec3(0.006, 0.0085, 0.011)))
    const centered = uv().sub(0.5)
    const falloff = centered.dot(centered).smoothstep(0.18, 1.05)
    return vec4(color.mul(vignette.mul(falloff.pow2()).oneMinus()), 1)
  })()
}

export const grade = defineShader({
  ...shaders.grade,
  previewRenderers: tslRenderers,
  createNode: gradeColor,
})
