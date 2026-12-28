import { dataTexture, type MaterialMaps } from '../../../../../lib/textures/surface'
import { sobelNormalBytes } from '../../../../../lib/textures/texture'
import { clamp } from '../../../../../lib/math'
import { createFbm } from '../../../../../lib/textures/noise'
import * as THREE from 'three'

interface MipLevel {
  data: Uint8Array
  width: number
  height: number
}

export interface CarbonTwillMaps extends MaterialMaps {
  anisotropyMap: THREE.DataTexture
}

function srgbEnc(x: number): number {
  const v = clamp(x, 0, 1)
  return (
    (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255
  )
}

const TOKSVIG_K = 1.75

function halveRGBA(src: Uint8Array, w: number): Uint8Array {
  const h = w >> 1
  const dst = new Uint8Array(h * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < h; x++) {
      const o = (y * h + x) * 4
      for (let c = 0; c < 4; c++) {
        const a = (y * 2 * w + x * 2) * 4 + c,
          b = (y * 2 * w + x * 2 + 1) * 4 + c
        const d = ((y * 2 + 1) * w + x * 2) * 4 + c,
          e = ((y * 2 + 1) * w + x * 2 + 1) * 4 + c
        dst[o + c] = (src[a] + src[b] + src[d] + src[e] + 2) >> 2
      }
    }
  }
  return dst
}

// Convert lost normal variance into roughness to reduce shimmer at distance.
function weaveMipChains(
  nrm0: Uint8Array,
  orm0: Uint8Array,
  ani0: Uint8Array,
  size: number,
): { normal: MipLevel[]; orm: MipLevel[]; aniso: MipLevel[] } {
  const normal = [{ data: nrm0, width: size, height: size }]
  const orm = [{ data: orm0, width: size, height: size }]
  const aniso = [{ data: ani0, width: size, height: size }]

  let w = size
  let nx = new Float32Array(size * size),
    ny = new Float32Array(size * size),
    nz = new Float32Array(size * size)
  for (let i = 0; i < size * size; i++) {
    nx[i] = nrm0[i * 4] / 127.5 - 1
    ny[i] = nrm0[i * 4 + 1] / 127.5 - 1
    nz[i] = nrm0[i * 4 + 2] / 127.5 - 1
  }
  let ormL = orm0,
    aniL = ani0

  while (w > 1) {
    const h = w >> 1
    const ox = new Float32Array(h * h),
      oy = new Float32Array(h * h),
      oz = new Float32Array(h * h)
    const nrmB = new Uint8Array(h * h * 4)
    const ormB = halveRGBA(ormL, w)
    const aniB = halveRGBA(aniL, w)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < h; x++) {
        const o = y * h + x
        const a = y * 2 * w + x * 2,
          b = a + 1,
          c = a + w,
          d = c + 1
        let X = (nx[a] + nx[b] + nx[c] + nx[d]) * 0.25
        let Y = (ny[a] + ny[b] + ny[c] + ny[d]) * 0.25
        let Z = (nz[a] + nz[b] + nz[c] + nz[d]) * 0.25
        const len = Math.max(1e-4, Math.hypot(X, Y, Z))
        ox[o] = X
        oy[o] = Y
        oz[o] = Z
        const inv = 1 / len
        nrmB[o * 4] = clamp(X * inv * 0.5 + 0.5, 0, 1) * 255
        nrmB[o * 4 + 1] = clamp(Y * inv * 0.5 + 0.5, 0, 1) * 255
        nrmB[o * 4 + 2] = clamp(Z * inv * 0.5 + 0.5, 0, 1) * 255
        nrmB[o * 4 + 3] = 255

        const variance = clamp(1 - Math.min(1, len), 0, 1)
        const r = ormB[o * 4 + 1] / 255
        ormB[o * 4 + 1] =
          clamp(Math.sqrt(Math.min(1, r * r + TOKSVIG_K * variance)), 0, 1) *
          255
        aniB[o * 4 + 2] = aniB[o * 4 + 2] * Math.min(1, len)
      }
    }
    normal.push({ data: nrmB, width: h, height: h })
    orm.push({ data: ormB, width: h, height: h })
    aniso.push({ data: aniB, width: h, height: h })
    nx = ox
    ny = oy
    nz = oz
    ormL = ormB
    aniL = aniB
    w = h
  }
  return { normal, orm, aniso }
}

