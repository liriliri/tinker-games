import getUrlParam from 'licia/getUrlParam'
import type { AsphaltRainUniforms } from 'tinker-share/scenes/track/shaders/asphalt.tsl'
import {
  float,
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
  type Node,
  type WebGPURendererParameters,
} from 'three/webgpu'

export type FormulaRenderer = WebGPURenderer

export async function createRenderer(
  options: Pick<
    WebGPURendererParameters,
    'antialias' | 'alpha' | 'powerPreference' | 'stencil' | 'depth'
  > & { canvas: HTMLCanvasElement },
): Promise<FormulaRenderer> {
  const renderer = new WebGPURenderer({
    ...options,
    forceWebGL: getUrlParam('renderer') === 'webgl',
    trackTimestamp: true,
  })
  await renderer.init()
  // Enable queries only for frames selected by the race profiler.
  Object.assign(renderer.backend, { trackTimestamp: false })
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
    if (!material.userData.matteFoliage) return material
    let replacement = surfaces.get(material)
    if (!replacement) {
      replacement = new THREE.MeshLambertMaterial({
        map: material.map,
        color: material.color,
        side: material.side,
        alphaTest: material.alphaTest,
        vertexColors: material.vertexColors,
      })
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
  _signal: AbortSignal,
  mirror: RoadMirror,
) {
  const mirrorReady = uniform(0)
  const projection = uniform(mirror.projection)
  const plane = uniform(mirror.viewPlane)
  const applied = new Set<MeshStandardNodeMaterial>()
  root.traverse((object) => {
    if (
      !(object instanceof THREE.Mesh) ||
      !(object.material instanceof MeshStandardNodeMaterial)
    )
      return
    const material = object.material
    if (applied.has(material)) return
    const rain = material.userData.rainUniforms as
      AsphaltRainUniforms | undefined
    const baseEmissive = material.userData.asphaltBaseEmissive as
      Node<'vec3'> | undefined
    if (!rain || !baseEmissive) return
    applied.add(material)

    const wet = reference('value', 'float', rain.uWetness)
    const puddle = roadPuddleCoverage(uv().mul(4)).mul(wet)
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
    material.emissiveNode = baseEmissive.add(
      reflections.rgb
        .mul(strength)
        .mul(within)
        .mul(contact)
        .mul(mirrorReady)
        .mul(clip.w.greaterThan(0).select(1, 0)),
    )
    material.needsUpdate = true
  })
  return mirrorReady
}
