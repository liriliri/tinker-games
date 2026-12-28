import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshPhysicalMaterial,
  Shape,
  ShapeGeometry,
  SRGBColorSpace,
} from 'three'
import { cached, dataTexture } from '../../../../lib/textures/surface'
import type { Point } from './types'

type LensStyle = 'front' | 'rear' | 'vertical'
const frontFraction = 0.72
type LensPoint = [number, number]

function lensMap(style: LensStyle, aspect: number, projectors: number) {
  return cached(`traffic:lens:${style}:${aspect}:${projectors}`, () => {
    const size = style === 'front' ? 512 : 128
    const pixels = new Uint8Array(size * size * 4)
    for (let row = 0; row < size; row++) {
      const v = (row + 0.5) / size
      for (let col = 0; col < size; col++) {
        const u = (col + 0.5) / size
        let r = 22 + 20 * v
        let g = 27 + 22 * v
        let b = 34 + 24 * v
        if (style === 'front') {
          const mainU = Math.min(1, u / frontFraction)
          // The DRL runs from the face into the wing with no texture seam.
          const turn = Math.max(0, (u - frontFraction) / (1 - frontFraction))
          const sweep = 0.77 + 0.035 * mainU
          const barY = sweep - 0.12 * turn
          const barWidth = 0.045 + 0.04 * turn
          const drl = Math.exp(-(((v - barY) / barWidth) ** 2))
          const reflector = Math.exp(-(((v - barY + 0.12) / 0.085) ** 2)) * (1 - turn)
          const taper = 1 - 0.17 * turn
          r = 19 + 15 * v + 153 * drl * taper + 11 * reflector
          g = 23 + 16 * v + 163 * drl * taper + 14 * reflector
          b = 28 + 18 * v + 175 * drl * taper + 18 * reflector
          for (let i = 0; i < projectors; i++) {
            const t = i / (projectors - 1)
            const x = aspect * (u / frontFraction - (0.23 + 0.53 * t))
            const y = v - (0.39 + 0.04 * t)
            const seat = Math.exp(-((x / 0.24) ** 4 + (y / 0.19) ** 4))
            const optic = Math.hypot(x * 0.68, y)
            const lip = Math.exp(-(((optic - 0.136) / 0.038) ** 2))
            const glint = Math.exp(-(((x + 0.033) / 0.066) ** 2 + ((y - 0.033) / 0.048) ** 2))
            r += 32 * seat + 34 * lip + 106 * glint
            g += 34 * seat + 37 * lip + 111 * glint
            b += 36 * seat + 40 * lip + 118 * glint
          }
        } else if (style === 'rear') {
          const sweep = 0.69 + 0.12 * u - 1.9 * Math.max(0, u - 0.86)
          const bar = Math.max(0, 1 - Math.abs(v - sweep) / 0.1)
          const lower = Math.max(0, 1 - Math.abs(v - 0.32) / 0.13)
          r = 60 + 162 * bar + 105 * lower
          g = 9 + 26 * bar + 18 * lower
          b = 14 + 22 * bar + 15 * lower
        } else {
          const segment = v * 6
          const band = Math.floor(segment)
          const light = Math.min(1, 8 * Math.min(segment - band, band + 1 - segment))
          const colour = band === 2 ? [179, 190, 195] : band === 4 ? [219, 114, 28] : [194, 20, 34]
          r = 23 + (colour[0] - 23) * light
          g = 12 + (colour[1] - 12) * light
          b = 18 + (colour[2] - 18) * light
        }
        const border = Math.min(1, 25 * Math.min(u, v, 1 - u, 1 - v))
        const offset = 4 * (row * size + col)
        pixels[offset] = Math.min(255, r * border)
        pixels[offset + 1] = Math.min(255, g * border)
        pixels[offset + 2] = Math.min(255, b * border)
        pixels[offset + 3] = 255
      }
    }
    return dataTexture(pixels, size, SRGBColorSpace)
  })
}

export function lampLens(
  outline: LensPoint[],
  style: Exclude<LensStyle, 'front'>,
  side: number,
) {
  const shape = new Shape()
  outline.forEach(([x, y], i) => {
    if (i === 0) shape.moveTo(side * x, y)
    else shape.lineTo(side * x, y)
  })
  shape.closePath()
  const geometry = new ShapeGeometry(shape)
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  const minX = Math.min(...outline.map(([x]) => x))
  const minY = Math.min(...outline.map(([, y]) => y))
  const width = Math.max(...outline.map(([x]) => x)) - minX
  const height = Math.max(...outline.map(([, y]) => y)) - minY
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (side * position.getX(i) - minX) / width, (position.getY(i) - minY) / height)
  }
  return new Mesh(geometry, lensMaterial(style, width / height, 0))
}

export function frontLampLens(
  face: Array<[lower: Point, upper: Point]>,
  wing: Array<[lower: Point, upper: Point]>,
  side: number,
  projectors: number,
  aspect: number,
) {
  const positions: number[] = []
  const uv: number[] = []
  const indices: number[] = []
  for (const [i, [lower, upper]] of [...face, ...wing].entries()) {
    positions.push(...lower, ...upper)
    const u = i < face.length
      ? frontFraction * i / (face.length - 1)
      : frontFraction + (1 - frontFraction) * (i - face.length + 1) / wing.length
    uv.push(u, 0, u, 1)
    if (!i) continue
    const a = 2 * (i - 1)
    const b = a + 2
    if (side > 0) indices.push(a, a + 1, b, a + 1, b + 1, b)
    else indices.push(a, b, a + 1, a + 1, b, b + 1)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return new Mesh(geometry, lensMaterial('front', aspect, projectors))
}

function lensMaterial(style: LensStyle, aspect: number, projectors: number) {
  const map = lensMap(style, aspect, projectors)
  const front = style === 'front'
  const material = new MeshPhysicalMaterial({
    map,
    emissive: 0xffffff,
    emissiveMap: map,
    emissiveIntensity: front ? 0.08 : 0.14,
    roughness: front ? 0.31 : 0.25,
    clearcoat: front ? 0.86 : 0.72,
    clearcoatRoughness: front ? 0.16 : 0.24,
  })
  material.userData.finish = front ? 10 : 7
  return material
}
