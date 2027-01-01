import * as T from 'three'
import { MeshStandardNodeMaterial, type Node } from 'three/webgpu'
import {
  abs,
  clamp,
  float,
  mix,
  mod,
  normalMap,
  positionLocal,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
  vertexColor,
} from 'three/tsl'
import type { Profile } from './types'

import { hash2 } from '../../../../lib/math'
import {
  dataToTexture,
  heightToNormalData,
  writeGray,
} from '../../../../lib/textures/texture'

// Bake seamless linear masks once for all fish, including their mip levels.
function mask(sample: (u: number, v: number) => number) {
  const size = 256
  const pixels = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const value = sample((x + 0.5) / size, (y + 0.5) / size)
      writeGray(pixels, (y * size + x) * 4, Math.round(255 * value))
    }
  }
  return dataToTexture(pixels, size, T.NoColorSpace)
}

const tau = Math.PI * 2
function scaleHeight(u: number, v: number) {
  // Offset alternate rows and curl the trailing edge of each scale.
  const row =
    v * 16 + 0.14 * Math.sin(tau * u) + 0.045 * Math.sin(tau * (3 * u + 2 * v))
  const dy = row - Math.floor(row) - 0.5
  const phase = u * 12 + Math.floor(row) * 0.5 - 1.6 * dy * dy
  const edge = phase - Math.round(phase)
  const variation =
    hash2(
      (Math.round(phase) - Math.floor(row / 2) + 12) % 12,
      Math.floor(row) & 15,
      17,
    ) - 0.5
  return (
    0.69 +
    0.07 * variation +
    0.045 * Math.cos(tau * edge) +
    0.085 * Math.exp(-180 * edge * edge) -
    0.09 * Math.exp(-90 * (edge + 0.12) ** 2) -
    0.08 * dy * dy
  )
}

// Pack relief and pigment into one sample. The fine grain remains visible
// where the overlapping scales fade out near the face and belly.
function skinTexture() {
  const size = 256
  const heights = new Float32Array(size * size)
  for (let i = 0; i < heights.length; i++) {
    const x = i % size,
      y = Math.floor(i / size)
    heights[i] =
      scaleHeight((x + 0.5) / size, (y + 0.5) / size) +
      0.042 * (hash2(x, y, 43) - 0.5)
  }
  const pixels = heightToNormalData(heights, size, 1.35, true)
  for (let i = 0; i < heights.length; i++)
    pixels[i * 4 + 3] = Math.round(heights[i] * 255)
  return dataToTexture(pixels, size, T.NoColorSpace)
}
const SCALE_MAP = skinTexture()

export const RAY_MAP = mask((u, v) => {
  const phase = tau * 14 * v + 0.24 * Math.sin(tau * u)
  const ridge = (0.5 + 0.5 * Math.cos(phase)) ** 6
  return (
    0.69 +
    0.17 * ridge +
    0.035 * Math.cos(phase) +
    0.018 * Math.sin(phase * 3) +
    0.039 * (hash2(u * 256, v * 256, 12) - 0.5)
  )
})

export const satin = new MeshStandardNodeMaterial({
  vertexColors: true,
  map: RAY_MAP,
  emissiveMap: RAY_MAP,
  emissive: 0xffc8ac,
  emissiveIntensity: 0.065,
  bumpMap: RAY_MAP,
  bumpScale: 0.009,
  roughness: 0.54,
  color: new T.Color(1.37, 1.31, 1.29),
  side: T.DoubleSide,
})

function applyHueShift(rgb: Node<'vec3'>, hueOffset: Node<'float'>) {
  const high = rgb.r.max(rgb.g).max(rgb.b)
  const low = rgb.r.min(rgb.g).min(rgb.b)
  const chroma = high.sub(low)
  const safeChroma = chroma.max(0.0001)
  const isRed = high.equal(rgb.r)
  const isGreen = high.equal(rgb.g)
  const hueR = rgb.g.sub(rgb.b).div(safeChroma)
  const hueG = rgb.b.sub(rgb.r).div(safeChroma).add(2)
  const hueB = rgb.r.sub(rgb.g).div(safeChroma).add(4)
  const hue = isRed.select(hueR, isGreen.select(hueG, hueB))
  const wave = abs(mod(vec3(0, 4, 2).add(hue).add(hueOffset), 6).sub(3))
  const shifted = clamp(wave.sub(1), 0, 1).mul(chroma).add(low)
  return chroma.greaterThan(0.0001).select(shifted, rgb)
}

// Evaluate markings in rest space so they follow the skin without sliding during a stroke.
export function skinFor(profile: Profile) {
  const skin = new MeshStandardNodeMaterial({
    vertexColors: true,
    roughness: 0.5,
    normalMap: SCALE_MAP,
  })
  const density =
    profile.scaleDensity ?? (profile.fineScales ? [3.8, 2.2] : [2.1, 1.16])
  const flankCoords = uv()
  const restHeight = positionLocal.y
  const x = flankCoords.x
  const v = flankCoords.y
  const normalUv = flankCoords.mul(vec2(density[0], density[1]))

  const basePigment = vertexColor().rgb
  const { pigment, coverageScale, emission } = profile.markings({
    x,
    v,
    flankCoords,
    restHeight,
    pigment: basePigment,
  })

  const relief = texture(SCALE_MAP, normalUv)
  const grain = relief.a.sub(0.69)
  const baseCoverage = float(1)
    .sub(smoothstep(0.22, 0.63, x))
    .mul(float(1).sub(smoothstep(0.57, 0.96, v.abs())))
  const coverage = coverageScale
    ? baseCoverage.mul(coverageScale)
    : baseCoverage
  const detail = profile.fineScales
    ? coverage.mul(0.18).add(0.24)
    : coverage.mul(0.8).add(0.2)

  const shadedColor = pigment.mul(grain.mul(detail).mul(1.25).add(1))
  skin.colorNode = vec4(shadedColor, 1)
  skin.roughnessNode = clamp(
    float(0.5).sub(coverage.mul(0.07)).sub(grain.mul(detail).mul(0.86)),
    0.28,
    0.68,
  )
  skin.normalNode = normalMap(
    vec3(relief.xy.sub(0.5).mul(detail).add(0.5), relief.z),
  )
  if (emission) {
    skin.emissiveNode = shadedColor.mul(emission)
  }
  return skin
}

// Shift the final pigments so shader markings and vertex colors stay in sync.
export function shiftHue(source: MeshStandardNodeMaterial, degrees: number) {
  const material = source.clone()
  const offset = uniform(T.MathUtils.euclideanModulo(degrees, 360) / 60)
  const sourceColor = source.colorNode
  if (sourceColor) {
    const rgb = (sourceColor as Node<'vec4'>).rgb
    material.colorNode = vec4(applyHueShift(rgb, offset), 1)
  } else {
    const baseRgb = vertexColor().rgb.mul(
      source.map ? texture(source.map).rgb : vec3(1),
    )
    material.colorNode = vec4(
      applyHueShift(baseRgb.mul(vec3(source.color.r, source.color.g, source.color.b)), offset),
      1,
    )
  }
  return material
}