function mippedTex(
  levels: MipLevel[],
  size: number,
  colorSpace: THREE.ColorSpace,
): THREE.DataTexture {
  const t = dataTexture(levels[0].data, size, colorSpace)
  t.mipmaps = levels
  t.generateMipmaps = false
  t.needsUpdate = true
  return t
}

export function createCarbonTwill(size = 1024): CarbonTwillMaps {
  if (
    !Number.isInteger(size) ||
    size < 1 ||
    !THREE.MathUtils.isPowerOfTwo(size)
  )
    throw new RangeError('Carbon twill requires a power-of-two size')
  const tows = 50
  const meanColor = new THREE.Vector3()
  const albedo = new Uint8Array(size * size * 4)
  const orm = new Uint8Array(size * size * 4)
  const aniso = new Uint8Array(size * size * 4)
  const height = new Float32Array(size * size)
  const filamentAt = createFbm({ freq: 380, octaves: 2, seed: 17 })
  const grainAt = createFbm({ freq: 9, octaves: 3, seed: 53 })
  const sheenAt = createFbm({ freq: 1.7, octaves: 2, seed: 401 })

  for (let y = 0; y < size; y++) {
    const v = (y + 0.5) / size
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size
      const su = u * tows,
        sv = v * tows
      const cu = Math.floor(su),
        cv = Math.floor(sv)
      const fu = su - cu,
        fv = sv - cv

      const phase = (cv - cu) & 3
      const warpOver = phase < 2
      const across = warpOver ? fu : fv
      const along = warpOver ? fv : fu

      const bulge = Math.pow(Math.sin(Math.PI * clamp(across, 0, 1)), 0.65)
      const floatPhase = warpOver ? phase : 4 - phase
      const dip = 1 - 0.16 * Math.abs((floatPhase + along) / 2 - 0.5) * 2

      const fil = filamentAt(warpOver ? u : v, warpOver ? v * 0.04 : u * 0.04)
      const grain = grainAt(u, v)

      const l = 0.0205 + bulge * 0.0135 * dip + fil * 0.0055 + grain * 0.0035
      const i = (y * size + x) * 4
      albedo[i] = srgbEnc(l * 1.01)
      albedo[i + 1] = srgbEnc(l)
      albedo[i + 2] = srgbEnc(l * 0.985)
      albedo[i + 3] = 255
      meanColor.x += l * 1.01
      meanColor.y += l
      meanColor.z += l * 0.985

      height[y * size + x] = bulge * dip * 0.86 + fil * 0.06

      const edge = 1 - bulge
      const sheenBreak = (sheenAt(u, v) - 0.5) * 0.13
      orm[i] = clamp(0.56 + bulge * 0.44, 0, 1) * 255
      orm[i + 1] =
        clamp(
          0.23 + edge * 0.4 - fil * 0.06 + grain * 0.05 + sheenBreak,
          0.12,
          0.88,
        ) * 255
      orm[i + 2] = clamp(0.1 + bulge * 0.16, 0, 1) * 255
      orm[i + 3] = 255

      aniso[i] = (warpOver ? 0.5 : 1.0) * 255
      aniso[i + 1] = (warpOver ? 1.0 : 0.5) * 255
      aniso[i + 2] = clamp(0.38 + bulge * 0.6, 0, 1) * 255
      aniso[i + 3] = 255
    }
  }

  const chains = weaveMipChains(
    sobelNormalBytes(height, size, size, 2.2),
    orm,
    aniso,
    size,
  )
  const ormMap = mippedTex(chains.orm, size, THREE.NoColorSpace)
  return {
    map: dataTexture(albedo, size, THREE.SRGBColorSpace),
    normalMap: mippedTex(chains.normal, size, THREE.NoColorSpace),
    ormMap,
    aoMap: ormMap,
    roughnessMap: ormMap,
    metalnessMap: ormMap,
    anisotropyMap: mippedTex(chains.aniso, size, THREE.NoColorSpace),
    meanColor: meanColor.divideScalar(size * size),
    normalScale: new THREE.Vector2(1.15, 1.15),
    size,
    worldSize: 0.25,
  }
}

export function disposeCarbonTwill(maps: CarbonTwillMaps): void {
  for (const tex of new Set([
    maps.map,
    maps.normalMap,
    maps.ormMap,
    maps.anisotropyMap,
  ])) {
    tex.dispose()
  }
}
