import * as THREE from 'three'
import { TEAMS } from '../../../car/teams'
import { makeRng, hashSeed } from 'tinker-share/textures/share/noise'
import { canvasTexture, DISPLAY, fitFont } from './textures'

export const BOX_ROWS = 10

export function screenFeedTexture() {
  return canvasTexture('env/screenFeed', 512, 320, (ctx, w, h) => {
    ctx.fillStyle = '#0e1216'
    ctx.fillRect(0, 0, w, h)
    const g = ctx.createLinearGradient(0, 0, 0, h * 0.52)
    g.addColorStop(0, '#54687e')
    g.addColorStop(1, '#8b9aa6')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h * 0.52)
    ctx.fillStyle = '#3a3d42'
    ctx.fillRect(0, h * 0.52, w, h * 0.48)
    ctx.fillStyle = '#4b4e53'
    ctx.beginPath()
    ctx.moveTo(w * 0.18, h)
    ctx.lineTo(w * 0.42, h * 0.52)
    ctx.lineTo(w * 0.58, h * 0.52)
    ctx.lineTo(w * 0.86, h)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#a8302f'
    ctx.beginPath()
    ctx.moveTo(w * 0.3, h * 0.86)
    ctx.lineTo(w * 0.44, h * 0.7)
    ctx.lineTo(w * 0.62, h * 0.7)
    ctx.lineTo(w * 0.7, h * 0.86)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = '#15181c'
    ctx.fillRect(w * 0.3, h * 0.855, w * 0.4, h * 0.045)
    ctx.fillStyle = 'rgba(12,16,20,0.85)'
    ctx.fillRect(0, h * 0.9, w, h * 0.1)
    ctx.fillStyle = '#d8dde2'
    ctx.font = `700 ${Math.round(h * 0.062)}px ${DISPLAY}`
    ctx.textBaseline = 'middle'
    ctx.fillText('P1  REN   1:22.418', w * 0.03, h * 0.951)
    ctx.fillStyle = '#e8c21c'
    ctx.fillRect(0, h * 0.895, w * 0.012, h * 0.105)
    ctx.fillStyle = 'rgba(0,0,0,0.16)'
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1)
    for (let x = 0; x < w; x += 4) ctx.fillRect(x, 0, 1, h)
  })
}

export function pitBoxTexture() {
  return canvasTexture(
    'env/pitboxTex',
    512,
    256 * BOX_ROWS,
    (ctx, w, h) => {
      const RH = h / BOX_ROWS
      const rng = makeRng(hashSeed('pitbox'))
      for (let i = 0; i < BOX_ROWS; i++) {
        const t = TEAMS[i % TEAMS.length]
        const y0 = i * RH
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, y0, w, RH)
        ctx.clip()
        ctx.translate(0, y0)
        ctx.fillStyle = 'rgba(196,198,192,0.20)'
        ctx.fillRect(w * 0.06, RH * 0.05, w * 0.88, RH * 0.9)
        const paint = '#c3c2ba'
        ctx.fillStyle = paint
        const lw = w * 0.055
        ctx.fillRect(w * 0.055, RH * 0.04, lw, RH * 0.92) // left line
        ctx.fillRect(w * 0.89, RH * 0.04, lw, RH * 0.92) // right line
        ctx.fillRect(w * 0.055, RH * 0.86, w * 0.89, RH * 0.1) // stop line
        ctx.fillStyle = t.primary
        ctx.globalAlpha = 0.62
        ctx.fillRect(w * 0.11, RH * 0.08, w * 0.78, RH * 0.055)
        ctx.globalAlpha = 1
        ctx.fillStyle = 'rgba(206,206,198,0.88)'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.save()
        ctx.translate(w * 0.5, RH * 0.3)
        fitFont(ctx, t.name.toUpperCase(), w * 0.7, 800, RH * 0.115, 0.1)
        ctx.fillText(t.name.toUpperCase(), 0, 0)
        ctx.letterSpacing = '0px'
        ctx.restore()
        ctx.fillStyle = 'rgba(200,200,192,0.72)'
        ctx.font = `800 ${RH * 0.3}px ${DISPLAY}`
        ctx.fillText(String(i + 1), w * 0.5, RH * 0.52)
        ctx.globalCompositeOperation = 'destination-out'
        for (let k = 0; k < 260; k++) {
          ctx.globalAlpha = 0.05 + rng() * 0.45
          ctx.beginPath()
          ctx.arc(rng() * w, rng() * RH, 2 + rng() * 13, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = 'source-over'
        ctx.restore()
      }
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}

export function hoardBackTexture() {
  return canvasTexture(
    'env/hoardBack',
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = '#8e9399'
      ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#767c82'
      ctx.fillRect(6, 0, 10, h) // stiffener
      ctx.fillRect(0, h * 0.46, w, 9) // mid rail
      ctx.fillStyle = 'rgba(48,54,60,0.35)'
      ctx.fillRect(16, 0, 4, h)
      /**
       * From an elevated shot OUTSIDE a corner this sheet is a band across
       * the
       * bottom third of frame, and a single flat grey is exactly the "bare
       * grey concrete band" logged against `wide`. A real backing sheet has
       * panel joints, weather staining and rust bleed off the fixings.
       */
      const r = makeRng(hashSeed('hoard-back', 5))
      ctx.fillStyle = 'rgba(30,34,39,0.55)'
      ctx.fillRect(0, 0, 2, h) // panel joint
      for (let i = 0; i < 26; i++) {
        const x = r() * w
        ctx.fillStyle = `rgba(${(44 + r() * 40) | 0},${(48 + r() * 38) | 0},${(52 + r() * 36) | 0},${0.06 + r() * 0.16})`
        ctx.fillRect(x, r() * h * 0.5, 1 + r() * 3, h * (0.4 + r() * 0.6))
      }
      for (let i = 0; i < 7; i++) {
        const y = 8 + r() * (h - 30)
        const g2 = ctx.createLinearGradient(0, y, 0, y + 26)
        g2.addColorStop(0, 'rgba(122,74,42,0.42)')
        g2.addColorStop(1, 'rgba(122,74,42,0)')
        ctx.fillStyle = g2
        ctx.fillRect(7 + r() * 12, y, 5, 26)
      }
      ctx.fillStyle = 'rgba(255,255,255,0.10)'
      ctx.fillRect(0, h * 0.46 - 3, w, 3) // rail highlight
    },
    { wrapT: THREE.RepeatWrapping },
  )
}
