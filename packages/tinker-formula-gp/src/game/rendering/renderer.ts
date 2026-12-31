import { createWoodlandMaterial } from 'tinker-share/scenes/track/world/environment/woodland.tsl'
import {
  attribute,
  diffuseColor,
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
  varying,
  vec3,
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

export type FormulaRenderer = WebGPURenderer

export async function createRenderer(
  options: Pick<
    WebGPURendererParameters,
    'antialias' | 'alpha' | 'powerPreference' | 'stencil' | 'depth'
  > & { canvas: HTMLCanvasElement },
): Promise<FormulaRenderer> {
  const renderer = new WebGPURenderer({ ...options, trackTimestamp: true })
  await renderer.init()
  // Enable queries only for frames selected by the race profiler.
  Object.assign(renderer.backend, { trackTimestamp: false })
  return renderer
}

function createFigureMaterial(source: THREE.MeshStandardMaterial) {
  const material = new MeshStandardNodeMaterial().copy(source)
  const mask = attribute<'float'>('aMask', 'float')
  const tint = mask
    .lessThan(0.5)
    .select(
      vec3(1),
      mask
        .lessThan(1.5)
        .select(
          attribute<'vec3'>('aKit', 'vec3'),
          attribute<'vec3'>('aSkin', 'vec3'),
        ),
    )
  // Apply the figure mask before interpolation, as in the original vertex hook.
  material.vertexColors = false
  material.colorNode = varying(attribute<'vec3'>('color', 'vec3').mul(tint))
  material.emissiveNode = materialEmissive
    .mul(diffuseColor.rgb)
    .mul(varying(attribute<'float'>('aFill', 'float')))
  return material
}

function createGarageFillMaterial(
  source: THREE.MeshStandardMaterial,
  lampBoost: boolean,
) {
  const material = new MeshStandardNodeMaterial().copy(source)
  const fill = diffuseColor.rgb.mul(vec3(0.142, 0.135, 0.118))
  const boost = lampBoost
    ? varying(attribute<'float'>('aMask', 'float')).mul(3).add(1)
    : float(1)
  material.emissiveNode = fill.mul(boost).add(vec3(0.014, 0.0128, 0.0106))
  return material
}

export function useNodeTrackMaterials(
  root: THREE.Object3D,
  signal: AbortSignal,
) {
  const nodeMaterials: THREE.Material[] = []
  const surfaces = new Map<THREE.MeshStandardMaterial, THREE.Material>()
  const convertSurface = (material: THREE.Material): THREE.Material => {
    if (!(material instanceof THREE.MeshStandardMaterial)) return material
    const atlas = material.userData.woodlandAtlas && material.map
    const matteFoliage = material.userData.matteFoliage
    const barkAlbedo = material.userData.barkAlbedo as number | undefined
    const figureTint = material.userData.figureTint
    const garageFillLampBoost = material.userData.garageFillLampBoost
    if (
      !atlas &&
      !matteFoliage &&
      barkAlbedo === undefined &&
      !figureTint &&
      garageFillLampBoost === undefined
    )
      return material
    let replacement = surfaces.get(material)
    if (!replacement) {
      if (figureTint) {
        replacement = createFigureMaterial(material)
      } else if (typeof garageFillLampBoost === 'boolean') {
        replacement = createGarageFillMaterial(material, garageFillLampBoost)
      } else if (atlas) {
        replacement = createWoodlandMaterial(material)
      } else {
        replacement = new THREE.MeshLambertMaterial({
          map: material.map,
          color: barkAlbedo ?? material.color,
          side: material.side,
          alphaTest: material.alphaTest,
          vertexColors: material.vertexColors,
        })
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
    object.material = convertSurface(material)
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
