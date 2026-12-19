/**
 * The shared body surface maps: grime, wear and relief.
 *
 * These maps are baked once and shared by every car.
 */

import { assets } from './assets'
import { makeCanvas } from '../../../../textures/share/canvas'
import { sobelNormalBytes } from '../../../../textures/share/texture'
import { clamp, smoothstep } from '../../../../lib/math'
import { seamlessFbm, makeRng } from '../../../../textures/share/noise'
import { V_CARBON_HI, V_CARBON_LO } from './liveryConstants'
import { PANEL_LINES } from './liveryMarkings'
import { ctx2d, dataTex, gauss, gridSample } from './liveryPainter'
import * as THREE from 'three'

/**
 * Grime layer: swirl scratches, fingerprints, dust wash and rubber pickup,
 * painted once and shared by every car. White = dirty/damaged.
 */
function paintGrime(W: number, H: number): Uint8ClampedArray {
  const canvas = makeCanvas(W, H)
  // Returned as raw pixels (getImageData at the end), so hint the readback.
  const ctx = ctx2d(canvas, true)
  // NOTE: the original JS calls `makeRng('livery/grime')`. rng's `seed >>> 0`
  // coerces a non-numeric string to 0, so the stream is the seed-0 stream.
  const rng = makeRng(0)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, W, H)

  // Swirl marks from polishing — short arcs, clustered where crews reach.
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'
  ctx.lineWidth = 1.1
  for (let i = 0; i < 2600; i++) {
    const cx = rng() * W
    const cy = rng() * H
    const r = 4 + rng() * 34
    const a0 = rng() * Math.PI * 2
    ctx.beginPath()
    ctx.arc(cx, cy, r, a0, a0 + 0.7 + rng() * 1.6)
    ctx.stroke()
  }

  // Straight micro-scratches along the airflow direction.
  ctx.strokeStyle = 'rgba(255,255,255,0.13)'
  ctx.lineWidth = 0.9
  for (let i = 0; i < 900; i++) {
    const x = rng() * W,
      y = rng() * H
    const len = 18 + rng() * 150
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + len, y + (rng() - 0.5) * 7)
    ctx.stroke()
  }

  // Fingerprints / hand smears where mechanics push the car.
  for (let i = 0; i < 46; i++) {
    const cx = (0.16 + rng() * 0.72) * W
    const cy = (rng() < 0.5 ? 0.14 + rng() * 0.24 : 0.62 + rng() * 0.3) * H
    const r = 16 + rng() * 44
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r)
    g.addColorStop(0, 'rgba(255,255,255,0.34)')
    g.addColorStop(0.6, 'rgba(255,255,255,0.12)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.ellipse(cx, cy, r * 1.5, r, rng() * Math.PI, 0, Math.PI * 2)
    ctx.fill()
  }

  // Rubber pickup and track spray: streaks trailing back off both axles.
  ctx.lineCap = 'round'
  for (let i = 0; i < 420; i++) {
    const front = rng() < 0.55
    const u0 = front ? 0.27 + rng() * 0.22 : 0.72 + rng() * 0.22
    const v = rng() < 0.5 ? 0.5 + rng() * 0.14 : 0.86 + rng() * 0.14
    const len = (0.03 + rng() * 0.16) * W
    ctx.strokeStyle = `rgba(255,255,255,${(0.06 + rng() * 0.2).toFixed(3)})`
    ctx.lineWidth = 1 + rng() * 5
    ctx.beginPath()
    ctx.moveTo(u0 * W, v * H)
    ctx.lineTo(u0 * W + len, v * H + (rng() - 0.5) * 14)
    ctx.stroke()
  }

  // Edge wear along the panel joints — paint is thinnest and gets chipped.
  for (const u of PANEL_LINES) {
    const g = ctx.createLinearGradient(u * W - 7, 0, u * W + 7, 0)
    g.addColorStop(0, 'rgba(255,255,255,0)')
    g.addColorStop(0.5, 'rgba(255,255,255,0.42)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = g
    ctx.fillRect(u * W - 7, 0, 14, H)
  }
  // Nose leading edge takes stone chips.
  const chip = ctx.createLinearGradient(0, 0, 0.06 * W, 0)
  chip.addColorStop(0, 'rgba(255,255,255,0.55)')
  chip.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = chip
  ctx.fillRect(0, 0, 0.06 * W, H)

  return ctx.getImageData(0, 0, W, H).data
}

