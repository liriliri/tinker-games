import type { Ctx2D } from 'tinker-share/textures/share/canvas'
/** Procedural canvas textures for the pit garages and their signage. */
import * as THREE from 'three'
import lpad from 'licia/lpad'
import { clamp } from 'tinker-share/lib/math'
import { TEAMS } from '../../../car/teams'
import { _col } from './common'
import { DISPLAY, canvasTexture, drawMark, fitFont } from './textures'
export const GARAGE_SIGN_ROWS = 10
export function garageSignTexture() {
  const RH = 128
  return canvasTexture(
    'env/garageSign',
    1536,
    RH * GARAGE_SIGN_ROWS,
    (ctx: Ctx2D, W: number) => {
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
          `BAY ${lpad(String(i + 1), 2, '0')}`,
          W - RH * 0.3,
          y + RH * 0.5,
        )
      }
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}
