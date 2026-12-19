/**
 * Surface maps: flake, metal, brush direction and the noise behind them.
 */

import { assets } from './assets'
import {
  brushedMetal,
  type BrushedMetalOptions,
} from '../../../../textures/materials/brushedMetal'
import {
  cloneMaps,
  dataTexture,
  setRepeat,
  type MaterialMaps,
} from '../../../../textures/share/surface'
import { sobelNormalBytes } from '../../../../textures/share/texture'
import { seamlessFbm, makeRng } from '../../../../textures/share/noise'
import * as THREE from 'three'

function normalTex(bytes: Uint8Array, size: number): THREE.DataTexture {
  return dataTexture(bytes, size, THREE.NoColorSpace)
}

/**
 * CLEARCOAT normal for painted panels — orange peel and metallic flake.
 *
 * This map is the correct home for every sub-millimetre feature on a painted
 * surface, and the reason is worth stating: it is wired ONLY to
 * `clearcoatNormalMap`, so it perturbs the coat's specular lobe and nothing else.
 * Diffuse shading, AO and the base layer never see it. Put the same detail in a
 * base `normalMap` and it terminator-shades the whole panel, which is how a car
 * ends up looking like hammered metal (see `livery.paintRelief`).
 *
 * SCALE. The map covers a 60 mm patch of body (repeat 90 x 32 against a 5.45 m x
 * ~1.9 m unwrap), which is what buys the sub-mm detail. The old version tiled a
 * 0.30 m patch and asked for freq 150 out of a 256 px texture — 1.7 px per cycle,
 * i.e. straight past Nyquist, so the finest "flake" octave was pure aliasing that
 * mip-filtering then averaged to flat grey. 512 px over 60 mm gives freq 34 a
 * comfortable 15 px/cycle and the sparse flake domes 3 texels each.
 *
 * Three physical layers, three different length scales:
 *   orange peel  ~10 mm undulation from the spray gun's droplet pattern
 *   coat texture ~1.8 mm, the sanded-and-polished micro-relief
 *   flake        sparse ~0.4 mm aluminium platelets, a few degrees off normal.
 *                Density and TILT make a flake glint, not amplitude — one flake
 *                per ~110 texels is what reads as sparkle rather than as noise.
 */
export function flakeNormalMap(): THREE.DataTexture {
  return assets.get('mat:flakeNormal', () => {
    const SIZE = 512
    const h = new Float32Array(SIZE * SIZE)
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        const u = x / SIZE,
          v = y / SIZE
        h[y * SIZE + x] =
          seamlessFbm(u, v, { freq: 6, octaves: 2, seed: 211 }) * 0.62 +
          seamlessFbm(u, v, { freq: 34, octaves: 2, seed: 907 }) * 0.3
      }
    }

    // The original JS passed the string 'mat:flake'; `>>> 0` coerces it to 0.
    const rng = makeRng(0)
    const wrap = (a: number): number => ((a % SIZE) + SIZE) % SIZE
    const flakes = Math.round((SIZE * SIZE) / 110)
    for (let k = 0; k < flakes; k++) {
      const cx = Math.floor(rng() * SIZE),
        cy = Math.floor(rng() * SIZE)
      const a = (0.55 + rng() * 0.45) * 0.5
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          h[wrap(cy + dy) * SIZE + wrap(cx + dx)] += a * (dx || dy ? 0.4 : 1)
        }
      }
    }

    const t = normalTex(sobelNormalBytes(h, SIZE, SIZE, 0.14), SIZE)
    t.repeat.set(90, 32) // body UV: 5.45 m x ~1.9 m -> a ~60 mm tile
    return t
  })
}

/**
 * The flake map at a different tiling.
 *
 * Necessary because the map is now scaled for BODY UV (repeat 90 x 32 over a
 * 5.45 m x 1.9 m unwrap = a 60 mm tile), and the carbon buckets are unwrapped in
 * METRES by `chassis.metricUV`/`loftUV` — one UV unit there is ~0.4 m, so reusing
 * the body repeat would ask for a 4 mm tile and drive every flake octave below a
 * pixel. Mip selection would then quietly average it back to flat and the coat
 * would lose its micro-normal altogether. A clone re-uses the same GPU upload, so
 * this costs a texture object and nothing else.
 */
export function flakeTiled(
  key: string,
  rx: number,
  ry: number,
): THREE.DataTexture {
  return assets.get(`mat:flakeNormal:${key}`, () => {
    const t = flakeNormalMap().clone()
    t.repeat.set(rx, ry)
    t.needsUpdate = true
    return t
  })
}

/** Shared metal maps, each with its own tiling. */
export function metalMaps(
  key: string,
  opts: BrushedMetalOptions,
  repeat: readonly [number, number],
): MaterialMaps {
  return assets.get(`mat:metal:${key}`, () => {
    const m = cloneMaps(
      brushedMetal.create({ ...opts, key: `mat:metalSrc:${key}` }),
    )
    setRepeat(m, repeat[0], repeat[1])
    return m
  })
}

/**
 * Anisotropy map for brushed metal: one constant direction (the brush runs
 * along u) at full strength.
 */
export function brushDirectionMap(): THREE.DataTexture {
  return assets.get('mat:brushDir', () => {
    const SIZE = 8
    const px = new Uint8Array(SIZE * SIZE * 4)
    for (let i = 0; i < SIZE * SIZE; i++) {
      px[i * 4] = 255
      px[i * 4 + 1] = 128
      px[i * 4 + 2] = 255
      px[i * 4 + 3] = 255
    }
    const t = dataTexture(px, SIZE, THREE.NoColorSpace)
    t.generateMipmaps = false
    t.minFilter = THREE.LinearFilter
    return t
  })
}

