/**
 * Procedural canvas textures for the pit garages and the garage signage.
 */
import * as THREE from 'three'
import { makeRng, hashSeed } from 'tinker-share/models/vehicles/formula1'
import { clamp } from 'tinker-share/lib/math'
import { TEAMS } from '../car/teams'
import { _col } from './environmentCommon'
import {
  DISPLAY,
  canvasTexture,
  drawMark,
  fitFont,
} from './environmentTextures'
/**
 * GARAGE INTERIOR SHEET — a 2x2 atlas, one cell per surface of the working bay:
 *
 *   (0, 0.5) back wall: tool cabinets, three monitors, a tyre rack, a wordmark
 *   (0.5, 0.5) side wall: panel joints, cable tray, a fire point, a door
 *   (0, 0) floor: sealed epoxy with a team stripe and drain channel
 *   (0.5, 0) ceiling: strip lights and services
 *
 * Used as BOTH `map` and `emissiveMap`: a pit garage is lit from inside, and
 * the emissive pass (intensity 0.30, hottest texel ~0.28 scene-referred) turns
 * the opening from a void into a room without flaring.
 */
export function garageInteriorTexture() {
  return canvasTexture(
    'env/garageInterior',
    1024,
    1024,
    (ctx: CanvasRenderingContext2D, W: number, _H: number) => {
      const S = W / 2
      const cell = (cx: number, cy: number, draw: () => void): void => {
        ctx.save()
        ctx.beginPath()
        ctx.rect(cx, cy, S, S)
        ctx.clip()
        ctx.translate(cx, cy)
        draw()
        ctx.restore()
      }
      const rng = makeRng(hashSeed('garage-interior'))
      // --- back wall (top-left) ------------------------------------------------
      cell(0, 0, () => {
        const g = ctx.createLinearGradient(0, 0, 0, S)
        g.addColorStop(0, '#c6ccd2')
        g.addColorStop(0.62, '#a4abb2')
        g.addColorStop(1, '#767c83')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, S, S)
        ctx.strokeStyle = 'rgba(70,78,86,0.45)'
        ctx.lineWidth = 2
        for (let i = 1; i < 8; i++) {
          ctx.beginPath()
          ctx.moveTo((i * S) / 8, 0)
          ctx.lineTo((i * S) / 8, S)
          ctx.stroke()
        }
        ctx.beginPath()
        ctx.moveTo(0, S * 0.3)
        ctx.lineTo(S, S * 0.3)
        ctx.stroke()
        ctx.fillStyle = '#5b6268'
        ctx.fillRect(0, S * 0.075, S, S * 0.045)
        ctx.fillStyle = 'rgba(255,255,255,0.72)'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.font = `700 ${Math.round(S * 0.062)}px ${DISPLAY}`
        ctx.fillText('P I T   G A R A G E', S * 0.5, S * 0.215)
        for (let i = 0; i < 7; i++) {
          const x = S * (0.035 + i * 0.135),
            w = S * 0.115,
            y = S * 0.6,
            h = S * 0.34
          ctx.fillStyle = i % 2 ? '#3a4048' : '#2c3138'
          ctx.fillRect(x, y, w, h)
          ctx.fillStyle = 'rgba(255,255,255,0.10)'
          ctx.fillRect(x, y, w, S * 0.012)
          ctx.strokeStyle = 'rgba(190,200,210,0.35)'
          ctx.lineWidth = 1.5
          for (let d = 1; d < 5; d++) {
            ctx.beginPath()
            ctx.moveTo(x + 2, y + (d * h) / 5)
            ctx.lineTo(x + w - 2, y + (d * h) / 5)
            ctx.stroke()
          }
          ctx.fillStyle = 'rgba(230,238,246,0.5)'
          for (let d = 0; d < 5; d++)
            ctx.fillRect(x + w * 0.34, y + (d * h) / 5 + h * 0.09, w * 0.32, 3)
        }
        for (let i = 0; i < 3; i++) {
          const x = S * (0.3 + i * 0.15),
            y = S * 0.365,
            w = S * 0.125,
            h = S * 0.085
          ctx.fillStyle = '#12161b'
          ctx.fillRect(x - 3, y - 3, w + 6, h + 6)
          ctx.fillStyle = '#16303f'
          ctx.fillRect(x, y, w, h)
          ctx.strokeStyle = 'rgba(120,220,255,0.75)'
          ctx.lineWidth = 1.4
          ctx.beginPath()
          for (let t = 0; t <= 24; t++) {
            const px = x + (t / 24) * w,
              py =
                y +
                h * (0.5 + 0.34 * Math.sin(t * 0.9 + i) * (rng() * 0.4 + 0.6))
            if (t === 0) ctx.moveTo(px, py)
            else ctx.lineTo(px, py)
          }
          ctx.stroke()
        }
        ctx.fillStyle = '#4a5158'
        ctx.fillRect(S * 0.8, S * 0.32, S * 0.19, S * 0.03)
        for (let r = 0; r < 3; r++) {
          const y = S * (0.36 + r * 0.11)
          ctx.fillStyle = '#4a5158'
          ctx.fillRect(S * 0.8, y + S * 0.075, S * 0.19, S * 0.012)
          for (let i = 0; i < 4; i++) {
            const cx2 = S * (0.825 + i * 0.045)
            ctx.fillStyle = '#191b1e'
            ctx.beginPath()
            ctx.arc(cx2, y + S * 0.038, S * 0.021, 0, Math.PI * 2)
            ctx.fill()
            ctx.fillStyle = '#585c60'
            ctx.beginPath()
            ctx.arc(cx2, y + S * 0.038, S * 0.01, 0, Math.PI * 2)
            ctx.fill()
          }
        }
      })
      // --- side wall (top-right) ----------------------------------------------
      cell(S, 0, () => {
        const g = ctx.createLinearGradient(0, 0, 0, S)
        g.addColorStop(0, '#b6bcc2')
        g.addColorStop(0.7, '#949aa1')
        g.addColorStop(1, '#686e75')
        ctx.fillStyle = g
        ctx.fillRect(0, 0, S, S)
        ctx.strokeStyle = 'rgba(70,78,86,0.40)'
        ctx.lineWidth = 2
        for (let i = 1; i < 6; i++) {
          ctx.beginPath()
          ctx.moveTo((i * S) / 6, 0)
          ctx.lineTo((i * S) / 6, S)
          ctx.stroke()
        }
        ctx.fillStyle = '#5b6268'
        ctx.fillRect(0, S * 0.1, S, S * 0.035)
        ctx.fillStyle = '#a8291f'
        ctx.fillRect(S * 0.12, S * 0.55, S * 0.05, S * 0.11)
        /**
         * THE PERSONNEL DOOR. This was `#2e343a` — a 1.4 x 2.7 m patch at 0.028
         * linear on a surface whose only light is `albedo x fill`, so it rendered
         * at sRGB 0,3,22 and became the black rectangle standing in the middle of
         * every bay. A door in a lit room is a MID-VALUE panel with a dark reveal.
         */
        const dx = S * 0.7,
          dy = S * 0.55,
          dw = S * 0.125,
          dh = S * 0.45
        ctx.fillStyle = '#4c535a'
        ctx.fillRect(dx - 5, dy - 5, dw + 10, dh + 5) // frame/reveal
        ctx.fillStyle = '#a9b0b6'
        ctx.fillRect(dx, dy, dw, dh) // leaf
        ctx.fillStyle = '#949ba2'
        ctx.fillRect(dx + dw * 0.13, dy + dh * 0.07, dw * 0.74, dh * 0.34)
        ctx.fillRect(dx + dw * 0.13, dy + dh * 0.47, dw * 0.74, dh * 0.34)
        ctx.strokeStyle = 'rgba(240,244,248,0.45)'
        ctx.lineWidth = 1.5
        ctx.strokeRect(dx + dw * 0.13, dy + dh * 0.07, dw * 0.74, dh * 0.34)
        ctx.strokeRect(dx + dw * 0.13, dy + dh * 0.47, dw * 0.74, dh * 0.34)
        ctx.fillStyle = '#7e858c'
        ctx.fillRect(dx, dy + dh * 0.88, dw, dh * 0.12) // kick plate
        ctx.fillStyle = '#2c3238'
        ctx.fillRect(dx + dw * 0.8, dy + dh * 0.46, dw * 0.14, dh * 0.03)
        ctx.fillStyle = '#2b6b3c'
        ctx.fillRect(dx + dw * 0.22, dy - S * 0.055, dw * 0.56, S * 0.042)
        ctx.fillStyle = '#dff2e2'
        ctx.font = `700 ${Math.round(S * 0.026)}px ${DISPLAY}`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText('EXIT', dx + dw * 0.5, dy - S * 0.034)
        /**
         * The side wall carries the load, not the back wall. A pit garage 40 m
         * down a row is seen at a very oblique angle — the sightline through a
         * 12.6 m opening into a 7.2 m bay lands on the near side wall first — so
         * all the detail on the back wall is essentially never in shot.
         */
        ctx.fillStyle = '#565d64'
        for (let r = 0; r < 3; r++)
          ctx.fillRect(S * 0.05, S * (0.3 + r * 0.13), S * 0.3, S * 0.016)
        for (let r = 0; r < 3; r++) {
          for (let b = 0; b < 4; b++) {
            ctx.fillStyle = ['#8d949b', '#6d747b', '#9aa1a8', '#7c838a'][
              (r + b) % 4
            ]
            ctx.fillRect(
              S * (0.055 + b * 0.075),
              S * (0.3 + r * 0.13) - S * 0.048,
              S * 0.062,
              S * 0.048,
            )
          }
        }
        ctx.fillStyle = '#61686f'
        ctx.fillRect(0, S * 0.185, S, S * 0.022)
        ctx.fillStyle = '#787f86'
        ctx.fillRect(S * 0.455, S * 0.2, S * 0.014, S * 0.34)
        for (let i = 0; i < 6; i++) {
          const x = S * (0.03 + i * 0.108),
            w2 = S * 0.094,
            y = S * 0.74,
            h2 = S * 0.26
          ctx.fillStyle = i % 2 ? '#454c53' : '#394047'
          ctx.fillRect(x, y, w2, h2)
          ctx.fillStyle = 'rgba(255,255,255,0.12)'
          ctx.fillRect(x, y, w2, S * 0.01)
          ctx.strokeStyle = 'rgba(186,196,206,0.32)'
          ctx.lineWidth = 1.4
          for (let d = 1; d < 4; d++) {
            ctx.beginPath()
            ctx.moveTo(x + 2, y + (d * h2) / 4)
            ctx.lineTo(x + w2 - 2, y + (d * h2) / 4)
            ctx.stroke()
          }
          ctx.fillStyle = 'rgba(226,234,242,0.5)'
          for (let d = 0; d < 4; d++)
            ctx.fillRect(
              x + w2 * 0.34,
              y + (d * h2) / 4 + h2 * 0.1,
              w2 * 0.32,
              3,
            )
        }
        ctx.fillStyle = '#2b3138'
        ctx.fillRect(S * 0.5, S * 0.44, S * 0.16, S * 0.1)
        for (let i = 0; i < 2; i++) {
          ctx.fillStyle = '#16303f'
          ctx.fillRect(S * (0.512 + i * 0.078), S * 0.455, S * 0.062, S * 0.072)
          ctx.strokeStyle = 'rgba(126,222,255,0.7)'
          ctx.lineWidth = 1.2
          ctx.beginPath()
          for (let t = 0; t <= 16; t++) {
            const px = S * (0.512 + i * 0.078) + (t / 16) * S * 0.062
            const py = S * 0.491 + Math.sin(t * 1.1 + i * 2) * S * 0.02
            if (t === 0) ctx.moveTo(px, py)
            else ctx.lineTo(px, py)
          }
          ctx.stroke()
        }
        ctx.strokeStyle = '#b8bec4'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(S * 0.615, S * 0.6, S * 0.032, 0, Math.PI * 2)
        ctx.stroke()
        ctx.strokeStyle = '#8d949b'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.arc(S * 0.615, S * 0.6, S * 0.018, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillStyle = 'rgba(28,34,40,0.82)'
        ctx.fillRect(0, S * 0.235, S * 0.92, S * 0.075)
        ctx.fillStyle = 'rgba(236,242,248,0.86)'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.font = `700 ${Math.round(S * 0.05)}px ${DISPLAY}`
        ctx.fillText('T E A M   O P E R A T I O N S', S * 0.035, S * 0.274)
      })
      // --- floor (bottom-left) -------------------------------------------------
      cell(0, S, () => {
        ctx.fillStyle = '#b9bdc1'
        ctx.fillRect(0, 0, S, S)
        for (let i = 0; i < 900; i++) {
          ctx.fillStyle = `rgba(${(120 + rng() * 60) | 0},${(124 + rng() * 60) | 0},${(128 + rng() * 60) | 0},0.30)`
          ctx.fillRect(rng() * S, rng() * S, 2 + rng() * 5, 2 + rng() * 5)
        }
        ctx.fillStyle = 'rgba(60,66,72,0.55)'
        ctx.fillRect(0, S * 0.94, S, S * 0.03)
        ctx.fillStyle = 'rgba(255,255,255,0.30)'
        ctx.fillRect(S * 0.2, 0, S * 0.02, S)
        ctx.fillStyle = 'rgba(255,255,255,0.30)'
        ctx.fillRect(S * 0.78, 0, S * 0.02, S)
      })
      // --- ceiling (bottom-right) ---------------------------------------------
      cell(S, S, () => {
        ctx.fillStyle = '#8d9399'
        ctx.fillRect(0, 0, S, S)
        ctx.fillStyle = '#6e747a'
        for (let i = 0; i < 6; i++)
          ctx.fillRect(0, S * (0.06 + i * 0.16), S, S * 0.02)
        // Strip lights — the brightest thing in the sheet, and still only 0.95.
        ctx.fillStyle = '#f2f4f2'
        for (let i = 0; i < 3; i++)
          ctx.fillRect(S * 0.1, S * (0.16 + i * 0.3), S * 0.8, S * 0.055)
        ctx.fillStyle = 'rgba(255,255,240,0.35)'
        for (let i = 0; i < 3; i++)
          ctx.fillRect(S * 0.06, S * (0.13 + i * 0.3), S * 0.88, S * 0.115)
      })
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}

export const GARAGE_SIGN_ROWS = 10
export function garageSignTexture() {
  const RH = 128
  return canvasTexture(
    'env/garageSign',
    1536,
    RH * GARAGE_SIGN_ROWS,
    (ctx: CanvasRenderingContext2D, W: number) => {
      for (let i = 0; i < GARAGE_SIGN_ROWS; i++) {
        const t = TEAMS[i % TEAMS.length]
        const y = i * RH
        _col.set(t.primary)
        const hsl = { h: 0, s: 0, l: 0 }
        _col.getHSL(hsl, THREE.SRGBColorSpace)
        const bg = `hsl(${hsl.h * 360}, ${Math.min(0.52, hsl.s) * 100}%, ${clamp(hsl.l * 0.85 + 0.1, 0.16, 0.44) * 100}%)`
        ctx.fillStyle = bg
        ctx.fillRect(0, y, W, RH)
        const grad = ctx.createLinearGradient(0, y, 0, y + RH)
        grad.addColorStop(0, 'rgba(255,255,255,0.16)')
        grad.addColorStop(0.55, 'rgba(255,255,255,0.0)')
        grad.addColorStop(1, 'rgba(0,0,0,0.22)')
        ctx.fillStyle = grad
        ctx.fillRect(0, y, W, RH)
        ctx.fillStyle = t.accent
        ctx.fillRect(0, y + RH - 7, W, 7)
        ctx.fillStyle = 'rgba(0,0,0,0.30)'
        ctx.fillRect(0, y, W, 4)
        drawMark(
          ctx,
          i % 6,
          RH * 0.62,
          y + RH * 0.5,
          RH * 0.3,
          '#f4f6f8',
          t.accent,
        )
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillStyle = '#f4f6f8'
        const name = t.name.toUpperCase()
        fitFont(ctx, name, W * 0.56, 800, RH * 0.46, 0.06)
        ctx.fillText(name, RH * 1.1, y + RH * 0.47)
        ctx.letterSpacing = '0px'
        ctx.font = `700 ${Math.round(RH * 0.3)}px ${DISPLAY}`
        ctx.textAlign = 'right'
        ctx.fillStyle = 'rgba(244,246,248,0.72)'
        ctx.fillText(
          `BAY ${String(i + 1).padStart(2, '0')}`,
          W - RH * 0.3,
          y + RH * 0.5,
        )
      }
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}
