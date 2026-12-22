import { defineTexture } from '../defineTexture'
import textures from './textures'
import * as THREE from 'three'
import { makeRng, hashSeed } from '../../lib/textures/noise'
import {
  paintCanvasTexture,
  type Canvas2D,
  type Ctx2D,
} from '../../lib/textures/canvas'
import { clamp, lerp } from '../../lib/math'
function create({
  key = 'grass',
  dry = 0.34,
}: {
  key?: string
  dry?: number
  size?: number
} = {}): THREE.CanvasTexture<Canvas2D> {
  return paintCanvasTexture(
    1024,
    256,
    (ctx: Ctx2D, w: number, h: number) => {
      ctx.clearRect(0, 0, w, h)
      const r = makeRng(hashSeed(key, 17))
      const blades = 150
      const order: number[] = []
      for (let i = 0; i < blades; i++) order.push(r())
      order.sort()
      for (let i = 0; i < blades; i++) {
        const depth = i / (blades - 1) // back to front
        // Absolute pixel metrics: the atlas is windowed, so size against the WINDOW (~174 px), not the sheet.
        const x0 = w * (0.02 + r() * 0.96)
        const lean = (r() - 0.5) * 96
        const len = h * (0.3 + Math.pow(r(), 0.7) * 0.66)
        const wide = 2.4 + r() * 3.6
        const v = (0.3 + r() * 0.3) * (0.55 + depth * 0.55)
        const d = clamp(dry + (r() - 0.5) * 0.35, 0, 1)
        const cr = Math.round(255 * v * lerp(0.62, 1.02, d))
        const cg = Math.round(255 * v * lerp(1.0, 0.96, d))
        const cb = Math.round(255 * v * lerp(0.34, 0.56, d))
        const tipX = x0 + lean,
          tipY = h - len
        const midX = x0 + lean * 0.3,
          midY = h - len * 0.58
        const grad = ctx.createLinearGradient(x0, h, tipX, tipY)
        grad.addColorStop(
          0,
          `rgb(${Math.round(cr * 0.45)},${Math.round(cg * 0.45)},${Math.round(cb * 0.45)})`,
        )
        grad.addColorStop(0.45, `rgb(${cr},${cg},${cb})`)
        grad.addColorStop(
          1,
          `rgb(${Math.min(255, Math.round(cr * 1.25))},${Math.min(255, Math.round(cg * 1.18))},${Math.round(cb * 1.1)})`,
        )
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.moveTo(x0 - wide, h)
        ctx.quadraticCurveTo(midX - wide * 0.55, midY, tipX, tipY)
        ctx.quadraticCurveTo(midX + wide * 0.55, midY, x0 + wide, h)
        ctx.closePath()
        ctx.fill()
      }
      ctx.globalAlpha = 0.55
      for (let i = 0; i < 104; i++) {
        const bx = w * r(),
          by = h - h * 0.05 * r()
        ctx.fillStyle = `rgb(${70 + Math.floor(r() * 40)},${70 + Math.floor(r() * 45)},${36 + Math.floor(r() * 24)})`
        ctx.fillRect(bx, by, 2 + r() * 5, 1 + r() * 2)
      }
      ctx.globalAlpha = 1
    },
    { wrapS: THREE.ClampToEdgeWrapping },
  )
}

export const grassBlade = defineTexture({ ...textures.grassBlade, create })
export default textures.grassBlade
