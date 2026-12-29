import type { Ctx2D } from 'tinker-share/lib/textures/canvas'
import { signTexture } from './textures'

interface DrsSignOptions {
  key: string
  background: string
  border: string
  subtitle: string
  subtitleColour: string
  mainPx: number
  subPx: number
  mainY: number
  subY: number
}

function drsSign(o: DrsSignOptions) {
  return signTexture(o.key, (ctx: Ctx2D, w: number, h: number) => {
    ctx.fillStyle = o.background
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = o.border
    ctx.lineWidth = 8
    ctx.strokeRect(6, 6, w - 12, h - 12)
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `900 ${o.mainPx}px Helvetica, Arial, sans-serif`
    ctx.fillText('DRS', w / 2, h * o.mainY)
    ctx.font = `700 ${o.subPx}px Helvetica, Arial, sans-serif`
    ctx.fillStyle = o.subtitleColour
    ctx.fillText(o.subtitle, w / 2, h * o.subY)
  })
}

export const detectionSign = () =>
  drsSign({
    key: 'env/signDrsDetect',
    background: '#0b1626',
    border: '#5f7fb0',
    subtitle: 'DETECTION',
    subtitleColour: '#9fc4ff',
    mainPx: 118,
    subPx: 50,
    mainY: 0.38,
    subY: 0.76,
  })

export const startSign = () =>
  drsSign({
    key: 'env/signDrsStart',
    background: '#06331c',
    border: '#3fd07a',
    subtitle: 'ZONE',
    subtitleColour: '#8dffbc',
    mainPx: 128,
    subPx: 54,
    mainY: 0.4,
    subY: 0.77,
  })
export const brakingDistances = [50, 100, 150, 200]

export const distanceSign = (d: number) =>
  signTexture(`env/signD${d}`, (ctx: Ctx2D, w: number, h: number) => {
    ctx.fillStyle = '#f2f2ee'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#20242a'
    ctx.lineWidth = 10
    ctx.strokeRect(8, 8, w - 16, h - 16)
    ctx.fillStyle = '#15181c'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '900 160px Helvetica, Arial, sans-serif'
    ctx.fillText(String(d), w / 2, h / 2 + 8)
  })
