/**
 * Procedural textures owned by the circuit module: the asphalt story mask and the
 * grid-box atlas.
 */
import * as THREE from 'three'
import { makeCanvas, type Canvas2D } from 'tinker-share/textures/share/canvas'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'

// ---------------------------------------------------------------------------
// Procedural textures owned by this module
// ---------------------------------------------------------------------------

export function ctx2d(cv: Canvas2D): CanvasRenderingContext2D {
  return cv.getContext('2d') as unknown as CanvasRenderingContext2D
}

/**
 * Large-scale asphalt "story" mask, mapped in WORLD XZ so it never lines up
 * with the track's own UVs.
 *   R = tar snakes (crack-sealant lines)   G = resurfacing patches   B = tone
 * 48 m of world per tile.
 */
export const DETAIL_WORLD_SIZE = 48

export function asphaltDetailTexture(): THREE.CanvasTexture<Canvas2D> {
  // 2048 over 48 m = 23 mm per pixel, which is the coarsest tile that can hold
  // a 50 mm crack seal without filtering it into a 20 cm smudge.
  const S = 2048
  const cv = makeCanvas(S, S)
  const g = ctx2d(cv)
  const rng = makeRng(hashSeed('track/detail'))

  const PX = S / DETAIL_WORLD_SIZE // pixels per metre
  const m = (metres: number): number => metres * PX

  g.fillStyle = '#000060'
  g.fillRect(0, 0, S, S)
  g.globalCompositeOperation = 'lighter'

  // Draw every element nine times so the tile wraps seamlessly.
  const wrap = (fn: () => void): void => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        g.save()
        g.translate(dx * S, dy * S)
        fn()
        g.restore()
      }
    }
  }

  // B — smooth macro tone drift.
  for (let i = 0; i < 70; i++) {
    const x = rng() * S,
      y = rng() * S,
      r = rng.range(m(3.3), m(14))
    const a = rng.range(0.05, 0.3)
    wrap(() => {
      const grd = g.createRadialGradient(x, y, 0, x, y, r)
      grd.addColorStop(0, `rgba(0,0,255,${a})`)
      grd.addColorStop(1, 'rgba(0,0,255,0)')
      g.fillStyle = grd
      g.fillRect(x - r, y - r, r * 2, r * 2)
    })
  }

  // G — resurfaced patches: soft-edged slabs at shallow angles, plus a family
  // of small dug-out repairs. 16 big slabs alone put roughly one patch per 140
  // square metres, which from an establishing shot is one event per half a
  // kilometre of road — nothing to look at. A used circuit carries both scales.
  try {
    g.filter = `blur(${Math.round(m(0.14))}px)`
  } catch {
    /* older canvas */
  }
  for (let i = 0; i < 20; i++) {
    const x = rng() * S,
      y = rng() * S
    const w = rng.range(m(7), m(24)),
      h = rng.range(m(4), m(12))
    const rot = rng.range(-0.5, 0.5)
    const a = rng.range(0.45, 0.95)
    wrap(() => {
      g.save()
      g.translate(x, y)
      g.rotate(rot)
      g.fillStyle = `rgba(0,255,0,${a})`
      g.fillRect(-w / 2, -h / 2, w, h)
      g.restore()
    })
  }
  try {
    g.filter = `blur(${Math.round(m(0.05))}px)`
  } catch {
    /* older canvas */
  }
  for (let i = 0; i < 34; i++) {
    const x = rng() * S,
      y = rng() * S
    const w = rng.range(m(0.8), m(3.4)),
      h = rng.range(m(0.6), m(2.6))
    const rot = rng.range(-0.6, 0.6)
    const a = rng.range(0.55, 1.0)
    wrap(() => {
      g.save()
      g.translate(x, y)
      g.rotate(rot)
      g.fillStyle = `rgba(0,255,0,${a})`
      g.fillRect(-w / 2, -h / 2, w, h)
      g.restore()
    })
  }
  try {
    g.filter = 'none'
  } catch {
    /* ignore */
  }

  // R — CRACK SEAL. A crack in a bound layer is a nearly straight fracture: it
  // propagates along the stress field, not at random. The old walk turned up to
  // 48 deg per SEGMENT (~20-45 deg per metre) and drew 5-8 cm-wide loops and
  // figure-eights, which is what made the tarmac look doodled on in biro.
  // Cap the turn at 5 deg/m and run the cracks long and straight.
  //
  // WIDTH IS THE SEALANT BAND, NOT THE CRACK. A 40-90 mm line is 2-4 px on this
  // tile and about a fifth of a pixel from an establishing camera: it mips into
  // nothing, which is why r3's tarmac had no seam network left at wide and tv
  // range at all. Overband crack sealing lays a 100-200 mm band of bitumen over
  // the fracture and that is what you actually see from a helicopter. Each run
  // is drawn twice — a wide, weak weathering halo that survives to any mip, and
  // the sharp band inside it — and branches off the trunk the way a reflective
  // crack network really propagates.
  g.lineCap = 'round'
  g.lineJoin = 'round'
  const MAX_TURN_PER_M = (5 * Math.PI) / 180
  const runs: Array<{ path: Array<[number, number]>; lw: number; a: number }> =
    []
  for (let i = 0; i < 22; i++) {
    let x = rng() * S,
      y = rng() * S
    // Cracks reflect off the paving grid, so start them near an axis.
    let dir =
      (rng() < 0.55 ? 0 : Math.PI / 2) +
      rng.range(-0.5, 0.5) +
      (rng() < 0.5 ? 0 : Math.PI)
    const segs = rng.int(5, 11)
    const path: Array<[number, number]> = [[x, y]]
    for (let k = 0; k < segs; k++) {
      const lenM = rng.range(2.2, 5.5)
      dir += rng.range(-1, 1) * MAX_TURN_PER_M * lenM
      x += Math.cos(dir) * m(lenM)
      y += Math.sin(dir) * m(lenM)
      path.push([x, y])
    }
    runs.push({ path, lw: rng.range(m(0.1), m(0.2)), a: rng.range(0.55, 0.95) })
    // Branches: a reflective crack forks at a shallow angle off the trunk.
    if (rng() < 0.75) {
      const j = rng.int(1, path.length - 1)
      let bx = path[j][0],
        by = path[j][1]
      let bdir =
        Math.atan2(path[j][1] - path[j - 1][1], path[j][0] - path[j - 1][0]) +
        rng.range(0.5, 1.1) * (rng() < 0.5 ? -1 : 1)
      const bp: Array<[number, number]> = [[bx, by]]
      for (let k = 0, n2 = rng.int(2, 5); k < n2; k++) {
        const lenM = rng.range(1.4, 3.6)
        bdir += rng.range(-1, 1) * MAX_TURN_PER_M * lenM * 1.6
        bx += Math.cos(bdir) * m(lenM)
        by += Math.sin(bdir) * m(lenM)
        bp.push([bx, by])
      }
      runs.push({
        path: bp,
        lw: rng.range(m(0.06), m(0.13)),
        a: rng.range(0.4, 0.8),
      })
    }
  }
  const stroke = (
    r: { path: Array<[number, number]>; lw: number; a: number },
    widthScale: number,
    alphaScale: number,
  ): void =>
    wrap(() => {
      g.strokeStyle = `rgba(255,0,0,${Math.min(1, r.a * alphaScale)})`
      g.lineWidth = r.lw * widthScale
      g.beginPath()
      g.moveTo(r.path[0][0], r.path[0][1])
      for (let k = 1; k < r.path.length; k++)
        g.lineTo(r.path[k][0], r.path[k][1])
      g.stroke()
    })
  for (const r of runs) stroke(r, 2.9, 0.26) // weathering halo
  for (const r of runs) stroke(r, 1.0, 1.0) // sealant band

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.NoColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = 8
  tex.needsUpdate = true
  return tex
}

