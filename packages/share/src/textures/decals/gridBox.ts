import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { makeRng, hashSeed } from '../../lib/textures/noise'
import { makeCanvas, ctx2d, type Canvas2D } from '../../lib/textures/canvas'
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

function create(): THREE.CanvasTexture<Canvas2D> {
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

export const gridBox = defineTexture({ ...textures.gridBox, create })
export default textures.gridBox
