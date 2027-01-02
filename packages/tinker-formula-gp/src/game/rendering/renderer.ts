import getUrlParam from 'licia/getUrlParam'
import { instanceMatrixNode } from 'tinker-share/lib/shaders/instanceMatrix.tsl'
import type { AsphaltRainUniforms } from 'tinker-share/scenes/track/shaders/asphalt.tsl'
import {
  cameraViewMatrix,
  diffuseColor,
  dot,
  Fn,
  float,
  fract,
  frontFacing,
  mix,
  modelWorldMatrix,
  normalView,
  positionView,
  positionWorld,
  reference,
  sin,
  texture,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { RoadMirror } from './roadMirror'
import { roadPuddleCoverage } from 'tinker-share/scenes/track/shaders/roadPuddles.tsl'
import * as THREE from 'three'
import {
  MeshLambertNodeMaterial,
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

// Leaf cards retain their normals up close. At trackside distances the
// crown's outward shape should drive most of the light across the foliage.
const canopyNormal = Fn((builder) => {
  const instance = instanceMatrixNode(builder.object)
  if (!instance) return normalView
  const root = varying(modelWorldMatrix.mul(instance).mul(vec4(0, 0, 0, 1)).xyz)
  const offset = positionWorld.sub(root)
  const outward = vec3(offset.x, offset.y.mul(0.45).add(0.25), offset.z)
  const crownView = cameraViewMatrix.mul(vec4(outward, 0)).xyz.normalize()
  const blend = mix(0.12, 0.68, positionView.length().smoothstep(18, 110))
  return mix(normalView, crownView, blend).normalize()
})

const FOLIAGE_LUMA = vec3(0.2126, 0.7152, 0.0722)

// hotlap-style leaf grading (split/16-foliage.js leafGrade):
// cool olive-gray interior/undersides, warm sunlit crown tops, darker back faces.
const applyLeafGrade = (base: Node<'vec3'>): Node<'vec3'> => {
  const viewUp = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.normalize()
  const ny = dot(normalView.normalize(), viewUp)
  const k = ny.smoothstep(-0.25, 0.55)
  let graded = base.mul(mix(vec3(0.88, 0.97, 1.08), vec3(1), k))
  const luma = vec3(dot(graded, FOLIAGE_LUMA))
  graded = mix(luma, graded, mix(float(0.66), float(0.92), k))
  graded = graded.mul(mix(vec3(1), vec3(1.07, 1.05, 0.96), ny.smoothstep(0.3, 0.9)))
  return graded.mul(frontFacing.select(float(1), float(0.8)))
}

// Per-instance position hash variation matching hotlap's vAge/zD foliage tint:
// breaks up repeated green patches with zero extra materials or draw calls.
const treeTintVariation = Fn((builder) => {
  const instance = instanceMatrixNode(builder.object)
  if (!instance) return vec3(1)
  const root = varying(modelWorldMatrix.mul(instance).mul(vec4(0, 0, 0, 1)).xyz)
  const h0 = fract(sin(root.xz.dot(vec2(12.9898, 78.233))).mul(43758.5453))
  const h1 = fract(h0.mul(157.31).add(0.27))
  const hue = h1
    .lessThan(0.5)
    .select(vec3(1.07, 1.02, 0.85), vec3(0.9, 0.98, 1.1))
  const tint = mix(vec3(1), hue, h1.sub(0.5).abs().smoothstep(0.2, 0.45))
  const bright = mix(float(1.06), float(0.94), h0)
  return tint.mul(bright)
})

export function useNodeTrackMaterials(
  root: THREE.Object3D,
  skyFill: THREE.HemisphereLight,
  signal: AbortSignal,
) {
  const nodeMaterials: THREE.Material[] = []
  const surfaces = new Map<THREE.Material, THREE.Material>()
  const scatter = mix(vec3(1), reference('color', 'color', skyFill), 0.45).mul(
    reference('intensity', 'float', skyFill).mul(1.5),
  )
  const convertSurface = (material: THREE.Material): THREE.Material => {
    const billboard =
      material instanceof MeshLambertNodeMaterial &&
      material.userData.woodlandBillboard
    if (
      !billboard &&
      (!material.userData.matteFoliage ||
        !(
          material instanceof THREE.MeshStandardMaterial ||
          material instanceof THREE.MeshLambertMaterial
        ))
    )
      return material
    let replacement = surfaces.get(material)
    if (!replacement) {
      const foliage = new MeshLambertNodeMaterial().copy(material)
      // NodeMaterial.copy skips the inherited alphaTest accessor.
      foliage.alphaTest = material.alphaTest
      const variation = treeTintVariation()
      if (billboard && material.colorNode) {
        foliage.colorNode = applyLeafGrade(
          (material.colorNode as Node<'vec3'>).mul(variation),
        )
      }
      // Approximate light scattered through leaves and between layers of a crown.
      Object.assign(foliage, {
        emissiveNode: applyLeafGrade(diffuseColor.rgb.mul(variation)).mul(
          scatter,
        ),
      })
      if (!billboard) {
        foliage.normalNode = canopyNormal()
        // hotlap-style grazing-angle fade (qD) + distance-adaptive alpha coverage
        // so edge-on cards don't flicker and mipmaps don't thin distant crowns.
        const viewDist = positionView.length()
        const ndv = normalView.normalize().dot(positionView.normalize()).abs()
        const grazing = ndv.smoothstep(0.06, 0.22)
        const mipBoost = mix(float(1), float(1.38), viewDist.smoothstep(24, 140))
        const baseOpacity = (foliage.opacityNode ??
          diffuseColor.a) as Node<'float'>
        foliage.opacityNode = baseOpacity.mul(mipBoost).mul(grazing)
      }
      replacement = foliage
      surfaces.set(material, replacement)
      nodeMaterials.push(replacement)
    }
    return replacement
  }
  const tonedMaterials = new Set<THREE.Material>()
  const toneDownColor = (color: THREE.Color, desat: number, gain: number) => {
    const l = color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722
    color.setRGB(
      (color.r + (l - color.r) * desat) * gain,
      (color.g + (l - color.g) * desat) * gain,
      (color.b + (l - color.b) * desat) * gain,
    )
  }
  const tonedGeometries = new Set<THREE.BufferGeometry>()
  const toneDownAttr = (
    attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined,
    desat: number,
    gain: number,
  ) => {
    if (!attr) return
    for (let i = 0; i < attr.count; i++) {
      const r = attr.getX(i)
      const g = attr.getY(i)
      const b = attr.getZ(i)
      const l = r * 0.2126 + g * 0.7152 + b * 0.0722
      attr.setXYZ(
        i,
        (r + (l - r) * desat) * gain,
        (g + (l - g) * desat) * gain,
        (b + (l - b) * desat) * gain,
      )
    }
    attr.needsUpdate = true
  }
  const toneDownPeople = (mesh: THREE.InstancedMesh) => {
    if (!tonedGeometries.has(mesh.geometry)) {
      tonedGeometries.add(mesh.geometry)
      // figureMaterial() multiplies vertex `color` by `aKit` / `aSkin` and adds `emissive * aFill`.
      // Desaturate clothing/skin and pull back `aFill` so people stop glowing like flat stickers.
      toneDownAttr(mesh.geometry.getAttribute('aKit'), 0.55, 0.72)
      toneDownAttr(mesh.geometry.getAttribute('aSkin'), 0.3, 0.84)
      toneDownAttr(mesh.geometry.getAttribute('color'), 0.45, 0.8)
      const fill = mesh.geometry.getAttribute('aFill')
      if (fill) {
        for (let i = 0; i < fill.count; i++) fill.setX(i, fill.getX(i) * 0.25)
        fill.needsUpdate = true
      }
    }
    const mat = mesh.material
    if (mat instanceof THREE.MeshStandardMaterial && !tonedMaterials.has(mat)) {
      tonedMaterials.add(mat)
      mat.roughness = 0.92
      mat.metalness = 0
      mat.envMapIntensity = 0.55
    }
  }
  const toneDownTrackMaterial = (material: THREE.Material) => {
    if (tonedMaterials.has(material)) return
    if (material.userData.rainUniforms || material.userData.matteFoliage) return
    if (
      !(
        material instanceof THREE.MeshStandardMaterial ||
        material instanceof THREE.MeshLambertMaterial
      )
    )
      return
    tonedMaterials.add(material)
    // Pull overly crisp/saturated pit walls, grandstands, and billboards toward natural outdoor reflectance.
    if (material.map) {
      toneDownColor(material.color, 0.2, 0.86)
    } else {
      toneDownColor(material.color, 0.34, 0.88)
    }
  }
  const barkMaterials = new Map<THREE.Material, THREE.Material>()
  const convertBark = (material: THREE.Material): THREE.Material => {
    if (
      !(
        material instanceof THREE.MeshStandardMaterial ||
        material instanceof THREE.MeshLambertMaterial
      )
    )
      return material
    let replacement = barkMaterials.get(material)
    if (!replacement) {
      // hotlap barkGrade: matte Lambert bark pulled toward cool gray-brown.
      const bark = new MeshLambertNodeMaterial().copy(material)
      toneDownColor(bark.color, 0.45, 0.96)
      bark.color.r *= 0.98
      bark.color.b *= 1.04
      replacement = bark
      barkMaterials.set(material, replacement)
      nodeMaterials.push(replacement)
    }
    return replacement
  }
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    if (object instanceof THREE.InstancedMesh && object.name.startsWith('People-')) {
      toneDownPeople(object)
    }
    if (object.name.startsWith('TreeTrunks-')) {
      object.material = Array.isArray(object.material)
        ? object.material.map(convertBark)
        : convertBark(object.material)
      return
    }
    const material = object.material
    if (Array.isArray(material)) {
      const converted = material.map(convertSurface)
      for (const m of converted) toneDownTrackMaterial(m)
      object.material = converted
      return
    }
    const converted = convertSurface(material)
    toneDownTrackMaterial(converted)
    object.material = converted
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