/** Height field for the body relief: panel steps, shutlines, gills, rivets. */
function paintRelief(W: number, H: number): Float32Array {
  const canvas = makeCanvas(W, H)
  // Read back once with getImageData below; the hint keeps Chrome from putting
  // this canvas on the GPU and then warning about the readback stall.
  const ctx = ctx2d(canvas, true)
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, W, H)

  const X = (u: number): number => u * W,
    Y = (v: number): number => v * H

  // Longitudinal panel joints: a groove with a proud lip on the aft side.
  for (const u of PANEL_LINES) {
    ctx.fillStyle = '#5c5c5c'
    ctx.fillRect(X(u) - 2, 0, 4, H)
    ctx.fillStyle = '#8f8f8f'
    ctx.fillRect(X(u) + 2, 0, 2, H)
  }

  // Paint-to-floor step, both sides.
  for (const v of [V_CARBON_LO, V_CARBON_HI]) {
    ctx.fillStyle = '#5a5a5a'
    ctx.fillRect(0, Y(v) - 2, W, 4)
    ctx.fillStyle = '#909090'
    ctx.fillRect(0, Y(v) + (v === V_CARBON_LO ? 2 : -4), W, 2)
  }

  // Cockpit opening shutline.
  ctx.strokeStyle = '#565656'
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.roundRect(X(0.43), Y(0.185), X(0.185), Y(0.13), 26)
  ctx.stroke()

  // Engine-cover cooling gills.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const u = 0.735 + i * 0.021
      const v = 0.25 + sign * (0.055 + i * 0.004)
      ctx.fillStyle = '#4e4e4e'
      ctx.fillRect(X(u), Y(v) - 16, X(0.011), 32)
      ctx.fillStyle = '#9a9a9a'
      ctx.fillRect(X(u) + X(0.011), Y(v) - 16, 3, 32)
    }
  }

  // Fastener rows along the joints.
  ctx.fillStyle = '#6e6e6e'
  for (const u of PANEL_LINES) {
    for (let k = 0; k < 26; k++) {
      const v = (k + 0.5) / 26
      ctx.beginPath()
      ctx.arc(X(u), Y(v), 3.4, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const px = ctx.getImageData(0, 0, W, H).data
  const height = new Float32Array(W * H)

  // PANEL WAVINESS — THE ONE NUMBER THAT DECIDES WHETHER THIS IS PAINT.
  //
  // This used to be seamlessFbm(freq 7, octaves 3) at amplitude 0.09: the third octave
  // landed at ~0.20 m and read as hammered metal. A real autoclaved carbon
  // panel is flat to ~0.2 mm over 300 mm (slope 0.0007), so waviness here is
  // ONE long octave: freq 2.5 (a 2.2 m fundamental, the scale a bonded panel
  // bows between its bond lines) at 0.006 amplitude, final slope ~3e-4.
  // Anything you can SEE at this scale is wrong. Orange peel and flake live
  // on `flakeNormalMap()` in materials.js, wired to paint.clearcoatNormalMap.
  const GW = 64,
    GH = 32
  const wob = new Float32Array(GW * GH)
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      wob[y * GW + x] =
        seamlessFbm(x / GW, y / GH, { freq: 2.5, octaves: 1, seed: 613 }) - 0.5
    }
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x
      height[i] =
        px[i * 4] / 255 + gridSample(wob, GW, GH, x / W, y / H) * 0.006
    }
  }
  return height
}

/** The shared body surface maps returned by `bodySurfaceMaps`. */
interface BodySurfaceMaps {
  /** Panel-line / relief normal map, NoColorSpace. */
  normalMap: THREE.DataTexture
  /** R = AO, G = base roughness, B = metalness mask. */
  ormMap: THREE.DataTexture
  /** R = clearcoat strength, G = clearcoat roughness. */
  clearcoatMap: THREE.DataTexture
}

/**
 * The body surface maps every team shares.
 * @returns {{normalMap:THREE.Texture, ormMap:THREE.Texture, clearcoatMap:THREE.Texture}}
 *   ormMap:       R = AO, G = base roughness, B = metalness mask
 *   clearcoatMap: R = clearcoat strength, G = clearcoat roughness
 */