// ---------------------------------------------------------------------------
// PER-MATERIAL ENVIRONMENT RESPONSE
// ---------------------------------------------------------------------------
//
// `material.envMapIntensity` IS DEAD CODE ON THIS CAR, and it has been all
// along. three r185, WebGLRenderer.setProgram:
//
//   if ( ( material.isMeshStandardMaterial || ... ) &&
//        material.envMap === null && scene.environment !== null ) {
//     m_uniforms.envMapIntensity.value = scene.environmentIntensity;
//   }
//
// Nothing on the car binds its own `envMap` — the IBL arrives through
// `scene.environment` — so every single `envMapIntensity` literal in this file
// was being overwritten with `scene.environmentIntensity` (1.0) before the draw.
// Measured live at `front`: setting `paint.envMapIntensity` to 0.0001, to 3, or
// to 60 produced pixel-identical frames; binding `paint.envMap =
// scene.environment` by hand and repeating the sweep changed the car
// dramatically. So the entire material hierarchy this file thought it was
// authoring — gloss carbon 1.5, titanium 1.7, visor 2.6, tyre 0.5, Nomex 0.35 —
// was flattened to a single 1.0, and `setWetness`'s env ramps did nothing at all.
//
// The fix has to live here rather than in `render/lighting.js` (not mine) and
// must not depend on a texture that does not exist at construction time (the
// PMREM is rebuilt periodically and the render target is replaced each time), so
// it is a shader patch: the two IBL accessors get a per-material `vec2` gain,
// `x` on the diffuse irradiance and `y` on the specular radiance. It is a
// UNIFORM, not a `#define`, so one extra program serves the whole car and
// `setWetness` can still ramp it every frame.
//
// SPLITTING DIFFUSE FROM SPECULAR IS THE POINT, not a convenience. The single
// worst thing in the paint was that a full-strength clearcoat mirror over the
// whole body erased the livery: on the `front` capture the nose — painted
// #0e1014, i.e. near black — rendered as a silver-pink smear, because a nose
// cone seen head-on presents almost nothing but grazing angles and Schlick then
// hands the coat most of the sky. Cutting the DIFFUSE term would have crushed
// the shadow side; cutting the SPECULAR term alone gives the paint its colour
// back and leaves the ambient fill intact.
//
// ---------------------------------------------------------------------------
// THE PROBE HAS NO GROUND, WHICH IS WHY NOTHING ON THIS CAR REFLECTS ANYTHING
// ---------------------------------------------------------------------------
//
// `render/lighting.js` builds the PMREM with `envScene = { sky.envMesh }` and
// nothing else. `sky.envMesh` is a SPHERE, so the lower hemisphere of the probe
// is not the ground — it is the sky, mirrored. Measured off the live `tv` frame
// by rendering the PMREM to a lat-long strip (linear radiance, one row per 11
// degrees of elevation):
//
//     +87  0.774    +42  0.193     -3  0.205    -48  0.370
//     +76  0.650    +31  0.152    -14  0.087    -59  0.338
//     +65  0.433    +20  0.222    -25  0.139    -70  0.535
//     +53  0.331     +8  0.215    -37  0.136    -82  0.888
//
// The brightest cell in the entire probe is 82 degrees BELOW the horizon. A
// sidepod is a convex mirror: as its normal rotates through ~120 degrees across
// the flank the reflection vector sweeps most of the sphere, and if every
// direction returns the same 0.2-0.8 there is no image in it — just a flat
// sheen that adds to the diffuse and reads as more diffuse. That is the whole
// defect. It is not a missing binding (scene.environment is live, 768x1024, and
// the gain uniform below demonstrably reaches it), it is not envMapIntensity,
// and it is not roughness: `livery.js` already floors the coat at 0.030, which
// is a genuine mirror. There was simply nothing to see.
//
// The same fact explains the pale block under the nose that has been logged
// twice: the two `carbonMatte` plates at the nose/wing joint face DOWN-forward,
// so they reflect the brightest part of the probe. Setting `envGain.y = 0` on
// carbonMatte alone makes the block vanish (measured on `front`), which is what
// identified it — it was never an untextured material, it was a mirror pointed
// at a fake sky.
//
// FIX, and why it lives here. Adding a ground plane and the trackside band to
// `Lighting.envScene` is the physical fix and it is one line, but it is in a
// file I do not own. What I can do is composite the ground into the probe at
// the point of use: `getIBLRadiance` already has the reflection vector in WORLD
// space (`transformDirectionByInverseViewMatrix`), so everything needed to draw
// a horizon is in hand. Below the horizon the sky sample is replaced by tarmac
// radiance, with a narrow brighter band right under the line for barriers,
// hoardings and grandstands. The transition half-width scales with the lobe's
// own roughness, so the clearcoat gets a hard line and a satin surface gets a
// gradient — which is exactly the difference between a lacquered flank and a
// matte one.
//
// The ground's BRIGHTNESS is taken from the probe itself (the fully-blurred mip
// in the +Y direction, i.e. the sky's own average radiance) rather than from a
// constant, so it tracks time of day, cloud cover and weather with no CPU hook
// and nothing to keep in sync. One extra `textureCubeUV` fetch per IBL radiance
// evaluation; the top mip is 1x1-ish and always in cache.
//
// `getIBLAnisotropyRadiance` calls `getIBLRadiance`, so the weave gets the
// horizon for free.
//
// NOT applied to `getIBLIrradiance`. That term is the ambient fill, it is
// cosine-weighted over a hemisphere and mostly upward, and cutting the bounce
// off downward-facing normals is what crushes the shadow side of `wheel`. The
// image lives in the SPECULAR; leave the fill alone.
