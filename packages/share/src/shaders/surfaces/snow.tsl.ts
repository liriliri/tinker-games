import { defineShader, tslRenderers } from '../defineShader'
import shaders from './shaders'
import type { MeshStandardMaterialParameters } from 'three'
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu'
import {
  Continue,
  Fn,
  If,
  Loop,
  float,
  materialNormal,
  modelWorldMatrix,
  normalMap,
  positionLocal,
  reference,
  texture,
  cameraViewMatrix,
  varyingProperty,
  uniformArray,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type * as THREE from 'three'
import { textureUniform } from '../../lib/shaders/textureUniform.tsl'

export const MAX_SNOW_RUTS = 48

export interface SnowRutUniforms {
  uTime: { value: number }
  /** xy = world XZ, z = birth, w = strength. */
  uSnowRuts: { value: THREE.Vector4[] }
  /** xy = forward; w = print scale vs full-size kit. */
  uSnowRutDir: { value: THREE.Vector4[] }
  uSnowRutLife: { value: number }
}

export interface SnowUniforms {
  uSnowMask: THREE.IUniform<THREE.Texture>
  uMaskScale: THREE.IUniform<number>
  uSnowUvScale: THREE.IUniform<number>
  uSnowDisplace: THREE.IUniform<number>
}

export function createSnowMaterial(
  parameters: MeshStandardMaterialParameters,
  uniforms: SnowUniforms,
  rutUniforms?: SnowRutUniforms,
) {
  const material = new MeshStandardNodeMaterial(parameters)
  const mask = textureUniform(uniforms.uSnowMask)
  const maskScale = reference('value', 'float', uniforms.uMaskScale)
  const uvScale = reference('value', 'float', uniforms.uSnowUvScale)
  const displace = reference('value', 'float', uniforms.uSnowDisplace)
  const originalWorld = modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz
  const world = varying(modelWorldMatrix.mul(vec4(positionLocal, 1)).xyz)
  const maskUV = (xz: Node<'vec2'>) => xz.mul(maskScale).add(0.5)
  const coverage = mask(maskUV(world.xz)).r
  const uv = world.xz.mul(uvScale)

  const rutAt =
    rutUniforms &&
    (() => {
      const time = reference('value', 'float', rutUniforms.uTime)
      const life = reference('value', 'float', rutUniforms.uSnowRutLife)
      const ruts = uniformArray<'vec4'>(rutUniforms.uSnowRuts.value, 'vec4')
      const directions = uniformArray<'vec4'>(
        rutUniforms.uSnowRutDir.value,
        'vec4',
      )
      return (
        xz: Node<'vec2'>,
        visit: (
          strength: Node<'float'>,
          fade: Node<'float'>,
          across: Node<'float'>,
          along: Node<'float'>,
          scale: Node<'float'>,
          side: Node<'vec2'>,
        ) => void,
      ) => {
        Loop(MAX_SNOW_RUTS, ({ i }) => {
          const rut = ruts.element(i)
          const direction = directions.element(i)
          const age = time.sub(rut.z)
          If(
            rut.w.lessThan(0.01).or(age.lessThan(0)).or(age.greaterThan(life)),
            () => {
              Continue()
            },
          )
          const delta = xz.sub(rut.xy)
          const side = vec2(direction.y, direction.x.negate())
          visit(
            rut.w,
            age.div(life).oneMinus(),
            delta.dot(side),
            delta.dot(direction.xy).abs(),
            direction.w.max(0.35),
            side,
          )
        })
      }
    })()

  const tread = varyingProperty('float', 'vSnowRut')
  material.positionNode = Fn(() => {
    const p = originalWorld.xz.toVar()
    const cover = mask(maskUV(p), 0).r
    const print = float(0).toVar()
    if (rutAt) {
      rutAt(p, (strength, fade, across, along, scale) => {
        const profile = across
          .abs()
          .smoothstep(scale.mul(0.04), scale.mul(0.085))
          .oneMinus()
          .mul(along.smoothstep(scale.mul(0.07), scale.mul(0.16)).oneMinus())
        print.addAssign(profile.mul(strength, fade.smoothstep(0, 1)))
      })
    }
    const packed = print.clamp().mul(cover)
    tread.assign(packed)
    const height = material.map
      ? texture(material.map, p.mul(uvScale))
          .level(float(0))
          .g.sub(0.45)
          .mul(displace, cover, cover)
      : float(0)
    return positionLocal.add(vec3(0, height.sub(packed.mul(0.055)), 0))
  })()
  material.maskNode = coverage.greaterThanEqual(0.03)
  const map = material.map ? texture(material.map, uv) : vec4(1)
  material.colorNode = vec4(
    tread
      .mul(0.85)
      .mix(map.rgb, map.rgb.mul(vec3(0.62, 0.7, 0.82)))
      .mul(reference('color', 'color', material).rgb),
    map.a,
  )
  material.opacityNode = coverage.smoothstep(0.18, 0.45).mul(material.opacity)
  const baseNormal = (
    material.normalMap
      ? normalMap(
          texture(material.normalMap, uv),
          vec2(material.normalScale).mul(coverage),
        )
      : materialNormal
  ) as Node<'vec3'>
  material.normalNode = Fn(() => {
    const result = baseNormal.toVar()
    if (rutAt) {
      If(tread.greaterThan(0.02), () => {
        const wallNormal = vec2(0).toVar()
        rutAt(world.xz, (strength, fade, across, along, scale, side) => {
          const alongWeight = along
            .smoothstep(scale.mul(0.07), scale.mul(0.16))
            .oneMinus()
          const wall = across
            .pow2()
            .negate()
            .div(scale.mul(0.05).pow2().mul(2).max(1e-5))
            .exp()
          wallNormal.addAssign(
            side.mul(across, wall, alongWeight, strength, fade.pow2()),
          )
        })
        const offset = vec3(wallNormal.x.negate(), 0, wallNormal.y.negate())
        result.assign(
          result
            .add(cameraViewMatrix.mul(vec4(offset, 0)).xyz.mul(2.4))
            .normalize(),
        )
      })
    }
    return result
  })()
  return material
}

export const snow = defineShader({
  ...shaders.snow,
  previewRenderers: tslRenderers,
  createMaterial: createSnowMaterial,
})