export function bodySurfaceMaps(): BodySurfaceMaps {
  return assets.get('livery/bodySurface', () => {
    const NW = 2048,
      NH = 1024
    const normalMap = dataTex(
      sobelNormalBytes(paintRelief(NW, NH), NW, NH, 3.4),
      NW,
      NH,
      THREE.NoColorSpace,
    )

    const W = 1024,
      H = 512
    const grime = paintGrime(W, H)
    const orm = new Uint8Array(W * H * 4)
    const cc = new Uint8Array(W * H * 4)

    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H
      // Which surface are we on? 1 inside the exposed-carbon underside band.
      const under =
        smoothstep(V_CARBON_LO - 0.012, V_CARBON_LO + 0.012, v) *
        (1 - smoothstep(V_CARBON_HI - 0.012, V_CARBON_HI + 0.012, v))
      // Distance up from the floor line on each flank, 0 at the line.
      const lowLeft =
        v > 0.3 && v < V_CARBON_LO
          ? 1 - clamp((V_CARBON_LO - v) / 0.2, 0, 1)
          : 0
      const lowRight =
        v > V_CARBON_HI ? 1 - clamp((v - V_CARBON_HI) / 0.2, 0, 1) : 0
      const low = Math.max(lowLeft, lowRight)
      // Horizontal upper surfaces collect dust from above.
      const upper = gauss(v - 0.25, 0.075)

      for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / W
        const i = (y * W + x) * 4
        const g = grime[i] / 255

        // Cavity AO: the floor joint, the cockpit surround and the coke-bottle
        // pinch behind the sidepods all sit in shadow.
        const ao =
          1 -
          under * 0.3 -
          low * 0.22 -
          0.16 * gauss(v - V_CARBON_LO, 0.045) -
          0.16 * gauss(v - V_CARBON_HI, 0.045) -
          0.2 * gauss(u - 0.52, 0.055) * gauss(v - 0.25, 0.055) -
          g * 0.1

        // Roughness. Clearcoated paint is smooth; dust, rubber pickup and
        // scratches are what break it up.
        const dust =
          low * smoothstep(0.18, 0.85, u) * 0.55 +
          upper * 0.14 * smoothstep(0.3, 1.0, u)
        let rough = under ? 0.48 : 0.36
        rough += dust * 0.34 + g * 0.2
        // Roughness breakup, at PAINT scale not PANEL scale. This was
        // seamlessFbm(u*3, v*3, {freq: 9, octaves: 3}) — a 0.20 m blotch that beat in
        // step with the old normal-map waviness and doubled the golf-ball read.
        // freq 90 puts it at ~60 mm: dirt and polish-cloth scale.
        rough +=
          0.04 * (seamlessFbm(u, v, { freq: 90, octaves: 2, seed: 91 }) - 0.5)

        // Clearcoat: full strength on paint, thinner on exposed weave, worn away
        // entirely where grit has blasted it.
        //
        // ccRough went UP from 0.045 to 0.085 to kill a laboratory-mirror read.
        // Wrong diagnosis: F1 paint IS a laboratory mirror. What looked wrong was
        // that the IBL had no sharp content to reflect (the PMREM is built from
        // `sky.envMesh` alone), and blurring the coat only costs the reflection.
        // So the floor goes to 0.030 and the DIRT owns the falloff: `g` (swirl
        // marks), `dust` and `upper` open the lobe locally. Ceiling 0.55, not
        // 0.7 — above that a clearcoat is a second diffuse layer.
        const ccAmt = clamp(
          (under ? 0.55 : 0.94) - g * 0.35 - dust * 0.3 - upper * 0.14,
          0.12,
          1,
        )
        const ccRough = clamp(
          (under ? 0.15 : 0.03) + g * 0.34 + dust * 0.26 + upper * 0.115,
          0.03,
          0.55,
        )

        orm[i] = clamp(ao, 0, 1) * 255
        orm[i + 1] = clamp(rough, 0.05, 1) * 255
        orm[i + 2] = (1 - under) * 255
        orm[i + 3] = 255
        cc[i] = ccAmt * 255
        cc[i + 1] = ccRough * 255
        cc[i + 2] = 0
        cc[i + 3] = 255
      }
    }

    return {
      normalMap,
      ormMap: dataTex(orm, W, H, THREE.NoColorSpace),
      clearcoatMap: dataTex(cc, W, H, THREE.NoColorSpace),
    }
  })
}