/**
 * 4 x 5 atlas of painted starting-grid boxes, one per grid slot, drawn as worn
 * paint on transparent. Each cell covers GRID_BOX_W x GRID_BOX_L metres, and
 * v = 0 is the AHEAD end of the cell (the texture is used with flipY = false).
 *
 * Grid paint is an OUTLINE, never a fill: a filled 2 x 6 m rectangle at 0.9
 * albedo reads as a sheet of A4 dropped on the road. It is also the most abused
 * paint on the circuit — twenty cars sit on it, dump the clutch on it and drop
 * rubber on it — so the alpha is punched through with scuffs and the ink is a
 * grey-white, not white.
 */
export const GRID_COLS = 4,
  GRID_ROWS = 5
export const GRID_BOX_W = 3.4,
  GRID_BOX_L = 8.4
export const GRID_PPM = 64 // atlas pixels per metre

export function gridBoxAtlas(): THREE.CanvasTexture<Canvas2D> {
  const CW = Math.round(GRID_BOX_W * GRID_PPM),
    CH = Math.round(GRID_BOX_L * GRID_PPM)
  const cv = makeCanvas(CW * GRID_COLS, CH * GRID_ROWS)
  const g = ctx2d(cv)
  const P = GRID_PPM
  const rng = makeRng(hashSeed('track/gridbox'))

  const BOX_W = 2.0,
    BOX_L = 6.0 // painted box, metres
  const AHEAD = 2.0 // stop line, metres ahead of the slot

  for (let i = 0; i < 20; i++) {
    const cx = (i % GRID_COLS) * CW,
      cy = Math.floor(i / GRID_COLS) * CH
    g.save()
    g.translate(cx, cy)
    g.beginPath()
    g.rect(0, 0, CW, CH)
    g.clip()

    const x0 = (CW - BOX_W * P) / 2
    const y0 = (GRID_BOX_L / 2 - AHEAD) * P // front edge of the box
    const y1 = y0 + BOX_L * P // rear (open) end

    g.strokeStyle = 'rgba(222,220,208,0.94)'
    g.lineJoin = 'miter'
    g.lineCap = 'butt'

    // 15 cm outline, open at the rear: two flanks and the stop line.
    g.lineWidth = 0.15 * P
    g.beginPath()
    g.moveTo(x0, y1)
    g.lineTo(x0, y0)
    g.lineTo(x0 + BOX_W * P, y0)
    g.lineTo(x0 + BOX_W * P, y1)
    g.stroke()

    // 10 cm lateral start bar, stubbing out past each front corner.
    g.lineWidth = 0.1 * P
    g.beginPath()
    g.moveTo(x0 - 0.55 * P, y0)
    g.lineTo(x0, y0)
    g.moveTo(x0 + BOX_W * P, y0)
    g.lineTo(x0 + (BOX_W + 0.55) * P, y0)
    g.stroke()

    // Position number, painted ahead of the box and read from behind.
    g.fillStyle = 'rgba(222,220,208,0.90)'
    g.font = `700 ${Math.round(1.3 * P)}px Helvetica, Arial, sans-serif`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(String(i + 1), CW / 2, y0 - 1.05 * P)

    // WEAR. Punch the alpha out where tyres, kerosene and rubber have taken the
    // paint off, so the outline is broken and grubby rather than freshly masked.
    g.globalCompositeOperation = 'destination-out'
    for (let k = 0; k < 260; k++) {
      const bx = rng() * CW,
        by = rng() * CH
      const r = rng.range(0.02, 0.13) * P
      g.fillStyle = `rgba(0,0,0,${rng.range(0.25, 0.85)})`
      g.beginPath()
      g.ellipse(
        bx,
        by,
        r,
        r * rng.range(0.5, 2.0),
        rng() * 3.14,
        0,
        Math.PI * 2,
      )
      g.fill()
    }
    // Two tyre-width scrub bands across the box: this is where the rear tyres
    // sit and spin up, and the paint there is simply gone.
    for (const off of [-0.62, 0.62]) {
      const bx = CW / 2 + off * P * 1.0
      const grd = g.createLinearGradient(0, y0 + 2.6 * P, 0, y1)
      grd.addColorStop(0, 'rgba(0,0,0,0)')
      grd.addColorStop(0.5, 'rgba(0,0,0,0.55)')
      grd.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = grd
      g.fillRect(bx - 0.2 * P, y0 + 2.6 * P, 0.4 * P, y1 - y0 - 2.6 * P)
    }
    g.globalCompositeOperation = 'source-over'
    g.restore()
  }

  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.flipY = false // v = 0 is the top of the cell = ahead
  tex.anisotropy = 8
  tex.needsUpdate = true
  return tex
}
