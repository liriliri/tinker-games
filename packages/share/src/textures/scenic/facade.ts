import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { makeRng, hashSeed } from '../share/noise'
import { paintCanvasTexture } from '../share/canvas'
function create(): THREE.CanvasTexture {
  return paintCanvasTexture(
    256,
    256,
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      const r = makeRng(hashSeed('facade'))
      ctx.fillStyle = '#b9bcbd'
      ctx.fillRect(0, 0, w, h)
      const bays = 4,
        floors = 4
      const bw = w / bays,
        fh = h / floors
      for (let f = 0; f < floors; f++) {
        ctx.fillStyle = `rgb(${152 + Math.floor(r() * 14)},${156 + Math.floor(r() * 14)},${158 + Math.floor(r() * 14)})`
        ctx.fillRect(0, f * fh, w, fh * 0.3)
        for (let b = 0; b < bays; b++) {
          const gx = b * bw + bw * 0.16,
            gy = f * fh + fh * 0.34
          const gw = bw * 0.68,
            gh = fh * 0.52
          const lit = 0.3 + r() * 0.42
          ctx.fillStyle = `rgb(${Math.round(96 * lit + 34)},${Math.round(112 * lit + 40)},${Math.round(132 * lit + 48)})`
          ctx.fillRect(gx, gy, gw, gh)
          ctx.fillStyle = 'rgba(0,0,0,0.28)'
          ctx.fillRect(gx, gy, gw, gh * 0.16)
          if (r() < 0.22) {
            ctx.fillStyle = 'rgba(226,224,214,0.62)'
            ctx.fillRect(gx, gy, gw, gh * (0.25 + r() * 0.4))
          }
          ctx.fillStyle = 'rgba(255,255,255,0.14)'
          ctx.fillRect(gx + gw * 0.46, gy, Math.max(1, gw * 0.05), gh)
        }
      }
      ctx.fillStyle = 'rgba(255,255,255,0.16)'
      for (let b = 0; b <= bays; b++) ctx.fillRect(b * bw - 1, 0, 2, h)
      // PILASTARS. A 256 px tile of window detail mips to a flat grey by 1 km,
      // vertical band survives the mip chain and reads as "building" at 3 km.
      for (let b = 0; b < bays; b += 2) {
        ctx.fillStyle = 'rgba(255,255,255,0.11)'
        ctx.fillRect(b * bw, 0, bw * 0.3, h)
        ctx.fillStyle = 'rgba(28,34,40,0.13)'
        ctx.fillRect(b * bw + bw * 0.3, 0, bw * 0.14, h)
      }
      ctx.globalAlpha = 0.1
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = r() < 0.5 ? '#5c6166' : '#e6e8e6'
        ctx.fillRect(r() * w, 0, 1 + r() * 3, h)
      }
      ctx.globalAlpha = 1
    },
  )
}
export const facade = defineTexture({ ...textures.facade, create })
export default textures.facade
