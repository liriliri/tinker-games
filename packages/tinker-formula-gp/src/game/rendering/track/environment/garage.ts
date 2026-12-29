import type { Ctx2D } from 'tinker-share/lib/textures/canvas'
import * as THREE from 'three'
import lpad from 'licia/lpad'
import { clamp } from 'tinker-share/lib/math'
import { TEAMS } from '../../../car/teams'
import { _col } from './common'
import {
  DISPLAY,
  canvasTexture,
  drawMark,
  fitFont,
  panelSheen,
} from './textures'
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
        const bg = `hsl(${hsl.h * 360}, ${Math.min(0.32, hsl.s) * 100}%, ${clamp(hsl.l * 0.42 + 0.08, 0.12, 0.24) * 100}%)`
        ctx.fillStyle = bg
        ctx.fillRect(0, y, W, RH)
        panelSheen(ctx, 0, y, W, RH, 0.16, 0.22)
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
        fitFont(ctx, name, W * 0.67, 800, RH * 0.58, 0.06)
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
