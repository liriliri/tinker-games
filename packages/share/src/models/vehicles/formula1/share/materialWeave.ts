/**
 * Carbon weave: mip chains, weave tiles and their normal maps.
 *
 * genuine 2x2 twill: 5 mm tows, a bulged cross-section, filament striations, and an ANISOTROPY MAP whose direction rotates 90 deg per tow so the specular streaks follow the weave the way real pre-preg does.
 */

import { assets } from './assets'
import { dataTexture } from '../../../../textures/share/surface'
import { sobelNormalBytes } from '../../../../textures/share/texture'
import { clamp } from '../../../../lib/math'
import { seamlessFbm } from '../../../../textures/share/noise'
import type { CarbonWeaveMaps, MipLevel } from './materialTypes'
import * as THREE from 'three'

/** sRGB transfer function — authoring reflectance in LINEAR and encoding once. */
function srgbEnc(x: number): number {
  const v = clamp(x, 0, 1)
  return (
    (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255
  )
}

// ---------------------------------------------------------------------------
// TOKSVIG MIPS — the fix for the weave aliasing, and it cannot be done with
// `generateMipmaps`.
// ---------------------------------------------------------------------------
//
// The 5 mm tow pitch is correct in world units and lands at ~2 screen pixels at
// `chase`. Averaging the ALBEDO and the NORMAL down a mip chain is fine; what
// breaks is that the ROUGHNESS is averaged too, so a minified texel keeps a
// crown roughness of ~0.25 while the geometry it now covers contains a dozen
// tows pointing in a dozen directions. A tight lobe over a surface whose normal
// is really a wide cone is exactly an undersampled specular: it is what makes
// the twill resolve as a round-dot halftone at `beauty` and what serrates every
// diffuser strake and endplate edge at `chase`, because the weave's specular
// contrast survives all the way to the silhouette.
//
// The standard answer (Toksvig 2004) is to fold the NORMAL-MAP VARIANCE into
// the roughness as it is minified: box-average the normals as vectors, and
// wherever the average is short — i.e. the normals disagreed — widen the lobe
// by that much. `1 - |Navg|` is the disagreement, and adding it to r^2 in
// quadrature is the same convolution a longer filter would have applied.
//
// Once roughness rolls off correctly the crown can go BACK to the sharp value
// the review asked for, because it now only applies where the tow is actually
// resolved. The anisotropy strength is rolled off by |Navg| for the same
// reason: an averaged direction is not a direction.
const TOKSVIG_K = 1.75

/** Box-halve an RGBA byte image. */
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

/**
 * Build the mip chains for a weave's {normal, orm, aniso} together.
 *
 * @param {Uint8Array} nrm0  level-0 tangent normals, RGBA bytes
 * @param {Uint8Array} orm0  level-0 ORM (G = roughness)
 * @param {Uint8Array} ani0  level-0 anisotropy (B = strength)
 * @param {number} size      level-0 side
 * @returns {{normal:Array, orm:Array, aniso:Array}} mip level arrays, level 0 first
 */
function weaveMipChains(
  nrm0: Uint8Array,
  orm0: Uint8Array,
  ani0: Uint8Array,
  size: number,
): { normal: MipLevel[]; orm: MipLevel[]; aniso: MipLevel[] } {
  const normal = [{ data: nrm0, width: size, height: size }]
  const orm = [{ data: orm0, width: size, height: size }]
  const aniso = [{ data: ani0, width: size, height: size }]

  // Carry the normals as floats so the average is a genuine vector mean rather
  // than a byte-quantised one; `len` is what the roughness fold consumes.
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

        // Widen the lobe by the disagreement between the four normals.
        const variance = clamp(1 - Math.min(1, len), 0, 1)
        const r = ormB[o * 4 + 1] / 255
        ormB[o * 4 + 1] =
          clamp(Math.sqrt(Math.min(1, r * r + TOKSVIG_K * variance)), 0, 1) *
          255
        // An averaged direction is not a direction.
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

/** A DataTexture whose mip chain was baked above, not generated by the driver. */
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

/**
 * 2x2 twill carbon fibre with a matching anisotropy map.
 *
 * TOWS is the number of tow crossings per tile. At `worldSize` 0.25 m and 50
 * tows the pitch is 5 mm, which is what a real pre-preg 3k twill measures — get
 * this wrong and the weave reads as a knitted jumper or as flat grey.
 *
 * @returns {{map, normalMap, ormMap, anisotropyMap, worldSize}}
 */
export function carbonWeaveMaps(): CarbonWeaveMaps {
  return assets.get('mat:carbonWeave', () => {
    const SIZE = 1024
    const TOWS = 50
    const albedo = new Uint8Array(SIZE * SIZE * 4)
    const orm = new Uint8Array(SIZE * SIZE * 4)
    const aniso = new Uint8Array(SIZE * SIZE * 4)
    const height = new Float32Array(SIZE * SIZE)

    for (let y = 0; y < SIZE; y++) {
      const v = (y + 0.5) / SIZE
      for (let x = 0; x < SIZE; x++) {
        const u = (x + 0.5) / SIZE
        const su = u * TOWS,
          sv = v * TOWS
        const cu = Math.floor(su),
          cv = Math.floor(sv)
        const fu = su - cu,
          fv = sv - cv

        // 2/2 twill: the warp floats over two picks, then under two, and the
        // float start shifts by one each column — that is what makes the
        // diagonal rib.
        const warpOver = (((cv - cu) % 4) + 4) % 4 < 2
        const across = warpOver ? fu : fv // across the visible tow
        const along = warpOver ? fv : fu // along the visible tow

        // Cross-section of a flattened tow: a broad bulge that pinches at the
        // edges where it dives under its neighbour.
        const bulge = Math.pow(Math.sin(Math.PI * clamp(across, 0, 1)), 0.65)
        // The float dips slightly at both ends as it crosses under.
        const floatPhase = warpOver
          ? (((cv - cu) % 4) + 4) % 4
          : (((cu - cv) % 4) + 4) % 4
        const dip = 1 - 0.16 * Math.abs((floatPhase + along) / 2 - 0.5) * 2

        // Filaments: fine striations running ALONG the tow.
        const fil = seamlessFbm(
          warpOver ? u * 1.0 : v * 1.0,
          warpOver ? v * 0.04 : u * 0.04,
          { freq: 380, octaves: 2, seed: 17 },
        )
        const grain = seamlessFbm(u, v, { freq: 9, octaves: 3, seed: 53 })

        // ALBEDO: near-uniform graphite, ~1.6:1. A wider 2.8:1 range survives
        // sRGB encoding as a checkerboard that stays legible in shadow and
        // turns the tow crowns cream; real carbon under clearcoat is one flat
        // dark grey whose weave only appears where the specular grazes it. The
        // read moves into the specular (anisotropy + a wider crown/interstice
        // roughness split): the weave should VANISH in shade and BLAZE in the
        // highlight.
        // `l` must be LINEAR reflectance: written straight into an
        // `SRGBColorSpace` texture, 0.030..0.048 decodes to ~0.0023..0.0055,
        // an order of magnitude under the 0.02..0.045 that cured pre-preg
        // carbon measures. Too dark to light diffusely, it needed a 1.83
        // specular gain pointed at a blue sky — precisely the cobalt finding.
        const l = 0.0205 + bulge * 0.0135 * dip + fil * 0.0055 + grain * 0.0035
        const i = (y * SIZE + x) * 4
        // Tint: NEAR-NEUTRAL, and warm rather than cool. A 5 % blue lift in the
        // albedo survives every lighting change and stacks with a sky-coloured
        // reflection; measured, that stack is what put the largest carbon area
        // on the car at B-R +38.6. The resin's cool cast belongs in the
        // specular, where `apexEnvGain.z` now controls it.
        albedo[i] = srgbEnc(l * 1.01)
        albedo[i + 1] = srgbEnc(l * 1.0)
        albedo[i + 2] = srgbEnc(l * 0.985)
        albedo[i + 3] = 255

        height[y * SIZE + x] = bulge * dip * 0.86 + fil * 0.06

        // Resin pools in the interstices, so the weave valleys are both darker
        // and glossier than the crowns. That split was 0.30 + edge*0.30; widened
        // to 0.26 + edge*0.36 so the contrast the albedo just gave up comes back
        // as a SPECULAR one — the only place a viewer should ever find carbon
        // weave.
        //
        // A 0.22 crown roughness is too sharp for the geometry it lands on: the
        // floor edge and front-wing footplates present 5 mm tows at a grazing
        // angle and well under a pixel each, and a lobe that tight turns
        // golden-hour sun into a shimmering tan basketwork — an undersampled
        // specular, not a weave.
        //
        // The low-frequency `sheenBreak` term breaks the BIMODAL read (near-black
        // in shade, one flat value when lit) that came from both albedo and
        // roughness being periodic at the 5 mm tow pitch. It is a 0.15 m feature
        // (freq 1.7 against a 0.25 m tile) — the scale of a real lay-up's resin
        // richness and autoclave bag print — and it makes the sheen TRAVEL
        // across a panel instead of flicking.
        const edge = 1 - bulge
        const sheenBreak =
          (seamlessFbm(u, v, { freq: 1.7, octaves: 2, seed: 401 }) - 0.5) * 0.13
        // Back to the 0.22-ish crown now that `weaveMipChains` widens the lobe
        // as the tow stops being resolved: 0.23 + edge*0.40 is 0.23..0.63, the
        // full shade-to-blaze swing, and minification opens it instead of
        // shimmering it.
        // AO floor 0.42 -> 0.56. This is a 5 mm tow crossing, not a crevice:
        // 0.42 was occluding 58 % of the ambient over the whole interstice, and
        // on a bucket that is almost entirely ambient-lit (an aero element in
        // the nose's shadow) that alone took the front wing to a third of the
        // luminance the geometry deserves. Real weave AO measures ~0.65 in the
        // valley.
        orm[i] = clamp(0.56 + bulge * 0.44, 0, 1) * 255
        orm[i + 1] =
          clamp(
            0.23 + edge * 0.4 - fil * 0.06 + grain * 0.05 + sheenBreak,
            0.12,
            0.88,
          ) * 255
        orm[i + 2] = clamp(0.1 + bulge * 0.16, 0, 1) * 255
        orm[i + 3] = 255

        // Anisotropy direction, in tangent/bitangent space. Warp tows run along
        // v, weft tows along u; the strength falls off at the tow edges — the
        // floor of 0.38 (was 0.35) lifts the interstices just enough to keep the
        // twill's diagonal reading once the albedo no longer carries it.
        aniso[i] = (warpOver ? 0.5 : 1.0) * 255
        aniso[i + 1] = (warpOver ? 1.0 : 0.5) * 255
        aniso[i + 2] = clamp(0.38 + bulge * 0.6, 0, 1) * 255
        aniso[i + 3] = 255
      }
    }

    const chains = weaveMipChains(
      sobelNormalBytes(height, SIZE, SIZE, 2.2),
      orm,
      aniso,
      SIZE,
    )
    return {
      map: dataTexture(albedo, SIZE, THREE.SRGBColorSpace),
      normalMap: mippedTex(chains.normal, SIZE, THREE.NoColorSpace),
      ormMap: mippedTex(chains.orm, SIZE, THREE.NoColorSpace),
      anisotropyMap: mippedTex(chains.aniso, SIZE, THREE.NoColorSpace),
      worldSize: 0.25,
    }
  })
}
