import { createWoodlandMaterial } from 'tinker-share/scenes/track/world/environment/woodland.tsl'
import { applyBreakTiling } from 'tinker-share/shaders/surfaces/breakTiling.tsl'
import type { TurfGradeOptions } from 'tinker-share/shaders/surfaces/turfGrade'
import { applyTurfGrade } from 'tinker-share/shaders/surfaces/turfGrade.tsl'
import {
  float,
  materialColor,
  materialEmissive,
  materialRoughness,
  mix,
  normalView,
  positionView,
  reference,
  texture,
  uniform,
  uv,
  vec4,
} from 'three/tsl'
import type { RoadMirror } from './roadMirror'
import { roadPuddleCoverage } from 'tinker-share/scenes/track/shaders/roadPuddles.tsl'
import * as THREE from 'three'
import {
  MeshStandardNodeMaterial,
  WebGPURenderer,
  type WebGPURendererParameters,
} from 'three/webgpu'
import { createSpectatorsMaterial } from 'tinker-share/shaders/environment/spectators.tsl'
import { createWavingFlagMaterial } from 'tinker-share/shaders/environment/wavingFlag.tsl'
import { wavingFlag } from 'tinker-share/shaders/environment/wavingFlag'

export type FormulaRenderer = WebGPURenderer

export async function createRenderer(
  options: Pick<
    WebGPURendererParameters,
    'antialias' | 'alpha' | 'powerPreference' | 'stencil' | 'depth'
  > & { canvas: HTMLCanvasElement },
): Promise<FormulaRenderer> {
  const renderer = new WebGPURenderer(options)
  await renderer.init()
  return renderer
}

export function useNodeTrackMaterials(
  root: THREE.Object3D,
  signal: AbortSignal,
) {
  const nodeMaterials: THREE.Material[] = []
  const surfaces = new Map<THREE.MeshStandardMaterial, THREE.Material>()
  const convertSurface = (material: THREE.Material): THREE.Material => {
    if (!(material instanceof THREE.MeshStandardMaterial)) return material
    const turf = material.userData.turfGradeOptions as
      TurfGradeOptions | undefined
    const tiling = material.userData.breakTilingOptions as
      [number, number, number] | undefined
    const atlas = material.userData.woodlandAtlas && material.map
    const matteFoliage = material.userData.matteFoliage
    const barkAlbedo = material.userData.barkAlbedo as number | undefined
    if (!turf && !tiling && !atlas && !matteFoliage && barkAlbedo === undefined)
      return material
    let replacement = surfaces.get(material)
    if (!replacement) {
      if (atlas) {
        replacement = createWoodlandMaterial(material)
      } else if (matteFoliage || barkAlbedo !== undefined) {
        replacement = new THREE.MeshLambertMaterial({
          map: material.map,
          color: barkAlbedo ?? material.color,
          side: material.side,
          alphaTest: material.alphaTest,
          vertexColors: material.vertexColors,
        })
      } else {
        const surface = new MeshStandardNodeMaterial().copy(material)
        if (turf) applyTurfGrade(surface, turf)
        if (tiling) applyBreakTiling(surface, ...tiling)
        replacement = surface
      }
      surfaces.set(material, replacement)
      nodeMaterials.push(replacement)
    }
    return replacement
  }
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    const material = object.material
    if (Array.isArray(material)) {
      object.material = material.map(convertSurface)
      return
    }
    if (!(material instanceof THREE.ShaderMaterial)) {
      object.material = convertSurface(material)
      return
    }
    if (!(object instanceof THREE.InstancedMesh)) return
    if (material.userData.spectators) {
      object.material = createSpectatorsMaterial(
        {
          uMap: material.uniforms.uMap,
          uLight: material.uniforms.uLight,
          uTime: material.uniforms.uTime,
        },
        object.instanceMatrix,
      )
    } else if (material.vertexShader === wavingFlag.vertexShader) {
      object.material = createWavingFlagMaterial(
        {
          uMap: material.uniforms.uMap,
          uLight: material.uniforms.uLight,
          uWidth: material.uniforms.uWidth,
          uTime: material.uniforms.uTime,
        },
        object.instanceMatrix,
      )
    } else {
      return
    }
    nodeMaterials.push(object.material)
    material.dispose()
  })
  signal.addEventListener(
    'abort',
    () => {
      for (const material of nodeMaterials) material.dispose()
    },
    { once: true },
  )
  return (material: THREE.Material | THREE.Material[]) =>
    Array.isArray(material)
      ? material.map(convertSurface)
      : convertSurface(material)
}

export function useNodeRoadMaterial(
  root: THREE.Group,
  signal: AbortSignal,
  mirror: RoadMirror,
) {
  const mirrorReady = uniform(0)
  const projection = uniform(mirror.projection)
  const plane = uniform(mirror.viewPlane)
  const replacements = new Map<
    THREE.MeshStandardMaterial,
    MeshStandardNodeMaterial
  >()
  root.traverse((object) => {
    if (
      !(object instanceof THREE.Mesh) ||
      !(object.material instanceof THREE.MeshStandardMaterial)
    )
      return
    const source = object.material
    const rain = source.userData.rainUniforms
    if (!rain) return
    let material = replacements.get(source)
    if (!material) {
      material = new MeshStandardNodeMaterial().copy(source)
      material.userData.rainUniforms = rain
      const wet = reference('value', 'float', rain.uWetness)
      const puddle = roadPuddleCoverage(uv().mul(4)).mul(wet)
      material.colorNode = materialColor.mul(
        mix(1, 0.53, wet).mul(mix(1, 0.76, puddle)),
      )
      material.roughnessNode = mix(
        mix(materialRoughness, 0.3, wet),
        0.07,
        puddle,
      )
      const p = vec4(positionView, 1)
      const clip = projection.mul(p)
      const coord = clip.xy.div(clip.w.max(0.001)).mul(0.5).add(0.5)
      const within = coord.x
        .smoothstep(0, 0.035)
        .mul(coord.y.smoothstep(0, 0.035))
        .mul(coord.x.oneMinus().smoothstep(0, 0.035))
        .mul(coord.y.oneMinus().smoothstep(0, 0.035))
      const contact = plane.dot(p).abs().smoothstep(0.05, 0.55).oneMinus()
      const fresnel = float(1)
        .sub(positionView.normalize().negate().dot(normalView).saturate())
        .pow(4)
      const strength = puddle.mul(0.2).add(wet.mul(0.035)).mul(fresnel)
      const reflections = texture(
        mirror.target.texture,
        coord.flipY(),
        mix(3.5, 1.2, puddle),
      )
      material.emissiveNode = materialEmissive.add(
        reflections.rgb
          .mul(strength)
          .mul(within)
          .mul(contact)
          .mul(mirrorReady)
          .mul(clip.w.greaterThan(0).select(1, 0)),
      )
      replacements.set(source, material)
    }
    object.material = material
  })
  signal.addEventListener(
    'abort',
    () => {
      for (const material of replacements.values()) material.dispose()
    },
    { once: true },
  )
  return mirrorReady
}
